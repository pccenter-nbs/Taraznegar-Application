const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { app, BrowserWindow, Menu, dialog } = require('electron');

let mainWindow = null;
let serverProc = null;

function createWindow(port) {
  Menu.setApplicationMenu(null);
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1100,
    minHeight: 700,
    title: 'ترازنگار — نرم‌افزار حسابداری جامع',
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
    },
  });

  mainWindow.loadURL(`http://127.0.0.1:${port}`);
  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

function startBackendServer() {
  return new Promise((resolve, reject) => {
    const port = process.env.PORT || '38420';
    const userDataDir = path.join(app.getPath('userData'), 'TarazNegarData');
    const rootDir = path.join(__dirname, '..');
    const bundledServer = path.join(rootDir, 'dist-server', 'server.mjs');
    const tsServer = path.join(rootDir, 'server.ts');

    const args = fs.existsSync(bundledServer)
      ? [bundledServer]
      : ['--import', 'tsx', tsServer];

    let stderrLog = '';
    serverProc = spawn(process.execPath, args, {
      cwd: rootDir,
      env: {
        ...process.env,
        NODE_ENV: 'production',
        PORT: port,
        TARAZNEGAR_DATA_DIR: userDataDir,
        ELECTRON_RUN_AS_NODE: '1',
      },
      stdio: 'pipe',
    });

    serverProc.stdout.on('data', (chunk) => {
      const msg = chunk.toString();
      if (msg.includes('TarazNegar Accounting Server running')) {
        resolve(port);
      }
    });

    serverProc.stderr.on('data', (chunk) => {
      stderrLog += chunk.toString();
      console.error('[TarazNegar Server]', chunk.toString());
    });

    serverProc.on('exit', (code) => {
      if (code && code !== 0) {
        reject(new Error(`Server exited with code ${code}: ${stderrLog}`));
      }
    });

    serverProc.on('error', reject);
    setTimeout(() => resolve(port), 3000);
  });
}

app.whenReady().then(async () => {
  try {
    const port = await startBackendServer();
    createWindow(port);
  } catch (err) {
    dialog.showErrorBox('خطا در اجرای سرور حسابداری', String(err));
    app.quit();
  }

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow(process.env.PORT || '38420');
    }
  });
});

app.on('window-all-closed', () => {
  if (serverProc) {
    serverProc.kill();
    serverProc = null;
  }
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
