import { DatabaseSync } from 'node:sqlite';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import type {
  AppSettings,
  AppSnapshot,
  ExternalCalendarEvent,
  NoteInput,
  NotePatch,
  Priority,
  Project,
  ProjectInput,
  ProjectNote,
  ProjectPatch,
  ProjectStatus,
  RecurrenceRule,
  SettingsPatch,
  Subtask,
  Task,
  TaskInput,
  TaskPatch,
  ThemePreference,
} from '../src/types/models';

export interface SecretCodec {
  encrypt: (plain: string) => string;
  decrypt: (cipher: string) => string;
}

export interface GoogleTokens {
  access_token: string;
  refresh_token?: string;
  expiry_date: number;
  scope?: string;
  token_type?: string;
}

export interface MobileSnapshotSubtask {
  id: string;
  taskId: string;
  title: string;
  completed: boolean;
  position: number;
  createdAt: string;
  updatedAt: string;
}

export interface MobileSnapshotTask {
  id: string;
  projectId: string | null;
  title: string;
  notes: string;
  completed: boolean;
  completedAt: string | null;
  starred: boolean;
  priority: Priority;
  dueDate: string | null;
  dueTime: string | null;
  recurrence: RecurrenceRule;
  reminderMinutesBefore: number;
  lastRemindedFor: string | null;
  snoozedUntil: string | null;
  position: number;
  createdAt: string;
  updatedAt: string;
  subtasks: MobileSnapshotSubtask[];
}

export interface MobileSnapshotProject {
  id: string;
  name: string;
  description: string;
  color: string;
  status: ProjectStatus;
  priority: Priority;
  deadline: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface MobileSnapshotNote {
  id: string;
  projectId: string;
  title: string;
  content: string;
  pinned: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface MobileSnapshot {
  exportedAt: string;
  projects: MobileSnapshotProject[];
  tasks: MobileSnapshotTask[];
  notes: MobileSnapshotNote[];
  settings?: {
    theme: ThemePreference;
    defaultReminderMinutes: number;
    notificationsEnabled: boolean;
  };
}

const DEFAULT_COLORS = ['#1D5B9B', '#1E7E54', '#B4690E', '#9A344B', '#5B4B8A', '#2E7D8A'];

function nowIso(): string {
  return new Date().toISOString();
}

export function computeNextDueDate(dateStr: string, rule: RecurrenceRule): string | null {
  if (rule === 'none') return null;
  const parts = dateStr.split('-').map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) return null;
  const d = new Date(parts[0], parts[1] - 1, parts[2]);

  if (rule === 'daily') {
    d.setDate(d.getDate() + 1);
  } else if (rule === 'weekdays') {
    do {
      d.setDate(d.getDate() + 1);
    } while (d.getDay() === 0 || d.getDay() === 6);
  } else if (rule === 'weekly') {
    d.setDate(d.getDate() + 7);
  } else if (rule === 'monthly') {
    const day = d.getDate();
    d.setMonth(d.getMonth() + 1, 1);
    const lastDayOfMonth = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
    d.setDate(Math.min(day, lastDayOfMonth));
  }

  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export class TaskHubDB {
  private db: DatabaseSync;
  private codec: SecretCodec;
  private userDataDir: string;

  constructor(userDataDir: string, codec: SecretCodec) {
    this.codec = codec;
    this.userDataDir = userDataDir;
    const dbPath = path.join(userDataDir, 'taskhub.db');
    this.db = new DatabaseSync(dbPath);
    this.db.exec('PRAGMA journal_mode = WAL;');
    this.db.exec('PRAGMA foreign_keys = ON;');
    this.migrate();
    this.seedIfEmpty();
  }

  getUserDataDir(): string {
    return this.userDataDir;
  }

  backupTo(destPath: string): void {
    const escaped = destPath.replace(/'/g, "''");
    this.db.exec(`VACUUM INTO '${escaped}';`);
  }

  private migrate(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS projects (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        color TEXT NOT NULL DEFAULT '#1D5B9B',
        status TEXT NOT NULL DEFAULT 'active',
        priority TEXT NOT NULL DEFAULT 'medium',
        deadline TEXT,
        google_task_list_id TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS tasks (
        id TEXT PRIMARY KEY,
        project_id TEXT REFERENCES projects(id) ON DELETE SET NULL,
        title TEXT NOT NULL,
        notes TEXT NOT NULL DEFAULT '',
        completed INTEGER NOT NULL DEFAULT 0,
        completed_at TEXT,
        starred INTEGER NOT NULL DEFAULT 0,
        priority TEXT NOT NULL DEFAULT 'medium',
        due_date TEXT,
        due_time TEXT,
        recurrence TEXT NOT NULL DEFAULT 'none',
        reminder_minutes_before INTEGER NOT NULL DEFAULT 10,
        last_reminded_for TEXT,
        snoozed_until TEXT,
        position INTEGER NOT NULL DEFAULT 0,
        google_task_id TEXT,
        google_task_list_id TEXT,
        google_event_id TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS subtasks (
        id TEXT PRIMARY KEY,
        task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
        title TEXT NOT NULL,
        completed INTEGER NOT NULL DEFAULT 0,
        position INTEGER NOT NULL DEFAULT 0,
        google_task_id TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS project_notes (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        title TEXT NOT NULL,
        content TEXT NOT NULL DEFAULT '',
        pinned INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS calendar_events (
        id TEXT PRIMARY KEY,
        google_event_id TEXT UNIQUE NOT NULL,
        calendar_id TEXT NOT NULL,
        title TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        start_iso TEXT NOT NULL,
        end_iso TEXT NOT NULL,
        all_day INTEGER NOT NULL DEFAULT 0,
        html_link TEXT,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS kv_settings (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );
    `);
  }

  private seedIfEmpty(): void {
    const seeded = this.getKv('initialized');
    if (seeded) return;

    const today = new Date();
    const yyyy = today.getFullYear();
    const mm = String(today.getMonth() + 1).padStart(2, '0');
    const dd = String(today.getDate()).padStart(2, '0');
    const todayStr = `${yyyy}-${mm}-${dd}`;

    const project = this.createProject({
      name: 'Organização Pessoal',
      description: 'Rotina do notebook, projetos e sincronização com Google Tarefas.',
      color: '#1D5B9B',
      status: 'active',
      priority: 'high',
      deadline: null,
    });

    const firstTask = this.createTask({
      projectId: project.id,
      title: 'Conectar conta Google (Tarefas e Agenda)',
      notes: 'Abra Configurações > Google Sync para vincular seu Google Tarefas e Google Agenda.',
      priority: 'high',
      starred: true,
      dueDate: todayStr,
      dueTime: null,
      recurrence: 'none',
    });
    this.createSubtask(firstTask.id, 'Criar credencial OAuth Desktop no Google Cloud Console');
    this.createSubtask(firstTask.id, 'Colar Client ID / Secret e clicar em Conectar');

    this.createTask({
      projectId: project.id,
      title: 'Revisão diária de tarefas',
      notes: 'Conferir o que vence hoje e ajustar prioridades da semana.',
      priority: 'medium',
      dueDate: todayStr,
      dueTime: '09:00',
      recurrence: 'weekdays',
      reminderMinutesBefore: 10,
    });

    this.createNote({
      projectId: project.id,
      title: 'Ideias e próximos projetos',
      content:
        '- Listar projetos em andamento e definir prazos\n- Organizar pastas do notebook por área\n- Testar lembrete nativo do Windows na aba Configurações',
      pinned: true,
    });

    this.setKv('initialized', '1');
  }

  getKv(key: string): string | null {
    const row = this.db.prepare('SELECT value FROM kv_settings WHERE key = ?').get(key) as
      | { value: string }
      | undefined;
    return row ? row.value : null;
  }

  setKv(key: string, value: string): void {
    this.db
      .prepare(
        'INSERT INTO kv_settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value'
      )
      .run(key, value);
  }

  deleteKv(key: string): void {
    this.db.prepare('DELETE FROM kv_settings WHERE key = ?').run(key);
  }

  getGoogleClientSecret(): string {
    const enc = this.getKv('google_client_secret_enc');
    if (!enc) return '';
    try {
      return this.codec.decrypt(enc);
    } catch {
      return '';
    }
  }

  setGoogleClientSecret(secret: string): void {
    if (!secret.trim()) {
      this.deleteKv('google_client_secret_enc');
      return;
    }
    this.setKv('google_client_secret_enc', this.codec.encrypt(secret.trim()));
  }

  getGoogleTokens(): GoogleTokens | null {
    const enc = this.getKv('google_tokens_enc');
    if (!enc) return null;
    try {
      return JSON.parse(this.codec.decrypt(enc)) as GoogleTokens;
    } catch {
      return null;
    }
  }

  setGoogleTokens(tokens: GoogleTokens | null): void {
    if (!tokens) {
      this.deleteKv('google_tokens_enc');
      return;
    }
    this.setKv('google_tokens_enc', this.codec.encrypt(JSON.stringify(tokens)));
  }

  getSettings(): AppSettings {
    const tokens = this.getGoogleTokens();
    return {
      launchAtLogin: this.getKv('launch_at_login') === '1',
      minimizeToTray: this.getKv('minimize_to_tray') !== '0',
      defaultReminderMinutes: Number(this.getKv('default_reminder_minutes') ?? '10'),
      theme: (this.getKv('theme') as ThemePreference) || 'system',
      googleClientId: this.getKv('google_client_id') ?? '',
      googleClientSecretConfigured: Boolean(this.getKv('google_client_secret_enc')),
      googleConnected: Boolean(tokens?.access_token),
      googleAccountEmail: this.getKv('google_account_email'),
      googleCalendarId: this.getKv('google_calendar_id') || 'primary',
      googleAutoSyncMinutes: Number(this.getKv('google_auto_sync_minutes') ?? '15'),
      lastSyncAt: this.getKv('last_sync_at'),
      lastSyncError: this.getKv('last_sync_error'),
    };
  }

  updateSettings(patch: SettingsPatch): AppSettings {
    if (patch.launchAtLogin !== undefined) {
      this.setKv('launch_at_login', patch.launchAtLogin ? '1' : '0');
    }
    if (patch.minimizeToTray !== undefined) {
      this.setKv('minimize_to_tray', patch.minimizeToTray ? '1' : '0');
    }
    if (patch.defaultReminderMinutes !== undefined) {
      this.setKv('default_reminder_minutes', String(Math.max(0, patch.defaultReminderMinutes)));
    }
    if (patch.theme !== undefined) {
      this.setKv('theme', patch.theme);
    }
    if (patch.googleClientId !== undefined) {
      this.setKv('google_client_id', patch.googleClientId.trim());
    }
    if (patch.googleClientSecret !== undefined) {
      this.setGoogleClientSecret(patch.googleClientSecret);
    }
    if (patch.googleCalendarId !== undefined) {
      this.setKv('google_calendar_id', patch.googleCalendarId.trim() || 'primary');
    }
    if (patch.googleAutoSyncMinutes !== undefined) {
      this.setKv('google_auto_sync_minutes', String(Math.max(0, patch.googleAutoSyncMinutes)));
    }
    return this.getSettings();
  }

  private mapProject(row: Record<string, unknown>): Project {
    return {
      id: String(row.id),
      name: String(row.name),
      description: String(row.description ?? ''),
      color: String(row.color ?? '#1D5B9B'),
      status: (row.status as ProjectStatus) || 'active',
      priority: (row.priority as Priority) || 'medium',
      deadline: row.deadline ? String(row.deadline) : null,
      googleTaskListId: row.google_task_list_id ? String(row.google_task_list_id) : null,
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
    };
  }

  private mapSubtask(row: Record<string, unknown>): Subtask {
    return {
      id: String(row.id),
      taskId: String(row.task_id),
      title: String(row.title),
      completed: Number(row.completed) === 1,
      position: Number(row.position ?? 0),
      googleTaskId: row.google_task_id ? String(row.google_task_id) : null,
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
    };
  }

  private mapTask(row: Record<string, unknown>, subtasks: Subtask[]): Task {
    return {
      id: String(row.id),
      projectId: row.project_id ? String(row.project_id) : null,
      title: String(row.title),
      notes: String(row.notes ?? ''),
      completed: Number(row.completed) === 1,
      completedAt: row.completed_at ? String(row.completed_at) : null,
      starred: Number(row.starred) === 1,
      priority: (row.priority as Priority) || 'medium',
      dueDate: row.due_date ? String(row.due_date) : null,
      dueTime: row.due_time ? String(row.due_time) : null,
      recurrence: (row.recurrence as RecurrenceRule) || 'none',
      reminderMinutesBefore: Number(row.reminder_minutes_before ?? 10),
      lastRemindedFor: row.last_reminded_for ? String(row.last_reminded_for) : null,
      snoozedUntil: row.snoozed_until ? String(row.snoozed_until) : null,
      position: Number(row.position ?? 0),
      googleTaskId: row.google_task_id ? String(row.google_task_id) : null,
      googleTaskListId: row.google_task_list_id ? String(row.google_task_list_id) : null,
      googleEventId: row.google_event_id ? String(row.google_event_id) : null,
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
      subtasks,
    };
  }

  private mapNote(row: Record<string, unknown>): ProjectNote {
    return {
      id: String(row.id),
      projectId: String(row.project_id),
      title: String(row.title),
      content: String(row.content ?? ''),
      pinned: Number(row.pinned) === 1,
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
    };
  }

  private mapCalendarEvent(row: Record<string, unknown>): ExternalCalendarEvent {
    return {
      id: String(row.id),
      googleEventId: String(row.google_event_id),
      calendarId: String(row.calendar_id),
      title: String(row.title),
      description: String(row.description ?? ''),
      startIso: String(row.start_iso),
      endIso: String(row.end_iso),
      allDay: Number(row.all_day) === 1,
      htmlLink: row.html_link ? String(row.html_link) : null,
      updatedAt: String(row.updated_at),
    };
  }

  listProjects(): Project[] {
    const rows = this.db
      .prepare('SELECT * FROM projects ORDER BY created_at ASC')
      .all() as Record<string, unknown>[];
    return rows.map((r) => this.mapProject(r));
  }

  createProject(input: ProjectInput): Project {
    const id = randomUUID();
    const now = nowIso();
    const countRow = this.db.prepare('SELECT COUNT(*) as c FROM projects').get() as { c: number };
    const color = input.color || DEFAULT_COLORS[countRow.c % DEFAULT_COLORS.length];

    this.db
      .prepare(
        `INSERT INTO projects (id, name, description, color, status, priority, deadline, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        id,
        input.name.trim(),
        (input.description ?? '').trim(),
        color,
        input.status ?? 'active',
        input.priority ?? 'medium',
        input.deadline ?? null,
        now,
        now
      );

    return this.getProject(id)!;
  }

  getProject(id: string): Project | null {
    const row = this.db.prepare('SELECT * FROM projects WHERE id = ?').get(id) as
      | Record<string, unknown>
      | undefined;
    return row ? this.mapProject(row) : null;
  }

  updateProject(id: string, patch: ProjectPatch & { googleTaskListId?: string | null }): Project {
    const existing = this.getProject(id);
    if (!existing) throw new Error('Projeto não encontrado.');
    const now = nowIso();

    this.db
      .prepare(
        `UPDATE projects
         SET name = ?, description = ?, color = ?, status = ?, priority = ?, deadline = ?, google_task_list_id = ?, updated_at = ?
         WHERE id = ?`
      )
      .run(
        patch.name !== undefined ? patch.name.trim() : existing.name,
        patch.description !== undefined ? patch.description.trim() : existing.description,
        patch.color ?? existing.color,
        patch.status ?? existing.status,
        patch.priority ?? existing.priority,
        patch.deadline !== undefined ? patch.deadline : existing.deadline,
        patch.googleTaskListId !== undefined ? patch.googleTaskListId : existing.googleTaskListId,
        now,
        id
      );

    return this.getProject(id)!;
  }

  deleteProject(id: string): void {
    this.db.prepare('DELETE FROM projects WHERE id = ?').run(id);
  }

  listTasks(): Task[] {
    const taskRows = this.db
      .prepare(
        `SELECT * FROM tasks
         ORDER BY completed ASC, starred DESC, COALESCE(due_date, '9999-12-31') ASC, COALESCE(due_time, '23:59') ASC, position ASC, created_at DESC`
      )
      .all() as Record<string, unknown>[];

    const subRows = this.db
      .prepare('SELECT * FROM subtasks ORDER BY position ASC, created_at ASC')
      .all() as Record<string, unknown>[];

    const subsByTask = new Map<string, Subtask[]>();
    for (const sr of subRows) {
      const sub = this.mapSubtask(sr);
      const list = subsByTask.get(sub.taskId) ?? [];
      list.push(sub);
      subsByTask.set(sub.taskId, list);
    }

    return taskRows.map((tr) => this.mapTask(tr, subsByTask.get(String(tr.id)) ?? []));
  }

  getTask(id: string): Task | null {
    const row = this.db.prepare('SELECT * FROM tasks WHERE id = ?').get(id) as
      | Record<string, unknown>
      | undefined;
    if (!row) return null;
    const subRows = this.db
      .prepare('SELECT * FROM subtasks WHERE task_id = ? ORDER BY position ASC, created_at ASC')
      .all(id) as Record<string, unknown>[];
    return this.mapTask(
      row,
      subRows.map((r) => this.mapSubtask(r))
    );
  }

  createTask(
    input: TaskInput & {
      googleTaskId?: string | null;
      googleTaskListId?: string | null;
      googleEventId?: string | null;
      completed?: boolean;
    }
  ): Task {
    const id = randomUUID();
    const now = nowIso();
    const defaultReminder = Number(this.getKv('default_reminder_minutes') ?? '10');
    const maxPos = this.db.prepare('SELECT COALESCE(MAX(position), -1) as m FROM tasks').get() as {
      m: number;
    };

    this.db
      .prepare(
        `INSERT INTO tasks (
          id, project_id, title, notes, completed, completed_at, starred, priority,
          due_date, due_time, recurrence, reminder_minutes_before, position,
          google_task_id, google_task_list_id, google_event_id, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        id,
        input.projectId ?? null,
        input.title.trim(),
        (input.notes ?? '').trim(),
        input.completed ? 1 : 0,
        input.completed ? now : null,
        input.starred ? 1 : 0,
        input.priority ?? 'medium',
        input.dueDate ?? null,
        input.dueTime ?? null,
        input.recurrence ?? 'none',
        input.reminderMinutesBefore ?? defaultReminder,
        maxPos.m + 1,
        input.googleTaskId ?? null,
        input.googleTaskListId ?? null,
        input.googleEventId ?? null,
        now,
        now
      );

    return this.getTask(id)!;
  }

  updateTask(
    id: string,
    patch: TaskPatch & {
      lastRemindedFor?: string | null;
      snoozedUntil?: string | null;
      googleTaskId?: string | null;
      googleTaskListId?: string | null;
      googleEventId?: string | null;
      completedAt?: string | null;
    }
  ): Task {
    const existing = this.getTask(id);
    if (!existing) throw new Error('Tarefa não encontrada.');
    const now = nowIso();

    const dueChanged =
      (patch.dueDate !== undefined && patch.dueDate !== existing.dueDate) ||
      (patch.dueTime !== undefined && patch.dueTime !== existing.dueTime);

    const nextCompleted = patch.completed !== undefined ? patch.completed : existing.completed;
    const nextCompletedAt =
      patch.completedAt !== undefined
        ? patch.completedAt
        : patch.completed !== undefined
          ? patch.completed
            ? now
            : null
          : existing.completedAt;

    this.db
      .prepare(
        `UPDATE tasks SET
          project_id = ?, title = ?, notes = ?, completed = ?, completed_at = ?,
          starred = ?, priority = ?, due_date = ?, due_time = ?, recurrence = ?,
          reminder_minutes_before = ?, last_reminded_for = ?, snoozed_until = ?,
          google_task_id = ?, google_task_list_id = ?, google_event_id = ?, updated_at = ?
         WHERE id = ?`
      )
      .run(
        patch.projectId !== undefined ? patch.projectId : existing.projectId,
        patch.title !== undefined && patch.title.trim() ? patch.title.trim() : existing.title,
        patch.notes !== undefined ? patch.notes : existing.notes,
        nextCompleted ? 1 : 0,
        nextCompletedAt,
        patch.starred !== undefined ? (patch.starred ? 1 : 0) : existing.starred ? 1 : 0,
        patch.priority ?? existing.priority,
        patch.dueDate !== undefined ? patch.dueDate : existing.dueDate,
        patch.dueTime !== undefined ? patch.dueTime : existing.dueTime,
        patch.recurrence ?? existing.recurrence,
        patch.reminderMinutesBefore ?? existing.reminderMinutesBefore,
        patch.lastRemindedFor !== undefined
          ? patch.lastRemindedFor
          : dueChanged
            ? null
            : existing.lastRemindedFor,
        patch.snoozedUntil !== undefined
          ? patch.snoozedUntil
          : dueChanged || nextCompleted
            ? null
            : existing.snoozedUntil,
        patch.googleTaskId !== undefined ? patch.googleTaskId : existing.googleTaskId,
        patch.googleTaskListId !== undefined ? patch.googleTaskListId : existing.googleTaskListId,
        patch.googleEventId !== undefined ? patch.googleEventId : existing.googleEventId,
        now,
        id
      );

    return this.getTask(id)!;
  }

  toggleTask(id: string): Task {
    const existing = this.getTask(id);
    if (!existing) throw new Error('Tarefa não encontrada.');

    const nextCompleted = !existing.completed;
    const updated = this.updateTask(id, { completed: nextCompleted, snoozedUntil: null });

    // Se concluiu uma tarefa recorrente com data definida, agenda a próxima ocorrência automaticamente sem duplicar
    if (nextCompleted && existing.recurrence !== 'none' && existing.dueDate) {
      const nextDueDate = computeNextDueDate(existing.dueDate, existing.recurrence);
      if (nextDueDate) {
        const duplicate = this.db
          .prepare(
            `SELECT id FROM tasks
             WHERE completed = 0
               AND COALESCE(project_id, '') = COALESCE(?, '')
               AND TRIM(title) = TRIM(?)
               AND due_date = ?
               AND COALESCE(due_time, '') = COALESCE(?, '')
               AND recurrence = ?
             LIMIT 1`
          )
          .get(
            existing.projectId,
            existing.title,
            nextDueDate,
            existing.dueTime,
            existing.recurrence
          );

        if (!duplicate) {
          const nextTask = this.createTask({
            projectId: existing.projectId,
            title: existing.title,
            notes: existing.notes,
            starred: existing.starred,
            priority: existing.priority,
            dueDate: nextDueDate,
            dueTime: existing.dueTime,
            recurrence: existing.recurrence,
            reminderMinutesBefore: existing.reminderMinutesBefore,
          });
          for (const sub of existing.subtasks) {
            this.createSubtask(nextTask.id, sub.title);
          }
        }
      }
    }

    return updated;
  }

  snoozeTask(id: string, minutes: number): Task {
    const target = new Date(Date.now() + minutes * 60_000).toISOString();
    return this.updateTask(id, { snoozedUntil: target });
  }

  deleteTask(id: string): void {
    this.db.prepare('DELETE FROM tasks WHERE id = ?').run(id);
  }

  createSubtask(taskId: string, title: string, googleTaskId: string | null = null): Subtask {
    const id = randomUUID();
    const now = nowIso();
    const maxPos = this.db
      .prepare('SELECT COALESCE(MAX(position), -1) as m FROM subtasks WHERE task_id = ?')
      .get(taskId) as { m: number };

    this.db
      .prepare(
        `INSERT INTO subtasks (id, task_id, title, completed, position, google_task_id, created_at, updated_at)
         VALUES (?, ?, ?, 0, ?, ?, ?, ?)`
      )
      .run(id, taskId, title.trim(), maxPos.m + 1, googleTaskId, now, now);

    const row = this.db.prepare('SELECT * FROM subtasks WHERE id = ?').get(id) as Record<
      string,
      unknown
    >;
    return this.mapSubtask(row);
  }

  toggleSubtask(id: string): Subtask {
    const row = this.db.prepare('SELECT * FROM subtasks WHERE id = ?').get(id) as
      | Record<string, unknown>
      | undefined;
    if (!row) throw new Error('Subtarefa não encontrada.');
    const next = Number(row.completed) === 1 ? 0 : 1;
    const now = nowIso();
    this.db
      .prepare('UPDATE subtasks SET completed = ?, updated_at = ? WHERE id = ?')
      .run(next, now, id);
    const updated = this.db.prepare('SELECT * FROM subtasks WHERE id = ?').get(id) as Record<
      string,
      unknown
    >;
    return this.mapSubtask(updated);
  }

  updateSubtaskSync(id: string, patch: { title?: string; completed?: boolean; googleTaskId?: string | null }): void {
    const row = this.db.prepare('SELECT * FROM subtasks WHERE id = ?').get(id) as
      | Record<string, unknown>
      | undefined;
    if (!row) return;
    const sub = this.mapSubtask(row);
    this.db
      .prepare('UPDATE subtasks SET title = ?, completed = ?, google_task_id = ?, updated_at = ? WHERE id = ?')
      .run(
        patch.title ?? sub.title,
        patch.completed !== undefined ? (patch.completed ? 1 : 0) : sub.completed ? 1 : 0,
        patch.googleTaskId !== undefined ? patch.googleTaskId : sub.googleTaskId,
        nowIso(),
        id
      );
  }

  deleteSubtask(id: string): void {
    this.db.prepare('DELETE FROM subtasks WHERE id = ?').run(id);
  }

  listNotes(): ProjectNote[] {
    const rows = this.db
      .prepare('SELECT * FROM project_notes ORDER BY pinned DESC, updated_at DESC')
      .all() as Record<string, unknown>[];
    return rows.map((r) => this.mapNote(r));
  }

  createNote(input: NoteInput): ProjectNote {
    const id = randomUUID();
    const now = nowIso();
    this.db
      .prepare(
        `INSERT INTO project_notes (id, project_id, title, content, pinned, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      )
      .run(id, input.projectId, input.title.trim(), input.content ?? '', input.pinned ? 1 : 0, now, now);
    const row = this.db.prepare('SELECT * FROM project_notes WHERE id = ?').get(id) as Record<
      string,
      unknown
    >;
    return this.mapNote(row);
  }

  updateNote(id: string, patch: NotePatch): ProjectNote {
    const row = this.db.prepare('SELECT * FROM project_notes WHERE id = ?').get(id) as
      | Record<string, unknown>
      | undefined;
    if (!row) throw new Error('Anotação não encontrada.');
    const existing = this.mapNote(row);
    const now = nowIso();

    this.db
      .prepare('UPDATE project_notes SET title = ?, content = ?, pinned = ?, updated_at = ? WHERE id = ?')
      .run(
        patch.title !== undefined ? patch.title.trim() : existing.title,
        patch.content !== undefined ? patch.content : existing.content,
        patch.pinned !== undefined ? (patch.pinned ? 1 : 0) : existing.pinned ? 1 : 0,
        now,
        id
      );

    const updated = this.db.prepare('SELECT * FROM project_notes WHERE id = ?').get(id) as Record<
      string,
      unknown
    >;
    return this.mapNote(updated);
  }

  deleteNote(id: string): void {
    this.db.prepare('DELETE FROM project_notes WHERE id = ?').run(id);
  }

  listCalendarEvents(): ExternalCalendarEvent[] {
    const rows = this.db
      .prepare('SELECT * FROM calendar_events ORDER BY start_iso ASC')
      .all() as Record<string, unknown>[];
    return rows.map((r) => this.mapCalendarEvent(r));
  }

  replaceCalendarEvents(events: Omit<ExternalCalendarEvent, 'id'>[]): void {
    this.db.exec('BEGIN IMMEDIATE;');
    try {
      this.db.exec('DELETE FROM calendar_events;');
      const stmt = this.db.prepare(
        `INSERT OR REPLACE INTO calendar_events (id, google_event_id, calendar_id, title, description, start_iso, end_iso, all_day, html_link, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );
      for (const ev of events) {
        stmt.run(
          randomUUID(),
          ev.googleEventId,
          ev.calendarId,
          ev.title,
          ev.description,
          ev.startIso,
          ev.endIso,
          ev.allDay ? 1 : 0,
          ev.htmlLink,
          ev.updatedAt
        );
      }
      this.db.exec('COMMIT;');
    } catch (err) {
      this.db.exec('ROLLBACK;');
      throw err;
    }
  }

  exportMobileSnapshot(preserveNotificationsEnabled = true): MobileSnapshot {
    const projects = this.listProjects().map((p) => ({
      id: p.id,
      name: p.name,
      description: p.description,
      color: p.color,
      status: p.status,
      priority: p.priority,
      deadline: p.deadline,
      createdAt: p.createdAt,
      updatedAt: p.updatedAt,
    }));

    const taskRows = this.db
      .prepare('SELECT * FROM tasks ORDER BY position ASC, created_at ASC')
      .all() as Record<string, unknown>[];
    const subRows = this.db
      .prepare('SELECT * FROM subtasks ORDER BY position ASC, created_at ASC')
      .all() as Record<string, unknown>[];

    const subsByTask = new Map<string, MobileSnapshotSubtask[]>();
    for (const sr of subRows) {
      const sub = this.mapSubtask(sr);
      const list = subsByTask.get(sub.taskId) ?? [];
      list.push({
        id: sub.id,
        taskId: sub.taskId,
        title: sub.title,
        completed: sub.completed,
        position: sub.position,
        createdAt: sub.createdAt,
        updatedAt: sub.updatedAt,
      });
      subsByTask.set(sub.taskId, list);
    }

    const tasks: MobileSnapshotTask[] = taskRows.map((tr) => {
      const t = this.mapTask(tr, []);
      return {
        id: t.id,
        projectId: t.projectId,
        title: t.title,
        notes: t.notes,
        completed: t.completed,
        completedAt: t.completedAt,
        starred: t.starred,
        priority: t.priority,
        dueDate: t.dueDate,
        dueTime: t.dueTime,
        recurrence: t.recurrence,
        reminderMinutesBefore: t.reminderMinutesBefore,
        lastRemindedFor: t.lastRemindedFor,
        snoozedUntil: t.snoozedUntil,
        position: t.position,
        createdAt: t.createdAt,
        updatedAt: t.updatedAt,
        subtasks: subsByTask.get(t.id) ?? [],
      };
    });

    const notes: MobileSnapshotNote[] = this.listNotes().map((n) => ({
      id: n.id,
      projectId: n.projectId,
      title: n.title,
      content: n.content,
      pinned: n.pinned,
      createdAt: n.createdAt,
      updatedAt: n.updatedAt,
    }));

    const settings = this.getSettings();
    return {
      exportedAt: nowIso(),
      projects,
      tasks,
      notes,
      settings: {
        theme: settings.theme,
        defaultReminderMinutes: settings.defaultReminderMinutes,
        notificationsEnabled: preserveNotificationsEnabled,
      },
    };
  }

  importMobileSnapshot(snapshot: MobileSnapshot): {
    projects: number;
    tasks: number;
    subtasks: number;
    notes: number;
  } {
    if (!snapshot || !Array.isArray(snapshot.projects) || !Array.isArray(snapshot.tasks)) {
      throw new Error('Snapshot do celular inválido: faltam projetos ou tarefas.');
    }

    const now = nowIso();
    const notesInput = Array.isArray(snapshot.notes) ? snapshot.notes : [];
    let subtaskCount = 0;
    let noteCount = 0;

    this.db.exec('BEGIN IMMEDIATE;');
    try {
      // 1. Projetos: upsert mantendo google_task_list_id
      const existingProjIds = new Set(
        (this.db.prepare('SELECT id FROM projects').all() as Array<{ id: string }>).map((r) => r.id)
      );
      const incomingProjIds = new Set<string>();
      const upsertProj = this.db.prepare(
        `INSERT INTO projects (id, name, description, color, status, priority, deadline, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           name = excluded.name,
           description = excluded.description,
           color = excluded.color,
           status = excluded.status,
           priority = excluded.priority,
           deadline = excluded.deadline,
           updated_at = excluded.updated_at`
      );
      for (const p of snapshot.projects) {
        if (!p?.id || !p.name) continue;
        incomingProjIds.add(p.id);
        upsertProj.run(
          p.id,
          String(p.name).trim(),
          String(p.description ?? ''),
          String(p.color || '#1D5B9B'),
          p.status || 'active',
          p.priority || 'medium',
          p.deadline ?? null,
          p.createdAt || now,
          p.updatedAt || now
        );
      }

      // 2. Tarefas: upsert mantendo colunas google_* do desktop
      const existingTaskIds = new Set(
        (this.db.prepare('SELECT id FROM tasks').all() as Array<{ id: string }>).map((r) => r.id)
      );
      const incomingTaskIds = new Set<string>();
      const upsertTask = this.db.prepare(
        `INSERT INTO tasks (
           id, project_id, title, notes, completed, completed_at, starred, priority,
           due_date, due_time, recurrence, reminder_minutes_before, last_reminded_for,
           snoozed_until, position, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           project_id = excluded.project_id,
           title = excluded.title,
           notes = excluded.notes,
           completed = excluded.completed,
           completed_at = excluded.completed_at,
           starred = excluded.starred,
           priority = excluded.priority,
           due_date = excluded.due_date,
           due_time = excluded.due_time,
           recurrence = excluded.recurrence,
           reminder_minutes_before = excluded.reminder_minutes_before,
           last_reminded_for = excluded.last_reminded_for,
           snoozed_until = excluded.snoozed_until,
           position = excluded.position,
           updated_at = excluded.updated_at`
      );
      for (const t of snapshot.tasks) {
        if (!t?.id || !t.title) continue;
        incomingTaskIds.add(t.id);
        const safeProjectId = t.projectId && incomingProjIds.has(t.projectId) ? t.projectId : null;
        upsertTask.run(
          t.id,
          safeProjectId,
          String(t.title).trim(),
          String(t.notes ?? ''),
          t.completed ? 1 : 0,
          t.completedAt ?? null,
          t.starred ? 1 : 0,
          t.priority || 'medium',
          t.dueDate ?? null,
          t.dueTime ?? null,
          t.recurrence || 'none',
          typeof t.reminderMinutesBefore === 'number' ? t.reminderMinutesBefore : 10,
          t.lastRemindedFor ?? null,
          t.snoozedUntil ?? null,
          typeof t.position === 'number' ? t.position : 0,
          t.createdAt || now,
          t.updatedAt || now
        );
      }

      // Remove tarefas que não existem no celular
      const delTask = this.db.prepare('DELETE FROM tasks WHERE id = ?');
      for (const oldTid of existingTaskIds) {
        if (!incomingTaskIds.has(oldTid)) {
          delTask.run(oldTid);
        }
      }

      // Remove projetos que não existem no celular (depois de atualizar/remover tarefas)
      const delProj = this.db.prepare('DELETE FROM projects WHERE id = ?');
      for (const oldPid of existingProjIds) {
        if (!incomingProjIds.has(oldPid)) {
          delProj.run(oldPid);
        }
      }

      // 3. Subtarefas: upsert mantendo google_task_id
      const existingSubIds = new Set(
        (this.db.prepare('SELECT id FROM subtasks').all() as Array<{ id: string }>).map((r) => r.id)
      );
      const incomingSubIds = new Set<string>();
      const upsertSub = this.db.prepare(
        `INSERT INTO subtasks (id, task_id, title, completed, position, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           task_id = excluded.task_id,
           title = excluded.title,
           completed = excluded.completed,
           position = excluded.position,
           updated_at = excluded.updated_at`
      );
      for (const t of snapshot.tasks) {
        if (!t?.id || !incomingTaskIds.has(t.id) || !Array.isArray(t.subtasks)) continue;
        for (const s of t.subtasks) {
          if (!s?.id || !s.title) continue;
          incomingSubIds.add(s.id);
          subtaskCount++;
          upsertSub.run(
            s.id,
            t.id,
            String(s.title).trim(),
            s.completed ? 1 : 0,
            typeof s.position === 'number' ? s.position : 0,
            s.createdAt || now,
            s.updatedAt || now
          );
        }
      }
      const delSub = this.db.prepare('DELETE FROM subtasks WHERE id = ?');
      for (const oldSid of existingSubIds) {
        if (!incomingSubIds.has(oldSid)) {
          delSub.run(oldSid);
        }
      }

      // 4. Notas de projeto
      const existingNoteIds = new Set(
        (this.db.prepare('SELECT id FROM project_notes').all() as Array<{ id: string }>).map((r) => r.id)
      );
      const incomingNoteIds = new Set<string>();
      const upsertNote = this.db.prepare(
        `INSERT INTO project_notes (id, project_id, title, content, pinned, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           project_id = excluded.project_id,
           title = excluded.title,
           content = excluded.content,
           pinned = excluded.pinned,
           updated_at = excluded.updated_at`
      );
      for (const n of notesInput) {
        if (!n?.id || !n.projectId || !incomingProjIds.has(n.projectId)) continue;
        incomingNoteIds.add(n.id);
        noteCount++;
        upsertNote.run(
          n.id,
          n.projectId,
          String(n.title || 'Sem título').trim(),
          String(n.content ?? ''),
          n.pinned ? 1 : 0,
          n.createdAt || now,
          n.updatedAt || now
        );
      }
      const delNote = this.db.prepare('DELETE FROM project_notes WHERE id = ?');
      for (const oldNid of existingNoteIds) {
        if (!incomingNoteIds.has(oldNid)) {
          delNote.run(oldNid);
        }
      }

      this.db.exec('COMMIT;');
      return {
        projects: incomingProjIds.size,
        tasks: incomingTaskIds.size,
        subtasks: subtaskCount,
        notes: noteCount,
      };
    } catch (err) {
      this.db.exec('ROLLBACK;');
      throw err;
    }
  }

  getSnapshot(): AppSnapshot {
    return {
      projects: this.listProjects(),
      tasks: this.listTasks(),
      notes: this.listNotes(),
      calendarEvents: this.listCalendarEvents(),
      settings: this.getSettings(),
    };
  }
}
