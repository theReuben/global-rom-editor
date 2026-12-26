/**
 * Two copies of a game talking over the home network. Nothing listens until
 * the player chooses to wait for a friend, only one friend can come in, and
 * all that is ever passed on is lines of text for the page to check.
 */
import { createSocket, type Socket as Udp } from 'node:dgram'
import { createServer, connect, type Server, type Socket } from 'node:net'
import { networkInterfaces } from 'node:os'

/** Where a waiting game listens for "is anyone there?"; the first free one is used. */
const HALLS = [47831, 47832, 47833]
const LINE = 256 * 1024

export const mine = () => Object.values(networkInterfaces()).flatMap((l) => l ?? []).filter((a) => a.family === 'IPv4' && !a.internal)
const around = () => ['127.0.0.1', '255.255.255.255', ...mine().map((a) => { const m = a.netmask.split('.').map(Number); return a.address.split('.').map((n, i) => (Number(n) & m[i]) | (~m[i] & 255)).join('.') })]

export class Line {
  private server: Server | null = null
  private hall: Udp | null = null
  private friend: Socket | null = null
  constructor(private tell: (what: 'open' | 'text' | 'closed', text: string) => void) {}

  /** Waits for a friend; says where they can find us. */
  async host(game: string, name: string): Promise<string> {
    this.close()
    const server = (this.server = createServer((s) => {
      // The first line has to name the same game, before anything else happens.
      if (this.friend) { s.destroy(); return }
      this.listen(s, (first) => {
        if (this.friend || first !== `friends ${game}`) { s.destroy(); return false }
        this.friend = s
        s.write('welcome\n')
        this.quiet()
        this.tell('open', '')
        return true
      })
    }))
    const port = await new Promise<number>((ok, no) => { server.once('error', no); server.listen(0, () => ok((server.address() as { port: number }).port)) })
    await this.answer(game, name.slice(0, 24), port)
    const at = mine()[0]?.address
    return at ? `${at}:${port}` : ''
  }
  private async answer(game: string, name: string, port: number) {
    for (const hall of HALLS) {
      const u = createSocket('udp4')
      const ok = await new Promise<boolean>((done) => { u.once('error', () => done(false)); u.bind(hall, () => done(true)) })
      if (!ok) { u.close(); continue }
      u.on('error', () => {})
      u.on('message', (m, from) => { if (m.length < 300 && m.toString() === `friends? ${game}`) u.send(JSON.stringify({ friends: game, name, port }), from.port, from.address) })
      this.hall = u
      return
    }
  }
  /** Asks the network who is waiting to play this game. */
  async find(game: string): Promise<{ name: string; at: string }[]> {
    const u = createSocket('udp4'), found = new Map<string, { name: string; at: string }>(), own = new Set(mine().map((a) => a.address))
    u.on('error', () => {})
    u.on('message', (m, from) => {
      try {
        const x = JSON.parse(m.subarray(0, 600).toString())
        if (x.friends !== game || !Number.isInteger(x.port) || x.port < 1 || x.port > 65535) return
        // This computer answers under several addresses.
        const at = `${own.has(from.address) ? '127.0.0.1' : from.address}:${x.port}`
        if (found.size < 30) found.set(at, { name: String(x.name).slice(0, 24), at })
      } catch { /* not for us */ }
    })
    await new Promise<void>((ok) => u.bind(0, () => ok()))
    u.setBroadcast(true)
    const ask = () => { for (const a of new Set(around())) for (const hall of HALLS) u.send(`friends? ${game}`, hall, a, () => {}) }
    ask()
    const again = setTimeout(ask, 500)
    await new Promise((ok) => setTimeout(ok, 1300))
    clearTimeout(again)
    u.close()
    return [...found.values()]
  }
  async join(game: string, at: string): Promise<void> {
    this.close()
    const m = /^(\d{1,3}(?:\.\d{1,3}){3}):(\d{1,5})$/.exec(at.trim())
    if (!m || Number(m[2]) > 65535) throw new Error('That is not an address.')
    const s = connect({ host: m[1], port: Number(m[2]) })
    await new Promise<void>((ok, no) => {
      const late = setTimeout(() => { s.destroy(); no(new Error('No answer')) }, 5000)
      s.once('error', (e) => { clearTimeout(late); no(e) })
      s.once('close', () => { clearTimeout(late); no(new Error('Closed')) })
      s.once('connect', () => s.write(`friends ${game}\n`))
      this.listen(s, (first) => { clearTimeout(late); if (first !== 'welcome') { s.destroy(); return false } this.friend = s; this.tell('open', ''); ok(); return true })
    })
  }
  private listen(s: Socket, first: (line: string) => boolean) {
    let held = '', met = false
    s.setEncoding('utf8'); s.setNoDelay(true); s.setKeepAlive(true, 5000)
    const lone = setTimeout(() => { if (!met) s.destroy() }, 5000)
    s.on('error', () => {})
    s.on('data', (d: string) => {
      held += d
      for (let i = held.indexOf('\n'); i >= 0; i = held.indexOf('\n')) {
        const line = held.slice(0, i)
        held = held.slice(i + 1)
        if (met) this.tell('text', line)
        else if (first(line)) { met = true; clearTimeout(lone) } else return
      }
      if (held.length > LINE) s.destroy()
    })
    s.on('close', () => { clearTimeout(lone); if (this.friend === s) { this.friend = null; this.tell('closed', '') } })
  }
  send(text: string) { if (text.length < LINE && !text.includes('\n')) this.friend?.write(`${text}\n`) }
  /** Stops waiting, but keeps talking to whoever came. */
  private quiet() { this.server?.close(); this.server = null; this.hall?.close(); this.hall = null }
  close() { this.quiet(); const f = this.friend; this.friend = null; f?.end() }
}
