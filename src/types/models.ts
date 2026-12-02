export type Priority = 'low' | 'medium' | 'high';
export type ProjectStatus = 'active' | 'paused' | 'completed';
export type RecurrenceRule = 'none' | 'daily' | 'weekdays' | 'weekly' | 'monthly';
export type ThemePreference = 'system' | 'light' | 'dark';

export interface Project {
  id: string;
  name: string;
  description: string;
  color: string;
  status: ProjectStatus;
  priority: Priority;
  deadline: string | null; // YYYY-MM-DD
  googleTaskListId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface Subtask {
  id: string;
  taskId: string;
  title: string;
  completed: boolean;
  position: number;
  googleTaskId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface Task {
  id: string;
  projectId: string | null;
  title: string;
  notes: string;
  completed: boolean;
  completedAt: string | null;
  starred: boolean;
  priority: Priority;
  dueDate: string | null; // YYYY-MM-DD
  dueTime: string | null; // HH:mm
  recurrence: RecurrenceRule;
  reminderMinutesBefore: number;
  lastRemindedFor: string | null; // YYYY-MM-DDTHH:mm
  snoozedUntil: string | null; // ISO string
  position: number;
  googleTaskId: string | null;
  googleTaskListId: string | null;
  googleEventId: string | null;
  createdAt: string;
  updatedAt: string;
  subtasks: Subtask[];
}

export interface ProjectNote {
  id: string;
  projectId: string;
  title: string;
  content: string;
  pinned: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface ExternalCalendarEvent {
  id: string;
  googleEventId: string;
  calendarId: string;
  title: string;
  description: string;
  startIso: string;
  endIso: string;
  allDay: boolean;
  htmlLink: string | null;
  updatedAt: string;
}

export interface AppSettings {
  launchAtLogin: boolean;
  minimizeToTray: boolean;
  defaultReminderMinutes: number;
  theme: ThemePreference;
  googleClientId: string;
  googleClientSecretConfigured: boolean;
  googleConnected: boolean;
  googleAccountEmail: string | null;
  googleCalendarId: string;
  googleAutoSyncMinutes: number;
  lastSyncAt: string | null;
  lastSyncError: string | null;
}

export interface AppSnapshot {
  projects: Project[];
  tasks: Task[];
  notes: ProjectNote[];
  calendarEvents: ExternalCalendarEvent[];
  settings: AppSettings;
}

export interface TaskInput {
  projectId?: string | null;
  title: string;
  notes?: string;
  starred?: boolean;
  priority?: Priority;
  dueDate?: string | null;
  dueTime?: string | null;
  recurrence?: RecurrenceRule;
  reminderMinutesBefore?: number;
}

export interface TaskPatch {
  projectId?: string | null;
  title?: string;
  notes?: string;
  completed?: boolean;
  starred?: boolean;
  priority?: Priority;
  dueDate?: string | null;
  dueTime?: string | null;
  recurrence?: RecurrenceRule;
  reminderMinutesBefore?: number;
}

export interface ProjectInput {
  name: string;
  description?: string;
  color?: string;
  status?: ProjectStatus;
  priority?: Priority;
  deadline?: string | null;
}

export interface ProjectPatch extends Partial<ProjectInput> {}

export interface NoteInput {
  projectId: string;
  title: string;
  content?: string;
  pinned?: boolean;
}

export interface NotePatch {
  title?: string;
  content?: string;
  pinned?: boolean;
}

export interface SettingsPatch {
  launchAtLogin?: boolean;
  minimizeToTray?: boolean;
  defaultReminderMinutes?: number;
  theme?: ThemePreference;
  googleClientId?: string;
  googleClientSecret?: string;
  googleCalendarId?: string;
  googleAutoSyncMinutes?: number;
}

export interface SyncResult {
  ok: boolean;
  message: string;
  syncedAt: string;
  tasksPushed: number;
  tasksPulled: number;
  eventsSynced: number;
}

export type MobileSyncDirection = 'phone-to-pc' | 'pc-to-phone';

export interface MobileDeviceInfo {
  serial: string;
  model: string;
  status: string;
}

export interface MobileSyncCounts {
  projects: number;
  tasks: number;
  subtasks: number;
  notes: number;
}

export interface MobileSyncStatus {
  adbAvailable: boolean;
  devices: MobileDeviceInfo[];
  unauthorizedDevices: string[];
  error?: string;
  lastMobileSyncAt: string | null;
  lastMobileSyncDirection: MobileSyncDirection | null;
}

export interface MobileSyncResult {
  ok: boolean;
  direction: MobileSyncDirection;
  message: string;
  syncedAt: string;
  deviceLabel?: string;
  backupDir?: string;
  counts?: MobileSyncCounts;
}

export interface TaskHubApi {
  getSnapshot: () => Promise<AppSnapshot>;
  createProject: (input: ProjectInput) => Promise<Project>;
  updateProject: (id: string, patch: ProjectPatch) => Promise<Project>;
  deleteProject: (id: string) => Promise<void>;
  createTask: (input: TaskInput) => Promise<Task>;
  updateTask: (id: string, patch: TaskPatch) => Promise<Task>;
  toggleTask: (id: string) => Promise<Task>;
  deleteTask: (id: string) => Promise<void>;
  snoozeTask: (id: string, minutes: number) => Promise<Task>;
  createSubtask: (taskId: string, title: string) => Promise<Subtask>;
  toggleSubtask: (id: string) => Promise<Subtask>;
  deleteSubtask: (id: string) => Promise<void>;
  createNote: (input: NoteInput) => Promise<ProjectNote>;
  updateNote: (id: string, patch: NotePatch) => Promise<ProjectNote>;
  deleteNote: (id: string) => Promise<void>;
  updateSettings: (patch: SettingsPatch) => Promise<AppSettings>;
  testNotification: () => Promise<void>;
  connectGoogle: () => Promise<{ ok: boolean; email?: string; error?: string }>;
  disconnectGoogle: () => Promise<void>;
  syncGoogleNow: () => Promise<SyncResult>;
  getMobileSyncStatus: () => Promise<MobileSyncStatus>;
  syncWithMobile: (direction: MobileSyncDirection, serial?: string) => Promise<MobileSyncResult>;
  openExternal: (url: string) => Promise<void>;
  onDataChanged: (callback: () => void) => () => void;
  onFocusTask: (callback: (taskId: string) => void) => () => void;
  onOpenMobileSync: (callback: () => void) => () => void;
}

declare global {
  interface Window {
    taskHub: TaskHubApi;
  }
}
