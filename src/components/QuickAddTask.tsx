import { useEffect, useState } from 'react';
import { Plus } from 'lucide-react';
import type { Priority, Project, RecurrenceRule, TaskInput } from '../types/models';
import { addDaysKey, todayKey } from '../utils/dates';

interface QuickAddTaskProps {
  projects: Project[];
  defaultProjectId?: string | null;
  defaultDate?: string | null;
  onCreate: (input: TaskInput) => Promise<void>;
}

export function QuickAddTask({
  projects,
  defaultProjectId = null,
  defaultDate = null,
  onCreate,
}: QuickAddTaskProps) {
  const [title, setTitle] = useState('');
  const [dueDate, setDueDate] = useState<string>(defaultDate ?? '');
  const [dueTime, setDueTime] = useState<string>('');
  const [projectId, setProjectId] = useState<string>(defaultProjectId ?? '');
  const [priority, setPriority] = useState<Priority>('medium');
  const [recurrence, setRecurrence] = useState<RecurrenceRule>('none');
  const [showOptions, setShowOptions] = useState(false);

  // Atualiza data e projeto padrão quando o usuário troca de aba/projeto
  useEffect(() => {
    setDueDate(defaultDate ?? '');
  }, [defaultDate]);

  useEffect(() => {
    setProjectId(defaultProjectId ?? '');
  }, [defaultProjectId]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = title.trim();
    if (!trimmed) return;

    await onCreate({
      title: trimmed,
      projectId: defaultProjectId !== undefined && defaultProjectId !== null ? defaultProjectId : projectId || null,
      dueDate: dueDate || null,
      dueTime: dueTime || null,
      priority,
      recurrence,
    });

    setTitle('');
    setDueTime('');
    setRecurrence('none');
    setPriority('medium');
    setDueDate(defaultDate ?? '');
  };

  const effectiveDate = dueDate;

  return (
    <form
      onSubmit={handleSubmit}
      className="px-4 py-3"
      style={{
        backgroundColor: 'var(--surface)',
        borderBottom: '1px solid var(--border)',
      }}
    >
      <div className="flex items-center gap-2">
        <label htmlFor="quick-add-input" className="visually-hidden">
          Adicionar nova tarefa
        </label>
        <input
          id="quick-add-input"
          type="text"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          onFocus={() => setShowOptions(true)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && (e.nativeEvent.isComposing || e.keyCode === 229)) {
              e.preventDefault();
            }
          }}
          placeholder="Adicionar tarefa... (pressione Enter)"
          className="flex-1 px-3 py-2 text-sm"
        />
        <button
          type="submit"
          disabled={!title.trim()}
          className="inline-flex items-center gap-1.5 rounded-lg border-0 px-3.5 py-2 text-xs font-semibold cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
          style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
        >
          <Plus size={15} />
          Adicionar
        </button>
      </div>

      {showOptions && (
        <div className="mt-2.5 flex flex-wrap items-center gap-2 text-xs">
          <button
            type="button"
            onClick={() => setDueDate(todayKey())}
            className="rounded-md px-2 py-1 text-xs cursor-pointer"
            style={{
              backgroundColor: effectiveDate === todayKey() ? 'var(--accent-soft)' : 'var(--surface-alt)',
              color: effectiveDate === todayKey() ? 'var(--accent)' : 'var(--ink-muted)',
              border: '1px solid var(--border)',
            }}
          >
            Hoje
          </button>
          <button
            type="button"
            onClick={() => setDueDate(addDaysKey(todayKey(), 1))}
            className="rounded-md px-2 py-1 text-xs cursor-pointer"
            style={{
              backgroundColor:
                effectiveDate === addDaysKey(todayKey(), 1) ? 'var(--accent-soft)' : 'var(--surface-alt)',
              color: effectiveDate === addDaysKey(todayKey(), 1) ? 'var(--accent)' : 'var(--ink-muted)',
              border: '1px solid var(--border)',
            }}
          >
            Amanhã
          </button>

          <label className="inline-flex items-center gap-1">
            <span className="visually-hidden">Data da tarefa</span>
            <input
              type="date"
              value={effectiveDate}
              onChange={(e) => setDueDate(e.target.value)}
              className="px-2 py-1 text-xs font-mono-num"
            />
          </label>

          <label className="inline-flex items-center gap-1">
            <span className="visually-hidden">Horário do lembrete</span>
            <input
              type="time"
              value={dueTime}
              onChange={(e) => setDueTime(e.target.value)}
              className="px-2 py-1 text-xs font-mono-num"
            />
          </label>

          <label className="inline-flex items-center">
            <span className="visually-hidden">Repetição</span>
            <select
              value={recurrence}
              onChange={(e) => setRecurrence(e.target.value as RecurrenceRule)}
              className="px-2 py-1 text-xs"
            >
              <option value="none">Sem repetição</option>
              <option value="daily">Diária</option>
              <option value="weekdays">Dias úteis</option>
              <option value="weekly">Semanal</option>
              <option value="monthly">Mensal</option>
            </select>
          </label>

          <label className="inline-flex items-center">
            <span className="visually-hidden">Prioridade</span>
            <select
              value={priority}
              onChange={(e) => setPriority(e.target.value as Priority)}
              className="px-2 py-1 text-xs"
            >
              <option value="low">Prioridade baixa</option>
              <option value="medium">Prioridade média</option>
              <option value="high">Prioridade alta</option>
            </select>
          </label>

          {!defaultProjectId && (
            <label className="inline-flex items-center">
              <span className="visually-hidden">Projeto</span>
              <select
                value={projectId}
                onChange={(e) => setProjectId(e.target.value)}
                className="px-2 py-1 text-xs"
              >
                <option value="">Sem projeto</option>
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>
      )}
    </form>
  );
}
