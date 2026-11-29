import { Notification, type NativeImage } from 'electron';
import type { ExternalCalendarEvent, Task } from '../src/types/models';
import type { TaskHubDB } from './db';

function parseLocalDateTime(dueDate: string, dueTime: string): Date | null {
  const [y, m, d] = dueDate.split('-').map(Number);
  const [hh, mm] = dueTime.split(':').map(Number);
  if ([y, m, d, hh, mm].some((n) => Number.isNaN(n))) return null;
  return new Date(y, m - 1, d, hh, mm, 0, 0);
}

function todayDateKey(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export class ReminderScheduler {
  private timer: NodeJS.Timeout | null = null;
  private db: TaskHubDB;
  private onFocusTask: (taskId?: string) => void;
  private onDataChanged: () => void;
  private icon?: NativeImage;
  private notifiedEvents = new Set<string>();

  constructor(
    db: TaskHubDB,
    onFocusTask: (taskId?: string) => void,
    onDataChanged: () => void,
    icon?: NativeImage
  ) {
    this.db = db;
    this.onFocusTask = onFocusTask;
    this.onDataChanged = onDataChanged;
    this.icon = icon;
  }

  start(): void {
    this.stop();
    // Verifica imediatamente e depois a cada 20 segundos
    this.tick();
    this.timer = setInterval(() => this.tick(), 20_000);
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  sendTestNotification(): void {
    if (!Notification.isSupported()) return;
    const n = new Notification({
      title: 'TaskHub — Lembrete ativo',
      body: 'As notificações nativas do sistema estão funcionando corretamente.',
      icon: this.icon,
      silent: false,
    });
    n.on('click', () => this.onFocusTask());
    n.show();
  }

  sendDailySummary(force = false): void {
    if (!Notification.isSupported()) return;
    const today = todayDateKey();
    if (!force && this.db.getKv('last_daily_summary_date') === today) {
      return;
    }

    const tasks = this.db
      .listTasks()
      .filter((t) => !t.completed && t.dueDate !== null && t.dueDate <= today);
    const events = this.db
      .listCalendarEvents()
      .filter((ev) => ev.startIso.slice(0, 10) === today);

    if (tasks.length === 0 && events.length === 0) {
      if (force) {
        const n = new Notification({
          title: 'TaskHub — Agenda de hoje livre',
          body: 'Você não tem tarefas pendentes nem compromissos marcados para hoje.',
          icon: this.icon,
          silent: false,
        });
        n.on('click', () => this.onFocusTask());
        n.show();
      }
      return;
    }

    const parts: string[] = [];
    if (tasks.length > 0) {
      parts.push(`${tasks.length} tarefa${tasks.length > 1 ? 's' : ''}`);
    }
    if (events.length > 0) {
      parts.push(`${events.length} compromisso${events.length > 1 ? 's' : ''} no calendário`);
    }

    const nextTimed = tasks
      .filter((t) => t.dueDate === today && t.dueTime)
      .sort((a, b) => (a.dueTime || '').localeCompare(b.dueTime || ''))[0];
    const hint = nextTimed ? ` Próximo: ${nextTimed.dueTime} — ${nextTimed.title}.` : '';

    const n = new Notification({
      title: `TaskHub — Hoje: ${parts.join(' e ')}`,
      body: `Clique para abrir sua agenda do dia.${hint}`,
      icon: this.icon,
      silent: false,
    });
    n.on('click', () => this.onFocusTask());
    n.show();

    this.db.setKv('last_daily_summary_date', today);
  }

  private tick(): void {
    if (!Notification.isSupported()) return;
    const now = Date.now();
    const tasks = this.db.listTasks().filter((t) => !t.completed);
    let mutated = false;

    for (const task of tasks) {
      // 1. Verifica adiamento (snooze)
      if (task.snoozedUntil) {
        const snoozeTs = Date.parse(task.snoozedUntil);
        if (!Number.isNaN(snoozeTs) && now >= snoozeTs) {
          this.fireTaskNotification(task, 'Lembrete adiado');
          this.db.updateTask(task.id, { snoozedUntil: null });
          mutated = true;
          continue;
        }
      }

      // 2. Verifica lembrete programado (data + hora)
      if (!task.dueDate || !task.dueTime) continue;
      const target = parseLocalDateTime(task.dueDate, task.dueTime);
      if (!target) continue;

      const stamp = `${task.dueDate}T${task.dueTime}`;
      if (task.lastRemindedFor === stamp) continue;

      const leadMs = Math.max(0, task.reminderMinutesBefore) * 60_000;
      const triggerAt = target.getTime() - leadMs;
      // Evita disparar tarefas muito antigas (> 6 horas atrasadas) de uma vez só ao abrir o PC
      const maxWindow = target.getTime() + 6 * 60 * 60_000;

      if (now >= triggerAt && now <= maxWindow) {
        const minutesLeft = Math.round((target.getTime() - now) / 60_000);
        const prefix =
          minutesLeft > 1
            ? `Em ${minutesLeft} min (${task.dueTime})`
            : minutesLeft >= -1
              ? `Agora (${task.dueTime})`
              : `Horário: ${task.dueTime}`;

        this.fireTaskNotification(task, prefix);
        this.db.updateTask(task.id, { lastRemindedFor: stamp });
        mutated = true;
      }
    }

    // 3. Verifica compromissos sincronizados do Google Agenda
    const settings = this.db.getSettings();
    const leadEventMs = Math.max(0, settings.defaultReminderMinutes) * 60_000;
    const calEvents = this.db.listCalendarEvents();
    for (const ev of calEvents) {
      if (ev.allDay) continue;
      const key = `${ev.googleEventId}:${ev.startIso}`;
      if (this.notifiedEvents.has(key)) continue;

      const startTs = Date.parse(ev.startIso);
      if (Number.isNaN(startTs)) continue;
      const triggerAt = startTs - leadEventMs;
      const maxWindow = startTs + 30 * 60_000;

      if (now >= triggerAt && now <= maxWindow) {
        const minutesLeft = Math.round((startTs - now) / 60_000);
        const timeStr = new Intl.DateTimeFormat('pt-BR', {
          hour: '2-digit',
          minute: '2-digit',
        }).format(new Date(startTs));
        const label =
          minutesLeft > 1
            ? `Compromisso em ${minutesLeft} min (${timeStr})`
            : `Compromisso agora (${timeStr})`;

        this.fireCalendarEventNotification(ev, label);
        this.notifiedEvents.add(key);
      }
    }

    if (mutated) {
      this.onDataChanged();
    }
  }

  private fireTaskNotification(task: Task, timingLabel: string): void {
    const bodyParts = [timingLabel];
    if (task.notes.trim()) {
      bodyParts.push(task.notes.trim().slice(0, 120));
    }

    const notification = new Notification({
      title: `TaskHub: ${task.title}`,
      body: bodyParts.join(' — '),
      icon: this.icon,
      silent: false,
      urgency: task.priority === 'high' ? 'critical' : 'normal',
    });

    notification.on('click', () => {
      this.onFocusTask(task.id);
    });

    notification.show();
  }

  private fireCalendarEventNotification(ev: ExternalCalendarEvent, timingLabel: string): void {
    const notification = new Notification({
      title: `Calendário: ${ev.title}`,
      body: ev.description.trim()
        ? `${timingLabel} — ${ev.description.trim().slice(0, 110)}`
        : timingLabel,
      icon: this.icon,
      silent: false,
    });

    notification.on('click', () => {
      this.onFocusTask();
    });

    notification.show();
  }
}
