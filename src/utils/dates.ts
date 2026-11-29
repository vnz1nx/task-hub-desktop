import type { RecurrenceRule } from '../types/models';

export function toDateKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function todayKey(): string {
  return toDateKey(new Date());
}

export function addDaysKey(baseKey: string, days: number): string {
  const [y, m, d] = baseKey.split('-').map(Number);
  const dt = new Date(y, m - 1, d + days);
  return toDateKey(dt);
}

export function parseDateKey(dateKey: string): Date {
  const [y, m, d] = dateKey.split('-').map(Number);
  return new Date(y, m - 1, d);
}

export function formatShortDate(dateKey: string | null): string {
  if (!dateKey) return '';
  const today = todayKey();
  const tomorrow = addDaysKey(today, 1);
  const yesterday = addDaysKey(today, -1);

  if (dateKey === today) return 'Hoje';
  if (dateKey === tomorrow) return 'Amanhã';
  if (dateKey === yesterday) return 'Ontem';

  const dt = parseDateKey(dateKey);
  return new Intl.DateTimeFormat('pt-BR', {
    day: '2-digit',
    month: 'short',
  })
    .format(dt)
    .replace('.', '');
}

export function formatLongDate(dateKey: string): string {
  const dt = parseDateKey(dateKey);
  return new Intl.DateTimeFormat('pt-BR', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  }).format(dt);
}

export function formatMonthYear(date: Date): string {
  return new Intl.DateTimeFormat('pt-BR', {
    month: 'long',
    year: 'numeric',
  }).format(date);
}

export function isOverdue(dueDate: string | null, dueTime: string | null, completed: boolean): boolean {
  if (completed || !dueDate) return false;
  const today = todayKey();
  if (dueDate < today) return true;
  if (dueDate > today) return false;
  if (!dueTime) return false;

  const now = new Date();
  const [hh, mm] = dueTime.split(':').map(Number);
  const target = new Date(now.getFullYear(), now.getMonth(), now.getDate(), hh, mm);
  return target.getTime() < now.getTime();
}

export function recurrenceLabel(rule: RecurrenceRule): string {
  switch (rule) {
    case 'daily':
      return 'Diária';
    case 'weekdays':
      return 'Dias úteis';
    case 'weekly':
      return 'Semanal';
    case 'monthly':
      return 'Mensal';
    default:
      return 'Sem repetição';
  }
}

export function getMonthGridDates(year: number, monthIndex: number): Date[] {
  const firstDay = new Date(year, monthIndex, 1);
  const startOffset = firstDay.getDay(); // 0 = Domingo
  const startDate = new Date(year, monthIndex, 1 - startOffset);
  const dates: Date[] = [];
  for (let i = 0; i < 42; i++) {
    dates.push(new Date(startDate.getFullYear(), startDate.getMonth(), startDate.getDate() + i));
  }
  return dates;
}

export function getWeekDates(anchor: Date): Date[] {
  const day = anchor.getDay();
  const start = new Date(anchor.getFullYear(), anchor.getMonth(), anchor.getDate() - day);
  return Array.from({ length: 7 }, (_, i) => new Date(start.getFullYear(), start.getMonth(), start.getDate() + i));
}

export function extractEventDateKey(iso: string): string {
  return iso.slice(0, 10);
}

export function extractEventTime(iso: string, allDay: boolean): string {
  if (allDay) return 'Dia todo';
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return iso.slice(11, 16);
  return new Intl.DateTimeFormat('pt-BR', { hour: '2-digit', minute: '2-digit' }).format(dt);
}
