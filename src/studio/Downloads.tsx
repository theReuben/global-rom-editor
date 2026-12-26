/** Links to the desktop studio, shown when this one is running in a browser. */
import { version as VERSION } from '../../package.json'

const REPO = 'https://github.com/theReuben/global-rom-editor/releases'
const FILES = [
  { id: 'win', name: 'Windows', file: 'Game-Studio-Windows.exe' },
  { id: 'mac', name: 'Mac (M1 or newer)', file: 'Game-Studio-Mac-arm64.dmg' },
  { id: 'intel', name: 'Mac (Intel)', file: 'Game-Studio-Mac-x64.dmg' },
  { id: 'linux', name: 'Linux', file: 'Game-Studio-Linux.AppImage' },
]
export const downloadUrl = (file: string, version = VERSION) => `${REPO}/download/v${version}/${file}`

/** The visitor's system, or null on phones and anything else that can't run it. */
export function systemOf(agent: string): string | null {
  if (/android|iphone|ipad|mobile|cros/i.test(agent)) return null
  return /windows/i.test(agent) ? 'win' : /mac os/i.test(agent) ? 'mac' : /linux/i.test(agent) ? 'linux' : null
}

export function Downloads() {
  if (window.studioDesktop) return null
  const mine = systemOf(navigator.userAgent)
  return <section className="downloads" aria-labelledby="downloads"><h2 id="downloads">Get the desktop app</h2>
    <p className="hint">It works without internet, and turns your game into an app for Windows, Mac or Linux.</p>
    <div className="row">{[...FILES].sort((a, b) => Number(b.id === mine) - Number(a.id === mine)).map((f) => <a key={f.id} className={`btn ${f.id === mine ? '' : 'quiet'}`} href={downloadUrl(f.file)}>{f.name}</a>)}</div>
    <p className="hint">This is an early test version, so your computer will ask if you trust it. <a href={`${REPO}/tag/v${VERSION}`} target="_blank" rel="noreferrer">How to open it</a></p>
  </section>
}
