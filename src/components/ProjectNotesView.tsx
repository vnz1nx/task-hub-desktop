import { useCallback, useEffect, useRef, useState } from 'react';
import { Pin, Plus, Trash2 } from 'lucide-react';
import type { NoteInput, NotePatch, ProjectNote } from '../types/models';

interface ProjectNotesViewProps {
  projectId: string;
  notes: ProjectNote[];
  onCreateNote: (input: NoteInput) => Promise<ProjectNote>;
  onUpdateNote: (id: string, patch: NotePatch) => Promise<void>;
  onDeleteNote: (id: string) => Promise<void>;
}

export function ProjectNotesView({
  projectId,
  notes,
  onCreateNote,
  onUpdateNote,
  onDeleteNote,
}: ProjectNotesViewProps) {
  const [activeId, setActiveId] = useState<string | null>(notes[0]?.id ?? null);
  const [draftTitle, setDraftTitle] = useState('');
  const [draftContent, setDraftContent] = useState('');
  const [saving, setSaving] = useState(false);

  const activeNote = notes.find((n) => n.id === activeId) ?? notes[0] ?? null;

  const draftRef = useRef<{
    noteId: string | null;
    savedTitle: string;
    savedContent: string;
    title: string;
    content: string;
  }>({
    noteId: null,
    savedTitle: '',
    savedContent: '',
    title: '',
    content: '',
  });
  const onUpdateRef = useRef(onUpdateNote);
  onUpdateRef.current = onUpdateNote;

  const flushDraft = useCallback(async () => {
    const d = draftRef.current;
    if (!d.noteId) return;
    const normalizedTitle = d.title.trim() || 'Sem título';
    if (normalizedTitle === d.savedTitle && d.content === d.savedContent) return;
    d.savedTitle = normalizedTitle;
    d.savedContent = d.content;
    setSaving(true);
    try {
      await onUpdateRef.current(d.noteId, {
        title: normalizedTitle,
        content: d.content,
      });
    } finally {
      setSaving(false);
    }
  }, []);

  useEffect(() => {
    if (draftRef.current.noteId && draftRef.current.noteId !== (activeNote?.id ?? null)) {
      void flushDraft();
    }
    if (activeNote) {
      setActiveId(activeNote.id);
      setDraftTitle(activeNote.title);
      setDraftContent(activeNote.content);
      draftRef.current = {
        noteId: activeNote.id,
        savedTitle: activeNote.title,
        savedContent: activeNote.content,
        title: activeNote.title,
        content: activeNote.content,
      };
    } else {
      setActiveId(null);
      setDraftTitle('');
      setDraftContent('');
      draftRef.current = {
        noteId: null,
        savedTitle: '',
        savedContent: '',
        title: '',
        content: '',
      };
    }
  }, [activeNote?.id, activeNote?.updatedAt, projectId, flushDraft]);

  useEffect(() => {
    return () => {
      void flushDraft();
    };
  }, [flushDraft]);

  const handleNewNote = async () => {
    await flushDraft();
    const created = await onCreateNote({
      projectId,
      title: 'Nova anotação',
      content: '',
      pinned: false,
    });
    setActiveId(created.id);
    setDraftTitle(created.title);
    setDraftContent(created.content);
    draftRef.current = {
      noteId: created.id,
      savedTitle: created.title,
      savedContent: created.content,
      title: created.title,
      content: created.content,
    };
  };

  const handleSave = async () => {
    await flushDraft();
  };

  const handleSelectNote = (note: ProjectNote) => {
    if (note.id === activeNote?.id) return;
    void flushDraft();
    setActiveId(note.id);
    setDraftTitle(note.title);
    setDraftContent(note.content);
    draftRef.current = {
      noteId: note.id,
      savedTitle: note.title,
      savedContent: note.content,
      title: note.title,
      content: note.content,
    };
  };

  return (
    <div className="flex min-h-0 flex-1">
      <div
        className="scroller flex w-64 shrink-0 flex-col overflow-y-auto"
        style={{ borderRight: '1px solid var(--border)', backgroundColor: 'var(--bg)' }}
      >
        <div className="p-3" style={{ borderBottom: '1px solid var(--border)' }}>
          <button
            type="button"
            onClick={handleNewNote}
            className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border-0 px-3 py-2 text-xs font-semibold cursor-pointer"
            style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
          >
            <Plus size={14} />
            Nova anotação
          </button>
        </div>

        {notes.length === 0 ? (
          <p className="p-4 text-xs" style={{ color: 'var(--ink-muted)' }}>
            Nenhuma anotação neste projeto ainda. Registre ideias, links ou rascunhos aqui.
          </p>
        ) : (
          <div className="flex flex-col">
            {notes.map((note) => {
              const selected = activeNote?.id === note.id;
              return (
                <button
                  key={note.id}
                  type="button"
                  onClick={() => handleSelectNote(note)}
                  className="flex flex-col gap-1 border-0 px-3.5 py-3 text-left cursor-pointer"
                  style={{
                    borderBottom: '1px solid var(--border)',
                    backgroundColor: selected ? 'var(--accent-soft)' : 'transparent',
                    color: 'var(--ink)',
                  }}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate text-xs font-semibold">{note.title}</span>
                    {note.pinned && <Pin size={12} style={{ color: 'var(--accent)' }} />}
                  </div>
                  <span className="truncate text-[11px]" style={{ color: 'var(--ink-muted)' }}>
                    {note.content.trim() || 'Nota vazia'}
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </div>

      <div className="flex min-w-0 flex-1 flex-col p-5" style={{ backgroundColor: 'var(--surface)' }}>
        {activeNote ? (
          <>
            <div className="mb-3 flex items-center justify-between gap-2">
              <label htmlFor="note-title-input" className="visually-hidden">
                Título da anotação
              </label>
              <input
                id="note-title-input"
                type="text"
                value={draftTitle}
                onChange={(e) => {
                  setDraftTitle(e.target.value);
                  draftRef.current.title = e.target.value;
                }}
                onBlur={handleSave}
                className="flex-1 px-3 py-2 text-base font-semibold"
              />
              <button
                type="button"
                onClick={() => onUpdateNote(activeNote.id, { pinned: !activeNote.pinned })}
                aria-label={activeNote.pinned ? 'Desafixar nota' : 'Fixar nota no topo'}
                title={activeNote.pinned ? 'Desafixar' : 'Fixar no topo'}
                className="inline-flex h-9 w-9 items-center justify-center rounded-lg cursor-pointer"
                style={{
                  backgroundColor: activeNote.pinned ? 'var(--accent-soft)' : 'var(--surface-alt)',
                  color: activeNote.pinned ? 'var(--accent)' : 'var(--ink-muted)',
                  border: '1px solid var(--border)',
                }}
              >
                <Pin size={15} />
              </button>
              <button
                type="button"
                onClick={handleSave}
                className="rounded-lg border-0 px-3 py-2 text-xs font-semibold cursor-pointer"
                style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
              >
                {saving ? 'Salvando...' : 'Salvar'}
              </button>
              <button
                type="button"
                onClick={() => onDeleteNote(activeNote.id)}
                aria-label="Excluir anotação"
                className="inline-flex h-9 w-9 items-center justify-center rounded-lg border-0 cursor-pointer"
                style={{ backgroundColor: 'var(--danger-soft)', color: 'var(--danger)' }}
              >
                <Trash2 size={15} />
              </button>
            </div>

            <label htmlFor="note-content-input" className="visually-hidden">
              Conteúdo da anotação
            </label>
            <textarea
              id="note-content-input"
              value={draftContent}
              onChange={(e) => {
                setDraftContent(e.target.value);
                draftRef.current.content = e.target.value;
              }}
              onBlur={handleSave}
              placeholder="Escreva ideias, referências, checklists ou anotações do projeto..."
              className="scroller min-h-[260px] flex-1 resize-none p-4 text-sm leading-relaxed"
              style={{ maxWidth: '72ch' }}
            />
          </>
        ) : (
          <div className="flex flex-1 flex-col items-center justify-center gap-3 text-center">
            <p className="m-0 text-sm" style={{ color: 'var(--ink-muted)' }}>
              Selecione uma anotação ou crie uma nova para organizar ideias deste projeto.
            </p>
            <button
              type="button"
              onClick={handleNewNote}
              className="rounded-lg border-0 px-4 py-2 text-xs font-semibold cursor-pointer"
              style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
            >
              Criar primeira anotação
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
