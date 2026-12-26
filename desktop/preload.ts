import { contextBridge, ipcRenderer } from 'electron'
const call = (name: string) => (...a: unknown[]) => ipcRenderer.invoke(name, ...a)
contextBridge.exposeInMainWorld('studioDesktop', {
  platform: process.platform,
  list: call('list'), load: call('load'), save: call('save'), remove: call('remove'), reveal: call('reveal'),
  targets: call('targets'), exportGame: call('export'), showFile: call('showFile'),
  libraryList: call('libraryList'), libraryLoad: call('libraryLoad'), librarySave: call('librarySave'), libraryRemove: call('libraryRemove'),
  approved: call('approved'), downloadExpansion: call('downloadExpansion'),
  onClosing: (f: () => Promise<boolean>) => { ipcRenderer.on('closing', async () => { if (await f()) ipcRenderer.send('close-now') }) },
  onProgress: (f: (t: string) => void) => { const h = (_: unknown, t: string) => f(t); ipcRenderer.on('progress', h); return () => { ipcRenderer.off('progress', h) } },
})
