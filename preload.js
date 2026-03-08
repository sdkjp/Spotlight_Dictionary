const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
    getSettings: () => ipcRenderer.invoke('get-settings'),
    saveSettings: (settings) => ipcRenderer.invoke('save-settings', settings),
    setApiKey: (apiKey) => ipcRenderer.invoke('set-api-key', apiKey),
    lookupDictionary: (word) => ipcRenderer.invoke('lookup-dictionary', word),
    saveHistory: (record) => ipcRenderer.invoke('save-history', record),
    saveHistoryJson: (record) => ipcRenderer.invoke('save-history-json', record),
    getHistoryJson: () => ipcRenderer.invoke('get-history-json'),
    pinHistory: (params) => ipcRenderer.invoke('pin-history', params),
    resizeWindow: (size) => ipcRenderer.invoke('resize-window', size),
    hideWindow: () => ipcRenderer.invoke('hide-window'),
    onLanguageSwap: (callback) => ipcRenderer.on('swap-language', () => callback()),
    selectDirectory: () => ipcRenderer.invoke('select-directory')
});
