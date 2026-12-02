import { contextBridge, ipcRenderer } from 'electron';
import type { TaskHubApi } from '../src/types/models';

const api: TaskHubApi = {
  getSnapshot: () => ipcRenderer.invoke('app:getSnapshot'),
  createProject: (input) => ipcRenderer.invoke('projects:create', input),
  updateProject: (id, patch) => ipcRenderer.invoke('projects:update', id, patch),
  deleteProject: (id) => ipcRenderer.invoke('projects:delete', id),
  createTask: (input) => ipcRenderer.invoke('tasks:create', input),
  updateTask: (id, patch) => ipcRenderer.invoke('tasks:update', id, patch),
  toggleTask: (id) => ipcRenderer.invoke('tasks:toggle', id),
  deleteTask: (id) => ipcRenderer.invoke('tasks:delete', id),
  snoozeTask: (id, minutes) => ipcRenderer.invoke('tasks:snooze', id, minutes),
  createSubtask: (taskId, title) => ipcRenderer.invoke('subtasks:create', taskId, title),
  toggleSubtask: (id) => ipcRenderer.invoke('subtasks:toggle', id),
  deleteSubtask: (id) => ipcRenderer.invoke('subtasks:delete', id),
  createNote: (input) => ipcRenderer.invoke('notes:create', input),
  updateNote: (id, patch) => ipcRenderer.invoke('notes:update', id, patch),
  deleteNote: (id) => ipcRenderer.invoke('notes:delete', id),
  updateSettings: (patch) => ipcRenderer.invoke('settings:update', patch),
  testNotification: () => ipcRenderer.invoke('notifications:test'),
  connectGoogle: () => ipcRenderer.invoke('google:connect'),
  disconnectGoogle: () => ipcRenderer.invoke('google:disconnect'),
  syncGoogleNow: () => ipcRenderer.invoke('google:syncNow'),
  getMobileSyncStatus: () => ipcRenderer.invoke('mobileSync:status'),
  syncWithMobile: (direction, serial) => ipcRenderer.invoke('mobileSync:run', direction, serial),
  openExternal: (url) => ipcRenderer.invoke('app:openExternal', url),
  onDataChanged: (callback) => {
    const listener = () => callback();
    ipcRenderer.on('app:dataChanged', listener);
    return () => ipcRenderer.removeListener('app:dataChanged', listener);
  },
  onFocusTask: (callback) => {
    const listener = (_event: Electron.IpcRendererEvent, taskId: string) => callback(taskId);
    ipcRenderer.on('app:focusTask', listener);
    return () => ipcRenderer.removeListener('app:focusTask', listener);
  },
  onOpenMobileSync: (callback) => {
    const listener = () => callback();
    ipcRenderer.on('app:openMobileSync', listener);
    return () => ipcRenderer.removeListener('app:openMobileSync', listener);
  },
};

contextBridge.exposeInMainWorld('taskHub', api);
