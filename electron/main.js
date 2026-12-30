const { app, BrowserWindow, screen } = require('electron');
const path = require('path');
const fs = require('fs');
const http = require('http');

try {
  if (require('electron-squirrel-startup')) {
    app.quit();
  }
} catch {
  // Optional Windows Squirrel startup helper is not required for standard Electron runs
}

function waitForServer(url, timeoutMs = 15000, intervalMs = 250) {
  const start = Date.now();
  return new Promise((resolve) => {
    const attempt = () => {
      const req = http.get(url, (res) => {
        res.resume();
        resolve(true);
      });
      req.on('error', () => {
        if (Date.now() - start >= timeoutMs) {
          resolve(false);
          return;
        }
        setTimeout(attempt, intervalMs);
      });
      req.setTimeout(1000, () => {
        req.destroy();
      });
    };
    attempt();
  });
}

async function createWindow() {
  const { width, height } = screen.getPrimaryDisplay().workAreaSize;
  const iconPath = path.join(__dirname, '../public/icon.ico');

  const windowOptions = {
    width,
    height,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true
    },
    autoHideMenuBar: true
  };

  if (fs.existsSync(iconPath)) {
    windowOptions.icon = iconPath;
  }

  const mainWindow = new BrowserWindow(windowOptions);
  const isDev = process.env.NODE_ENV === 'development' || process.argv.includes('--dev');
  const targetUrl = 'http://localhost:3000';

  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  mainWindow.webContents.on('will-navigate', (event, navUrl) => {
    try {
      const parsed = new URL(navUrl);
      if (parsed.origin !== targetUrl) {
        event.preventDefault();
      }
    } catch {
      event.preventDefault();
    }
  });

  if (isDev) {
    await waitForServer(targetUrl);
    mainWindow.loadURL(targetUrl);
    mainWindow.webContents.openDevTools();
  } else {
    process.env.NODE_ENV = 'production';
    require(path.join(__dirname, '../dist/server.cjs'));
    await waitForServer(targetUrl);
    mainWindow.loadURL(targetUrl);
  }
}

app.whenReady().then(() => {
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});