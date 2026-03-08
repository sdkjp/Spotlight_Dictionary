const { app, BrowserWindow, globalShortcut, ipcMain, screen, dialog } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { createObjectCsvWriter } = require('csv-writer');
const { execFile } = require('child_process');

let mainWindow;

// Settings and History paths
const userDataPath = path.join(os.homedir(), '.spotlight-translator');
if (!fs.existsSync(userDataPath)) {
    fs.mkdirSync(userDataPath, { recursive: true });
}
const settingsPath = path.join(userDataPath, 'settings.json');
const defaultHistoryPath = path.join(userDataPath, 'history.csv');
const historyJsonPath = path.join(userDataPath, 'history.json');

// Initialize Gemini API
let genAI = null;

function createWindow() {
    mainWindow = new BrowserWindow({
        width: 600,
        height: 100, // Initial height, can expand based on content
        frame: false,
        transparent: true,
        vibrancy: 'hud', // macOS specific visual effect
        visualEffectState: 'active',
        webPreferences: {
            preload: path.join(__dirname, 'preload.js'),
            contextIsolation: true,
            nodeIntegration: false
        },
        show: true,
        alwaysOnTop: true,
        hasShadow: true,
        resizable: false
    });

    // Make the window visible on all workspaces, even over full-screen apps
    mainWindow.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
    mainWindow.setAlwaysOnTop(true, 'floating', 1); // Highest priority floating window

    mainWindow.loadFile('index.html');

    // Hide window when it loses focus to mimic Spotlight
    mainWindow.on('blur', () => {
        // Unregister swap shortcut on blur so it doesn't conflict globally
        globalShortcut.unregister('Option+C');
        mainWindow.hide();
    });

    // Register swap shortcut on focus
    mainWindow.on('focus', () => {
        globalShortcut.register('Option+C', () => {
            mainWindow.webContents.send('swap-language');
        });
    });
}


const toggleWindow = () => {
    if (mainWindow) {
        if (mainWindow.isVisible()) {
            mainWindow.hide();
        } else {
            // Get current screen where cursor is and center the window there
            const point = screen.getCursorScreenPoint();
            const display = screen.getDisplayNearestPoint(point);
            const bounds = mainWindow.getBounds();
            const x = display.bounds.x + Math.floor((display.bounds.width - bounds.width) / 2);
            const y = display.bounds.y + Math.floor((display.bounds.height - bounds.height) / 2);
            mainWindow.setPosition(x, y);

            mainWindow.show();
            mainWindow.focus();
        }
    }
};

// Ensure single instance
const gotTheLock = app.requestSingleInstanceLock();
if (!gotTheLock) {
    app.quit();
}

app.whenReady().then(() => {
    createWindow();

    // Register shortcut
    const ret = globalShortcut.register('Option+Space', () => {
        toggleWindow();
    });

    if (!ret) {
        console.log('Shortcut registration failed');
    }

    app.on('activate', () => {
        if (BrowserWindow.getAllWindows().length === 0) {
            createWindow();
        }
    });

    // We no longer need to load Gemini API key here
});

app.on('will-quit', () => {
    globalShortcut.unregisterAll();
});

app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') {
        app.quit();
    }
});

// Settings IPC
ipcMain.handle('get-settings', () => {
    try {
        if (fs.existsSync(settingsPath)) {
            const data = fs.readFileSync(settingsPath, 'utf8');
            return JSON.parse(data);
        }
    } catch (error) {
        console.error('Failed to read settings:', error);
    }
    return { sourceLang: 'English', targetLang: 'Japanese', csvDir: null };
});

ipcMain.handle('save-settings', (event, settings) => {
    try {
        fs.writeFileSync(settingsPath, JSON.stringify(settings));
        return true;
    } catch (error) {
        console.error('Failed to save settings:', error);
        return false;
    }
});

// Native Dictionary Lookup IPC
ipcMain.handle('lookup-dictionary', async (event, word) => {
    return new Promise((resolve) => {
        const executablePath = path.join(__dirname, 'dict_lookup');
        execFile(executablePath, [word], (error, stdout, stderr) => {
            if (error) {
                console.error('Dictionary lookup error:', error);
                resolve({ error: error.message });
                return;
            }
            try {
                const results = JSON.parse(stdout);
                resolve(results);
            } catch (e) {
                console.error('Failed to parse dictionary JSON:', e);
                resolve({ error: 'Failed to parse dictionary results' });
            }
        });
    });
});

// History JSON helpers (Removed translate and translate-sentence)

// History JSON helpers
function readHistoryJson() {
    try {
        if (fs.existsSync(historyJsonPath)) {
            return JSON.parse(fs.readFileSync(historyJsonPath, 'utf8'));
        }
    } catch (e) { }
    return [];
}
function writeHistoryJson(data) {
    fs.writeFileSync(historyJsonPath, JSON.stringify(data, null, 2));
}

ipcMain.handle('save-history-json', (event, record) => {
    try {
        const history = readHistoryJson();
        // Avoid duplicates by matching text+langPair
        const existingIdx = history.findIndex(
            h => h.original === record.original && h.sourceLang === record.sourceLang && h.targetLang === record.targetLang
        );
        if (existingIdx !== -1) {
            // Move to front, keep pinned status, update content
            const existing = history.splice(existingIdx, 1)[0];
            history.unshift({ ...record, pinned: existing.pinned || false, date: new Date().toISOString() });
        } else {
            history.unshift({ ...record, pinned: false, date: new Date().toISOString() });
        }
        // Keep max 200 entries
        if (history.length > 200) history.pop();
        writeHistoryJson(history);
        return true;
    } catch (e) {
        console.error('Failed to save history JSON:', e);
        return false;
    }
});

ipcMain.handle('get-history-json', () => {
    return readHistoryJson();
});

ipcMain.handle('pin-history', (event, { original, sourceLang, targetLang }) => {
    try {
        const history = readHistoryJson();
        const idx = history.findIndex(
            h => h.original === original && h.sourceLang === sourceLang && h.targetLang === targetLang
        );
        if (idx !== -1) {
            history[idx].pinned = !history[idx].pinned;
            writeHistoryJson(history);
            return history[idx].pinned;
        }
        return false;
    } catch (e) {
        return false;
    }
});

// CSV IPC
const getCsvWriter = (sourceLang, targetLang) => {
    let baseDir = userDataPath;
    try {
        if (fs.existsSync(settingsPath)) {
            const data = JSON.parse(fs.readFileSync(settingsPath, 'utf8'));
            if (data.csvDir) {
                baseDir = data.csvDir;
            }
        }
    } catch (e) { }

    const filename = `history_${sourceLang}_${targetLang}.csv`;
    const currentHistoryPath = path.join(baseDir, filename);

    const exists = fs.existsSync(currentHistoryPath);
    return createObjectCsvWriter({
        path: currentHistoryPath,
        header: [
            { id: 'original', title: sourceLang },
            { id: 'translated', title: targetLang }
        ],
        append: exists
    });
};

ipcMain.handle('save-history', async (event, record) => {
    try {
        const writer = getCsvWriter(record.sourceLang, record.targetLang);
        await writer.writeRecords([
            {
                original: record.original,
                translated: record.translated
            }
        ]);
        return true;
    } catch (error) {
        console.error('Failed to save to CSV:', error);
        return false;
    }
});

// Window resize
ipcMain.handle('resize-window', (event, { width, height }) => {
    if (mainWindow) {
        const primaryDisplay = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
        const { width: screenWidth, height: screenHeight, x: screenX, y: screenY } = primaryDisplay.workArea;

        const maxWindowHeight = Math.floor(screenHeight * 0.95);
        const targetHeight = Math.min(height + 25, maxWindowHeight);

        // Update size
        mainWindow.setSize(width, targetHeight, true);

        // Center the window with the new size on the current display
        const centerX = screenX + Math.floor((screenWidth - width) / 2);
        const centerY = screenY + Math.floor((screenHeight - targetHeight) / 2);
        mainWindow.setPosition(centerX, centerY, true);
    }
});

ipcMain.handle('hide-window', () => {
    if (mainWindow) {
        mainWindow.hide();
    }
});

ipcMain.handle('select-directory', async () => {
    if (!mainWindow) return null;
    const { canceled, filePaths } = await dialog.showOpenDialog(mainWindow, {
        properties: ['openDirectory', 'createDirectory']
    });
    if (canceled || filePaths.length === 0) {
        return null;
    }
    return filePaths[0]; // Return the selected directory path
});
