import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Calendar,
  CalendarClock,
  FileText,
  FolderKanban,
  Inbox,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Settings,
  Smartphone,
  Sun,
} from 'lucide-react';
import appIconUrl from '../assets/icon.png';
import type {
  AppSnapshot,
  NoteInput,
  NotePatch,
  Project,
  ProjectInput,
  SettingsPatch,
  Task,
  TaskInput,
  TaskPatch,
} from './types/models';
import { formatShortDate, todayKey } from './utils/dates';
import { QuickAddTask } from './components/QuickAddTask';
import { TaskRow } from './components/TaskRow';
import { TaskDetailPanel } from './components/TaskDetailPanel';
import { ProjectModal } from './components/ProjectModal';
import { MobileSyncModal } from './components/MobileSyncModal';
import { ProjectNotesView } from './components/ProjectNotesView';
import { CalendarView } from './components/CalendarView';
import { SettingsView } from './components/SettingsView';

type ActiveView =
  | { kind: 'today' }
  | { kind: 'upcoming' }
  | { kind: 'all' }
  | { kind: 'calendar' }
  | { kind: 'settings' }
  | { kind: 'project'; projectId: string };

export function App() {
  const [snapshot, setSnapshot] = useState<AppSnapshot | null>(null);
  const [view, setView] = useState<ActiveView>({ kind: 'today' });
  const [projectTab, setProjectTab] = useState<'tasks' | 'notes'>('tasks');
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [showCompleted, setShowCompleted] = useState(false);
  const [projectModalOpen, setProjectModalOpen] = useState(false);
  const [mobileSyncOpen, setMobileSyncOpen] = useState(false);
  const [editingProject, setEditingProject] = useState<Project | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [today, setToday] = useState(() => todayKey());
  const toastTimerRef = useRef<number | null>(null);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToast((curr) => (curr === msg ? null : curr));
      toastTimerRef.current = null;
    }, 3500);
  }, []);

  const reload = useCallback(async () => {
    const data = await window.taskHub.getSnapshot();
    setSnapshot(data);
  }, []);

  useEffect(() => {
    reload();
    const offChanged = window.taskHub.onDataChanged(() => {
      reload();
    });
    const offFocus = window.taskHub.onFocusTask((taskId) => {
      setSelectedTaskId(taskId);
      setView({ kind: 'all' });
    });
    const offMobileSync = window.taskHub.onOpenMobileSync(() => {
      setMobileSyncOpen(true);
    });
    const dayWatcher = window.setInterval(() => {
      const current = todayKey();
      setToday((prev) => (prev === current ? prev : current));
    }, 60_000);
    return () => {
      offChanged();
      offFocus();
      offMobileSync();
      window.clearInterval(dayWatcher);
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
    };
  }, [reload]);

  // Aplica tema salvo no banco quando o snapshot carrega
  useEffect(() => {
    if (!snapshot) return;
    const theme = snapshot.settings.theme;
    const meta = document.querySelector('meta[name="color-scheme"]');
    if (meta) {
      meta.setAttribute('content', theme === 'system' ? 'light dark' : theme);
    }
    try {
      if (theme === 'system') localStorage.removeItem('color-scheme');
      else localStorage.setItem('color-scheme', theme);
    } catch {
      // Ignora se localStorage não estiver disponível
    }
  }, [snapshot?.settings.theme]);

  const projectMap = useMemo(() => {
    return new Map((snapshot?.projects ?? []).map((p) => [p.id, p]));
  }, [snapshot?.projects]);

  const activeProject =
    view.kind === 'project' ? projectMap.get(view.projectId) ?? null : null;

  const counts = useMemo(() => {
    const tasks = snapshot?.tasks ?? [];
    const activeTasks = tasks.filter((t) => !t.completed);
    return {
      today: activeTasks.filter((t) => t.dueDate !== null && t.dueDate <= today).length,
      upcoming: activeTasks.filter((t) => t.dueDate !== null && t.dueDate > today).length,
      all: activeTasks.length,
    };
  }, [snapshot?.tasks, today]);

  const filteredTasks = useMemo(() => {
    if (!snapshot) return [];
    const q = searchQuery.trim().toLowerCase();
    return snapshot.tasks.filter((t) => {
      if (!showCompleted && t.completed) return false;
      if (q) {
        const matchTitle = t.title.toLowerCase().includes(q);
        const matchNotes = t.notes.toLowerCase().includes(q);
        if (!matchTitle && !matchNotes) return false;
      }

      if (view.kind === 'today') {
        return t.dueDate !== null && t.dueDate <= today;
      }
      if (view.kind === 'upcoming') {
        return t.dueDate !== null && t.dueDate > today;
      }
      if (view.kind === 'project') {
        return t.projectId === view.projectId;
      }
      return true;
    });
  }, [snapshot, view, searchQuery, showCompleted, today]);

  const selectedTask: Task | null = useMemo(() => {
    if (!snapshot || !selectedTaskId) return null;
    return snapshot.tasks.find((t) => t.id === selectedTaskId) ?? null;
  }, [snapshot, selectedTaskId]);

  const projectStats = useMemo(() => {
    if (!snapshot || !activeProject) return null;
    const all = snapshot.tasks.filter((t) => t.projectId === activeProject.id);
    const done = all.filter((t) => t.completed).length;
    const pct = all.length === 0 ? 0 : Math.round((done / all.length) * 100);
    return { total: all.length, done, pct };
  }, [snapshot, activeProject]);

  const projectNotes = useMemo(() => {
    if (!snapshot || !activeProject) return [];
    return snapshot.notes.filter((n) => n.projectId === activeProject.id);
  }, [snapshot, activeProject]);

  const handleCreateTask = async (input: TaskInput) => {
    await window.taskHub.createTask(input);
    await reload();
  };

  const handleUpdateTask = async (id: string, patch: TaskPatch) => {
    await window.taskHub.updateTask(id, patch);
    await reload();
  };

  const handleToggleTask = async (id: string) => {
    await window.taskHub.toggleTask(id);
    await reload();
  };

  const handleDeleteTask = async (id: string) => {
    await window.taskHub.deleteTask(id);
    if (selectedTaskId === id) setSelectedTaskId(null);
    await reload();
    showToast('Tarefa excluída.');
  };

  const handleSnoozeTask = async (id: string, minutes: number) => {
    await window.taskHub.snoozeTask(id, minutes);
    await reload();
    showToast(`Lembrete adiado em ${minutes} min.`);
  };

  const handleAddSubtask = async (taskId: string, title: string) => {
    await window.taskHub.createSubtask(taskId, title);
    await reload();
  };

  const handleToggleSubtask = async (id: string) => {
    await window.taskHub.toggleSubtask(id);
    await reload();
  };

  const handleDeleteSubtask = async (id: string) => {
    await window.taskHub.deleteSubtask(id);
    await reload();
  };

  const handleSaveProject = async (data: ProjectInput, editingId?: string) => {
    if (editingId) {
      await window.taskHub.updateProject(editingId, data);
      showToast('Projeto atualizado.');
    } else {
      const created = await window.taskHub.createProject(data);
      setView({ kind: 'project', projectId: created.id });
      setProjectTab('tasks');
      showToast('Projeto criado.');
    }
    await reload();
  };

  const handleDeleteProject = async (id: string) => {
    await window.taskHub.deleteProject(id);
    if (view.kind === 'project' && view.projectId === id) {
      setView({ kind: 'today' });
    }
    await reload();
    showToast('Projeto excluído.');
  };

  const handleCreateNote = async (input: NoteInput) => {
    const created = await window.taskHub.createNote(input);
    await reload();
    return created;
  };

  const handleUpdateNote = async (id: string, patch: NotePatch) => {
    await window.taskHub.updateNote(id, patch);
    await reload();
  };

  const handleDeleteNote = async (id: string) => {
    await window.taskHub.deleteNote(id);
    await reload();
    showToast('Anotação excluída.');
  };

  const handleUpdateSettings = async (patch: SettingsPatch) => {
    await window.taskHub.updateSettings(patch);
    await reload();
  };

  const handleQuickSync = async () => {
    if (!snapshot?.settings.googleConnected) {
      setView({ kind: 'settings' });
      return;
    }
    setSyncing(true);
    try {
      const res = await window.taskHub.syncGoogleNow();
      showToast(res.message);
      await reload();
    } finally {
      setSyncing(false);
    }
  };

  if (!snapshot) {
    return (
      <div className="flex h-full items-center justify-center text-sm" style={{ color: 'var(--ink-muted)' }}>
        Carregando TaskHub...
      </div>
    );
  }

  const isTaskListView =
    view.kind === 'today' || view.kind === 'upcoming' || view.kind === 'all' || view.kind === 'project';

  const headerTitle =
    view.kind === 'today'
      ? 'Hoje'
      : view.kind === 'upcoming'
        ? 'Em breve'
        : view.kind === 'all'
          ? 'Todas as tarefas'
          : activeProject?.name ?? 'Projeto';

  return (
    <div className="flex h-full w-full overflow-hidden">
      {/* Sidebar */}
      <nav
        aria-label="Navegação principal"
        className="flex w-[248px] shrink-0 flex-col"
        style={{
          backgroundColor: 'var(--surface-alt)',
          borderRight: '1px solid var(--border)',
        }}
      >
        <div
          className="flex items-center justify-between px-4 py-3.5"
          style={{ borderBottom: '1px solid var(--border)' }}
        >
          <div className="flex items-center gap-2.5">
            <img
              src={appIconUrl}
              alt="TaskHub"
              width={28}
              height={28}
              className="h-7 w-7 rounded-lg"
            />
            <span className="text-[15px] font-bold tracking-tight">TaskHub</span>
          </div>

          <button
            type="button"
            onClick={handleQuickSync}
            disabled={syncing}
            title={
              snapshot.settings.googleConnected
                ? 'Sincronizar com Google agora'
                : 'Configurar sincronização Google'
            }
            aria-label="Sincronizar com Google"
            className="inline-flex h-8 w-8 items-center justify-center rounded-md border-0 bg-transparent text-inherit cursor-pointer hover:bg-[var(--surface-hover)]"
          >
            <RefreshCw size={15} className={syncing ? 'animate-spin' : ''} />
          </button>
        </div>

        <div className="scroller flex-1 overflow-y-auto px-2.5 py-3">
          <div className="flex flex-col gap-0.5">
            {(
              [
                { id: 'today', label: 'Hoje', icon: Sun, count: counts.today },
                { id: 'upcoming', label: 'Em breve', icon: CalendarClock, count: counts.upcoming },
                { id: 'all', label: 'Todas as tarefas', icon: Inbox, count: counts.all },
                { id: 'calendar', label: 'Calendário', icon: Calendar, count: null },
              ] as const
            ).map((item) => {
              const Icon = item.icon;
              const active = view.kind === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setView({ kind: item.id })}
                  className="flex items-center justify-between rounded-lg border-0 px-3 py-2 text-left text-[13.5px] font-medium cursor-pointer transition-colors"
                  style={{
                    backgroundColor: active ? 'var(--accent-soft)' : 'transparent',
                    color: active ? 'var(--accent)' : 'var(--ink)',
                  }}
                >
                  <span className="flex items-center gap-2.5">
                    <Icon size={16} />
                    {item.label}
                  </span>
                  {item.count !== null && item.count > 0 && (
                    <span className="font-mono-num text-xs" style={{ color: 'var(--ink-muted)' }}>
                      {item.count}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          <div className="mt-6">
            <div className="mb-1.5 flex items-center justify-between px-3">
              <span className="text-xs font-semibold" style={{ color: 'var(--ink-muted)' }}>
                Projetos
              </span>
              <button
                type="button"
                onClick={() => {
                  setEditingProject(null);
                  setProjectModalOpen(true);
                }}
                aria-label="Criar novo projeto"
                title="Novo projeto"
                className="inline-flex h-6 w-6 items-center justify-center rounded border-0 bg-transparent text-inherit cursor-pointer hover:bg-[var(--surface-hover)]"
              >
                <Plus size={14} />
              </button>
            </div>

            <div className="flex flex-col gap-0.5">
              {snapshot.projects.map((project) => {
                const active = view.kind === 'project' && view.projectId === project.id;
                const openCount = snapshot.tasks.filter(
                  (t) => t.projectId === project.id && !t.completed
                ).length;

                return (
                  <button
                    key={project.id}
                    type="button"
                    onClick={() => {
                      setView({ kind: 'project', projectId: project.id });
                      setProjectTab('tasks');
                    }}
                    className="flex items-center justify-between rounded-lg border-0 px-3 py-2 text-left text-[13px] font-medium cursor-pointer"
                    style={{
                      backgroundColor: active ? 'var(--accent-soft)' : 'transparent',
                      color: active ? 'var(--accent)' : 'var(--ink)',
                    }}
                  >
                    <span className="flex min-w-0 items-center gap-2.5">
                      <span
                        className="h-3 w-1 shrink-0 rounded-full"
                        style={{ backgroundColor: project.color }}
                      />
                      <span className="truncate">{project.name}</span>
                    </span>
                    {openCount > 0 && (
                      <span className="font-mono-num text-xs" style={{ color: 'var(--ink-muted)' }}>
                        {openCount}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        <div className="flex flex-col gap-1 p-2.5" style={{ borderTop: '1px solid var(--border)' }}>
          <button
            type="button"
            onClick={() => setMobileSyncOpen(true)}
            className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-[13px] font-medium cursor-pointer transition-colors hover:bg-[var(--surface-hover)]"
            style={{
              backgroundColor: mobileSyncOpen ? 'var(--accent-soft)' : 'var(--surface)',
              color: mobileSyncOpen ? 'var(--accent)' : 'var(--ink)',
              border: '1px solid var(--border)',
            }}
          >
            <Smartphone size={16} style={{ color: 'var(--accent)' }} />
            Sincronizar celular
          </button>

          <button
            type="button"
            onClick={() => setView({ kind: 'settings' })}
            className="flex w-full items-center gap-2.5 rounded-lg border-0 px-3 py-2 text-left text-[13px] font-medium cursor-pointer"
            style={{
              backgroundColor: view.kind === 'settings' ? 'var(--accent-soft)' : 'transparent',
              color: view.kind === 'settings' ? 'var(--accent)' : 'var(--ink)',
            }}
          >
            <Settings size={16} />
            Configurações
          </button>
        </div>
      </nav>

      {/* Área principal */}
      <main className="flex min-w-0 flex-1 flex-col">
        {view.kind === 'calendar' && (
          <div className="flex min-h-0 flex-1">
            <CalendarView
              tasks={snapshot.tasks}
              projects={snapshot.projects}
              calendarEvents={snapshot.calendarEvents}
              onSelectTask={(id) => setSelectedTaskId(id)}
              onToggleTask={handleToggleTask}
              onCreateTask={handleCreateTask}
              onOpenExternal={(url) => window.taskHub.openExternal(url)}
            />
            {selectedTask && (
              <TaskDetailPanel
                task={selectedTask}
                projects={snapshot.projects}
                onClose={() => setSelectedTaskId(null)}
                onUpdateTask={handleUpdateTask}
                onDeleteTask={handleDeleteTask}
                onSnoozeTask={handleSnoozeTask}
                onCreateSubtask={handleAddSubtask}
                onToggleSubtask={handleToggleSubtask}
                onDeleteSubtask={handleDeleteSubtask}
              />
            )}
          </div>
        )}

        {view.kind === 'settings' && (
          <SettingsView
            settings={snapshot.settings}
            onUpdateSettings={handleUpdateSettings}
            onTestNotification={() => window.taskHub.testNotification()}
            onConnectGoogle={async () => {
              const res = await window.taskHub.connectGoogle();
              await reload();
              return res;
            }}
            onDisconnectGoogle={async () => {
              await window.taskHub.disconnectGoogle();
              await reload();
              showToast('Conta Google desconectada.');
            }}
            onSyncGoogle={async () => {
              const res = await window.taskHub.syncGoogleNow();
              await reload();
              return res;
            }}
            onOpenMobileSync={() => setMobileSyncOpen(true)}
            onOpenExternal={(url) => window.taskHub.openExternal(url)}
          />
        )}

        {isTaskListView && (
          <div className="flex min-h-0 flex-1">
            <div className="flex min-w-0 flex-1 flex-col">
              {/* Header */}
              <header
                className="flex flex-col gap-3 px-5 py-4"
                style={{
                  backgroundColor: 'var(--surface)',
                  borderBottom: '1px solid var(--border)',
                  borderLeft: activeProject ? `4px solid ${activeProject.color}` : undefined,
                }}
              >
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <h1 className="m-0 truncate text-xl font-bold tracking-tight">
                        {headerTitle}
                      </h1>
                      {activeProject && (
                        <button
                          type="button"
                          onClick={() => {
                            setEditingProject(activeProject);
                            setProjectModalOpen(true);
                          }}
                          aria-label="Editar projeto"
                          className="inline-flex h-7 w-7 items-center justify-center rounded border-0 bg-transparent cursor-pointer hover:bg-[var(--surface-hover)]"
                          style={{ color: 'var(--ink-muted)' }}
                        >
                          <Pencil size={13} />
                        </button>
                      )}
                    </div>
                    {activeProject?.description && (
                      <p className="mt-0.5 mb-0 text-xs" style={{ color: 'var(--ink-muted)', maxWidth: '64ch' }}>
                        {activeProject.description}
                      </p>
                    )}
                  </div>

                  <div className="flex items-center gap-2">
                    <div className="relative">
                      <Search
                        size={14}
                        className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2"
                        style={{ color: 'var(--ink-muted)' }}
                      />
                      <label htmlFor="task-search" className="visually-hidden">
                        Buscar tarefas
                      </label>
                      <input
                        id="task-search"
                        type="search"
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        placeholder="Buscar..."
                        className="w-44 py-1.5 pl-8 pr-2.5 text-xs"
                      />
                    </div>

                    {(!activeProject || projectTab === 'tasks') && (
                      <button
                        type="button"
                        onClick={() => setShowCompleted((v) => !v)}
                        className="rounded-lg px-2.5 py-1.5 text-xs font-medium cursor-pointer"
                        style={{
                          backgroundColor: showCompleted ? 'var(--accent-soft)' : 'var(--surface-alt)',
                          color: showCompleted ? 'var(--accent)' : 'var(--ink-muted)',
                          border: '1px solid var(--border)',
                        }}
                      >
                        {showCompleted ? 'Ocultar concluídas' : 'Mostrar concluídas'}
                      </button>
                    )}
                  </div>
                </div>

                {activeProject && projectStats && (
                  <div className="flex flex-wrap items-center justify-between gap-4">
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setProjectTab('tasks')}
                        className="inline-flex items-center gap-1.5 rounded-md border-0 px-3 py-1.5 text-xs font-semibold cursor-pointer"
                        style={{
                          backgroundColor:
                            projectTab === 'tasks' ? 'var(--accent-soft)' : 'transparent',
                          color: projectTab === 'tasks' ? 'var(--accent)' : 'var(--ink-muted)',
                        }}
                      >
                        <FolderKanban size={14} />
                        Tarefas ({projectStats.total - projectStats.done})
                      </button>
                      <button
                        type="button"
                        onClick={() => setProjectTab('notes')}
                        className="inline-flex items-center gap-1.5 rounded-md border-0 px-3 py-1.5 text-xs font-semibold cursor-pointer"
                        style={{
                          backgroundColor:
                            projectTab === 'notes' ? 'var(--accent-soft)' : 'transparent',
                          color: projectTab === 'notes' ? 'var(--accent)' : 'var(--ink-muted)',
                        }}
                      >
                        <FileText size={14} />
                        Anotações & Ideias ({projectNotes.length})
                      </button>
                    </div>

                    <div className="flex items-center gap-3 text-xs">
                      {activeProject.deadline && (
                        <span className="font-mono-num" style={{ color: 'var(--ink-muted)' }}>
                          Prazo: {formatShortDate(activeProject.deadline)}
                        </span>
                      )}
                      <div className="flex items-center gap-2">
                        <div
                          className="h-2 w-28 overflow-hidden rounded-full"
                          style={{ backgroundColor: 'var(--surface-alt)' }}
                        >
                          <div
                            className="h-full rounded-full transition-all"
                            style={{
                              width: `${projectStats.pct}%`,
                              backgroundColor: activeProject.color,
                            }}
                          />
                        </div>
                        <span className="font-mono-num text-[11px]" style={{ color: 'var(--ink-muted)' }}>
                          {projectStats.done}/{projectStats.total} ({projectStats.pct}%)
                        </span>
                      </div>
                    </div>
                  </div>
                )}
              </header>

              {activeProject && projectTab === 'notes' ? (
                <ProjectNotesView
                  projectId={activeProject.id}
                  notes={projectNotes}
                  onCreateNote={handleCreateNote}
                  onUpdateNote={handleUpdateNote}
                  onDeleteNote={handleDeleteNote}
                />
              ) : (
                <>
                  <QuickAddTask
                    projects={snapshot.projects}
                    defaultProjectId={activeProject?.id ?? null}
                    defaultDate={view.kind === 'today' ? today : null}
                    onCreate={handleCreateTask}
                  />

                  <div className="scroller flex-1 overflow-y-auto" style={{ backgroundColor: 'var(--surface)' }}>
                    {filteredTasks.length === 0 ? (
                      <div className="flex flex-col items-center justify-center gap-2 px-6 py-16 text-center">
                        <p className="m-0 text-sm font-medium">Nenhuma tarefa por aqui</p>
                        <p className="m-0 text-xs" style={{ color: 'var(--ink-muted)', maxWidth: '46ch' }}>
                          Use o campo acima para criar uma tarefa rápida com data, horário de lembrete
                          ou repetição.
                        </p>
                      </div>
                    ) : (
                      filteredTasks.map((task) => (
                        <TaskRow
                          key={task.id}
                          task={task}
                          project={task.projectId ? projectMap.get(task.projectId) : undefined}
                          selected={selectedTaskId === task.id}
                          onSelect={(id) => setSelectedTaskId(id)}
                          onToggleTask={handleToggleTask}
                          onToggleStar={(t) => handleUpdateTask(t.id, { starred: !t.starred })}
                          onToggleSubtask={handleToggleSubtask}
                          onAddSubtask={handleAddSubtask}
                        />
                      ))
                    )}
                  </div>
                </>
              )}
            </div>

            {selectedTask && (
              <TaskDetailPanel
                task={selectedTask}
                projects={snapshot.projects}
                onClose={() => setSelectedTaskId(null)}
                onUpdateTask={handleUpdateTask}
                onDeleteTask={handleDeleteTask}
                onSnoozeTask={handleSnoozeTask}
                onCreateSubtask={handleAddSubtask}
                onToggleSubtask={handleToggleSubtask}
                onDeleteSubtask={handleDeleteSubtask}
              />
            )}
          </div>
        )}
      </main>

      <ProjectModal
        open={projectModalOpen}
        editingProject={editingProject}
        onClose={() => setProjectModalOpen(false)}
        onSave={handleSaveProject}
        onDelete={handleDeleteProject}
      />

      <MobileSyncModal
        open={mobileSyncOpen}
        pcCounts={{
          projects: snapshot.projects.length,
          tasks: snapshot.tasks.length,
          subtasks: snapshot.tasks.reduce((acc, t) => acc + t.subtasks.length, 0),
          notes: snapshot.notes.length,
        }}
        onClose={() => setMobileSyncOpen(false)}
        onSynced={async (res) => {
          await reload();
          showToast(
            res.direction === 'phone-to-pc'
              ? 'Computador atualizado com os dados do celular.'
              : 'Celular atualizado com os dados do computador.'
          );
        }}
      />

      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-4 right-4 z-50 rounded-lg px-4 py-2.5 text-xs font-medium shadow-lg"
          style={{
            backgroundColor: 'var(--ink)',
            color: 'var(--bg)',
          }}
        >
          {toast}
        </div>
      )}
    </div>
  );
}
