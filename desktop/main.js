import { app, BrowserWindow, dialog, shell } from 'electron';
let server;
let mainWindow;

async function createWindow() {
  // Keep the live scraper cache in the user's writable application-data folder.
  // Packaged application resources may be read-only (and live inside app.asar).
  process.env.NODE_ENV = 'production';
  process.env.DOMOGUESS_DATA_DIR = app.getPath('userData');
  const { startServer } = await import('../server/index.js');
  server = await startServer({ port: 0 });
  const address = server.address();
  const url = `http://127.0.0.1:${address.port}`;

  mainWindow = new BrowserWindow({
    width: 1440,
    height: 920,
    minWidth: 980,
    minHeight: 680,
    show: false,
    backgroundColor: '#171916',
    title: 'DomoGuess',
    autoHideMenuBar: true,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });

  mainWindow.webContents.setWindowOpenHandler(({ url: target }) => {
    if (target.startsWith('https://') || target.startsWith('http://')) shell.openExternal(target);
    return { action: 'deny' };
  });
  mainWindow.webContents.on('will-navigate', (event, target) => {
    if (!target.startsWith(url)) {
      event.preventDefault();
      if (target.startsWith('https://') || target.startsWith('http://')) shell.openExternal(target);
    }
  });
  mainWindow.once('ready-to-show', () => mainWindow.show());
  mainWindow.on('closed', () => { mainWindow = null; });
  await mainWindow.loadURL(url);
}

app.whenReady().then(createWindow).catch(async (error) => {
  console.error('DomoGuess startup failed:', error);
  await dialog.showMessageBox({
    type: 'error',
    title: 'DomoGuess could not start',
    message: 'The game could not start.',
    detail: `${error.message}\n\nTry restarting the application.`,
    buttons: ['Quit']
  });
  app.quit();
});

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) createWindow().catch((error) => dialog.showErrorBox('DomoGuess', error.message));
});

app.on('before-quit', () => {
  if (server) server.close();
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
