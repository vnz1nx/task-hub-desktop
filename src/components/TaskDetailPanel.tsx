import { useCallback, useEffect, useRef, useState } from 'react';
import { Bell, Check, Plus, Trash2, X } from 'lucide-react';
import type { Priority, Project, RecurrenceRule, Task, TaskPatch } from '../types/models';

interface TaskDetailPanelProps {
  task: Task;
  projects: Project[];
  onClose: () => void;
  onUpdateTask: (id: string, patch: TaskPatch) => Promise<void>;
  onDeleteTask: (id: string) => Promise<void>;
  onSnoozeTask: (id: string, minutes: number) => Promise<void>;
  onCreateSubtask: (taskId: string, title: string) => Promise<void>;
  onToggleSubtask: (id: string) => Promise<void>;
  onDeleteSubtask: (id: string) => Promise<void>;
}

export function TaskDetailPanel({
  task,
  projects,
  onClose,
  onUpdateTask,
  onDeleteTask,
  onSnoozeTask,
  onCreateSubtask,
  onToggleSubtask,
  onDeleteSubtask,
}: TaskDetailPanelProps) {
  const [title, setTitle] = useState(task.title);
  const [notes, setNotes] = useState(task.notes);
  const [newSub, setNewSub] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);

  const draftRef = useRef({
    taskId: task.id,
    savedTitle: task.title,
    savedNotes: task.notes,
    title: task.title,
    notes: task.notes,
  });
  const onUpdateRef = useRef(onUpdateTask);
  onUpdateRef.current = onUpdateTask;

  const flushPending = useCallback(() => {
    const d = draftRef.current;
    const patch: TaskPatch = {};
    const trimmed = d.title.trim();
    if (trimmed && trimmed !== d.savedTitle) {
      patch.title = trimmed;
      d.savedTitle = trimmed;
    }
    if (d.notes !== d.savedNotes) {
      patch.notes = d.notes;
      d.savedNotes = d.notes;
    }
    if (Object.keys(patch).length > 0) {
      void onUpdateRef.current(d.taskId, patch);
    }
  }, []);

  // Salva rascunho pendente antes de trocar para outra tarefa
  useEffect(() => {
    if (draftRef.current.taskId !== task.id) {
      flushPending();
    }
    setTitle(task.title);
    setNotes(task.notes);
    setConfirmDelete(false);
    draftRef.current = {
      taskId: task.id,
      savedTitle: task.title,
      savedNotes: task.notes,
      title: task.title,
      notes: task.notes,
    };
  }, [task.id, task.title, task.notes, flushPending]);

  // Salva ao desmontar (ex.: troca de aba enquanto o painel está aberto)
  useEffect(() => {
    return () => {
      flushPending();
    };
  }, [flushPending]);

  const commitTitle = () => {
    const trimmed = title.trim();
    if (trimmed && trimmed !== draftRef.current.savedTitle) {
      draftRef.current.savedTitle = trimmed;
      void onUpdateTask(task.id, { title: trimmed });
    } else if (!trimmed) {
      setTitle(task.title);
      draftRef.current.title = task.title;
    }
  };

  const commitNotes = () => {
    if (notes !== draftRef.current.savedNotes) {
      draftRef.current.savedNotes = notes;
      void onUpdateTask(task.id, { notes });
    }
  };

  const handleClose = () => {
    flushPending();
    onClose();
  };

  const handleAddSub = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newSub.trim();
    if (!trimmed) return;
    await onCreateSubtask(task.id, trimmed);
    setNewSub('');
  };

  return (
    <aside
      aria-label="Detalhes da tarefa"
      className="scroller flex h-full w-[340px] shrink-0 flex-col overflow-y-auto"
      style={{
        backgroundColor: 'var(--surface)',
        borderLeft: '1px solid var(--border)',
      }}
    >
      <div
        className="flex items-center justify-between px-4 py-3"
        style={{ borderBottom: '1px solid var(--border)' }}
      >
        <span className="text-xs font-semibold" style={{ color: 'var(--ink-muted)' }}>
          Detalhes da tarefa
        </span>
        <button
          type="button"
          onClick={handleClose}
          aria-label="Fechar detalhes"
          className="inline-flex h-7 w-7 items-center justify-center rounded border-0 bg-transparent text-inherit cursor-pointer hover:bg-[var(--surface-hover)]"
        >
          <X size={15} />
        </button>
      </div>

      <div className="flex flex-1 flex-col gap-4 p-4">
        <div>
          <label htmlFor="detail-title" className="visually-hidden">
            Título da tarefa
          </label>
          <input
            id="detail-title"
            type="text"
            value={title}
            onChange={(e) => {
              setTitle(e.target.value);
              draftRef.current.title = e.target.value;
            }}
            onBlur={commitTitle}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.nativeEvent.isComposing && e.keyCode !== 229) {
                e.currentTarget.blur();
              }
            }}
            className="w-full px-3 py-2 text-[15px] font-semibold"
          />
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          <div className="min-w-0">
            <label htmlFor="detail-date" className="mb-1 block text-xs" style={{ color: 'var(--ink-muted)' }}>
              Data
            </label>
            <input
              id="detail-date"
              type="date"
              value={task.dueDate ?? ''}
              onChange={(e) => onUpdateTask(task.id, { dueDate: e.target.value || null })}
              className="w-full min-w-0 px-2.5 py-1.5 text-xs font-mono-num"
            />
          </div>
          <div className="min-w-0">
            <label htmlFor="detail-time" className="mb-1 block text-xs" style={{ color: 'var(--ink-muted)' }}>
              Horário (lembrete)
            </label>
            <input
              id="detail-time"
              type="time"
              value={task.dueTime ?? ''}
              onChange={(e) => onUpdateTask(task.id, { dueTime: e.target.value || null })}
              className="w-full min-w-0 px-2.5 py-1.5 text-xs font-mono-num"
            />
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          <div className="min-w-0">
            <label htmlFor="detail-recurrence" className="mb-1 block text-xs" style={{ color: 'var(--ink-muted)' }}>
              Repetição
            </label>
            <select
              id="detail-recurrence"
              value={task.recurrence}
              onChange={(e) =>
                onUpdateTask(task.id, { recurrence: e.target.value as RecurrenceRule })
              }
              className="w-full min-w-0 px-2.5 py-1.5 text-xs"
            >
              <option value="none">Não repetir</option>
              <option value="daily">Todo dia</option>
              <option value="weekdays">Dias úteis (Seg–Sex)</option>
              <option value="weekly">Toda semana</option>
              <option value="monthly">Todo mês</option>
            </select>
          </div>
          <div className="min-w-0">
            <label htmlFor="detail-reminder" className="mb-1 block text-xs" style={{ color: 'var(--ink-muted)' }}>
              Avisar antes
            </label>
            <select
              id="detail-reminder"
              value={task.reminderMinutesBefore}
              onChange={(e) =>
                onUpdateTask(task.id, { reminderMinutesBefore: Number(e.target.value) })
              }
              className="w-full min-w-0 px-2.5 py-1.5 text-xs"
            >
              <option value={0}>Na hora exata</option>
              <option value={5}>5 min antes</option>
              <option value={10}>10 min antes</option>
              <option value={15}>15 min antes</option>
              <option value={30}>30 min antes</option>
              <option value={60}>1 hora antes</option>
            </select>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          <div className="min-w-0">
            <label htmlFor="detail-project" className="mb-1 block text-xs" style={{ color: 'var(--ink-muted)' }}>
              Projeto
            </label>
            <select
              id="detail-project"
              value={task.projectId ?? ''}
              onChange={(e) =>
                onUpdateTask(task.id, { projectId: e.target.value || null })
              }
              className="w-full min-w-0 px-2.5 py-1.5 text-xs"
            >
              <option value="">Sem projeto</option>
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>
          <div className="min-w-0">
            <label htmlFor="detail-priority" className="mb-1 block text-xs" style={{ color: 'var(--ink-muted)' }}>
              Prioridade
            </label>
            <select
              id="detail-priority"
              value={task.priority}
              onChange={(e) =>
                onUpdateTask(task.id, { priority: e.target.value as Priority })
              }
              className="w-full min-w-0 px-2.5 py-1.5 text-xs"
            >
              <option value="low">Baixa</option>
              <option value="medium">Média</option>
              <option value="high">Alta</option>
            </select>
          </div>
        </div>

        {!task.completed && (
          <div
            className="rounded-lg p-3"
            style={{ backgroundColor: 'var(--surface-alt)', border: '1px solid var(--border)' }}
          >
            <div className="mb-2 flex items-center gap-1.5 text-xs font-medium">
              <Bell size={13} />
              Adiar lembrete rápido
            </div>
            <div className="flex flex-wrap gap-1.5">
              {[
                { label: '+10 min', mins: 10 },
                { label: '+30 min', mins: 30 },
                { label: '+1 hora', mins: 60 },
                { label: '+3 horas', mins: 180 },
              ].map((opt) => (
                <button
                  key={opt.mins}
                  type="button"
                  onClick={() => onSnoozeTask(task.id, opt.mins)}
                  className="rounded-md px-2 py-1 text-xs font-mono-num cursor-pointer hover:bg-[var(--surface-hover)]"
                  style={{
                    backgroundColor: 'var(--surface)',
                    border: '1px solid var(--border-strong)',
                    color: 'var(--ink)',
                  }}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        )}

        <div>
          <label htmlFor="detail-notes" className="mb-1 block text-xs" style={{ color: 'var(--ink-muted)' }}>
            Detalhes / Observações
          </label>
          <textarea
            id="detail-notes"
            rows={4}
            value={notes}
            onChange={(e) => {
              setNotes(e.target.value);
              draftRef.current.notes = e.target.value;
            }}
            onBlur={commitNotes}
            placeholder="Links, contexto ou checklist complementar..."
            className="w-full resize-y px-3 py-2 text-xs leading-relaxed"
          />
        </div>

        <div>
          <div className="mb-2 flex items-center justify-between">
            <span className="text-xs font-semibold" style={{ color: 'var(--ink-muted)' }}>
              Subtarefas ({task.subtasks.filter((s) => s.completed).length}/{task.subtasks.length})
            </span>
          </div>

          <div className="flex flex-col gap-1.5">
            {task.subtasks.map((sub) => (
              <div
                key={sub.id}
                className="group flex items-center gap-2 rounded-md px-2 py-1 hover:bg-[var(--surface-alt)]"
              >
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
                  className="flex-1 text-xs"
                  style={{
                    textDecoration: sub.completed ? 'line-through' : 'none',
                    color: sub.completed ? 'var(--ink-muted)' : 'var(--ink)',
                  }}
                >
                  {sub.title}
                </span>
                <button
                  type="button"
                  onClick={() => onDeleteSubtask(sub.id)}
                  aria-label={`Remover subtarefa ${sub.title}`}
                  className="inline-flex h-6 w-6 items-center justify-center rounded border-0 bg-transparent opacity-0 group-hover:opacity-100 focus-visible:opacity-100 cursor-pointer hover:text-[var(--danger)]"
                  style={{ color: 'var(--ink-muted)' }}
                >
                  <Trash2 size={12} />
                </button>
              </div>
            ))}
          </div>

          <form onSubmit={handleAddSub} className="mt-2 flex gap-1.5">
            <label htmlFor="detail-new-sub" className="visually-hidden">
              Adicionar subtarefa
            </label>
            <input
              id="detail-new-sub"
              type="text"
              value={newSub}
              onChange={(e) => setNewSub(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && (e.nativeEvent.isComposing || e.keyCode === 229)) {
                  e.preventDefault();
                }
              }}
              placeholder="Nova subtarefa..."
              className="flex-1 px-2.5 py-1.5 text-xs"
            />
            <button
              type="submit"
              aria-label="Adicionar subtarefa"
              className="inline-flex items-center justify-center rounded-md border-0 px-2.5 py-1.5 cursor-pointer"
              style={{ backgroundColor: 'var(--surface-alt)', color: 'var(--ink)' }}
            >
              <Plus size={14} />
            </button>
          </form>
        </div>

        <div className="mt-auto pt-3" style={{ borderTop: '1px solid var(--border)' }}>
          {!confirmDelete ? (
            <button
              type="button"
              onClick={() => setConfirmDelete(true)}
              className="inline-flex w-full items-center justify-center gap-2 rounded-lg border-0 px-3 py-2 text-xs font-medium cursor-pointer"
              style={{ backgroundColor: 'var(--danger-soft)', color: 'var(--danger)' }}
            >
              <Trash2 size={14} />
              Excluir tarefa
            </button>
          ) : (
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => onDeleteTask(task.id)}
                className="flex-1 rounded-lg border-0 px-3 py-2 text-xs font-semibold cursor-pointer"
                style={{ backgroundColor: 'var(--danger)', color: '#ffffff' }}
              >
                Confirmar exclusão
              </button>
              <button
                type="button"
                onClick={() => setConfirmDelete(false)}
                className="rounded-lg px-3 py-2 text-xs font-medium cursor-pointer"
                style={{
                  backgroundColor: 'var(--surface-alt)',
                  border: '1px solid var(--border-strong)',
                  color: 'var(--ink)',
                }}
              >
                Cancelar
              </button>
            </div>
          )}
        </div>
      </div>
    </aside>
  );
}
