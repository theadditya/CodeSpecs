import { contextBridge, ipcRenderer } from 'electron';
import type { CodeSpecsAPI, TraceRequest } from '../src/shared/traceSchema';

const api: CodeSpecsAPI = {
  runTrace: (req: TraceRequest) => ipcRenderer.invoke('codespecs:runTrace', req),
  checkToolchains: () => ipcRenderer.invoke('codespecs:checkToolchains'),
  openFile: () => ipcRenderer.invoke('codespecs:openFile'),
  saveFile: (opts) => ipcRenderer.invoke('codespecs:saveFile', opts),
  exportSvg: (opts) => ipcRenderer.invoke('codespecs:exportSvg', opts)
};

contextBridge.exposeInMainWorld('codespecs', api);
