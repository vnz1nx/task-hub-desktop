import { execFile } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import type {
  MobileDeviceInfo,
  MobileSyncCounts,
  MobileSyncDirection,
  MobileSyncResult,
  MobileSyncStatus,
} from '../src/types/models';
import type { MobileSnapshot, TaskHubDB } from './db';

const execFileAsync = promisify(execFile);

const PACKAGE_NAME = 'com.marco.taskhub';
const MAIN_ACTIVITY = `${PACKAGE_NAME}/.MainActivity`;
const STORAGE_KEY = 'taskhub_mobile_snapshot_v1';

function nowIso(): string {
  return new Date().toISOString();
}

function formatBackupStamp(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function pickFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.unref();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      if (!addr || typeof addr === 'string') {
        server.close();
        reject(new Error('Não foi possível alocar uma porta local para o ADB.'));
        return;
      }
      const { port } = addr;
      server.close(() => resolve(port));
    });
  });
}

async function runAdb(adbPath: string, args: string[], timeoutMs = 15_000): Promise<string> {
  try {
    const { stdout } = await execFileAsync(adbPath, args, {
      timeout: timeoutMs,
      maxBuffer: 8 * 1024 * 1024,
      windowsHide: true,
    });
    return stdout.trim();
  } catch (err) {
    const e = err as { stderr?: string; stdout?: string; message?: string };
    const detail = (e.stderr || e.stdout || e.message || 'Erro desconhecido no ADB').trim();
    throw new Error(`Erro ADB (${args.join(' ')}): ${detail}`);
  }
}

async function runAdbSoft(adbPath: string, args: string[], timeoutMs = 10_000): Promise<string> {
  try {
    return await runAdb(adbPath, args, timeoutMs);
  } catch {
    return '';
  }
}

async function findAdbPath(): Promise<string | null> {
  const candidates = [
    'adb',
    '/usr/bin/adb',
    '/usr/local/bin/adb',
    path.join(os.homedir(), 'Android', 'Sdk', 'platform-tools', process.platform === 'win32' ? 'adb.exe' : 'adb'),
  ];
  if (process.platform === 'win32' && process.env.LOCALAPPDATA) {
    candidates.push(path.join(process.env.LOCALAPPDATA, 'Android', 'Sdk', 'platform-tools', 'adb.exe'));
  }

  for (const candidate of candidates) {
    if (candidate !== 'adb' && !existsSync(candidate)) continue;
    try {
      await execFileAsync(candidate, ['version'], { timeout: 4000, windowsHide: true });
      return candidate;
    } catch {
      // Tenta próximo candidato
    }
  }
  return null;
}

class SimpleCdpClient {
  private ws: WebSocket;
  private nextId = 1;
  private pending = new Map<
    number,
    { resolve: (value: unknown) => void; reject: (err: Error) => void; timer: NodeJS.Timeout }
  >();

  private constructor(ws: WebSocket) {
    this.ws = ws;
    this.ws.addEventListener('message', (event) => {
      try {
        const text = typeof event.data === 'string' ? event.data : String(event.data);
        const msg = JSON.parse(text) as {
          id?: number;
          error?: { message?: string };
          result?: {
            exceptionDetails?: { text?: string; exception?: { description?: string } };
            result?: { value?: unknown };
          };
        };
        if (typeof msg.id !== 'number') return;
        const req = this.pending.get(msg.id);
        if (!req) return;
        this.pending.delete(msg.id);
        clearTimeout(req.timer);

        if (msg.error) {
          req.reject(new Error(`Erro CDP: ${msg.error.message || JSON.stringify(msg.error)}`));
          return;
        }
        if (msg.result?.exceptionDetails) {
          const desc =
            msg.result.exceptionDetails.exception?.description ||
            msg.result.exceptionDetails.text ||
            'Exceção JavaScript no app Android.';
          req.reject(new Error(desc));
          return;
        }
        req.resolve(msg.result?.result?.value);
      } catch {
        // Ignora eventos não solicitados
      }
    });

    this.ws.addEventListener('close', () => {
      for (const [, req] of this.pending) {
        clearTimeout(req.timer);
        req.reject(new Error('Conexão com o WebView do TaskHub Mobile foi encerrada.'));
      }
      this.pending.clear();
    });
  }

  static connect(wsUrl: string, timeoutMs = 12_000): Promise<SimpleCdpClient> {
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(wsUrl);
      const timer = setTimeout(() => {
        try {
          ws.close();
        } catch {
          // Ignora
        }
        reject(new Error('Tempo esgotado ao conectar no WebView do TaskHub Mobile.'));
      }, timeoutMs);

      ws.addEventListener(
        'open',
        () => {
          clearTimeout(timer);
          resolve(new SimpleCdpClient(ws));
        },
        { once: true }
      );
      ws.addEventListener(
        'error',
        () => {
          clearTimeout(timer);
          reject(new Error('Falha ao abrir conexão WebSocket com o TaskHub Mobile.'));
        },
        { once: true }
      );
    });
  }

  evaluate<T = unknown>(expression: string, timeoutMs = 15_000): Promise<T> {
    const id = this.nextId++;
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error('Tempo esgotado aguardando resposta do TaskHub Mobile.'));
      }, timeoutMs);

      this.pending.set(id, {
        resolve: (value) => resolve(value as T),
        reject,
        timer,
      });

      try {
        this.ws.send(
          JSON.stringify({
            id,
            method: 'Runtime.evaluate',
            params: { expression, returnByValue: true },
          })
        );
      } catch (err) {
        this.pending.delete(id);
        clearTimeout(timer);
        reject(err instanceof Error ? err : new Error('Erro ao enviar comando para o celular.'));
      }
    });
  }

  close(): void {
    try {
      this.ws.close();
    } catch {
      // Ignora
    }
  }
}

function countSnapshot(snap: MobileSnapshot): MobileSyncCounts {
  const subtasks = snap.tasks.reduce(
    (acc, t) => acc + (Array.isArray(t.subtasks) ? t.subtasks.length : 0),
    0
  );
  return {
    projects: snap.projects.length,
    tasks: snap.tasks.length,
    subtasks,
    notes: Array.isArray(snap.notes) ? snap.notes.length : 0,
  };
}

export class MobileSyncService {
  private db: TaskHubDB;
  private syncing = false;

  constructor(db: TaskHubDB) {
    this.db = db;
  }

  async getStatus(): Promise<MobileSyncStatus> {
    const lastMobileSyncAt = this.db.getKv('last_mobile_sync_at');
    const rawDir = this.db.getKv('last_mobile_sync_direction');
    const lastMobileSyncDirection: MobileSyncDirection | null =
      rawDir === 'phone-to-pc' || rawDir === 'pc-to-phone' ? rawDir : null;

    const adb = await findAdbPath();
    if (!adb) {
      return {
        adbAvailable: false,
        devices: [],
        unauthorizedDevices: [],
        error: 'ADB não encontrado no sistema (nem em ~/Android/Sdk/platform-tools/adb).',
        lastMobileSyncAt,
        lastMobileSyncDirection,
      };
    }

    try {
      const out = await runAdb(adb, ['devices', '-l']);
      const devices: MobileDeviceInfo[] = [];
      const unauthorizedDevices: string[] = [];

      for (const rawLine of out.split(/\r?\n/).slice(1)) {
        const line = rawLine.trim();
        if (!line) continue;
        const parts = line.split(/\s+/);
        if (parts.length < 2) continue;
        const [serial, state, ...rest] = parts;

        if (state === 'device') {
          const modelToken = rest.find((tok) => tok.startsWith('model:'));
          let model = modelToken ? modelToken.slice('model:'.length).replace(/_/g, ' ') : '';
          if (!model) {
            const prop = await runAdbSoft(adb, ['-s', serial, 'shell', 'getprop', 'ro.product.model']);
            model = prop || serial;
          }
          devices.push({ serial, model, status: state });
        } else if (state === 'unauthorized') {
          unauthorizedDevices.push(serial);
        }
      }

      return {
        adbAvailable: true,
        devices,
        unauthorizedDevices,
        lastMobileSyncAt,
        lastMobileSyncDirection,
      };
    } catch (err) {
      return {
        adbAvailable: true,
        devices: [],
        unauthorizedDevices: [],
        error: err instanceof Error ? err.message : 'Erro ao consultar dispositivos ADB.',
        lastMobileSyncAt,
        lastMobileSyncDirection,
      };
    }
  }

  private async ensureWebViewSocket(adb: string, serial: string, timeoutMs = 14_000): Promise<string> {
    const findSocket = async (): Promise<string | null> => {
      const pidRaw = await runAdbSoft(adb, ['-s', serial, 'shell', 'pidof', PACKAGE_NAME]);
      if (!pidRaw) return null;
      const pid = pidRaw.split(/\s+/)[0];
      if (!pid) return null;
      const sockets = await runAdbSoft(adb, ['-s', serial, 'shell', 'cat', '/proc/net/unix']);
      const target = `webview_devtools_remote_${pid}`;
      return sockets.includes(target) ? target : null;
    };

    const existing = await findSocket();
    if (existing) return existing;

    // Abre o TaskHub Mobile automaticamente no Android para inicializar o WebView
    await runAdbSoft(adb, ['-s', serial, 'shell', 'am', 'start', '-n', MAIN_ACTIVITY]);
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      const found = await findSocket();
      if (found) return found;
      await sleep(500);
    }

    throw new Error(
      'Não foi possível conectar ao TaskHub Mobile no celular. Desbloqueie a tela, abra o app TaskHub no celular e tente novamente.'
    );
  }

  private saveSyncState(snapshot: MobileSnapshot): void {
    const userDataDir = this.db.getUserDataDir();
    const syncStatePath = path.join(userDataDir, 'sync-state.json');
    const subIds = snapshot.tasks.flatMap((t) => (t.subtasks ?? []).map((s) => s.id));
    const payload = {
      lastSyncedAt: nowIso(),
      projects: [...snapshot.projects.map((p) => p.id)].sort(),
      tasks: [...snapshot.tasks.map((t) => t.id)].sort(),
      subtasks: [...subIds].sort(),
      notes: [...(snapshot.notes ?? []).map((n) => n.id)].sort(),
    };
    writeFileSync(syncStatePath, JSON.stringify(payload, null, 2), 'utf-8');
  }

  private updateMobileSeedIfPresent(snapshot: MobileSnapshot): void {
    const seedPath = path.join(
      os.homedir(),
      'Documentos',
      'Projetos',
      'task-hub-mobile',
      'src',
      'data',
      'seedSnapshot.json'
    );
    if (existsSync(path.dirname(seedPath))) {
      try {
        writeFileSync(seedPath, JSON.stringify(snapshot, null, 2), 'utf-8');
      } catch {
        // Atualização do seed é auxiliar
      }
    }
  }

  private createBackups(androidSnap: MobileSnapshot | null): string {
    const backupDir = path.join(this.db.getUserDataDir(), 'sync-backups', formatBackupStamp());
    mkdirSync(backupDir, { recursive: true });
    this.db.backupTo(path.join(backupDir, 'taskhub-pc.sqlite'));
    if (androidSnap) {
      writeFileSync(
        path.join(backupDir, 'taskhub-android.json'),
        JSON.stringify(androidSnap, null, 2),
        'utf-8'
      );
    }
    return backupDir;
  }

  async sync(direction: MobileSyncDirection, preferredSerial?: string): Promise<MobileSyncResult> {
    const syncedAt = nowIso();
    if (this.syncing) {
      return {
        ok: false,
        direction,
        message: 'Uma sincronização com o celular já está em andamento.',
        syncedAt,
      };
    }

    this.syncing = true;
    let adb: string | null = null;
    let serial = '';
    let port = 0;
    let client: SimpleCdpClient | null = null;

    try {
      const status = await this.getStatus();
      if (!status.adbAvailable) {
        throw new Error(status.error || 'ADB não encontrado no computador.');
      }
      if (status.devices.length === 0) {
        if (status.unauthorizedDevices.length > 0) {
          throw new Error(
            'Celular detectado, mas não autorizado. Aceite a permissão de Depuração USB na tela do celular e tente novamente.'
          );
        }
        throw new Error(
          'Nenhum celular Android conectado via ADB. Conecte o cabo USB (ou ADB Wi-Fi) com Depuração USB ativada.'
        );
      }

      const chosen =
        (preferredSerial ? status.devices.find((d) => d.serial === preferredSerial) : undefined) ||
        status.devices[0];
      serial = chosen.serial;
      const deviceLabel = chosen.model !== chosen.serial ? `${chosen.model} (${chosen.serial})` : chosen.serial;

      adb = await findAdbPath();
      if (!adb) throw new Error('ADB não encontrado.');

      const sockName = await this.ensureWebViewSocket(adb, serial);
      port = await pickFreePort();
      await runAdb(adb, ['-s', serial, 'forward', `tcp:${port}`, `localabstract:${sockName}`]);

      const pagesRes = await fetch(`http://127.0.0.1:${port}/json`, {
        signal: AbortSignal.timeout(6000),
      });
      if (!pagesRes.ok) {
        throw new Error(`Não foi possível listar páginas do WebView (HTTP ${pagesRes.status}).`);
      }
      const pages = (await pagesRes.json()) as Array<{
        url?: string;
        webSocketDebuggerUrl?: string;
      }>;
      const targetPage =
        pages.find((p) => (p.url || '').includes('localhost') && p.webSocketDebuggerUrl) ||
        pages.find((p) => Boolean(p.webSocketDebuggerUrl));

      if (!targetPage?.webSocketDebuggerUrl) {
        throw new Error('Nenhuma sessão WebView inspecionável encontrada no TaskHub Mobile.');
      }

      client = await SimpleCdpClient.connect(targetPage.webSocketDebuggerUrl);

      const rawAndroid = await client.evaluate<string | null>(
        `localStorage.getItem(${JSON.stringify(STORAGE_KEY)})`
      );
      let androidSnap: MobileSnapshot | null = null;
      if (rawAndroid) {
        androidSnap = JSON.parse(rawAndroid) as MobileSnapshot;
      }

      const backupDir = this.createBackups(androidSnap);

      if (direction === 'phone-to-pc') {
        if (!androidSnap || !Array.isArray(androidSnap.projects) || !Array.isArray(androidSnap.tasks)) {
          throw new Error(
            'Não foram encontrados dados válidos no TaskHub Mobile. Abra o app no celular ao menos uma vez antes de importar.'
          );
        }

        const counts = this.db.importMobileSnapshot(androidSnap);
        this.saveSyncState(androidSnap);
        this.db.setKv('last_mobile_sync_at', syncedAt);
        this.db.setKv('last_mobile_sync_direction', direction);

        return {
          ok: true,
          direction,
          deviceLabel,
          backupDir,
          counts,
          syncedAt,
          message: `Computador atualizado com os dados do celular (${counts.projects} projeto(s), ${counts.tasks} tarefa(s), ${counts.subtasks} subtarefa(s), ${counts.notes} nota(s)).`,
        };
      }

      // direction === 'pc-to-phone'
      const preserveNotifications = androidSnap?.settings?.notificationsEnabled ?? true;
      const pcSnap = this.db.exportMobileSnapshot(preserveNotifications);
      const payloadStr = JSON.stringify(pcSnap);

      const writtenLen = await client.evaluate<number>(
        `(() => { localStorage.setItem(${JSON.stringify(STORAGE_KEY)}, ${JSON.stringify(payloadStr)}); return (localStorage.getItem(${JSON.stringify(STORAGE_KEY)}) || '').length; })()`
      );

      if (writtenLen !== payloadStr.length) {
        throw new Error(
          `Falha ao validar gravação no celular (esperado ${payloadStr.length} caracteres, gravado ${writtenLen}).`
        );
      }

      // Recarrega a interface do app Android para refletir os dados imediatamente
      await client.evaluate('window.location.reload()').catch(() => {
        // Reload pode encerrar o contexto CDP imediatamente — comportamento normal
      });

      this.saveSyncState(pcSnap);
      this.updateMobileSeedIfPresent(pcSnap);
      this.db.setKv('last_mobile_sync_at', syncedAt);
      this.db.setKv('last_mobile_sync_direction', direction);

      const counts = countSnapshot(pcSnap);
      return {
        ok: true,
        direction,
        deviceLabel,
        backupDir,
        counts,
        syncedAt,
        message: `Celular atualizado com os dados do computador (${counts.projects} projeto(s), ${counts.tasks} tarefa(s), ${counts.subtasks} subtarefa(s), ${counts.notes} nota(s)).`,
      };
    } catch (err) {
      return {
        ok: false,
        direction,
        syncedAt,
        message: err instanceof Error ? err.message : 'Erro desconhecido ao sincronizar com o celular.',
      };
    } finally {
      if (client) {
        client.close();
      }
      if (adb && serial && port > 0) {
        await runAdbSoft(adb, ['-s', serial, 'forward', '--remove', `tcp:${port}`]);
      }
      this.syncing = false;
    }
  }
}
