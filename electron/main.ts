import { app, BrowserWindow, dialog, ipcMain } from 'electron';
import { readFile, writeFile } from 'fs/promises';
import { join } from 'path';
import { checkToolchains, runTrace } from './runners/runnerManager';
import type { TraceRequest } from '../src/shared/traceSchema';

let mainWindow: BrowserWindow | null = null;

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1460,
    height: 920,
    minWidth: 1080,
    minHeight: 680,
    backgroundColor: '#0D0F12',
    title: 'CodeSpecs',
    autoHideMenuBar: true,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false
    }
  });

  if (process.env.ELECTRON_RENDERER_URL) {
    mainWindow.loadURL(process.env.ELECTRON_RENDERER_URL);
  } else {
    mainWindow.loadFile(join(__dirname, '../renderer/index.html'));
  }
}

app.whenReady().then(() => {
  ipcMain.handle('codespecs:runTrace', async (_evt, req: TraceRequest) => {
    return runTrace(req);
  });

  ipcMain.handle('codespecs:checkToolchains', async () => {
    return checkToolchains();
  });

  ipcMain.handle('codespecs:openFile', async () => {
    const res = await dialog.showOpenDialog({
      properties: ['openFile'],
      filters: [
        { name: 'Source Files', extensions: ['cpp', 'cc', 'c', 'py', 'js', 'mjs'] },
        { name: 'All Files', extensions: ['*'] }
      ]
    });
    if (res.canceled || res.filePaths.length === 0) {
      return { canceled: true };
    }
    const filePath = res.filePaths[0];
    const content = await readFile(filePath, 'utf-8');
    return { canceled: false, filePath, content };
  });

  ipcMain.handle('codespecs:saveFile', async (_evt, opts: { content: string; defaultName?: string }) => {
    const res = await dialog.showSaveDialog({
      defaultPath: opts.defaultName ?? 'snippet.cpp',
      filters: [
        { name: 'Source Files', extensions: ['cpp', 'c', 'py', 'js'] },
        { name: 'All Files', extensions: ['*'] }
      ]
    });
    if (res.canceled || !res.filePath) {
      return { canceled: true };
    }
    await writeFile(res.filePath, opts.content, 'utf-8');
    return { canceled: false, filePath: res.filePath };
  });

  ipcMain.handle('codespecs:exportSvg', async (_evt, opts: { svg: string; defaultName?: string }) => {
    const res = await dialog.showSaveDialog({
      defaultPath: opts.defaultName ?? 'codespecs-diagram.svg',
      filters: [{ name: 'SVG Vector Image', extensions: ['svg'] }]
    });
    if (res.canceled || !res.filePath) {
      return { canceled: true };
    }
    await writeFile(res.filePath, opts.svg, 'utf-8');
    return { canceled: false, filePath: res.filePath };
  });

  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
