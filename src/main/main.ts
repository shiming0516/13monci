import { app, BrowserWindow, dialog, ipcMain, Menu, nativeImage, shell, Tray } from 'electron';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import QRCode from 'qrcode';
import { JsonStore } from './store.js';
import { SyncManager } from './sync.js';
import { LocalServer } from './server.js';
import type { AppConfig } from './types.js';

let store: JsonStore;
let sync: SyncManager;
let server: LocalServer;
let tray: Tray | undefined;
let setupWindow: BrowserWindow | undefined;
let qrKey = '';
let lastHeartbeat = Date.now();
let workbenchOpened = false;
let lifecycleTimer: NodeJS.Timeout | undefined;
let shuttingDown = false;

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) app.quit();

function icon(): Electron.NativeImage {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32"><rect width="32" height="32" rx="7" fill="#111827"/><path d="M8 12h16v11H8z" fill="#fff"/><path d="m12 8 4 4 4-4" fill="none" stroke="#fff" stroke-width="2"/><circle cx="13" cy="17" r="1.5" fill="#ef476f"/><circle cx="19" cy="17" r="1.5" fill="#06d6a0"/></svg>`;
  return nativeImage.createFromDataURL(`data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`);
}

async function chooseWorkbench(): Promise<{ root: string; entry: string } | undefined> {
  const options: Electron.OpenDialogOptions = { title: '选择本地工作台文件夹', properties: ['openDirectory'] };
  const result = setupWindow ? await dialog.showOpenDialog(setupWindow, options) : await dialog.showOpenDialog(options);
  if (result.canceled || !result.filePaths[0]) return undefined;
  const root = result.filePaths[0];
  const candidates = ['index.html', 'dist/index.html', 'build/index.html'];
  const entry = candidates.find((item) => existsSync(path.join(root, item))) ?? '';
  return { root, entry };
}

async function chooseEntry(root: string): Promise<string | undefined> {
  const options: Electron.OpenDialogOptions = { title: '选择工作台入口 HTML', defaultPath: root, properties: ['openFile'], filters: [{ name: 'HTML', extensions: ['html', 'htm'] }] };
  const result = setupWindow ? await dialog.showOpenDialog(setupWindow, options) : await dialog.showOpenDialog(options);
  if (result.canceled || !result.filePaths[0]) return undefined;
  const relative = path.relative(root, result.filePaths[0]);
  return relative.startsWith('..') ? undefined : relative.replaceAll('\\', '/');
}

function exampleWorkbench(): { root: string; entry: string } {
  const packaged = path.join(process.resourcesPath, 'examples', 'workbench');
  const development = path.join(app.getAppPath(), 'examples', 'workbench');
  const root = existsSync(packaged) ? packaged : development;
  return { root, entry: 'index.html' };
}

async function openWorkbench(): Promise<void> {
  if (!store.config) { showSetup(); return; }
  lastHeartbeat = Date.now();
  workbenchOpened = true;
  await shell.openExternal(server.workbenchAddress);
}

function showSetup(): void {
  if (setupWindow && !setupWindow.isDestroyed()) { setupWindow.show(); setupWindow.focus(); return; }
  setupWindow = new BrowserWindow({
    width: 820,
    height: 700,
    minWidth: 720,
    minHeight: 620,
    title: 'BiliLocalDesk 设置',
    icon: icon(),
    backgroundColor: '#f5f6f8',
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true, preload: path.join(import.meta.dirname, '..', 'static', 'preload.cjs') },
  });
  void setupWindow.loadFile(path.join(import.meta.dirname, '..', 'renderer', 'index.html'));
  setupWindow.on('closed', () => { setupWindow = undefined; });
}

function createTray(): void {
  tray = new Tray(icon().resize({ width: 20, height: 20 }));
  tray.setToolTip('BiliLocalDesk 本地工作台服务');
  const rebuild = () => tray?.setContextMenu(Menu.buildFromTemplate([
    { label: '打开我的工作台', click: () => void openWorkbench() },
    { label: '立即同步', click: () => void sync.sync() },
    { label: '设置与重新登录', click: showSetup },
    { type: 'separator' },
    { label: '退出', click: () => void shutdown() },
  ]));
  rebuild();
  tray.on('double-click', () => void openWorkbench());
}

async function shutdown(): Promise<void> {
  if (shuttingDown) return;
  shuttingDown = true;
  if (lifecycleTimer) clearInterval(lifecycleTimer);
  await sync.stop();
  await server.stop();
  tray?.destroy();
  app.quit();
}

function registerIpc(): void {
  ipcMain.handle('setup:get-state', () => ({ config: store.config ?? null, authenticated: Boolean(store.credential), account: store.account ?? null, serverAddress: server.address }));
  ipcMain.handle('setup:choose-workbench', () => chooseWorkbench());
  ipcMain.handle('setup:choose-entry', (_event, root: string) => chooseEntry(root));
  ipcMain.handle('setup:use-example', () => exampleWorkbench());
  ipcMain.handle('setup:save-config', async (_event, partial: Partial<AppConfig>) => {
    if (!partial.workbenchRoot || !partial.entryFile || !existsSync(path.join(partial.workbenchRoot, partial.entryFile))) throw new Error('请选择有效的工作台入口 HTML');
    const config: AppConfig = { workbenchRoot: partial.workbenchRoot, entryFile: partial.entryFile.replaceAll('\\', '/'), autoInject: partial.autoInject !== false, preferredPort: store.config?.preferredPort ?? 32145, fileAccessToken: store.config?.fileAccessToken ?? randomBytes(16).toString('hex') };
    await store.setConfig(config);
    return config;
  });
  ipcMain.handle('setup:create-qr', async () => {
    const qr = await server.adapter.createQr();
    qrKey = qr.key;
    return { key: qrKey, image: await QRCode.toDataURL(qr.url, { margin: 1, width: 280 }) };
  });
  ipcMain.handle('setup:poll-qr', async () => {
    if (!qrKey) throw new Error('二维码不存在');
    const result = await server.adapter.pollQr(qrKey);
    if (result.status === 'confirmed' && result.cookie) {
      await store.setCredential({ cookie: result.cookie, refreshToken: result.refreshToken, createdAt: new Date().toISOString() });
      await sync.sync();
    }
    return result;
  });
  ipcMain.handle('setup:open-workbench', async () => { await openWorkbench(); setupWindow?.hide(); return true; });
}

app.on('second-instance', (_event, commandLine) => {
  if (commandLine.includes('--setup')) showSetup(); else void openWorkbench();
});
app.on('window-all-closed', () => undefined);
app.on('before-quit', () => { shuttingDown = true; });

void app.whenReady().then(async () => {
  app.setAppUserModelId('cn.bililocaldesk.app');
  app.setAsDefaultProtocolClient('bililocaldesk');
  store = new JsonStore(path.join(app.getPath('userData'), 'data', 'state.json'));
  await store.load();
  sync = new SyncManager(store);
  server = new LocalServer({
    store,
    sync,
    onHeartbeat: () => { lastHeartbeat = Date.now(); },
    onWorkbenchExit: () => setTimeout(() => void shutdown(), 250),
  });
  await server.start(store.config?.preferredPort ?? 32145);
  await sync.start();
  registerIpc();
  createTray();
  lifecycleTimer = setInterval(() => {
    if (workbenchOpened && Date.now() - lastHeartbeat > 5 * 60 * 1000) void shutdown();
  }, 15 * 1000);
  const wantsSetup = process.argv.includes('--setup');
  const ready = Boolean(store.config && store.credential && existsSync(path.join(store.config.workbenchRoot, store.config.entryFile)));
  if (!wantsSetup && ready) await openWorkbench(); else showSetup();
});
