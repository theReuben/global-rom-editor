/** Serves a folder on app://local/, so pages load like a website but offline. */
import { app, protocol, session } from 'electron'
import { readFile } from 'node:fs/promises'
import { extname, join, normalize, sep } from 'node:path'

const MIME: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.pack': 'application/octet-stream' }
const CSP = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; media-src 'self' blob:; connect-src 'self' blob: data:; object-src 'none'; frame-src 'none'"

/** Must run before the app is ready. */
export const registerScheme = () => protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } }])
/** Stops the browser engine phoning home for dictionaries and components. */
export const offline = () => { app.commandLine.appendSwitch('disable-component-update'); app.commandLine.appendSwitch('disable-background-networking') }
export const quiet = () => { session.defaultSession.setSpellCheckerEnabled(false); session.defaultSession.setSpellCheckerLanguages([]) }

export function serve(folder: string) {
  protocol.handle('app', async (req) => {
    const path = normalize(join(folder, decodeURIComponent(new URL(req.url).pathname)))
    if (!path.startsWith(folder + sep)) return new Response('', { status: 403 })
    try { return new Response(new Uint8Array(await readFile(path)), { headers: { 'content-type': MIME[extname(path)] ?? 'application/octet-stream', 'content-security-policy': CSP } }) } catch { return new Response('', { status: 404 }) }
  })
}
