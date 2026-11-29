import { useState } from 'react';
import {
  Bell,
  Calendar,
  Check,
  ChevronDown,
  ChevronRight,
  Clock,
  Plus,
  Repeat,
  Star,
} from 'lucide-react';
import type { Project, Task } from '../types/models';
import { formatShortDate, isOverdue, recurrenceLabel } from '../utils/dates';

interface TaskRowProps {
  task: Task;
  project?: Project;
  selected: boolean;
  onSelect: (taskId: string) => void;
  onToggleTask: (taskId: string) => void;
  onToggleStar: (task: Task) => void;
  onToggleSubtask: (subtaskId: string) => void;
  onAddSubtask: (taskId: string, title: string) => Promise<void>;
}

export function TaskRow({
  task,
  project,
  selected,
  onSelect,
  onToggleTask,
  onToggleStar,
  onToggleSubtask,
  onAddSubtask,
}: TaskRowProps) {
  const [expanded, setExpanded] = useState(false);
  const [addingSub, setAddingSub] = useState(false);
  const [subTitle, setSubTitle] = useState('');

  const overdue = isOverdue(task.dueDate, task.dueTime, task.completed);
  const completedSubs = task.subtasks.filter((s) => s.completed).length;

  const submitSubtask = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = subTitle.trim();
    if (!trimmed) return;
    await onAddSubtask(task.id, trimmed);
    setSubTitle('');
    setExpanded(true);
  };

  return (
    <div
      className="group transition-colors"
      style={{
        borderBottom: '1px solid var(--border)',
        backgroundColor: selected ? 'var(--accent-soft)' : 'transparent',
      }}
    >
      <div className="flex items-start gap-3 px-4 py-3 hover:bg-[var(--surface-hover)]/45">
        <button
          type="button"
          onClick={() => onToggleTask(task.id)}
          aria-label={task.completed ? `Desmarcar tarefa ${task.title}` : `Concluir tarefa ${task.title}`}
          className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border transition-colors cursor-pointer"
          style={{
            borderColor: task.completed
              ? 'var(--ok)'
              : task.priority === 'high'
                ? 'var(--danger)'
                : 'var(--border-strong)',
            backgroundColor: task.completed ? 'var(--ok)' : 'transparent',
            color: task.completed ? '#ffffff' : 'transparent',
          }}
        >
          <Check size={12} strokeWidth={2.8} />
        </button>

        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-2">
            <button
              type="button"
              onClick={() => onSelect(task.id)}
              className="min-w-0 flex-1 border-0 bg-transparent p-0 text-left text-[14px] font-medium text-inherit cursor-pointer"
              style={{
                textDecoration: task.completed ? 'line-through' : 'none',
                opacity: task.completed ? 0.56 : 1,
              }}
            >
              {task.title}
            </button>

            <div className="flex shrink-0 items-center gap-1">
              {task.subtasks.length > 0 && (
                <button
                  type="button"
                  onClick={() => setExpanded((v) => !v)}
                  aria-label={expanded ? 'Recolher subtarefas' : 'Expandir subtarefas'}
                  className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-xs border-0 bg-transparent cursor-pointer hover:bg-[var(--surface-hover)]"
                  style={{ color: 'var(--ink-muted)' }}
                >
                  {expanded ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
                  <span className="font-mono-num">
                    {completedSubs}/{task.subtasks.length}
                  </span>
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  setExpanded(true);
                  setAddingSub((v) => !v);
                }}
                aria-label="Adicionar subtarefa"
                title="Adicionar subtarefa"
                className="inline-flex h-7 w-7 items-center justify-center rounded border-0 bg-transparent opacity-0 transition-opacity group-hover:opacity-100 focus-visible:opacity-100 cursor-pointer hover:bg-[var(--surface-hover)]"
                style={{ color: 'var(--ink-muted)' }}
              >
                <Plus size={14} />
              </button>

              <button
                type="button"
                onClick={() => onToggleStar(task)}
                aria-label={task.starred ? 'Remover destaque' : 'Destacar tarefa'}
                className="inline-flex h-7 w-7 items-center justify-center rounded border-0 bg-transparent cursor-pointer hover:bg-[var(--surface-hover)]"
                style={{ color: task.starred ? 'var(--warn)' : 'var(--ink-muted)' }}
              >
                <Star size={14} fill={task.starred ? 'currentColor' : 'none'} />
              </button>
            </div>
          </div>

          {task.notes.trim() && (
            <p
              className="mt-0.5 mb-0 truncate text-xs"
              style={{ color: 'var(--ink-muted)', maxWidth: '64ch' }}
            >
              {task.notes}
            </p>
          )}

          <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs">
            {project && (
              <span
                className="inline-flex items-center gap-1.5 rounded px-1.5 py-0.5"
                style={{ backgroundColor: 'var(--surface-alt)', color: 'var(--ink-muted)' }}
              >
                <span
                  className="inline-block h-2 w-2 rounded-full"
                  style={{ backgroundColor: project.color }}
                />
                {project.name}
              </span>
            )}

            {task.dueDate && (
              <span
                className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 font-mono-num"
                style={{
                  backgroundColor: overdue ? 'var(--danger-soft)' : 'var(--surface-alt)',
                  color: overdue ? 'var(--danger)' : 'var(--ink-muted)',
                }}
              >
                <Calendar size={11} />
                {formatShortDate(task.dueDate)}
                {task.dueTime ? ` · ${task.dueTime}` : ''}
              </span>
            )}

            {task.recurrence !== 'none' && (
              <span
                className="inline-flex items-center gap-1 rounded px-1.5 py-0.5"
                style={{ backgroundColor: 'var(--surface-alt)', color: 'var(--ink-muted)' }}
              >
                <Repeat size={11} />
                {recurrenceLabel(task.recurrence)}
              </span>
            )}

            {task.snoozedUntil && !task.completed && (
              <span
                className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 font-mono-num"
                style={{ backgroundColor: 'var(--warn-soft)', color: 'var(--warn)' }}
              >
                <Bell size={11} />
                Adiada
              </span>
            )}

            {task.priority === 'high' && !task.completed && (
              <span
                className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 font-medium"
                style={{ backgroundColor: 'var(--danger-soft)', color: 'var(--danger)' }}
              >
                Alta
              </span>
            )}

            {task.googleEventId && (
              <span
                className="inline-flex items-center gap-1 text-[11px]"
                style={{ color: 'var(--ink-muted)' }}
                title="Sincronizada com Google Agenda"
              >
                <Clock size={11} />
                Agenda
              </span>
            )}
          </div>
        </div>
      </div>

      {(expanded || addingSub) && (
        <div className="pb-2.5 pl-12 pr-4">
          {task.subtasks.map((sub) => (
            <div key={sub.id} className="flex items-center gap-2.5 py-1">
              <button
                type="button"
                onClick={() => onToggleSubtask(sub.id)}
                aria-label={sub.completed ? `Desmarcar ${sub.title}` : `Concluir ${sub.title}`}
                className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full border cursor-pointer"
                style={{
                  borderColor: sub.completed ? 'var(--ok)' : 'var(--border-strong)',
                  backgroundColor: sub.completed ? 'var(--ok)' : 'transparent',
                  color: sub.completed ? '#ffffff' : 'transparent',
                }}
              >
                <Check size={10} strokeWidth={3} />
              </button>
              <span
                className="text-[13px]"
                style={{
                  textDecoration: sub.completed ? 'line-through' : 'none',
                  color: sub.completed ? 'var(--ink-muted)' : 'var(--ink)',
                }}
              >
                {sub.title}
              </span>
            </div>
          ))}

          {addingSub && (
            <form onSubmit={submitSubtask} className="mt-1.5 flex items-center gap-2">
              <label htmlFor={`sub-${task.id}`} className="visually-hidden">
                Nova subtarefa
              </label>
              <input
                id={`sub-${task.id}`}
                type="text"
                value={subTitle}
                onChange={(e) => setSubTitle(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    if (e.nativeEvent.isComposing || e.keyCode === 229) {
                      e.preventDefault();
                    }
                  } else if (e.key === 'Escape') {
                    setAddingSub(false);
                  }
                }}
                placeholder="Digite a subtarefa e pressione Enter..."
                autoFocus
                className="flex-1 px-2.5 py-1 text-xs"
              />
              <button
                type="submit"
                className="rounded-md border-0 px-2.5 py-1 text-xs font-medium cursor-pointer"
                style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
              >
                Adicionar
              </button>
            </form>
          )}
        </div>
      )}
    </div>
  );
}
