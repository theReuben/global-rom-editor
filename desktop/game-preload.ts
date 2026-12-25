import { contextBridge, ipcRenderer } from 'electron'
contextBridge.exposeInMainWorld('gameShell', {
  readSave: () => ipcRenderer.invoke('read'),
  writeSave: (json: string) => ipcRenderer.invoke('write', json),
  quit: () => ipcRenderer.send('quit'),
  fullscreen: () => ipcRenderer.send('fullscreen'),
})
