import {
  app,
  BrowserWindow,
  ipcMain,
  Menu,
  nativeImage,
  nativeTheme,
  safeStorage,
  shell,
  Tray,
} from 'electron';
import { existsSync, mkdirSync, unlinkSync, writeFileSync } from 'node:fs';
import type { Server } from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { TaskHubDB, type SecretCodec } from './db';
import { ReminderScheduler } from './scheduler';
import { GoogleSyncService } from './googleSync';
import { MobileSyncService } from './mobileSync';
import { startLocalControl } from './localControl';
import type {
  MobileSyncDirection,
  NoteInput,
  NotePatch,
  ProjectInput,
  ProjectPatch,
  SettingsPatch,
  TaskInput,
  TaskPatch,
} from '../src/types/models';

const APP_ID = 'com.marco.taskhub';
const STARTED_AT_LOGIN = process.argv.includes('--autostart');

// Preserva ~/.config/task-hub (e %APPDATA%\task-hub) mesmo após definir o nome exibido como TaskHub
app.setPath('userData', path.join(app.getPath('appData'), 'task-hub'));
app.setName('TaskHub');
// TaskHub é uma UI 2D leve (listas/calendário): desativar GPU dedicada elimina o gpu-process (~140 MB + VRAM compartilhada) sem perda visual
app.disableHardwareAcceleration();
// Limita heap V8 e evita processos spare do Chromium sem afetar visual/fluidez
app.commandLine.appendSwitch('js-flags', '--max-old-space-size=160');
app.commandLine.appendSwitch('renderer-process-limit', '1');
app.commandLine.appendSwitch('disable-features', 'SpareRendererForSitePerProcess,ScreenAIOCREnabled');
if (process.platform === 'linux') {
  app.setDesktopName('taskhub.desktop');
  app.commandLine.appendSwitch('class', 'TaskHub');
  app.commandLine.appendSwitch('ozone-platform-hint', 'auto');
}

let mainWindow: BrowserWindow | null = null;
let tray: Tray | null = null;
let isQuitting = false;
let db: TaskHubDB;
let scheduler: ReminderScheduler;
let googleSync: GoogleSyncService;
let mobileSync: MobileSyncService;
let autoSyncTimer: NodeJS.Timeout | null = null;
let startupTimer: NodeJS.Timeout | null = null;
let localControl: Server | undefined;

function createAppIcon(): Electron.NativeImage {
  const candidates = [
    path.join(process.resourcesPath, 'assets', 'icon.png'),
    path.join(__dirname, '..', 'assets', 'icon.png'),
    path.join(process.resourcesPath, 'icon.png'),
  ];
  for (const p of candidates) {
    if (existsSync(p)) {
      const img = nativeImage.createFromPath(p);
      if (!img.isEmpty()) return img;
    }
  }

  const svg = `
    <svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64">
      <rect x="4" y="4" width="56" height="56" rx="14" fill="#1D5B9B"/>
      <path d="M20 33.5 L28.5 42 L45 23" fill="none" stroke="#FDFCF9" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/>
    </svg>
  `.trim();
  const dataUrl = `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`;
  return nativeImage.createFromDataURL(dataUrl);
}

function applyLinuxAutostart(enabled: boolean): void {
  const autostartDir = path.join(
    process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config'),
    'autostart'
  );
  const desktopFile = path.join(autostartDir, 'taskhub.desktop');
  if (!enabled) {
    if (existsSync(desktopFile)) {
      unlinkSync(desktopFile);
    }
    return;
  }

  mkdirSync(autostartDir, { recursive: true });
  const execBin = process.env.APPIMAGE || process.execPath;
  const escapedExec = execBin.includes(' ') ? `"${execBin}"` : execBin;
  const needsNoSandbox = process.argv.includes('--no-sandbox') ? ' --no-sandbox' : '';
  const content = [
    '[Desktop Entry]',
    'Type=Application',
    'Version=1.0',
    'Name=TaskHub',
    'Comment=Organizador pessoal de tarefas, projetos e lembretes',
    `Exec=${escapedExec}${needsNoSandbox} --autostart`,
    'Icon=taskhub',
    'StartupWMClass=TaskHub',
    'Terminal=false',
    'X-GNOME-Autostart-enabled=true',
    '',
  ].join('\n');
  writeFileSync(desktopFile, content, 'utf-8');
}

function applyLoginItem(enabled: boolean): void {
  try {
    if (process.platform === 'linux') {
      applyLinuxAutostart(enabled);
      return;
    }
    app.setLoginItemSettings({
      openAtLogin: enabled,
      args: enabled ? ['--autostart'] : [],
    });
  } catch {
    // Ignora em ambiente sem executável empacotado
  }
}

function buildSecretCodec(): SecretCodec {
  return {
    encrypt(plain: string): string {
      if (safeStorage.isEncryptionAvailable()) {
        return `dpapi:${safeStorage.encryptString(plain).toString('base64')}`;
      }
      return `b64:${Buffer.from(plain, 'utf-8').toString('base64')}`;
    },
    decrypt(cipher: string): string {
      if (cipher.startsWith('dpapi:') || cipher.startsWith('safe:')) {
        if (!safeStorage.isEncryptionAvailable()) return '';
        const payload = cipher.slice(cipher.indexOf(':') + 1);
        try {
          return safeStorage.decryptString(Buffer.from(payload, 'base64'));
        } catch {
          // Segredo cifrado em outro SO/chaveiro (ex.: migração Windows -> Linux)
          return '';
        }
      }
      if (cipher.startsWith('b64:')) {
        return Buffer.from(cipher.slice(4), 'base64').toString('utf-8');
      }
      return cipher;
    },
  };
}

function notifyRendererDataChanged(): void {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('app:dataChanged');
  }
}

function showMainWindow(focusTaskId?: string): void {
  if (!mainWindow) {
    createWindow();
  }
  if (!mainWindow) return;
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
  if (focusTaskId) {
    const { webContents } = mainWindow;
    const notify = () => webContents.send('app:focusTask', focusTaskId);
    if (webContents.isLoadingMainFrame()) webContents.once('did-finish-load', notify);
    else notify();
  }
}

function resolveWindowBackground(): string {
  const theme = db?.getSettings().theme ?? 'system';
  const useDark = theme === 'dark' || (theme === 'system' && nativeTheme.shouldUseDarkColors);
  return useDark ? '#141517' : '#F6F5F0';
}

function createWindow(showImmediately = true): void {
  const icon = createAppIcon();
  mainWindow = new BrowserWindow({
    width: 1220,
    height: 780,
    minWidth: 820,
    minHeight: 560,
    show: false,
    title: 'TaskHub',
    icon,
    backgroundColor: resolveWindowBackground(),
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      backgroundThrottling: true,
    },
  });

  if (showImmediately) {
    mainWindow.once('ready-to-show', () => {
      mainWindow?.show();
    });
  }

  const devUrl = process.env.VITE_DEV_SERVER_URL;
  if (devUrl) {
    mainWindow.loadURL(devUrl);
  } else {
    mainWindow.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
  }

  mainWindow.on('close', (event) => {
    const settings = db.getSettings();
    if (!isQuitting && settings.minimizeToTray) {
      event.preventDefault();
      // Destrói o Renderer e libera RAM/VRAM ao recolher na bandeja (daemon/lembretes seguem 100% ativos no main process)
      mainWindow?.destroy();
      mainWindow = null;
    }
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

function refreshTrayMenu(): void {
  if (!tray) return;
  const settings = db.getSettings();
  const menu = Menu.buildFromTemplate([
    { label: 'Abrir TaskHub', click: () => showMainWindow() },
    {
      label: 'Mostrar resumo de hoje',
      click: () => scheduler.sendDailySummary(true),
    },
    {
      label: 'Sincronizar com celular...',
      click: () => {
        showMainWindow();
        if (mainWindow && !mainWindow.isDestroyed()) {
          const { webContents } = mainWindow;
          const notify = () => webContents.send('app:openMobileSync');
          if (webContents.isLoadingMainFrame()) webContents.once('did-finish-load', notify);
          else notify();
        }
      },
    },
    {
      label: 'Sincronizar Google agora',
      click: async () => {
        if (db.getSettings().googleConnected) {
          await googleSync.syncNow();
          notifyRendererDataChanged();
        } else {
          showMainWindow();
        }
      },
    },
    {
      label: 'Iniciar junto com o sistema',
      type: 'checkbox',
      checked: settings.launchAtLogin,
      click: (item) => {
        db.updateSettings({ launchAtLogin: item.checked });
        applyLoginItem(item.checked);
        notifyRendererDataChanged();
      },
    },
    {
      label: 'Testar notificação',
      click: () => scheduler.sendTestNotification(),
    },
    { type: 'separator' },
    {
      label: 'Sair do TaskHub',
      click: () => {
        isQuitting = true;
        app.quit();
      },
    },
  ]);
  tray.setContextMenu(menu);
}

function createTray(): void {
  const size = process.platform === 'linux' ? 22 : 16;
  const icon = createAppIcon().resize({ width: size, height: size });
  tray = new Tray(icon);
  tray.setToolTip('TaskHub — Tarefas, Projetos e Lembretes');
  refreshTrayMenu();
  tray.on('click', () => showMainWindow());
}

function configureAutoSync(): void {
  if (autoSyncTimer) {
    clearInterval(autoSyncTimer);
    autoSyncTimer = null;
  }
  const settings = db.getSettings();
  if (!settings.googleConnected || settings.googleAutoSyncMinutes <= 0) return;

  autoSyncTimer = setInterval(async () => {
    await googleSync.syncNow();
    notifyRendererDataChanged();
  }, settings.googleAutoSyncMinutes * 60_000);
}

function registerIpcHandlers(): void {
  ipcMain.handle('app:getSnapshot', () => db.getSnapshot());

  ipcMain.handle('projects:create', (_e, input: ProjectInput) => db.createProject(input));
  ipcMain.handle('projects:update', (_e, id: string, patch: ProjectPatch) =>
    db.updateProject(id, patch)
  );
  ipcMain.handle('projects:delete', (_e, id: string) => db.deleteProject(id));

  ipcMain.handle('tasks:create', (_e, input: TaskInput) => db.createTask(input));
  ipcMain.handle('tasks:update', (_e, id: string, patch: TaskPatch) => db.updateTask(id, patch));
  ipcMain.handle('tasks:toggle', (_e, id: string) => db.toggleTask(id));
  ipcMain.handle('tasks:delete', (_e, id: string) => db.deleteTask(id));
  ipcMain.handle('tasks:snooze', (_e, id: string, minutes: number) => db.snoozeTask(id, minutes));

  ipcMain.handle('subtasks:create', (_e, taskId: string, title: string) =>
    db.createSubtask(taskId, title)
  );
  ipcMain.handle('subtasks:toggle', (_e, id: string) => db.toggleSubtask(id));
  ipcMain.handle('subtasks:delete', (_e, id: string) => db.deleteSubtask(id));

  ipcMain.handle('notes:create', (_e, input: NoteInput) => db.createNote(input));
  ipcMain.handle('notes:update', (_e, id: string, patch: NotePatch) => db.updateNote(id, patch));
  ipcMain.handle('notes:delete', (_e, id: string) => db.deleteNote(id));

  ipcMain.handle('settings:update', (_e, patch: SettingsPatch) => {
    const updated = db.updateSettings(patch);
    if (patch.launchAtLogin !== undefined) {
      applyLoginItem(updated.launchAtLogin);
      refreshTrayMenu();
    }
    if (patch.googleAutoSyncMinutes !== undefined) {
      configureAutoSync();
    }
    return updated;
  });

  ipcMain.handle('notifications:test', () => {
    scheduler.sendTestNotification();
  });

  ipcMain.handle('google:connect', async () => {
    const res = await googleSync.connect();
    if (res.ok) {
      configureAutoSync();
      notifyRendererDataChanged();
    }
    return res;
  });

  ipcMain.handle('google:disconnect', () => {
    googleSync.disconnect();
    configureAutoSync();
    notifyRendererDataChanged();
  });

  ipcMain.handle('google:syncNow', async () => {
    const res = await googleSync.syncNow();
    notifyRendererDataChanged();
    return res;
  });

  ipcMain.handle('mobileSync:status', () => mobileSync.getStatus());

  ipcMain.handle(
    'mobileSync:run',
    async (_e, direction: MobileSyncDirection, serial?: string) => {
      const res = await mobileSync.sync(direction, serial);
      if (res.ok) {
        notifyRendererDataChanged();
      }
      return res;
    }
  );

  ipcMain.handle('app:openExternal', (_e, url: string) => {
    if (url.startsWith('https://') || url.startsWith('http://')) {
      return shell.openExternal(url);
    }
    return Promise.resolve();
  });
}

// Garante apenas uma instância aberta por vez
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    showMainWindow();
  });

  if (process.platform === 'win32') {
    app.setAppUserModelId(APP_ID);
  }

  app.whenReady().then(() => {
    db = new TaskHubDB(app.getPath('userData'), buildSecretCodec());
    googleSync = new GoogleSyncService(db);
    mobileSync = new MobileSyncService(db);
    scheduler = new ReminderScheduler(
      db,
      (taskId) => showMainWindow(taskId),
      () => notifyRendererDataChanged(),
      createAppIcon()
    );

    registerIpcHandlers();
    // Em --autostart, sobe apenas o processo main + Tray + lembretes (janela criada sob demanda com ~0 VRAM)
    if (!STARTED_AT_LOGIN) {
      createWindow(true);
    }
    createTray();
    scheduler.start();
    configureAutoSync();
    void startLocalControl({
      db,
      showTask: showMainWindow,
      closeWindow: () => mainWindow?.close(),
      quit: () => {
        isQuitting = true;
        app.quit();
      },
      notifyChanged: notifyRendererDataChanged,
    }).then(server => {
      if (isQuitting) server?.close();
      else localControl = server;
    }).catch(error => console.error('Controle local do TaskHub:', error));

    // Ao iniciar, sincroniza Google (se conectado) e exibe o resumo do dia
    startupTimer = setTimeout(async () => {
      if (isQuitting) return;
      if (db.getSettings().googleConnected) {
        await googleSync.syncNow();
        notifyRendererDataChanged();
      }
      scheduler.sendDailySummary(false);
    }, 3500);
  });

  app.on('before-quit', () => {
    isQuitting = true;
    localControl?.close();
    scheduler?.stop();
    if (autoSyncTimer) clearInterval(autoSyncTimer);
    if (startupTimer) clearTimeout(startupTimer);
  });

  app.on('window-all-closed', () => {
    // Mantém rodando na bandeja do Windows enquanto não clicar em "Sair"
    if (process.platform !== 'darwin' && isQuitting) {
      app.quit();
    }
  });
}
