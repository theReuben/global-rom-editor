import { contextBridge, ipcRenderer } from 'electron'
contextBridge.exposeInMainWorld('gameShell', {
  readSave: () => ipcRenderer.invoke('read'),
  writeSave: (json: string) => ipcRenderer.invoke('write', json),
  quit: () => ipcRenderer.send('quit'),
  link: {
    host: (game: string, name: string) => ipcRenderer.invoke('link-host', game, name),
    find: (game: string) => ipcRenderer.invoke('link-find', game),
    join: (game: string, at: string) => ipcRenderer.invoke('link-join', game, at),
    send: (text: string) => ipcRenderer.send('link-send', text),
    close: () => ipcRenderer.send('link-close'),
    on: (f: (what: string, text: string) => void) => { ipcRenderer.on('link', (_e, what: string, text: string) => f(what, text)) },
  },
  copy: (text: string) => ipcRenderer.invoke('copy', text),
  paste: () => ipcRenderer.invoke('paste'),
  fullscreen: () => ipcRenderer.send('fullscreen'),
})
