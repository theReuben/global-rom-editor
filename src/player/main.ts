/** The finished game: loads game.pack from beside this page and runs it. */
import { Game, type SaveStore } from '../engine/game'
import { internet, network, tabs, type Door, type ShellLink } from '../engine/link'
import { unpackProject } from '../engine/pack'
import { VIEWS } from '../engine/project'
import { fitCanvas } from './fit'

declare global {
  interface Window {
    /** Provided by the desktop shell. */
    gameShell?: { readSave(): Promise<string | null>; writeSave(json: string): Promise<void>; quit(): void; fullscreen(): void; link?: ShellLink; copy?(text: string): Promise<boolean>; paste?(): Promise<string> }
    __game?: Game
  }
}

async function load() {
  const res = await fetch('./game.pack').catch(() => null)
  const type = res?.headers.get('content-type') ?? ''
  if (res?.ok && !type.includes('html')) return unpackProject(new Uint8Array(await res.arrayBuffer()))
  if (!import.meta.env.DEV) throw new Error('game.pack is missing. Put it next to the game and start again.')
  const s = await import('../starter')
  return { project: s.starterProject('Fernwick Tales'), assets: await (await import('../starter/files')).starterAssets() }
}

/** Ways to reach a friend: this network or browser, and the internet. */
function doorway(): Door | undefined {
  const shell = window.gameShell, near = shell?.link ? network(shell.link) : tabs()
  const far = internet({
    copy: async (text) => { if (shell?.copy) return shell.copy(text); try { await navigator.clipboard.writeText(text); return true } catch { return window.prompt('Copy this code:', text) !== null } },
    paste: async () => { if (shell?.paste) return shell.paste(); try { return await navigator.clipboard.readText() } catch { return window.prompt('Paste the code here:') ?? '' } },
  })
  return near ? { ...near, far } : undefined
}

async function boot() {
  const { project, assets } = await load()
  document.title = project.title
  const key = `save:${project.id}`
  const shell = window.gameShell
  const save: SaveStore = {
    read: async () => { const t = shell ? await shell.readSave() : localStorage.getItem(key); return t ? JSON.parse(t) : null },
    write: async (s) => { const t = JSON.stringify(s); if (shell) await shell.writeSave(t); else localStorage.setItem(key, t) },
  }
  const canvas = document.querySelector('canvas')!
  fitCanvas(canvas, document.body, VIEWS[project.view])
  const game = new Game(project, assets, canvas, { save, door: doorway(), loud: !!shell, onQuit: shell ? () => shell.quit() : undefined, onError: fail })
  window.__game = game
  window.addEventListener('keydown', (e) => {
    if (e.key === 'F11' || (e.key === 'Enter' && e.altKey)) { e.preventDefault(); if (shell) shell.fullscreen(); else void (document.fullscreenElement ? document.exitFullscreen() : document.body.requestFullscreen()) }
  })
  game.start()
}

function fail(e: unknown) {
  const p = document.createElement('p')
  p.setAttribute('role', 'alert')
  p.textContent = `The game stopped: ${e instanceof Error ? e.message : String(e)}`
  document.body.append(p)
}
boot().catch(fail)
