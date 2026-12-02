import http from 'node:http';
import crypto from 'node:crypto';
import { shell } from 'electron';
import type { RecurrenceRule, SyncResult } from '../src/types/models';
import type { GoogleTokens, TaskHubDB } from './db';

const GOOGLE_AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token';
const TASKS_API = 'https://tasks.googleapis.com/tasks/v1';
const CALENDAR_API = 'https://www.googleapis.com/calendar/v3';
const USERINFO_API = 'https://www.googleapis.com/oauth2/v2/userinfo';

const SCOPES = [
  'https://www.googleapis.com/auth/tasks',
  'https://www.googleapis.com/auth/calendar.events',
  'https://www.googleapis.com/auth/userinfo.email',
].join(' ');

function base64Url(buf: Buffer): string {
  return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function recurrenceToRRule(rule: RecurrenceRule): string[] | undefined {
  switch (rule) {
    case 'daily':
      return ['RRULE:FREQ=DAILY'];
    case 'weekdays':
      return ['RRULE:FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR'];
    case 'weekly':
      return ['RRULE:FREQ=WEEKLY'];
    case 'monthly':
      return ['RRULE:FREQ=MONTHLY'];
    default:
      return undefined;
  }
}

function buildLocalDateTimeIso(dateStr: string, timeStr: string, addMinutes = 0): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const [hh, mm] = timeStr.split(':').map(Number);
  const dt = new Date(y, m - 1, d, hh, mm + addMinutes, 0, 0);
  const tzOffsetMin = -dt.getTimezoneOffset();
  const sign = tzOffsetMin >= 0 ? '+' : '-';
  const absOff = Math.abs(tzOffsetMin);
  const offH = String(Math.floor(absOff / 60)).padStart(2, '0');
  const offM = String(absOff % 60).padStart(2, '0');
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}T${pad(dt.getHours())}:${pad(dt.getMinutes())}:00${sign}${offH}:${offM}`;
}

export class GoogleSyncService {
  private db: TaskHubDB;
  private syncing = false;

  constructor(db: TaskHubDB) {
    this.db = db;
  }

  async connect(): Promise<{ ok: boolean; email?: string; error?: string }> {
    const settings = this.db.getSettings();
    const clientId = settings.googleClientId.trim();
    const clientSecret = this.db.getGoogleClientSecret().trim();

    if (!clientId || !clientSecret) {
      return {
        ok: false,
        error: 'Informe o Client ID e o Client Secret (Desktop App) nas configurações antes de conectar.',
      };
    }

    const codeVerifier = base64Url(crypto.randomBytes(32));
    const codeChallenge = base64Url(crypto.createHash('sha256').update(codeVerifier).digest());
    const state = base64Url(crypto.randomBytes(16));

    return new Promise((resolve) => {
      const server = http.createServer(async (req, res) => {
        try {
          const url = new URL(req.url || '/', 'http://127.0.0.1');
          if (url.pathname !== '/oauth/callback') {
            res.writeHead(404);
            res.end();
            return;
          }

          const returnedState = url.searchParams.get('state');
          const code = url.searchParams.get('code');
          const err = url.searchParams.get('error');

          if (err || !code || returnedState !== state) {
            res.writeHead(400, { 'Content-Type': 'text/html; charset=utf-8' });
            res.end(
              '<h2>Autorização não concluída</h2><p>Você pode fechar esta aba e tentar novamente no TaskHub.</p>'
            );
            cleanup();
            resolve({ ok: false, error: err || 'Autorização cancelada.' });
            return;
          }

          const addr = server.address();
          const port = typeof addr === 'object' && addr ? addr.port : 0;
          const redirectUri = `http://127.0.0.1:${port}/oauth/callback`;

          const tokenRes = await fetch(GOOGLE_TOKEN_URL, {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: new URLSearchParams({
              client_id: clientId,
              client_secret: clientSecret,
              code,
              code_verifier: codeVerifier,
              grant_type: 'authorization_code',
              redirect_uri: redirectUri,
            }),
          });

          const tokenJson = (await tokenRes.json()) as {
            access_token?: string;
            refresh_token?: string;
            expires_in?: number;
            scope?: string;
            token_type?: string;
            error_description?: string;
            error?: string;
          };

          if (!tokenRes.ok || !tokenJson.access_token) {
            res.writeHead(400, { 'Content-Type': 'text/html; charset=utf-8' });
            res.end('<h2>Falha ao trocar token</h2><p>Feche esta aba e verifique as credenciais.</p>');
            cleanup();
            resolve({
              ok: false,
              error: tokenJson.error_description || tokenJson.error || 'Erro ao obter token OAuth.',
            });
            return;
          }

          const tokens: GoogleTokens = {
            access_token: tokenJson.access_token,
            refresh_token: tokenJson.refresh_token,
            expiry_date: Date.now() + (tokenJson.expires_in ?? 3600) * 1000,
            scope: tokenJson.scope,
            token_type: tokenJson.token_type,
          };
          this.db.setGoogleTokens(tokens);

          let email = '';
          try {
            const infoRes = await fetch(USERINFO_API, {
              headers: { Authorization: `Bearer ${tokens.access_token}` },
            });
            if (infoRes.ok) {
              const info = (await infoRes.json()) as { email?: string };
              email = info.email ?? '';
              if (email) this.db.setKv('google_account_email', email);
            }
          } catch {
            // Email é informativo
          }

          this.db.deleteKv('last_sync_error');

          res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
          res.end(
            '<body style="font-family:Segoe UI,sans-serif;padding:40px;background:#f6f5f0;color:#1a1d1f"><h2>Conta Google conectada ao TaskHub</h2><p>Você já pode fechar esta aba e voltar ao aplicativo.</p></body>'
          );
          cleanup();
          resolve({ ok: true, email });
        } catch (e) {
          cleanup();
          resolve({ ok: false, error: e instanceof Error ? e.message : 'Erro inesperado no OAuth.' });
        }
      });

      const timeout = setTimeout(() => {
        cleanup();
        resolve({ ok: false, error: 'Tempo limite aguardando login no navegador (3 min).' });
      }, 180_000);

      const cleanup = () => {
        clearTimeout(timeout);
        server.close();
      };

      server.listen(0, '127.0.0.1', () => {
        const addr = server.address();
        const port = typeof addr === 'object' && addr ? addr.port : 0;
        const redirectUri = `http://127.0.0.1:${port}/oauth/callback`;
        const authUrl = new URL(GOOGLE_AUTH_URL);
        authUrl.searchParams.set('client_id', clientId);
        authUrl.searchParams.set('redirect_uri', redirectUri);
        authUrl.searchParams.set('response_type', 'code');
        authUrl.searchParams.set('scope', SCOPES);
        authUrl.searchParams.set('access_type', 'offline');
        authUrl.searchParams.set('prompt', 'consent');
        authUrl.searchParams.set('state', state);
        authUrl.searchParams.set('code_challenge', codeChallenge);
        authUrl.searchParams.set('code_challenge_method', 'S256');

        shell.openExternal(authUrl.toString());
      });
    });
  }

  disconnect(): void {
    this.db.setGoogleTokens(null);
    this.db.deleteKv('google_account_email');
    this.db.deleteKv('last_sync_error');
  }

  private async getAccessToken(): Promise<string> {
    const tokens = this.db.getGoogleTokens();
    if (!tokens?.access_token) {
      throw new Error('Conta Google não conectada.');
    }

    if (tokens.expiry_date > Date.now() + 120_000) {
      return tokens.access_token;
    }

    if (!tokens.refresh_token) {
      throw new Error('Sessão Google expirada. Reconecte nas configurações.');
    }

    const clientId = this.db.getSettings().googleClientId.trim();
    const clientSecret = this.db.getGoogleClientSecret().trim();
    const res = await fetch(GOOGLE_TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: clientId,
        client_secret: clientSecret,
        refresh_token: tokens.refresh_token,
        grant_type: 'refresh_token',
      }),
    });

    const json = (await res.json()) as {
      access_token?: string;
      expires_in?: number;
      error_description?: string;
    };

    if (!res.ok || !json.access_token) {
      throw new Error(json.error_description || 'Falha ao renovar token do Google.');
    }

    const updated: GoogleTokens = {
      ...tokens,
      access_token: json.access_token,
      expiry_date: Date.now() + (json.expires_in ?? 3600) * 1000,
    };
    this.db.setGoogleTokens(updated);
    return updated.access_token;
  }

  private async gFetch<T>(url: string, init: RequestInit = {}): Promise<T> {
    const token = await this.getAccessToken();
    const res = await fetch(url, {
      ...init,
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
        ...(init.headers || {}),
      },
    });
    if (!res.ok) {
      const text = await res.text();
      throw new Error(`Google API (${res.status}): ${text.slice(0, 180)}`);
    }
    if (res.status === 204) return undefined as T;
    return (await res.json()) as T;
  }

  async syncNow(): Promise<SyncResult> {
    if (this.syncing) {
      return {
        ok: false,
        message: 'Uma sincronização já está em andamento.',
        syncedAt: new Date().toISOString(),
        tasksPushed: 0,
        tasksPulled: 0,
        eventsSynced: 0,
      };
    }

    this.syncing = true;
    let tasksPushed = 0;
    let tasksPulled = 0;
    let eventsSynced = 0;

    try {
      // 1. Garante TaskLists no Google Tasks para cada projeto
      const listsRes = await this.gFetch<{ items?: Array<{ id: string; title: string }> }>(
        `${TASKS_API}/users/@me/lists?maxResults=100`
      );
      const remoteLists = listsRes.items ?? [];
      const defaultListId = remoteLists[0]?.id || '@default';

      const projects = this.db.listProjects();
      for (const project of projects) {
        let listId = project.googleTaskListId;
        if (!listId || !remoteLists.some((l) => l.id === listId)) {
          const match = remoteLists.find(
            (l) => l.title.trim().toLowerCase() === project.name.trim().toLowerCase()
          );
          if (match) {
            listId = match.id;
          } else {
            const created = await this.gFetch<{ id: string }>(`${TASKS_API}/users/@me/lists`, {
              method: 'POST',
              body: JSON.stringify({ title: project.name }),
            });
            listId = created.id;
            remoteLists.push({ id: created.id, title: project.name });
          }
          this.db.updateProject(project.id, { googleTaskListId: listId });
        }
      }

      const projectById = new Map(this.db.listProjects().map((p) => [p.id, p]));
      const projectByListId = new Map(
        this.db
          .listProjects()
          .filter((p) => p.googleTaskListId)
          .map((p) => [p.googleTaskListId!, p])
      );

      // 2. Empurra tarefas locais para o Google Tasks
      const localTasks = this.db.listTasks();
      for (const task of localTasks) {
        const listId =
          (task.projectId && projectById.get(task.projectId)?.googleTaskListId) || defaultListId;

        const payload: Record<string, unknown> = {
          title: task.title,
          notes: task.notes || undefined,
          status: task.completed ? 'completed' : 'needsAction',
          due: task.dueDate ? `${task.dueDate}T00:00:00.000Z` : undefined,
        };

        if (!task.googleTaskId) {
          const created = await this.gFetch<{ id: string }>(
            `${TASKS_API}/lists/${encodeURIComponent(listId)}/tasks`,
            { method: 'POST', body: JSON.stringify(payload) }
          );
          this.db.updateTask(task.id, {
            googleTaskId: created.id,
            googleTaskListId: listId,
          });
          tasksPushed++;

          // Empurra subtarefas vinculadas ao parent
          for (const sub of task.subtasks) {
            if (!sub.googleTaskId) {
              const createdSub = await this.gFetch<{ id: string }>(
                `${TASKS_API}/lists/${encodeURIComponent(listId)}/tasks?parent=${encodeURIComponent(created.id)}`,
                {
                  method: 'POST',
                  body: JSON.stringify({
                    title: sub.title,
                    status: sub.completed ? 'completed' : 'needsAction',
                  }),
                }
              );
              this.db.updateSubtaskSync(sub.id, { googleTaskId: createdSub.id });
            }
          }
        } else {
          const targetList = task.googleTaskListId || listId;
          await this.gFetch(
            `${TASKS_API}/lists/${encodeURIComponent(targetList)}/tasks/${encodeURIComponent(task.googleTaskId)}`,
            { method: 'PATCH', body: JSON.stringify(payload) }
          );
          tasksPushed++;

          // Empurra subtarefas adicionadas posteriormente
          for (const sub of task.subtasks) {
            if (!sub.googleTaskId) {
              const createdSub = await this.gFetch<{ id: string }>(
                `${TASKS_API}/lists/${encodeURIComponent(targetList)}/tasks?parent=${encodeURIComponent(task.googleTaskId)}`,
                {
                  method: 'POST',
                  body: JSON.stringify({
                    title: sub.title,
                    status: sub.completed ? 'completed' : 'needsAction',
                  }),
                }
              );
              this.db.updateSubtaskSync(sub.id, { googleTaskId: createdSub.id });
            }
          }
        }
      }

      // 3. Puxa tarefas do Google Tasks criadas/alteradas no celular
      const refreshedLocal = this.db.listTasks();
      const byGoogleTaskId = new Map(
        refreshedLocal.filter((t) => t.googleTaskId).map((t) => [t.googleTaskId!, t])
      );

      const listIdsToPull = new Set<string>([defaultListId]);
      for (const p of this.db.listProjects()) {
        if (p.googleTaskListId) listIdsToPull.add(p.googleTaskListId);
      }

      for (const listId of listIdsToPull) {
        const res = await this.gFetch<{
          items?: Array<{
            id: string;
            title?: string;
            notes?: string;
            status?: string;
            due?: string;
            parent?: string;
            updated?: string;
            deleted?: boolean;
          }>;
        }>(`${TASKS_API}/lists/${encodeURIComponent(listId)}/tasks?showCompleted=true&showHidden=true&maxResults=100`);

        const items = (res.items ?? []).filter((it) => !it.deleted && it.title?.trim());
        const parents = items.filter((it) => !it.parent);
        const children = items.filter((it) => Boolean(it.parent));

        for (const rt of parents) {
          const existing = byGoogleTaskId.get(rt.id);
          const remoteDue = rt.due ? rt.due.slice(0, 10) : null;
          const remoteCompleted = rt.status === 'completed';

          if (!existing) {
            const proj = projectByListId.get(listId);
            const created = this.db.createTask({
              projectId: proj?.id ?? null,
              title: rt.title!.trim(),
              notes: rt.notes ?? '',
              dueDate: remoteDue,
              completed: remoteCompleted,
              googleTaskId: rt.id,
              googleTaskListId: listId,
            });
            byGoogleTaskId.set(rt.id, created);
            tasksPulled++;
          } else if (rt.updated && Date.parse(rt.updated) > Date.parse(existing.updatedAt) + 2000) {
            this.db.updateTask(existing.id, {
              title: rt.title!.trim(),
              notes: rt.notes ?? existing.notes,
              dueDate: remoteDue,
              completed: remoteCompleted,
            });
            tasksPulled++;
          }
        }

        // Vincula subtarefas vindas do celular
        for (const child of children) {
          const parentTask = child.parent ? byGoogleTaskId.get(child.parent) : undefined;
          if (!parentTask) continue;
          const freshParent = this.db.getTask(parentTask.id);
          if (!freshParent) continue;
          const existingSub = freshParent.subtasks.find((s) => s.googleTaskId === child.id);
          if (!existingSub) {
            const createdSub = this.db.createSubtask(freshParent.id, child.title!.trim(), child.id);
            if (child.status === 'completed') {
              this.db.updateSubtaskSync(createdSub.id, { completed: true });
            }
          }
        }
      }

      // 4. Sincroniza tarefas com horário/recorrência para o Google Agenda
      const calendarId = encodeURIComponent(this.db.getSettings().googleCalendarId || 'primary');
      const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'America/Sao_Paulo';

      for (const task of this.db.listTasks()) {
        if (!task.dueDate || !task.dueTime || task.completed) continue;
        const startIso = buildLocalDateTimeIso(task.dueDate, task.dueTime, 0);
        const endIso = buildLocalDateTimeIso(task.dueDate, task.dueTime, 30);

        const eventBody: Record<string, unknown> = {
          summary: task.title,
          description: task.notes || 'Criado no TaskHub',
          start: { dateTime: startIso, timeZone },
          end: { dateTime: endIso, timeZone },
          recurrence: recurrenceToRRule(task.recurrence),
          reminders: {
            useDefault: false,
            overrides: [{ method: 'popup', minutes: Math.max(0, task.reminderMinutesBefore) }],
          },
          extendedProperties: {
            private: { taskHubId: task.id },
          },
        };

        if (!task.googleEventId) {
          const createdEv = await this.gFetch<{ id: string }>(
            `${CALENDAR_API}/calendars/${calendarId}/events`,
            { method: 'POST', body: JSON.stringify(eventBody) }
          );
          this.db.updateTask(task.id, { googleEventId: createdEv.id });
          eventsSynced++;
        } else {
          await this.gFetch(
            `${CALENDAR_API}/calendars/${calendarId}/events/${encodeURIComponent(task.googleEventId)}`,
            { method: 'PATCH', body: JSON.stringify(eventBody) }
          );
          eventsSynced++;
        }
      }

      // 5. Puxa eventos do Google Agenda (30 dias atrás até 90 dias à frente)
      const timeMin = new Date(Date.now() - 30 * 86_400_000).toISOString();
      const timeMax = new Date(Date.now() + 90 * 86_400_000).toISOString();
      const calRes = await this.gFetch<{
        items?: Array<{
          id: string;
          summary?: string;
          description?: string;
          start?: { dateTime?: string; date?: string };
          end?: { dateTime?: string; date?: string };
          htmlLink?: string;
          updated?: string;
          status?: string;
          extendedProperties?: { private?: { taskHubId?: string } };
        }>;
      }>(
        `${CALENDAR_API}/calendars/${calendarId}/events?singleEvents=true&orderBy=startTime&maxResults=250&timeMin=${encodeURIComponent(timeMin)}&timeMax=${encodeURIComponent(timeMax)}`
      );

      const importedEvents = (calRes.items ?? [])
        .filter(
          (ev) =>
            ev.status !== 'cancelled' &&
            !ev.extendedProperties?.private?.taskHubId &&
            (ev.start?.dateTime || ev.start?.date)
        )
        .map((ev) => ({
          googleEventId: ev.id,
          calendarId: this.db.getSettings().googleCalendarId || 'primary',
          title: ev.summary || '(Sem título)',
          description: ev.description || '',
          startIso: ev.start?.dateTime || `${ev.start?.date}T00:00:00`,
          endIso: ev.end?.dateTime || `${ev.end?.date}T23:59:59`,
          allDay: Boolean(ev.start?.date && !ev.start?.dateTime),
          htmlLink: ev.htmlLink || null,
          updatedAt: ev.updated || new Date().toISOString(),
        }));

      this.db.replaceCalendarEvents(importedEvents);
      eventsSynced += importedEvents.length;

      const syncedAt = new Date().toISOString();
      this.db.setKv('last_sync_at', syncedAt);
      this.db.deleteKv('last_sync_error');

      return {
        ok: true,
        message: `Sincronizado: ${tasksPushed} enviada(s), ${tasksPulled} recebida(s), ${eventsSynced} evento(s) na agenda.`,
        syncedAt,
        tasksPushed,
        tasksPulled,
        eventsSynced,
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erro desconhecido ao sincronizar.';
      this.db.setKv('last_sync_error', msg);
      return {
        ok: false,
        message: msg,
        syncedAt: new Date().toISOString(),
        tasksPushed,
        tasksPulled,
        eventsSynced,
      };
    } finally {
      this.syncing = false;
    }
  }
}
