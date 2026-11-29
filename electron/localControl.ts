import { chmodSync, lstatSync, mkdirSync, unlinkSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { createConnection } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import type { TaskHubDB } from './db';
import type { Task, TaskPatch } from '../src/types/models';

interface ControlOptions {
  db: TaskHubDB;
  showTask: (id: string) => void;
  closeWindow: () => void;
  quit: () => void;
  notifyChanged: () => void;
  socketPath?: string;
}

const allowedPriorities = new Set(['low', 'medium', 'high']);

function normalizeTitle(text: string): string {
  return text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/\s+/g, ' ').trim();
}

function resolveTask(db: TaskHubDB, target: string): Task {
  const byId = db.getTask(target);
  if (byId) return byId;

  const query = normalizeTitle(target);
  const tasks = db.listTasks();
  const exact = tasks.filter(task => normalizeTitle(task.title) === query);
  const matches = exact.length ? exact : tasks.filter(task => normalizeTitle(task.title).includes(query));
  if (matches.length === 1) return matches[0];
  if (!matches.length) throw new Error(`Não encontrei a tarefa “${target}”.`);

  const choices = matches.slice(0, 6).map(task => `• ${task.title} (${task.dueDate ?? 'sem data'}, ID ${task.id})`);
  throw new Error(`Encontrei ${matches.length} tarefas para “${target}”. Diga o título exato ou use o ID da opção desejada.\n${choices.join('\n')}`);
}

function isValidDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function validatedPatch(input: unknown): TaskPatch {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('Informe a alteração da tarefa.');
  const fields = Object.entries(input);
  if (!fields.length) throw new Error('Informe a alteração da tarefa.');

  const patch: TaskPatch = {};
  for (const [field, value] of fields) {
    switch (field) {
      case 'title':
        if (typeof value !== 'string' || !value.trim() || value.length > 400) throw new Error('Informe um título entre 1 e 400 caracteres.');
        patch.title = value.trim();
        break;
      case 'notes':
        if (typeof value !== 'string' || value.length > 6000) throw new Error('As observações podem ter até 6.000 caracteres.');
        patch.notes = value;
        break;
      case 'dueDate':
        if (value !== null && (typeof value !== 'string' || !isValidDate(value))) throw new Error('Informe uma data válida.');
        patch.dueDate = value;
        break;
      case 'dueTime':
        if (value !== null && (typeof value !== 'string' || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value))) throw new Error('Informe um horário válido, como 18:30.');
        patch.dueTime = value;
        break;
      case 'priority':
        if (typeof value !== 'string' || !allowedPriorities.has(value)) throw new Error('Informe a prioridade baixa, média ou alta.');
        patch.priority = value as TaskPatch['priority'];
        break;
      default:
        throw new Error('Esse campo não está disponível para edição pelo chat.');
    }
  }
  return patch;
}

function runCommand(options: ControlOptions, input: unknown): { message: string; quit?: true } {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('Solicitação inválida.');
  const { action, target, patch } = input as Record<string, unknown>;
  if (action === 'close') {
    options.closeWindow();
    return { message: 'Fechei a janela do TaskHub.' };
  }
  if (action === 'quit') return { message: 'Encerrei o TaskHub.', quit: true };
  if (action !== 'openTask' && action !== 'edit' && action !== 'complete' && action !== 'reopen') {
    throw new Error('Ação indisponível no TaskHub.');
  }
  if (typeof target !== 'string' || !target.trim() || target.length > 400) throw new Error('Informe o título ou o ID da tarefa.');

  const { db } = options;
  const task = resolveTask(db, target.trim());
  if (action === 'openTask') {
    options.showTask(task.id);
    return { message: `Abri “${task.title}” no TaskHub.` };
  }
  if (action === 'edit') {
    const fields = validatedPatch(patch);
    const updated = db.updateTask(task.id, fields);
    options.notifyChanged();

    const changes = [];
    if (fields.title !== undefined) changes.push(`título “${updated.title}”`);
    if (fields.notes !== undefined) changes.push('observações atualizadas');
    if (fields.dueDate !== undefined) changes.push(updated.dueDate ? `data ${updated.dueDate.split('-').reverse().join('/')}` : 'sem data');
    if (fields.dueTime !== undefined) changes.push(updated.dueTime ? `horário ${updated.dueTime}` : 'sem horário');
    if (fields.priority !== undefined) changes.push(`prioridade ${{ low: 'baixa', medium: 'média', high: 'alta' }[updated.priority]}`);
    return { message: `Atualizei “${task.title}” no TaskHub — ${changes.join(', ')}.` };
  }

  const completed = action === 'complete';
  if (task.completed === completed) {
    return { message: `“${task.title}” já estava ${completed ? 'concluída' : 'pendente'} no TaskHub.` };
  }
  db.toggleTask(task.id);
  options.notifyChanged();
  return { message: `${completed ? 'Concluí' : 'Reabri'} “${task.title}” no TaskHub.` };
}

export async function startLocalControl(options: ControlOptions): Promise<Server | undefined> {
  const runtime = process.env.XDG_RUNTIME_DIR || path.join('/run/user', String(process.getuid?.()));
  if (!options.socketPath && process.platform !== 'linux') return;
  const socketPath = options.socketPath ?? path.join(runtime, 'taskhub-control', 'commands.sock');
  const directory = path.dirname(socketPath);
  mkdirSync(directory, { mode: 0o700, recursive: true });
  const privateDir = lstatSync(directory);
  if (!privateDir.isDirectory() || privateDir.uid !== os.userInfo().uid || (privateDir.mode & 0o077) !== 0) {
    throw new Error('Diretório de controle do TaskHub sem as permissões esperadas.');
  }
  const previous = lstatSync(socketPath, { throwIfNoEntry: false });
  if (previous) {
    if (!previous.isSocket() || previous.uid !== privateDir.uid) throw new Error('Caminho do controle do TaskHub já está em uso.');
    await new Promise<void>((resolve, reject) => {
      const probe = createConnection(socketPath);
      probe.once('connect', () => {
        probe.destroy();
        reject(new Error('Outra instância já oferece o controle local do TaskHub.'));
      });
      probe.once('error', (error: NodeJS.ErrnoException) => {
        if (error.code === 'ECONNREFUSED' || error.code === 'ENOENT') resolve();
        else reject(error);
      });
    });
    if (lstatSync(socketPath, { throwIfNoEntry: false })?.ino === previous.ino) unlinkSync(socketPath);
  }

  const server = createServer({ requestTimeout: 5000, headersTimeout: 5000 }, async (request, response) => {
    const send = (status: number, data: unknown) => {
      response.writeHead(status, { 'Content-Type': 'application/json', Connection: 'close' });
      response.end(JSON.stringify(data));
    };
    if (request.method !== 'POST' || request.url !== '/command') {
      send(404, { ok: false, message: 'Rota indisponível.' });
      return;
    }
    try {
      let size = 0;
      const buffers: Buffer[] = [];
      for await (const chunk of request) {
        const bytes = Buffer.from(chunk);
        size += bytes.length;
        if (size > 16000) throw new Error('Solicitação grande demais.');
        buffers.push(bytes);
      }
      const { message, quit } = runCommand(options, JSON.parse(Buffer.concat(buffers).toString('utf8')));
      if (quit) response.once('finish', options.quit);
      send(200, { ok: true, message });
    } catch (error) {
      send(400, { ok: false, message: error instanceof Error ? error.message : 'Não consegui executar a ação.' });
    }
  });
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(socketPath, resolve);
  });
  chmodSync(socketPath, 0o600);
  return server;
}
