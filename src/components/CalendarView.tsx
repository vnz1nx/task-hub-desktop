import { useMemo, useState } from 'react';
import { Calendar as CalIcon, Check, ChevronLeft, ChevronRight, ExternalLink, Plus } from 'lucide-react';
import type { ExternalCalendarEvent, Project, Task, TaskInput } from '../types/models';
import {
  extractEventDateKey,
  extractEventTime,
  formatLongDate,
  formatMonthYear,
  getMonthGridDates,
  getWeekDates,
  toDateKey,
  todayKey,
} from '../utils/dates';

const WEEKDAYS = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];

interface CalendarViewProps {
  tasks: Task[];
  projects: Project[];
  calendarEvents: ExternalCalendarEvent[];
  onSelectTask: (taskId: string) => void;
  onToggleTask: (taskId: string) => void;
  onCreateTask: (input: TaskInput) => Promise<void>;
  onOpenExternal: (url: string) => void;
}

export function CalendarView({
  tasks,
  projects,
  calendarEvents,
  onSelectTask,
  onToggleTask,
  onCreateTask,
  onOpenExternal,
}: CalendarViewProps) {
  const [mode, setMode] = useState<'month' | 'week'>('month');
  const [cursor, setCursor] = useState<Date>(() => new Date());
  const [selectedDate, setSelectedDate] = useState<string>(() => todayKey());
  const [quickTitle, setQuickTitle] = useState('');
  const [quickTime, setQuickTime] = useState('09:00');

  const today = todayKey();
  const projectMap = useMemo(() => new Map(projects.map((p) => [p.id, p])), [projects]);

  const tasksByDate = useMemo(() => {
    const map = new Map<string, Task[]>();
    for (const t of tasks) {
      if (!t.dueDate) continue;
      const list = map.get(t.dueDate) ?? [];
      list.push(t);
      map.set(t.dueDate, list);
    }
    return map;
  }, [tasks]);

  const eventsByDate = useMemo(() => {
    const map = new Map<string, ExternalCalendarEvent[]>();
    for (const ev of calendarEvents) {
      const key = extractEventDateKey(ev.startIso);
      const list = map.get(key) ?? [];
      list.push(ev);
      map.set(key, list);
    }
    return map;
  }, [calendarEvents]);

  const cells = useMemo(() => {
    return mode === 'month'
      ? getMonthGridDates(cursor.getFullYear(), cursor.getMonth())
      : getWeekDates(cursor);
  }, [cursor, mode]);

  const stepCalendar = (dir: -1 | 1) => {
    setCursor((prev) =>
      mode === 'month'
        ? new Date(prev.getFullYear(), prev.getMonth() + dir, 1)
        : new Date(prev.getFullYear(), prev.getMonth(), prev.getDate() + dir * 7)
    );
  };

  const dayTasks = tasksByDate.get(selectedDate) ?? [];
  const dayEvents = eventsByDate.get(selectedDate) ?? [];

  const handleQuickAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!quickTitle.trim()) return;
    await onCreateTask({
      title: quickTitle.trim(),
      dueDate: selectedDate,
      dueTime: quickTime || null,
    });
    setQuickTitle('');
  };

  return (
    <div className="flex min-h-0 flex-1">
      <div className="flex min-w-0 flex-1 flex-col">
        <div
          className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5"
          style={{ borderBottom: '1px solid var(--border)', backgroundColor: 'var(--surface)' }}
        >
          <div className="flex items-center gap-2">
            <h1 className="m-0 text-lg font-bold capitalize tracking-tight">
              {formatMonthYear(cursor)}
            </h1>
            <div className="ml-2 flex items-center gap-1">
              <button
                type="button"
                onClick={() => stepCalendar(-1)}
                aria-label="Período anterior"
                className="inline-flex h-8 w-8 items-center justify-center rounded-md border-0 bg-transparent text-inherit cursor-pointer hover:bg-[var(--surface-hover)]"
              >
                <ChevronLeft size={16} />
              </button>
              <button
                type="button"
                onClick={() => {
                  const now = new Date();
                  setCursor(now);
                  setSelectedDate(toDateKey(now));
                }}
                className="rounded-md px-2.5 py-1 text-xs font-medium cursor-pointer"
                style={{
                  backgroundColor: 'var(--surface-alt)',
                  border: '1px solid var(--border)',
                  color: 'var(--ink)',
                }}
              >
                Hoje
              </button>
              <button
                type="button"
                onClick={() => stepCalendar(1)}
                aria-label="Próximo período"
                className="inline-flex h-8 w-8 items-center justify-center rounded-md border-0 bg-transparent text-inherit cursor-pointer hover:bg-[var(--surface-hover)]"
              >
                <ChevronRight size={16} />
              </button>
            </div>
          </div>

          <div
            className="inline-flex rounded-lg p-0.5"
            style={{ backgroundColor: 'var(--surface-alt)', border: '1px solid var(--border)' }}
          >
            {(['month', 'week'] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setMode(m)}
                className="rounded-md border-0 px-3 py-1 text-xs font-medium cursor-pointer"
                style={{
                  backgroundColor: mode === m ? 'var(--surface)' : 'transparent',
                  color: mode === m ? 'var(--ink)' : 'var(--ink-muted)',
                }}
              >
                {m === 'month' ? 'Mês' : 'Semana'}
              </button>
            ))}
          </div>
        </div>

        <div
          className="grid grid-cols-7"
          style={{ borderBottom: '1px solid var(--border)', backgroundColor: 'var(--bg)' }}
        >
          {WEEKDAYS.map((w) => (
            <div
              key={w}
              className="px-2.5 py-2 text-[11px] font-semibold"
              style={{ color: 'var(--ink-muted)' }}
            >
              {w}
            </div>
          ))}
        </div>

        <div
          className="scroller grid flex-1 grid-cols-7 overflow-y-auto"
          style={{
            gridAutoRows: mode === 'month' ? 'minmax(96px, 1fr)' : '1fr',
            backgroundColor: 'var(--surface)',
          }}
        >
          {cells.map((dt) => {
            const key = toDateKey(dt);
            const inMonth = dt.getMonth() === cursor.getMonth();
            const isToday = key === today;
            const isSelected = key === selectedDate;
            const cellTasks = tasksByDate.get(key) ?? [];
            const cellEvents = eventsByDate.get(key) ?? [];

            return (
              <button
                key={key}
                type="button"
                onClick={() => setSelectedDate(key)}
                className="flex flex-col items-stretch gap-1 border-0 p-2 text-left cursor-pointer transition-colors"
                style={{
                  borderRight: '1px solid var(--border)',
                  borderBottom: '1px solid var(--border)',
                  backgroundColor: isSelected ? 'var(--accent-soft)' : 'transparent',
                  opacity: mode === 'month' && !inMonth ? 0.45 : 1,
                  color: 'var(--ink)',
                }}
              >
                <div className="flex items-center justify-between">
                  <span
                    className="inline-flex h-6 w-6 items-center justify-center rounded-full text-xs font-semibold font-mono-num"
                    style={{
                      backgroundColor: isToday ? 'var(--accent)' : 'transparent',
                      color: isToday ? 'var(--accent-ink)' : 'var(--ink)',
                    }}
                  >
                    {dt.getDate()}
                  </span>
                  {cellTasks.length + cellEvents.length > 0 && (
                    <span className="text-[10px] font-mono-num" style={{ color: 'var(--ink-muted)' }}>
                      {cellTasks.length + cellEvents.length}
                    </span>
                  )}
                </div>

                <div className="flex flex-col gap-1 overflow-hidden">
                  {cellEvents.slice(0, mode === 'week' ? 6 : 2).map((ev) => (
                    <div
                      key={ev.id}
                      className="truncate rounded px-1.5 py-0.5 text-[11px]"
                      style={{ backgroundColor: 'var(--ok-soft)', color: 'var(--ok)' }}
                    >
                      {!ev.allDay && (
                        <span className="mr-1 font-mono-num">
                          {extractEventTime(ev.startIso, ev.allDay)}
                        </span>
                      )}
                      {ev.title}
                    </div>
                  ))}
                  {cellTasks.slice(0, mode === 'week' ? 8 : 3).map((t) => {
                    const proj = t.projectId ? projectMap.get(t.projectId) : undefined;
                    return (
                      <div
                        key={t.id}
                        className="truncate rounded px-1.5 py-0.5 text-[11px]"
                        style={{
                          backgroundColor: 'var(--surface-alt)',
                          borderLeft: `2px solid ${proj?.color ?? 'var(--accent)'}`,
                          textDecoration: t.completed ? 'line-through' : 'none',
                          opacity: t.completed ? 0.55 : 1,
                        }}
                      >
                        {t.dueTime && <span className="mr-1 font-mono-num">{t.dueTime}</span>}
                        {t.title}
                      </div>
                    );
                  })}
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Painel do dia selecionado */}
      <aside
        className="scroller flex w-[320px] shrink-0 flex-col overflow-y-auto p-4"
        style={{
          backgroundColor: 'var(--bg)',
          borderLeft: '1px solid var(--border)',
        }}
      >
        <div className="mb-3">
          <div className="text-xs font-mono-num" style={{ color: 'var(--ink-muted)' }}>
            {selectedDate}
          </div>
          <h2 className="m-0 mt-0.5 text-base font-bold capitalize">
            {formatLongDate(selectedDate)}
          </h2>
        </div>

        <form onSubmit={handleQuickAdd} className="mb-4 flex flex-col gap-2">
          <label htmlFor="cal-quick-title" className="visually-hidden">
            Nova tarefa neste dia
          </label>
          <input
            id="cal-quick-title"
            type="text"
            value={quickTitle}
            onChange={(e) => setQuickTitle(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && (e.nativeEvent.isComposing || e.keyCode === 229)) {
                e.preventDefault();
              }
            }}
            placeholder="Agendar tarefa neste dia..."
            className="w-full px-3 py-2 text-xs"
          />
          <div className="flex items-center gap-2">
            <label htmlFor="cal-quick-time" className="visually-hidden">
              Horário
            </label>
            <input
              id="cal-quick-time"
              type="time"
              value={quickTime}
              onChange={(e) => setQuickTime(e.target.value)}
              className="w-28 px-2 py-1.5 text-xs font-mono-num"
            />
            <button
              type="submit"
              disabled={!quickTitle.trim()}
              className="inline-flex flex-1 items-center justify-center gap-1 rounded-lg border-0 px-3 py-1.5 text-xs font-semibold cursor-pointer disabled:opacity-45"
              style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
            >
              <Plus size={14} />
              Agendar
            </button>
          </div>
        </form>

        {dayEvents.length > 0 && (
          <div className="mb-4">
            <h3 className="mb-2 mt-0 text-xs font-semibold" style={{ color: 'var(--ink-muted)' }}>
              Google Agenda ({dayEvents.length})
            </h3>
            <div className="flex flex-col gap-1.5">
              {dayEvents.map((ev) => (
                <div
                  key={ev.id}
                  className="rounded-lg p-2.5 text-xs"
                  style={{
                    backgroundColor: 'var(--surface)',
                    border: '1px solid var(--border)',
                    borderLeft: '3px solid var(--ok)',
                  }}
                >
                  <div className="flex items-start justify-between gap-2">
                    <span className="font-semibold">{ev.title}</span>
                    {ev.htmlLink && (
                      <button
                        type="button"
                        onClick={() => onOpenExternal(ev.htmlLink!)}
                        aria-label="Abrir evento no Google Agenda"
                        className="border-0 bg-transparent p-0.5 cursor-pointer"
                        style={{ color: 'var(--ink-muted)' }}
                      >
                        <ExternalLink size={12} />
                      </button>
                    )}
                  </div>
                  <div className="mt-1 font-mono-num text-[11px]" style={{ color: 'var(--ok)' }}>
                    {extractEventTime(ev.startIso, ev.allDay)}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        <div>
          <h3 className="mb-2 mt-0 text-xs font-semibold" style={{ color: 'var(--ink-muted)' }}>
            Tarefas do dia ({dayTasks.length})
          </h3>
          {dayTasks.length === 0 ? (
            <div
              className="flex flex-col items-center gap-1.5 rounded-lg p-5 text-center text-xs"
              style={{ border: '1px dashed var(--border-strong)', color: 'var(--ink-muted)' }}
            >
              <CalIcon size={18} />
              <span>Nenhuma tarefa agendada para esta data.</span>
            </div>
          ) : (
            <div className="flex flex-col gap-1.5">
              {dayTasks.map((t) => (
                <div
                  key={t.id}
                  className="flex items-center gap-2 rounded-lg p-2.5"
                  style={{
                    backgroundColor: 'var(--surface)',
                    border: '1px solid var(--border)',
                  }}
                >
                  <button
                    type="button"
                    onClick={() => onToggleTask(t.id)}
                    aria-label={t.completed ? `Desmarcar ${t.title}` : `Concluir ${t.title}`}
                    className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full border cursor-pointer"
                    style={{
                      borderColor: t.completed ? 'var(--ok)' : 'var(--border-strong)',
                      backgroundColor: t.completed ? 'var(--ok)' : 'transparent',
                      color: t.completed ? '#ffffff' : 'transparent',
                    }}
                  >
                    <Check size={10} strokeWidth={3} />
                  </button>
                  <button
                    type="button"
                    onClick={() => onSelectTask(t.id)}
                    className="min-w-0 flex-1 border-0 bg-transparent p-0 text-left text-xs font-medium text-inherit cursor-pointer"
                    style={{
                      textDecoration: t.completed ? 'line-through' : 'none',
                      opacity: t.completed ? 0.55 : 1,
                    }}
                  >
                    <div className="truncate">{t.title}</div>
                    {t.dueTime && (
                      <div className="font-mono-num text-[11px]" style={{ color: 'var(--ink-muted)' }}>
                        {t.dueTime}
                      </div>
                    )}
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </aside>
    </div>
  );
}
