/**
 * Runs a project. The same class powers "Play" in the editor and the
 * exported app, so what you test is what you ship.
 *
 * Scripts, menus and battles are plain async functions that wait on
 * `frame()`; drawing is a stack of overlays above the world.
 */
import { GameDex } from './battle/dex'
import { createMon, evolveMon, healMon, monName, monStats, type Mon } from './battle/mon'
import { companions, type Around } from './evolution'
import type { BattleSetup, Result } from './battle/session'
import { BattleScene } from './battle/scene'
import { Sound } from './audio'
import { Events } from './events'
import { wear } from './art'
import { drawText, wrapText } from './font'
import { drawShot, openingFiles, openingLength, shotAt } from './opening'
import { Images, spriteFrame } from './images'
import { Input, type Button } from './input'
import { drawGate } from './gates'
import { careCost, comeHome, fondness, grownLevel, layEgg, nurseryStep } from './nursery'
import { openSaves, type SaveFile } from './saves'
import { FIELD_MOVES, isWater, joins, cellSlot, cellTile, DELTA, kindAt, LAYERS, musicFor, OPPOSITE, TILE, VIEWS, walkBlocks, type Assets, walkerOf, type Below, type Block, type CharacterObject, type CharacterSprite, type Dir, type Evolution, type FieldMove, type GameMap, type Item, type LayerName, type MapObject, type Project, type TileKind, type Tileset, type Trainer, type Weather } from './project'
import { BATTLE_WEATHER, drawWeather, lightAt, multiply } from './sky'
import { landingOf } from './region'
import { hallOfFame, playerCard, pokedex, regionMap } from './screens'
import { addItem, adoptState, amountOf, count, front, holds, dayTime, hourOf, newState, obtain, type GameState } from './state'
import { playTogether } from './friends'
import type { Door } from './link'
import { contacts, incoming, phoneBook } from './phone'
import { enterMaze, leaveMaze, nextFloor, series, atLevel, type SeriesBlock } from './series'
import { UI, panel, frameOf, shade, dress, TYPE_COLORS } from './ui'
import { entity, World, type Entity } from './world'

export interface SaveStore { read(): Promise<unknown>; write(s: SaveFile): Promise<void> }
export interface PlayOptions {
  /** Shortcuts for the maker while testing; may change at any time. */
  testing?: { ghost: boolean; calm: boolean }
  save: SaveStore | null
  /** Skips the title screen and starts here (used by "Play from here"). */
  from?: { map: string; x: number; y: number }
  /** Hands the tester a Pokémon when starting mid-game. */
  testParty?: boolean
  /** Sound may start before a key is pressed. */
  loud?: boolean
  onQuit?: () => void
  /** The way to reach other people playing the same game. */
  door?: Door
  onError?: (e: unknown) => void
  random?: () => number
}

class Stopped extends Error {}
export const WALK = 16, RUN = 8, RIDE = 5

export class Game {
  readonly W: number
  readonly H: number
  readonly c: CanvasRenderingContext2D
  readonly input: Input
  readonly images: Images
  readonly sound: Sound
  readonly ui: UI
  readonly gd: GameDex
  s: GameState
  world!: World
  ticks = 0
  /** Test hook: ticks per frame. */
  speed = 1
  battleSpeed = 1

  private buffer = document.createElement('canvas')
  private waiters: { go: () => void; stop: (e: Error) => void }[] = []
  private overlays: (() => void)[] = []
  private raf = 0
  private last = 0
  private debt = 0
  private dead = false
  busy = true
  inWorld = false
  private fade = 0
  private fadeColor = '0,0,0'
  private banner = { text: '', t: 0 }
  readonly random: () => number
  readonly events = new Events(this)

  private saves: SaveFile = openSaves(null)
  private slot = 0
  readonly p: Project
  constructor(project: Project, readonly assets: Assets, private canvas: HTMLCanvasElement, private o: PlayOptions) {
    // Mazes come and go as maps of their own.
    const p = (this.p = { ...project, maps: { ...project.maps } })
    const v = VIEWS[p.view]
    this.W = v.w; this.H = v.h
    this.buffer.width = v.w; this.buffer.height = v.h
    this.c = this.buffer.getContext('2d')!
    this.c.imageSmoothingEnabled = false
    this.input = new Input(window)
    this.images = new Images(assets)
    this.sound = new Sound(p, assets)
    this.gd = new GameDex(p)
    this.ui = new UI(this)
    dress(p.look)
    this.s = newState(p)
    this.random = o.random ?? Math.random
    window.addEventListener('keydown', this.unlock)
    window.addEventListener('pointerdown', this.unlock)
  }
  private unlock = () => this.sound.unlock()

  start() {
    this.last = performance.now()
    const loop = async (now: number) => {
      if (this.dead) return
      this.debt = Math.min(5, this.debt + ((now - this.last) / 1000) * 60)
      this.last = now
      let n = Math.floor(this.debt + 0.05)
      this.debt -= n
      n *= this.speed
      while (n-- > 0 && !this.dead) {
        this.tick()
        // Let everything waiting on this tick react before the next one.
        if (n > 0) await new Promise<void>((r) => { const m = new MessageChannel(); m.port1.onmessage = () => { m.port1.close(); r() }; m.port2.postMessage(0) })
      }
      if (this.dead) return
      this.render()
      this.raf = requestAnimationFrame(loop)
    }
    this.raf = requestAnimationFrame(loop)
    void this.main().catch((e) => {
      if (e instanceof Stopped) return
      console.error(e)
      this.o.onError?.(e)
    })
  }
  stop() {
    if (this.dead) return
    this.dead = true
    cancelAnimationFrame(this.raf)
    window.removeEventListener('keydown', this.unlock)
    window.removeEventListener('pointerdown', this.unlock)
    this.input.dispose()
    this.sound.dispose()
    for (const w of this.waiters.splice(0)) w.stop(new Stopped())
  }

  frame(): Promise<void> {
    if (this.dead) return Promise.reject(new Stopped())
    return new Promise((go, stop) => this.waiters.push({ go, stop }))
  }
  async wait(frames: number) { for (let i = 0; i < frames; i++) await this.frame() }
  overlay(draw: () => void): () => void {
    this.overlays.push(draw)
    return () => { const i = this.overlays.lastIndexOf(draw); if (i >= 0) this.overlays.splice(i, 1) }
  }
  fill(t: string) {
    const { s } = this
    return t.replace(/\{player\}/gi, s.name).replace(/\{seen\}/gi, () => String(Object.keys(s.seen).length)).replace(/\{caught\}/gi, () => String(Object.keys(s.owned).length)).replace(/\{time\}/gi, () => { const h = dayTime(s); return `${String(Math.floor(h)).padStart(2, '0')}:${String(Math.floor((h % 1) * 60)).padStart(2, '0')}` }).replace(/\{money\}/gi, String(s.money)).replace(/\{lead\}/gi, () => { const m = front(s) ?? s.party[0]; return m ? monName(this.p, m) : 'your partner' })
      .replace(/\{size(?::([^}]+))?\}/g, (_, id) => `${(amountOf(s, id ? 'var' : 'size', id) / 1000).toFixed(2)} m`).replace(/\{var:([^}]+)\}/g, (_, id) => String(s.vars[id] ?? 0)).replace(/\{text:([^}]+)\}/g, (_, id) => s.texts[id] || this.p.texts?.[id] || '…')
  }

  private tick() {
    this.ticks++
    this.s.seconds += 1 / 60
    this.input.tick()
    if (this.inWorld) this.moveEntities()
    if (this.banner.t > 0) this.banner.t--
    for (const w of this.waiters.splice(0)) w.go()
  }

  /** What a type is called and its colour. */
  kind(type: string): [string, string] {
    const own = this.p.types?.find((t) => t.id === type)
    return [own?.name ?? type, own?.color ?? TYPE_COLORS[type] ?? '#888888']
  }

  /* ---------------------------------------------------------- main flow */

  private async main() {
    const { p, o } = this
    await wear(p, this.images, this.assets)
    await this.images.all([
      ...Object.values(p.tilesets).map((t) => t.image), ...[p.start.sprite, ...(p.start.looks ?? []), ...Object.values(p.maps).flatMap((m) => m.objects.map((x) => (x.kind === 'character' ? [x.sprite, ...(x.looks ?? []).map((l) => l.sprite)] : [])).flat())].map((id) => p.characters[id]?.image), ...Object.values(p.items).flatMap((i) => [i.icon, p.characters[i.grows?.sprite ?? '']?.image, i.effect.kind === 'decor' ? p.characters[i.effect.sprite]?.image : undefined]),
    ])
    if (o.from) {
      this.s = newState(p, { ...o.from })
      this.s.rest = { ...o.from, dir: 'down' }
      if (o.testParty && !this.s.party.length) {
        const first = Object.values(p.species).find((s) => s.learnset.length)
        if (first) obtain(this.s, createMon(p, first.id, 15, this.gd.ppOf))
      }
      await this.field()
      return
    }
    if (p.opening?.shots.length) await this.opening()
    for (;;) {
      const fresh = await this.title()
      await this.field(fresh)
    }
  }

  /** Plays once when the game starts. Any button goes straight to the title. */
  private async opening() {
    const { p } = this, o = p.opening!, all = openingLength(o)
    this.inWorld = false
    await this.images.all(openingFiles(p, o))
    if (this.o.loud) this.sound.unlock()
    // The game's own clock, set right by the music's when that can be heard.
    let t = 0, on = -1
    this.sound.music(o.music)
    const since = this.sound.clock, close = this.overlay(() => { const s = shotAt(o, t); if (s) drawShot(this.c, this.W, this.H, p, this.images, s.shot, s.at); else { this.c.fillStyle = '#000'; this.c.fillRect(0, 0, this.W, this.H) } })
    try {
      while (t < all) {
        await this.frame()
        t += 1 / 60
        const now = this.sound.clock
        if (since !== null && now !== null && this.speed === 1 && Math.abs(now - since - t) > 0.08) t = now - since
        const s = shotAt(o, t)
        if (s && s.index !== on) { on = s.index; if (s.shot.sound) this.sound.play(s.shot.sound) }
        if (['a', 'b', 'start'].some((k) => this.input.hit(k as 'a'))) break
      }
      this.input.swallow()
    } finally { close() }
  }

  private async title() {
    const { p, ui } = this
    let fresh = false
    this.inWorld = false
    this.sound.music(musicFor(this.p, 'title'))
    this.saves = openSaves(await this.o.save?.read().catch(() => null))
    this.input.setKeys(this.saves.keys)
    const { slots } = this.saves, saved = slots.some(Boolean)
    const label = (x: GameState | null) => (x ? `${x.name}  ${Object.keys(x.owned).length ? `Pokédex ${Object.keys(x.owned).length}  ` : ''}${Math.floor(x.seconds / 3600)}:${String(Math.floor(x.seconds / 60) % 60).padStart(2, '0')}` : 'Empty')
    const which = (disabled?: boolean[]) => ui.choose(slots.map(label), { x: 20, w: this.W - 40, y: Math.round(this.H / 2 - 30), initial: this.saves.last, disabled })
    const mons = Object.values(p.species).slice(0, 12)
    const art = p.look?.title
    await this.images.all([...mons.map((s) => s.sprites.front), art ?? ''])
    const lines = wrapText(p.title, Math.floor(this.W / 2) - 12)
    const close = this.overlay(() => {
      ui.screen('#5c94d0')
      const cover = this.images.get(art)
      if (cover) {
        const k = Math.max(this.W / cover.width, this.H / cover.height), w = this.W / k, h = this.H / k
        this.c.drawImage(cover, (cover.width - w) / 2, (cover.height - h) / 2, w, h, 0, 0, this.W, this.H)
        if (p.look?.titleHasName) return
      } else mons.slice(0, 3).forEach((s, i) => {
        const img = this.images.get(s.sprites.front)
        if (!img) return
        const f = frameOf(img), x = this.W / 2 + (i - 1) * 62
        this.c.drawImage(img, 0, 0, f.w, f.h, Math.round(x - f.w / 2), Math.round(this.H * 0.68 - this.images.baseline(s.sprites.front) + Math.sin(this.ticks / 30 + i) * 2), f.w, f.h)
      })
      lines.slice(0, 2).forEach((l, i) => drawText(this.c, l, this.W / 2, 16 + i * 20 + (lines.length > 1 ? 0 : 8), { align: 'center', scale: 2, color: '#fffdf4', shadow: '#28406c' }))
      if (p.author) drawText(this.c, `by ${p.author}`, this.W / 2, this.H - 12, { align: 'center', color: '#fff', shadow: '#3c6498' })
    })
    try {
      const press = this.overlay(() => { if (Math.floor(this.ticks / 28) % 2) drawText(this.c, 'Press Z or Enter', this.W / 2, this.H - 32, { align: 'center', color: '#fff', shadow: '#28406c' }) })
      while (!this.input.hit('a') && !this.input.hit('start')) await this.frame()
      press()
      this.input.swallow()
      this.sound.play('select')
      const items = [...(saved ? ['Continue'] : []), 'New game', 'Controls', 'Credits', ...(this.o.onQuit ? ['Quit'] : [])]
      let i = 0
      for (;;) {
        i = await ui.choose(items, { initial: i, x: this.W / 2 - 50, y: Math.round(this.H / 2 - items.length * 8 + 4), w: 100, cancel: false })
        if (items[i] === 'Quit') { this.o.onQuit!(); continue }
        if (items[i] === 'Controls') { await this.controls(); continue }
        if (items[i] === 'Credits') { await this.page(p.title, [...(p.author ? [`Made by ${p.author}`, ''] : []), ...p.credits.flatMap((c) => [`{${c.what}`, c.who, ''])]); continue }
        if (items[i] === 'Continue') {
          let k = slots.findIndex(Boolean)
          if (slots.filter(Boolean).length > 1) {
            k = await which(slots.map((x) => !x))
            if (k < 0) continue
            if (!slots[k]) { await ui.say('Nothing is saved there.'); continue }
          }
          this.slot = k
          this.s = adoptState(p, structuredClone(slots[k]!))
          break
        }
        const free = slots.findIndex((x) => !x)
        if (free >= 0) this.slot = free
        else {
          await ui.say('All three files are full. Which should the new game replace?', { hold: true })
          const k = await which()
          ui.drop()
          if (k < 0 || !(await ui.ask(`Replace ${slots[k]!.name}'s game when you save?`))) continue
          this.slot = k
        }
        const name = await ui.typeName('What is your name?', p.start.name)
        const looks = (p.start.looks ?? []).filter((id) => p.characters[id])
        const sprite = looks.length > 1 ? looks[await ui.pickLook(looks)] : p.start.sprite
        this.s = newState(p, { name, sprite })
        fresh = true
        break
      }
      this.sound.setVolume(this.s.options)
      await this.fadeTo(1)
    } finally { close() }
    return fresh
  }

  private async field(fresh = false) {
    this.overlays = []
    this.stage = { veil: 0, color: '0,0,0', shake: 0, flash: 0, cam: [0, 0], picture: '' }
    const pl = entity('player', this.s.x, this.s.y, this.s.dir)
    pl.high = !!this.s.high
    this.world = new World(this.p, this.s, pl)
    this.inWorld = true
    this.busy = false
    this.quit = false
    await this.prepare()
    const intro = fresh && this.p.events?.[this.p.start.intro ?? '']
    if (intro) {
      this.stage.veil = 1
      this.fade = 0
      await this.scene(() => this.run(intro.script, null))
    } else void this.fadeTo(0).catch(() => {})
    this.arrive()
    let turning = 0
    while (!this.quit) {
      await this.frame()
      const { input, world } = this
      const me = world.player
      if (me.mv) continue
      if (this.next) { await this.scene(() => this.follow()); continue }
      if (this.arrived) { this.arrived = false; if (await this.welcome()) continue }
      if (input.hit('start')) { input.swallow(); await this.scene(() => this.menu()); continue }
      if (this.pull) { const d = this.pull; this.pull = null; await this.step(d, true); continue }
      if (input.hit('a')) { input.swallow(); await this.interact(); continue }
      const dir = input.dir
      if (!dir) { turning = 0; continue }
      // A quick tap turns on the spot; holding walks.
      if (me.dir !== dir && !this.walked) { me.dir = dir; turning = 5; this.walked = false; continue }
      if (turning > 0) { turning--; continue }
      await this.step(dir)
    }
    this.sound.music('')
  }
  private cam = { x: 0, y: 0 }
  private quit = false
  private arrived = false
  /** Events on this map that have had their turn since the player came. */
  private greeted = new Set<string>()
  /** Events that play by themselves on coming to a map. */
  private async welcome(): Promise<boolean> {
    const { world, s } = this
    for (const o of world.map.objects) {
      if (o.kind !== 'trigger' || o.when !== 'arrive' || !o.script.length || !holds(s, o.showIf) || s.done[world.key(o)] || this.greeted.has(o.id)) continue
      this.greeted.add(o.id)
      if (o.once) s.done[world.key(o)] = true
      await this.scene(() => this.run(o.script, null))
      return true
    }
    return false
  }
  /** Sets the map up while nobody can see it. */
  async prepare() {
    const { world, s } = this
    for (const o of world.map.objects) if (o.kind === 'trigger' && o.when === 'before' && o.script.length && !s.done[world.key(o)] && holds(s, o.showIf)) {
      if (o.once) s.done[world.key(o)] = true
      await this.run(o.script, null)
    }
  }
  private walked = false
  /** The ground is about to carry the player this way. */
  private pull: Dir | null = null

  private async step(dir: Dir, carried = false) {
    const { world, input } = this
    const me = world.player
    if (!carried || !world.spinning) me.dir = dir
    const mat = world.objectAt(me.x, me.y, 'door')
    if (mat?.kind === 'door' && mat.exit === dir && mat.to && !carried) return this.scene(() => this.useDoor(mat))
    let r = world.tryStep(me, dir)
    if (r.kind === 'blocked' && this.o.testing?.ghost) { const x = me.x + DELTA[dir][0], y = me.y + DELTA[dir][1]; if (x >= 0 && y >= 0 && x < world.map.w && y < world.map.h) r = { kind: 'ok', tile: 'floor' } }
    // Whatever carried you stops at a wall; now you choose again.
    if (carried && (r.kind === 'blocked' || r.kind === 'push')) { world.spinning = null; this.walked = false; return }
    if (r.kind === 'blocked') {
      this.sound.play('bump')
      if (this.s.clock && this.s.riding) this.s.clock.bumps++
      me.foot = me.foot ? 0 : 1
      await this.wait(14)
      return
    }
    const frames = carried ? RUN : this.s.riding ? RIDE : this.p.rules.running && (!this.p.rules.runAfter || this.s.switches[this.p.rules.runAfter]) && input.held('run') ? RUN : WALK
    if (r.kind === 'hop') { this.sound.play('hop'); world.begin(me, dir, 26, true) }
    else if (r.kind === 'push') {
      this.sound.play('bump')
      world.begin(r.e, dir, 20)
      await this.settle(r.e)
      return this.pushed(r.e)
    } else if (r.kind === 'cross') {
      world.begin(me, dir, frames)
      if (world.pal) { world.pal.x += r.x - me.x; world.pal.y += r.y - me.y }
      me.x = r.x; me.y = r.y; me.high = r.high
      world.enter(r.map.id)
      this.arrive()
      await this.prepare()
    } else {
      const afloat = world.wet(me)
      world.begin(me, dir, afloat ? RUN : frames)
      // Back on land with a hop.
      if (afloat && !world.wet(me)) { this.sound.play('hop'); me.mv!.hop = true; me.mv!.total = 18 }
    }
    // Spinning round and round, wherever you're headed.
    if (world.spinning) { const o: Dir[] = ['down', 'left', 'up', 'right']; me.dir = o[(o.indexOf(me.dir) + 1) % 4] }
    if (this.s.party[0]) this.s.party[0].steps = (this.s.party[0].steps ?? 0) + 1
    this.sync()
    await this.settle(me)
    // Keep going smoothly while a direction is held.
    this.walked = input.dir !== null
    await this.landed()
  }
  sync() { const m = this.world.player; Object.assign(this.s, { x: m.x, y: m.y, dir: m.dir, high: m.high || undefined }) }
  async settle(e: Entity) { while (e.mv) await this.frame() }

  /** A boulder has moved: it may drop down a hole, or press something. */
  private async pushed(e: Entity) {
    const { world, s } = this
    if (world.objectAt(e.x, e.y, 'door') && e.obj?.kind === 'character') {
      const o = e.obj
      this.sound.play('hop')
      e.shown = false; e.hidden = true
      s.gone[world.key(o)] = true
      return this.scene(() => this.run(o.script, null, world.key(o)))
    }
    const t = world.objectAt(e.x, e.y, 'trigger', 'push')
    if (t?.kind !== 'trigger' || !t.script.length || s.done[world.key(t)]) return
    if (t.once) s.done[world.key(t)] = true
    return this.scene(() => this.run(t.script, null, world.key(t)))
  }

  /** Everything that can happen on arriving at a new tile. */
  private async landed() {
    const { world } = this
    const me = world.player
    const ready = nurseryStep(this.p, this.s, this.random)
    const door = world.objectAt(me.x, me.y, 'door')
    if (door?.kind === 'door' && !door.exit && door.to) return this.scene(() => this.useDoor(door))
    // Walked in from next door: what the map does on arriving comes first, and may ready what's underfoot.
    if (this.arrived) { const was = [world.map.id, me.x, me.y].join(); while (await this.welcome()) if ([world.map.id, me.x, me.y].join() !== was) return }
    const t = world.objectAt(me.x, me.y, 'trigger')
    if (t?.kind === 'trigger' && t.script.length && !this.s.done[world.key(t)]) {
      if (t.once) this.s.done[world.key(t)] = true
      return this.scene(() => this.run(t.script, null, world.key(t)))
    }
    const z = this.s.maze
    if (z && me.x === z.exit.x && me.y === z.exit.y) return this.scene(() => nextFloor(this))
    if (this.s.safari && --this.s.safari.steps <= 0) return this.scene(() => this.leaveSafari())
    const caller = incoming(this)
    if (caller) return this.scene(caller)
    if (await this.giveWay()) return
    if ((this.pull = world.pull())) return
    if (ready) await this.scene(() => this.hatch())
    if (this.s.repel && !--this.s.repel) await this.scene(() => this.ui.say('The repellent wore off.'))
    if (!this.o.testing?.calm && this.s.party.some((m) => m.hp > 0)) {
      const seen = world.spotted()[0]
      if (seen) return this.scene(() => this.challenge(seen.e, seen.steps))
      const wild = world.rollEncounter(kindAt(this.p, world.map, me.x, me.y, me.high), this.random)
      if (wild) return this.scene(async () => {
        const two = this.random() * 100 < (this.p.rules.doubleWild ?? 0) ? world.rollEncounter(kindAt(this.p, world.map, me.x, me.y), this.random, true) : null
        await this.meet(wild, two)
      })
    }
  }

  /** Floor that can't hold the player. */
  private async giveWay(): Promise<boolean> {
    const { world } = this, me = world.player, i = me.y * world.map.w + me.x, k = kindAt(this.p, world.map, me.x, me.y, me.high)
    if (k !== 'thin' && k !== 'cracked') return false
    if (k === 'cracked' ? this.s.riding : !world.cracks.has(i)) { world.cracks.add(i); this.sound.play('bump'); if (k === 'thin' && world.map.cracks) { this.s.vars[world.map.cracks] = (this.s.vars[world.map.cracks] ?? 0) + 1; this.arrived = true } return false }
    world.cracks.add(i)
    const to = world.map.hole
    if (!to || !this.p.maps[to.map]) return false
    await this.scene(async () => {
      this.sound.play('hit')
      for (let t = 0; t < 20; t++) { this.lift = -t; me.dir = (['down', 'left', 'up', 'right'] as Dir[])[(t >> 2) % 4]; await this.frame() }
      me.hidden = true
      this.lift = 0
      await this.warp(this.below(to))
    })
    return true
  }
  /** The matching spot on the map above or below. */
  private below(b: Below) { const me = this.world.player; return { map: b.map, ...(b.at ? { x: b.at.x, y: b.at.y } : { x: me.x, y: me.y }), dir: me.dir } }

  /** Freezes the world while something plays out. */
  private async scene(f: () => Promise<unknown>) {
    this.busy = true
    this.walked = false
    try { await f(); if (this.s.maze?.over) await leaveMaze(this, false) } finally { this.busy = false; this.arrived = true; if (!this.quit) this.sync() }
  }

  arrive() {
    const m = this.world.map
    if (m.indoor) this.s.riding = false
    this.banner = m.name && !m.indoor ? { text: m.name, t: 130 } : { text: '', t: 0 }
    this.sound.music(m.music)
    if (!m.indoor && m.backdrop !== 'cave') { this.s.visited[m.id] = true; this.s.outside = m.id }
    this.sky = m.weather ?? ''
    if (!m.dark) { this.s.lit = undefined; this.glow = 0 }
    if (this.s.light && this.s.light.map !== m.id) this.s.light = undefined
    this.arrived = true
    this.greeted.clear()
    if (this.s.roaming?.length) this.wander()
  }

  private async interact() {
    const { world } = this
    const me = world.player
    const [dx, dy] = DELTA[me.dir]
    let x = me.x + dx, y = me.y + dy
    if (kindAt(this.p, world.map, x, y) === 'counter' && !world.entityAt(x, y)) { x += dx; y += dy }
    const e = world.entityAt(x, y, me.high)
    if (e?.obj && !e.mv) return this.scene(() => this.touch(e))
    const pal = world.pal
    if (pal && !pal.mv && pal.x === x && pal.y === y && !world.wet(me)) return this.scene(async () => {
      const m = this.s.party.find((q) => q.hp > 0)!, name = monName(this.p, m)
      pal.dir = OPPOSITE[me.dir]
      this.cry(m.species)
      await this.ui.say(m.hp < monStats(this.p, m).hp / 3 ? `${name} looks worn out.` : m.friendship > 180 ? `${name} is looking at you happily.` : m.friendship > 90 ? `${name} is enjoying the walk.` : `${name} is keeping an eye on you.`)
    })
    const o = world.objectAt(x, y, 'sign') ?? world.objectAt(me.x + dx, me.y + dy, 'sign')
    if (o?.kind === 'sign' && o.script.length) return this.scene(() => this.run(o.script, null, world.key(o)))
    const hidden = world.objectAt(me.x + dx, me.y + dy, 'item')
    if (hidden?.kind === 'item' && !this.s.done[world.key(hidden)]) return this.scene(() => this.pickUp(hidden))
    const ahead = world.tryStep(me, me.dir)
    if (ahead.kind === 'blocked' && !world.wet(me) && this.waterAhead() && world.can('surf')) return this.scene(() => this.surf())
    const { dive } = world.map, from = world.map.surface, surface = from?.also?.find((b) => b.x === me.x && b.y === me.y) ?? from, [go, down] = surface ? [surface, false] : [dive, true]
    if (go && this.p.maps[go.map] && (down ? kindAt(this.p, world.map, me.x, me.y, me.high) === 'deep' : this.openAbove(go))) return this.scene(() => this.dive(go, down))
  }

  /* ------------------------------------------------------- field moves */

  private waterAhead(): boolean {
    const { world } = this, me = world.player, [dx, dy] = DELTA[me.dir], x = me.x + dx, y = me.y + dy, m = world.map
    if (me.high || world.entityAt(x, y)) return false
    if (x >= 0 && y >= 0 && x < m.w && y < m.h) return swims(kindAt(this.p, m, x, y))
    return world.around().some((n) => swims(kindAt(this.p, n.map, x - n.dx, y - n.dy)))
  }
  /** "Leafy used Cut!", or just the tool's name. */
  private async useField(move: FieldMove) {
    const m = this.s.party.find((m) => m.moves.some((x) => x.id === move || this.p.moves[x.id]?.basedOn === move))
    const tool = Object.values(this.p.items).find((i) => i.effect.kind === 'tool' && i.effect.move === move && this.s.bag[i.id])
    const name = FIELD_MOVES.find((f) => f.id === move)!.name
    await this.ui.say(m ? `${monName(this.p, m)} used ${name}!` : `{player} used the ${tool?.name ?? name}!`, { auto: 30 })
  }
  private async surf() {
    if (!(await this.ui.ask('The water looks calm. Would you like to surf?'))) return
    this.s.riding = false
    await this.useField('surf')
    const { world } = this, me = world.player, [dx, dy] = DELTA[me.dir]
    const x = me.x + dx, y = me.y + dy
    const over = x >= 0 && y >= 0 && x < world.map.w && y < world.map.h ? null : world.around().find((n) => swims(kindAt(this.p, n.map, x - n.dx, y - n.dy)))
    this.sound.play('hop')
    world.begin(me, me.dir, 18, false)
    me.mv!.hop = true
    if (over) { me.x -= over.dx; me.y -= over.dy; if (world.pal) { world.pal.x -= over.dx; world.pal.y -= over.dy } world.enter(over.map.id); this.arrive() }
    this.sync()
    await this.settle(me)
  }
  /** Is there water to come up in? */
  private openAbove(b: Below) { const t = this.below(b); return isWater(kindAt(this.p, this.p.maps[t.map], t.x, t.y)) }
  private async dive(to: Below, down: boolean) {
    if (down && !this.world.can('dive')) return this.ui.say('The sea is deep here. A Pokémon could go underwater.')
    if (!(await this.ui.ask(down ? 'The sea is deep here. Would you like to dive?' : 'Light is filtering down from above. Would you like to surface?'))) return
    if (down) await this.useField('dive')
    this.sound.play('hop')
    await this.warp(this.below(to))
  }
  private async clear(e: Entity, how: 'cut' | 'rocksmash' | 'strength') {
    const { world } = this
    if (how === 'strength') { await this.ui.say(world.can('strength') ? 'Walk into it to push it along.' : "It's heavy, but something strong could push it."); return }
    const verb = how === 'cut' ? 'cut down' : 'broken'
    if (!world.can(how)) { await this.ui.say(`It looks like this could be ${verb}.`); return }
    if (!(await this.ui.ask(`This could be ${verb}. Use ${how === 'cut' ? 'Cut' : 'Rock Smash'}?`))) return
    await this.useField(how)
    this.sound.play('hit')
    for (let i = 0; i < 18; i++) { e.hidden = i % 4 < 2; await this.frame() }
    // Back again next time you come by, unless its event keeps it away.
    e.hidden = true
    if (e.obj?.kind === 'character' && e.obj.script.length) await this.run(e.obj.script, e)
  }

  /** Something to do as soon as the menus have closed. */
  next: (() => Promise<unknown>) | null = null
  /** Starts using an item on the world around you; returns why not, if it can't. */
  fieldItem(it: Item): string | null {
    const e = it.effect, { world, s } = this
    if (e.kind === 'repel') {
      if (s.repel) return "The last one hasn't worn off yet."
      this.next = async () => { addItem(s, it.id, -1); s.repel = e.steps; await this.ui.say(`{player} used the ${it.name}. Weak wild Pokémon will stay away.`) }
      return null
    }
    if (e.kind === 'bike') {
      if (!s.riding && (world.map.indoor || world.wet(world.player))) return "You can't ride here."
      this.next = async () => { s.riding = !s.riding; this.sound.play(s.riding ? 'up' : 'cancel'); await this.ui.say(s.riding ? `{player} got on the ${it.name}.` : `{player} got off the ${it.name}.`, { auto: 24 }) }
      return null
    }
    if (e.kind === 'finder') {
      this.next = async () => {
        const me = world.player, near = world.map.objects.filter((o) => o.kind === 'item' && o.hidden && !s.done[world.key(o)] && holds(s, o.showIf) && Math.abs(o.x - me.x) <= 7 && Math.abs(o.y - me.y) <= 5).sort((a, b) => Math.hypot(a.x - me.x, a.y - me.y) - Math.hypot(b.x - me.x, b.y - me.y))[0]
        if (!near) return this.ui.say('…Nope! There’s no response.')
        const dx = near.x - me.x, dy = near.y - me.y, far = Math.abs(dx) + Math.abs(dy)
        for (let i = 0; i < Math.max(1, 4 - Math.floor(far / 3)); i++) { this.sound.play('alert'); await this.wait(18) }
        if (!far) return this.ui.say(`The ${it.name} is shaking wildly! There’s something right underfoot!`)
        me.dir = Math.abs(dx) > Math.abs(dy) ? (dx < 0 ? 'left' : 'right') : dy < 0 ? 'up' : 'down'
        await this.ui.say(far === 1 ? `The ${it.name} is shaking wildly! There’s something right here!` : `The ${it.name} is responding! There’s something buried this way.`)
      }
      return null
    }
    if (e.kind === 'escape') {
      const out = s.out
      if (!out || s.safari || s.maze || world.map.backdrop !== 'cave' || !this.p.maps[out.map]) return "It can't be used here."
      this.next = async () => { addItem(s, it.id, -1); await this.ui.say(`{player} used the ${it.name}!`, { auto: 30 }); await this.spin(); await this.warp(out) }
      return null
    }
    if (e.kind === 'rod') {
      if (!this.waterAhead()) return 'Stand facing water to fish.'
      this.next = async () => {
        await this.ui.say('. . . . . .', { auto: 50 })
        const fish = this.random() < 0.7 ? world.rollFishing(e.rod, this.random) : null
        if (!fish || !s.party.some((m) => m.hp > 0)) return this.ui.say('Not even a nibble…')
        this.sound.play('alert')
        await this.ui.say('Oh! A bite!', { auto: 30 })
        await this.meet(fish)
      }
      return null
    }
    return "It can't be used right now."
  }

  /** Starts a move that works anywhere; returns why not, if it can't. */
  fieldMove(move: FieldMove, by: Mon | null, tool = ''): string | null {
    const { world, s, p } = this, map = world.map, name = FIELD_MOVES.find((f) => f.id === move)!.name
    if (!world.allowed(move)) { const b = p.badges?.find((x) => x.id === p.rules.fieldBadges?.[move]); return `You need the ${b?.name} to use ${name} out here.` }
    const used = () => this.ui.say(by ? `${monName(p, by)} used ${name}!` : `{player} used the ${tool}!`, { auto: 30 })
    const outside = !map.indoor && map.backdrop !== 'cave' && !s.safari && !s.maze
    if (move === 'fly') {
      if (!outside) return "You can't fly from here."
      this.next = async () => {
        const id = await regionMap(this, true), at = id && landingOf(p, p.maps[id])
        if (!id || !at) return
        await used()
        const me = world.player
        this.sound.play('throw')
        for (let i = 0; i < 40; i++) { this.lift = i * i * 0.09; await this.frame() }
        me.hidden = true
        await this.warp({ map: id, ...at, dir: 'down' })
        for (let i = 40; i >= 0; i--) { this.lift = i * i * 0.09; await this.frame() }
        this.lift = 0
      }
      return null
    }
    if (move === 'flash') {
      if (!map.dark || s.lit) return "It's bright enough already."
      this.next = async () => { await used(); this.sound.play('up'); this.glow = 0.01; s.lit = map.id; for (let i = 1; i <= 30; i++) { this.glow = i / 30; await this.frame() } }
      return null
    }
    if (move === 'dig' || move === 'teleport') {
      const out = move === 'dig' ? (map.backdrop === 'cave' ? s.out : null) : outside ? { ...s.rest } : null
      if (!out || !p.maps[out.map]) return "It can't be used here."
      this.next = async () => { await used(); await this.spin(); await this.warp(out) }
      return null
    }
    if (move === 'sweetscent') {
      this.next = async () => {
        await used()
        await this.wait(40)
        const me = world.player, wild = world.rollEncounter(kindAt(p, map, me.x, me.y), this.random, true)
        if (wild) await this.meet(wild)
        else await this.ui.say('Nothing came.')
      }
      return null
    }
    return "It can't be used right now."
  }
  /** How high above the ground the player is, while flying. */
  private lift = 0
  private glow = 0
  /** How far one can see while the light is changing. */
  private seen: number | null = null
  async lighten(percent: number, now = false) {
    const { s, world } = this, to = percent / 100, from = s.light?.map === world.map.id ? s.light.percent / 100 : world.map.dark ? 0.12 : 1
    s.light = { map: world.map.id, percent }
    if (now || from === to || !this.inWorld) return
    try { for (let i = 1; i <= 24; i++) { this.seen = from + ((to - from) * i) / 24; await this.frame() } } finally { this.seen = null }
  }
  private async spin() {
    const me = this.world.player, turn: Dir[] = ['down', 'left', 'up', 'right']
    for (let i = 0; i < 24; i++) { me.dir = turn[Math.floor(i / 3) % 4]; await this.frame() }
  }

  /** Learns a move outside battle, forgetting another if there's no room. */
  async learn(m: Mon, move: string): Promise<boolean> {
    const name = monName(this.p, m), mv = this.gd.move(move).name
    const known = { id: move, pp: this.gd.ppOf(move) }
    if (m.moves.length < 4) m.moves.push(known)
    else {
      for (;;) {
        await this.ui.say(`${name} wants to learn ${mv}, but it already knows four moves. Which should it forget?`)
        const i = await this.ui.choose([...m.moves.map((x) => this.gd.move(x.id).name), `Don't learn ${mv}`], { y: 8, x: this.W - 150, w: 142 })
        if (i >= 0 && i < 4) { m.moves[i] = known; break }
        if (await this.ui.ask(`Give up on learning ${mv}?`)) return false
      }
    }
    this.sound.play('item')
    await this.ui.say(`${name} learned ${mv}!`)
    return true
  }

  private async touch(e: Entity) {
    const o = e.obj!
    if (o.kind === 'item') return this.pickUp(o)
    if (o.kind !== 'character') return
    if (o.obstacle) return this.clear(e, o.obstacle)
    if (o.patch) return this.tend(o)
    e.dir = OPPOSITE[this.world.player.dir]
    if (o.trainer && this.p.trainers[o.trainer.id]) {
      if (this.s.beaten[o.trainer.id]) {
        const t = this.p.trainers[o.trainer.id]
        await this.ui.say(t.after || '…', { name: o.name })
        if (t.rematch && this.s.party.some((m) => m.hp > 0) && (await this.ui.ask('Battle again?'))) await this.trainerBattle(o.trainer.id)
        return
      }
      if (this.s.party.some((m) => m.hp > 0)) return this.challenge(e, 0)
    }
    if (o.script.length) { await this.run(o.script, e); if (o.movement === 'still' && !this.world.player.mv) e.dir = o.dir }
  }

  /* ------------------------------------------------- berries and rooms */

  /** What's in a berry patch: nothing, or how far along it is, from 0 to 1. */
  growing(o: CharacterObject, map = this.world.map.id): { item: Item; part: number; wet: number } | null {
    const k = `${map}/${o.id}`, kept = this.s.patches?.[k], id = kept ? kept.item : o.patch?.item, item = this.p.items[id ?? '']
    if (!item?.grows) return null
    return { item, part: kept?.at ? Math.max(0, Math.min(1, (Date.now() - kept.at) / (Math.max(0.01, item.grows.hours) * 3600_000))) : 1, wet: kept?.wet ?? 0 }
  }
  private async tend(o: CharacterObject) {
    const { s, ui, p } = this, k = `${s.map}/${o.id}`, now = this.growing(o), all = (s.patches ??= {})
    if (!now) {
      const seeds = Object.keys(s.bag).some((id) => p.items[id]?.grows)
      if (!seeds) return ui.say('The soil here is soft and rich. Berries would grow well.')
      if (!(await ui.ask('The soil here is soft and rich. Plant a berry?'))) return
      const id = await ui.bag((i) => !!i.grows)
      if (!id) return
      addItem(s, id, -1)
      all[k] = { item: id, at: Date.now(), wet: 0 }
      this.sound.play('item')
      return ui.say(`{player} planted ${/^[aeiou]/i.test(p.items[id].name) ? 'an' : 'a'} ${p.items[id].name}.`)
    }
    const { item, part, wet } = now
    if (part < 1) {
      const stage = Math.floor(part * 4)
      if (wet > stage) return ui.say(`The ${item.name} is growing nicely.`)
      if (!(await ui.ask(`The ${item.name} is ${['still under the soil', 'sprouting', 'getting taller', 'in flower'][stage]}. Water it?`))) return
      all[k].wet = stage + 1
      this.sound.play('item')
      return ui.say('{player} watered the soil. It looks happy!')
    }
    const n = item.grows!.crop + Math.floor(wet / 2)
    if (!(await ui.ask(`The ${item.name} is ripe! Pick ${n === 1 ? 'it' : `all ${n}`}?`))) return
    all[k] = { item: '', at: 0, wet: 0 }
    return this.gain(item.id, n)
  }

  /** Puts furniture on the tile ahead, or takes back what's there. */
  async decorate() {
    const { s, ui, p, world } = this, list = () => ((s.decor ??= {})[s.map] ??= [])
    const spot = async (title: string, ok: (x: number, y: number) => boolean): Promise<{ x: number; y: number } | null> => {
      let x = world.player.x, y = world.player.y
      const close = this.overlay(() => {
        const X = Math.round(x * TILE - this.cam.x), Y = Math.round(y * TILE - this.cam.y)
        this.c.strokeStyle = ok(x, y) ? '#58d080' : '#f06050'; this.c.lineWidth = 2; this.c.strokeRect(X + 1, Y + 1, TILE - 2, TILE - 2); this.c.lineWidth = 1
        panel(this.c, 4, 4, this.W - 8, 24); drawText(this.c, title, this.W / 2, 13, { align: 'center' })
      })
      try {
        for (;;) {
          await this.frame()
          const dx = this.input.hit('right') ? 1 : this.input.hit('left') ? -1 : 0, dy = this.input.hit('down') ? 1 : this.input.hit('up') ? -1 : 0
          const nx = x + dx, ny = y + dy
          if ((dx || dy) && nx >= 0 && ny >= 0 && nx < world.map.w && ny < world.map.h) { x = nx; y = ny; this.sound.play('move') }
          if (this.input.hit('b')) { this.input.swallow(); return null }
          if (this.input.hit('a')) { this.input.swallow(); if (ok(x, y)) return { x, y }; this.sound.play('bump') }
        }
      } finally { close() }
    }
    for (;;) {
      const i = await ui.choose(['Put something down', 'Pick something up', 'Done'], { above: this.H - 50 })
      if (i === 0) {
        if (!Object.keys(s.bag).some((id) => p.items[id]?.effect.kind === 'decor')) { await ui.say('You have nothing to decorate with.'); continue }
        if (list().length >= 40) { await ui.say('This room is full.'); continue }
        const id = await ui.bag((x) => x.effect.kind === 'decor')
        const free = (x: number, y: number, on?: string) => {
          if (x < 0 || y < 0 || x >= world.map.w || y >= world.map.h) return false
          const k = kindAt(p, world.map, x, y), wall = k === 'wall'
          return (on === 'wall' ? wall : k === 'floor' || k === 'cave') && !world.objectAt(x, y, 'door') && (on === 'flat' || (!world.entityAt(x, y) && !(world.player.x === x && world.player.y === y)))
        }
        const to = id && (await spot('Where should it go?', (x, y) => {
          const [e] = world.furniture({ item: id, x, y }), f = p.items[id].effect, on = f.kind === 'decor' ? f.on : undefined
          if (!e?.size || list().some((d) => d.x === x && d.y === y)) return false
          for (let a = x - e.size.wide; a <= x + e.size.wide; a++) for (let b = y - e.size.deep + 1; b <= y; b++) if (World.covers(e, a, b) && !free(a, b, on)) return false
          return true
        }))
        if (!id || !to) continue
        const d = { item: id, ...to }
        list().push(d); addItem(s, id, -1)
        for (const e of world.furniture(d)) { e.from = s.map; world.entities.push(e); await this.images.load(p.characters[world.spriteOf(e.obj!)]?.image ?? '') }
        this.sound.play('item')
      } else if (i === 1) {
        if (!list().length) { await ui.say('Nothing here can be picked up.'); continue }
        const hit = (x: number, y: number) => list().map((d, i) => ({ i, e: world.furniture(d)[0] })).filter(({ e }) => e && World.covers(e, x, y)).sort((a, b) => Number(a.e.size?.flat) - Number(b.e.size?.flat))[0]?.i ?? -1
        const at = await spot('What should go back in the bag?', (x, y) => hit(x, y) >= 0)
        if (!at) continue
        const k = hit(at.x, at.y), [d] = list().splice(k, 1)
        addItem(s, d.item, 1)
        const n = world.entities.findIndex((e) => e.id === `decor ${d.x} ${d.y}`)
        if (n >= 0) world.entities.splice(n, 1)
        this.sound.play('item')
      } else return
    }
  }

  /* ------------------------------------------------------------ nursery */

  async nursery() {
    const { s, p, ui } = this, n = (s.nursery ??= { mons: [], steps: [] })
    if (n.egg) {
      if (await ui.ask('We found an egg with your Pokémon! Do you want it?')) {
        if (s.party.length > 5) return ui.say('Your party is full. Come back when you have room.')
        const egg = layEgg(p, n, this.gd.ppOf, this.random)
        if (egg) { obtain(s, egg); this.sound.play('item'); await ui.say('{player} received an egg! Carry it with you until it hatches.') }
      } else { n.egg = false; await ui.say("Then we'll look after it.") }
    }
    for (;;) {
      const names = n.mons.map((m) => monName(p, m))
      const items = [...(n.mons.length < 2 ? ['Leave a Pokémon'] : []), ...names.map((x) => `Take ${x}`), 'Nothing now']
      const like = n.mons.length === 2 ? fondness(p, n.mons[0], n.mons[1]) : -1
      await ui.say(!n.mons.length ? 'We look after Pokémon here, up to two at a time.' : n.mons.length === 1 ? `${names[0]} is doing well.` : like > 60 ? 'The two seem to get along very well.' : like ? 'The two seem to get along.' : 'The two prefer to play with others.', { hold: true })
      const at = await ui.choose(items, { above: this.H - 50 })
      ui.drop()
      const pick = items[at]
      if (at < 0 || pick === 'Nothing now') return ui.say('Come back any time!')
      if (pick === 'Leave a Pokémon') {
        const i = await ui.party({ title: 'Leave which one?', ok: (m) => m.egg === undefined && s.party.some((x) => x !== m && x.hp > 0) })
        if (i < 0) continue
        const [m] = s.party.splice(i, 1)
        n.mons.push(m); n.steps.push(0)
        await ui.say(`We'll take good care of ${monName(p, m)}.`)
        continue
      }
      const i = at - (n.mons.length < 2 ? 1 : 0), m = n.mons[i], steps = n.steps[i] ?? 0, cost = careCost(p, m, steps), up = grownLevel(p, m, steps) - m.level
      if (s.party.length > 5) { await ui.say('Your party is full.'); continue }
      if (!(await ui.ask(`${up ? `${names[i]} grew by ${up} level${up > 1 ? 's' : ''}! ` : ''}That will be $${cost}.`))) continue
      if (s.money < cost) { await ui.say("You don't have enough money."); continue }
      s.money -= cost
      n.mons.splice(i, 1); n.steps.splice(i, 1); n.egg = false
      comeHome(p, m, steps, this.gd.ppOf)
      healMon(p, m, this.gd.ppOf)
      s.party.push(m)
      this.sound.play('caught')
      await ui.say(`{player} took back ${names[i]}.`)
    }
  }
  private async hatch() {
    const { p, s } = this
    for (const m of s.party) {
      if (m.egg !== 0) continue
      const kind = p.species[m.species]
      await this.images.load(kind.sprites.front)
      await this.ui.say('Oh?')
      delete m.egg
      healMon(p, m, this.gd.ppOf)
      m.met = { map: s.map, level: m.level }
      s.seen[m.species] = s.owned[m.species] = true
      const close = this.overlay(() => this.ui.showcase(kind.sprites.front))
      try { this.sound.play('caught'); this.cry(m.species); count(this.s, 'eggs'); await this.ui.say(`${kind.name} hatched from the egg!`) } finally { close() }
      await this.offerNickname(m)
    }
  }

  private async pickUp(o: MapObject & { kind: 'item' }) {
    const it = this.p.items[o.item]
    if (!it) return
    this.s.done[this.world.key(o)] = true
    if (o.sets) this.s.switches[o.sets] = true
    await this.gain(o.item, o.qty, 'found')
  }
  async gain(id: string, n: number, verb = 'received') {
    const it = this.p.items[id]
    if (!it) return
    addItem(this.s, id, n)
    this.sound.play('item')
    await this.ui.say(`{player} ${verb} ${n > 1 ? `${n} × ` : ''}${it.name}!`)
  }

  /* --------------------------------------------------------- travelling */

  async fadeTo(v: number, frames = 14, color = '0,0,0') {
    this.fadeColor = color
    const from = this.fade
    for (let i = 1; i <= frames; i++) { this.fade = from + ((v - from) * i) / frames; await this.frame() }
  }
  private async useDoor(o: MapObject & { kind: 'door' }) {
    if (!o.to || !this.p.maps[o.to.map]) return
    this.sound.play('door')
    if (o.sets) this.s.vars[o.sets.id] = o.sets.value
    const from = this.world.map, to = this.p.maps[o.to.map], me = this.world.player
    if (from.backdrop !== 'cave' && !from.indoor && to.backdrop === 'cave') this.s.out = { map: from.id, x: me.x, y: me.y, dir: OPPOSITE[me.dir] }
    await this.warp(o.to, o.keep && to === this.p.maps[from.id])
  }
  async warp(to: { map: string; x: number; y: number; dir: Dir }, keep = false) {
    if (!this.p.maps[to.map]) return
    await this.fadeTo(1)
    const me = this.world.player
    Object.assign(me, { x: to.x, y: to.y, dir: to.dir, mv: null, hidden: false, high: false })
    if (!keep) { this.world.enter(to.map, true); this.arrive() }
    this.sync()
    await this.prepare()
    // Coming out of a doorway, take a step so you aren't standing in it.
    const door = this.world.objectAt(me.x, me.y, 'door')
    const steps = !keep && door?.kind === 'door' && !door.exit && this.world.tryStep(me, to.dir).kind === 'ok'
    const fade = this.fadeTo(0)
    if (steps) { this.world.begin(me, to.dir, WALK); await this.settle(me) }
    await fade
  }

  /* ------------------------------------------------------------ battles */

  private async intro() {
    this.sound.play('encounter')
    for (let i = 0; i < 3; i++) { await this.fadeTo(0.8, 4, '255,255,255'); await this.fadeTo(0, 4, '255,255,255') }
    let k = 0
    const bars = this.overlay(() => {
      this.c.fillStyle = '#101018'
      for (let y = 0; y < this.H; y += 8) this.c.fillRect((y / 8) % 2 ? 0 : this.W * (1 - k), y, this.W * k, 8)
    })
    for (let i = 1; i <= 22; i++) { k = i / 22; await this.frame() }
    this.fade = 1; this.fadeColor = '16,16,24'
    bars()
  }

  async fight(foes: Mon[], trainer: Trainer | null, music: string, canLose = false, more: Partial<BattleSetup> = {}): Promise<Result> {
    this.sound.music(music)
    await this.intro()
    const scene = new BattleScene(this)
    void this.fadeTo(0, 12, '16,16,24').catch(() => {})
    if (this.s.maze) more = { noExp: true, sealed: true, ...more }
    const result = await scene.run({ party: this.s.party, foes, trainer, random: this.random, weather: BATTLE_WEATHER[this.sky as Weather], powers: [this.p.rules.tera?.item, this.p.rules.dynamax?.item].filter((x): x is string => !!x && (this.s.bag[x] ?? 0) > 0), ...more })
    await this.fadeTo(1, 12)
    const party = [...this.s.party]
    if (result !== 'lose') for (const e of scene.evolutions(this.around())) await this.evolve(party[e.index], e.evo, true)
    this.sound.music(this.world.map.music)
    this.s.last = result
    if (result === 'lose' && this.s.maze) this.s.maze.over = true
    else if (result === 'lose') {
      if (canLose) for (const m of this.s.party) healMon(this.p, m, this.gd.ppOf)
      else await this.blackout()
    }
    void this.fadeTo(0).catch(() => {})
    return result
  }

  make(species: string, level: number, o: { item?: string; shiny?: boolean } = {}): Mon {
    const m = createMon(this.p, species, level, this.gd.ppOf, { item: o.item && this.p.items[o.item] ? o.item : '', random: this.random })
    if (o.shiny) m.shiny = true
    return m
  }
  async wild(species: string, level: number, o: { shiny?: boolean; canLose?: boolean; second?: { species: string; level: number }; demo?: { name: string; species: string; level: number } } = {}): Promise<Result> {
    if (o.demo) return this.demo(species, level, o.demo)
    if (!this.s.party.some((m) => m.hp > 0)) return 'run'
    const foes = [this.make(species, level, o)]
    // One Pokémon can't face two, so the other keeps its distance.
    if (o.second && this.s.party.filter((m) => m.hp > 0).length > 1) foes.push(this.make(o.second.species, o.second.level))
    return this.fight(foes, null, musicFor(this.p, 'wild'), o.canLose, { double: foes.length > 1 })
  }
  /** Someone shows how catching works; nothing of the player's is touched. */
  private async demo(species: string, level: number, by: { name: string; species: string; level: number }): Promise<Result> {
    const ball = Object.values(this.p.items).find((i) => i.effect.kind === 'ball')
    if (!ball) return 'run'
    this.sound.music(musicFor(this.p, 'wild'))
    await this.intro()
    void this.fadeTo(0, 12, '16,16,24').catch(() => {})
    const r = await new BattleScene(this).run({ party: [this.make(by.species, by.level)], foes: [this.make(species, level)], random: this.random, noExp: true, demo: { name: this.fill(by.name), ball: ball.id } })
    await this.fadeTo(1, 12)
    this.sound.music(this.world.map.music)
    this.s.last = r
    void this.fadeTo(0).catch(() => {})
    return r
  }
  /** Something out of the grass: usually a local, sometimes a wanderer passing through. */
  private async meet(w: { species: string; level: number }, two?: { species: string; level: number } | null) {
    const { s } = this
    if (s.safari) {
      const { safari } = s, r = await this.fight([this.make(w.species, w.level)], null, musicFor(this.p, 'wild'), false, { safari })
      if (s.safari && safari.balls <= 0) await this.leaveSafari()
      return r
    }
    const far = s.roaming?.find((r) => r.map === s.map)
    if (!far || this.random() >= 0.25) return this.wild(w.species, w.level, { second: two ?? undefined })
    const r = await this.fight([far.mon], null, musicFor(this.p, 'wild'), false, { shy: true })
    if (r === 'win' || r === 'caught' || far.mon.hp <= 0) s.roaming = s.roaming!.filter((x) => x !== far)
    else this.wander(true)
    return r
  }
  private async leaveSafari() {
    const { safari } = this.s
    this.s.safari = undefined
    // An ending with words of its own speaks for itself.
    if (![...walkBlocks(safari!.then)].some((b) => b.t === 'say')) await this.ui.say(safari!.balls > 0 ? 'Time’s up! Your safari is over.' : 'You’re out of balls! Your safari is over.')
    await this.run(safari!.then, null)
  }
  /** Those roaming move on: usually next door, now and then somewhere else entirely. */
  wander(far = false) {
    const { p, s } = this, wild = (id: string) => { const m = p.maps[id]; return !!m && !m.indoor && m.backdrop !== 'cave' && (m.encounters.list.length > 0 || !!m.water?.list.length) }
    if (!s.roaming?.length) return
    const all = p.mapOrder.filter(wild), pick = (l: string[]) => l[Math.floor(this.random() * l.length)] ?? ''
    for (const r of s.roaming) {
      const near = far || !p.maps[r.map] || this.random() < 1 / 16 ? [] : joins(p.maps[r.map]).flatMap((c) => (wild(c.map) ? [c.map] : []))
      r.map = pick(near.length ? near : all.length > 1 ? all.filter((m) => m !== r.map) : all)
    }
  }
  /** Battle after battle; true when every one is won. */
  series(b: SeriesBlock) { return b.shape === 'maze' ? enterMaze(this, b) : series(this, b) }
  async honour() {
    const { s, p } = this, party = s.party.filter((m) => m.egg === undefined)
    if (!party.length) return
    count(s, 'fame')
    ;(s.fame ??= []).push({ seconds: s.seconds, party: party.map((m) => ({ species: m.species, name: monName(p, m), level: m.level, shiny: m.shiny })) })
    if (s.fame.length > 50) s.fame.shift()
    this.sound.music(musicFor(p, 'victory'))
    await hallOfFame(this, s.fame.length - 1, true)
  }
  async offerNickname(m: Mon) {
    if (this.p.rules.nicknames === false) return
    const name = this.p.species[m.species].name
    if (await this.ui.ask(`Would you like to give ${name} a nickname?`)) await this.rename(m)
  }
  async rename(m: Mon) {
    const own = this.p.species[m.species].name
    const word = await this.ui.typeName(`What will ${monName(this.p, m)} be called?`, monName(this.p, m))
    m.nickname = word === own ? '' : word
  }
  cry(species: string, rate = 1) { const s = this.p.species[species]; if (s) this.sound.cry(s, rate) }

  team(t: Trainer): Mon[] {
    const p = { ...this.p, rules: { ...this.p.rules, shinyOdds: 0 } }
    return t.party.filter((m) => p.species[m.species]).map((m) => createMon(p, m.species, m.level, this.gd.ppOf, { ...m, perfect: t.skill === 'smart', random: this.random }))
  }
  async trainerBattle(id: string, o: { canLose?: boolean; second?: string; partner?: string } = {}): Promise<Result> {
    const get = (x?: string) => { const t = x ? this.p.trainers[x] : undefined; const z = this.s.maze; return t?.party.length ? { trainer: z ? { ...t, money: 0 } : t, mons: z ? this.team(t).slice(0, z.b.team).map((m) => atLevel(this, m, z.b.level)) : this.team(t) } : null }
    const a = get(id), second = get(o.second), partner = get(o.partner)
    if (!a || !this.s.party.some((m) => m.hp > 0)) return 'run'
    const r = await this.fight(a.mons, a.trainer, a.trainer.music || musicFor(this.p, 'trainer'), o.canLose, { double: a.trainer.double, second, partner })
    if (r === 'win') for (const x of [id, o.second]) if (x) { this.s.beaten[x] = true; this.s.maze?.met.push(x) }
    return r
  }

  private async challenge(e: Entity, steps: number) {
    const o = e.obj as MapObject & { kind: 'character' }
    const id = o.trainer!.id, t = this.p.trainers[id]
    if (steps > 0 || e.dir !== OPPOSITE[this.world.player.dir]) {
      e.emote = '!'
      this.sound.play('alert')
      await this.wait(34)
      e.emote = ''
      for (let i = 0; i < steps; i++) { this.world.begin(e, e.dir, WALK); await this.settle(e) }
    }
    this.world.player.dir = OPPOSITE[e.dir]
    if (t.before) await this.ui.say(t.before, { name: o.name })
    const r = await this.trainerBattle(id)
    if (r === 'win' && o.script.length) await this.run(o.script, e)
  }

  private async blackout() {
    const s = this.s
    const lost = Math.floor((s.money * this.p.rules.blackoutLoss) / 100)
    s.money -= lost
    s.safari = undefined
    for (const m of s.party) healMon(this.p, m, this.gd.ppOf)
    Object.assign(this.world.player, { x: s.rest.x, y: s.rest.y, dir: s.rest.dir, mv: null, high: false })
    this.world.enter(s.rest.map, true)
    this.sync()
    const dark = this.overlay(() => { this.c.fillStyle = '#000'; this.c.fillRect(0, 0, this.W, this.H) })
    this.fade = 0
    await this.ui.say(`{player} has no Pokémon left to battle…${lost ? ` You lost $${lost} in the panic.` : ''}`)
    this.fade = 1; this.fadeColor = '0,0,0'
    dark()
    this.arrive()
    // Stop whatever event was running; the player is somewhere else now.
    this.events.ended = true
  }

  around = (): Around => ({ party: this.s.party, map: this.s.map, bag: this.s.bag, hour: hourOf(this.s) })
  /** The weather right now; events can change it. */
  sky: Weather | '' = ''
  /** Daylight reaches this place and the game cares about it. */
  get sunlit() { return !!this.p.rules.daylight && !this.world.map.indoor && this.world.map.backdrop !== 'cave' }
  async evolve(m: Mon, evo: Evolution, canStop: boolean) {
    const { to } = evo, was = m.species
    const from = this.p.species[m.species], next = this.p.species[to], name = monName(this.p, m)
    await this.images.all([from.sprites.front, next.sprites.front])
    this.cry(was)
    let k = 0, done = false
    const close = this.overlay(() => {
      this.ui.screen('#404878')
      const s = !done && Math.sin(k * k * 90) > 1 - k * 1.6 ? next : done ? next : from
      const img = this.images.get(s.sprites.front)
      if (img) {
        const f = frameOf(img)
        this.c.save()
        if (!done && k > 0.05) this.c.filter = 'brightness(0) invert(1)'
        this.c.drawImage(img, 0, 0, f.w, f.h, this.W / 2 - f.w / 2, this.H / 2 - 24 - f.h / 2, f.w, f.h)
        this.c.restore()
      }
    })
    const fade = this.fade
    this.fade = 0
    try {
      await this.ui.say(`What? ${name} is evolving!`, { auto: 40 })
      for (let i = 0; i < 180; i++) {
        k = i / 180
        await this.frame()
        if (canStop && this.input.hit('b')) { k = 0; this.input.swallow(); await this.ui.say(`${name} stopped evolving.`); return }
      }
      done = true
      this.cry(to)
      for (let i = 0; i < 50; i++) await this.frame()
      this.sound.play('caught')
      const extra = companions(this.p, was, m, this.around(), (id) => this.gd.move(id).type)
      evolveMon(this.p, m, to)
      const pay = (e: Evolution) => { for (const n of e.needs ?? []) { if (n.k === 'hold') m.item = ''; if (n.k === 'bag') addItem(this.s, n.item, -n.qty) } }
      pay(evo)
      this.s.seen[to] = this.s.owned[to] = true
      await this.ui.say(`Congratulations! ${name} evolved into ${next.name}!`)
      for (const l of next.learnset)
        if (l.level === m.level && !m.moves.some((x) => x.id === l.move)) await this.learn(m, l.move)
      for (const e of extra) {
        if (this.s.party.length >= 6) break
        const x: Mon = { ...structuredClone(m), uid: `${m.uid}b`, nickname: '', item: '', species: to }
        evolveMon(this.p, x, e.to)
        x.hp = monStats(this.p, x).hp; x.status = ''
        pay(e)
        this.s.party.push(x)
        this.s.seen[e.to] = this.s.owned[e.to] = true
        await this.ui.say(`Oh? ${this.p.species[e.to].name} was there too, and joined your party!`)
      }
    } finally { close(); this.fade = fade }
  }

  /* ------------------------------------------------------------- events */

  run(blocks: Block[], self: Entity | null, source = '') { this.sync(); this.events.source = source; return this.events.run(blocks, self) }

  /** What a cutscene has done to the screen. */
  stage = { veil: 0, color: '0,0,0', shake: 0, flash: 0, cam: [0, 0] as [number, number], picture: '' }
  async veil(to: 'clear' | 'black' | 'white', ms: number) {
    const st = this.stage, from = st.veil, goal = to === 'clear' ? 0 : 1, n = Math.max(1, Math.round((ms / 1000) * 60))
    if (to !== 'clear') st.color = to === 'white' ? '255,255,255' : '0,0,0'
    for (let i = 1; i <= n; i++) { st.veil = from + ((goal - from) * i) / n; await this.frame() }
  }
  async pan(x: number, y: number, frames: number) {
    const st = this.stage, [fx, fy] = st.cam, n = Math.max(1, frames)
    for (let i = 1; i <= n; i++) { const k = i / n, e = k * k * (3 - 2 * k); st.cam = [fx + (x - fx) * e, fy + (y - fy) * e]; await this.frame() }
  }
  async clearStage() {
    const st = this.stage
    if (this.quit) return
    st.picture = ''
    if (st.cam[0] || st.cam[1]) await this.pan(0, 0, 20)
    if (st.veil) await this.veil('clear', 250)
  }

  private async menu() {
    this.sound.play('select')
    let at = 0
    for (;;) {
      const { rules } = this.p, me = this.s.name.trim() || 'You'
      const items = [...(!rules.noDex && (!rules.dexAfter || this.s.switches[rules.dexAfter]) ? ['Pokédex'] : []), ...(this.s.party.length ? ['Pokémon'] : []), 'Bag', ...(Object.keys(this.s.visited).length > 1 ? ['Map'] : []), ...(contacts(this).length && !this.s.maze ? ['Phone'] : []), me, ...(this.o.door && !rules.noFriends && !this.s.maze && this.s.party.length ? ['Friends'] : []), ...(this.o.save && !this.s.maze ? ['Save'] : []), ...(this.s.maze ? ['Give up'] : []), 'Options', this.o.from ? 'Stop playing' : 'Title screen', 'Close']
      at = await this.ui.choose(items, { initial: at, y: 2, rows: 11 })
      const pick = items[at]
      if (at < 0 || pick === 'Close') return
      if (at === items.indexOf(me)) await playerCard(this)
      else if (pick === 'Pokédex') await pokedex(this)
      else if (pick === 'Map') await regionMap(this)
      if (pick === 'Pokémon') { await this.ui.party(); if (await this.follow()) return }
      if (pick === 'Bag') {
        await this.ui.bag()
        if (await this.follow()) return
      }
      if (pick === 'Phone') { const go = await phoneBook(this); if (go) return go() }
      if (pick === 'Friends') await this.friends()
      if (pick === 'Give up' && (await this.ui.ask('Give up and go back?'))) return leaveMaze(this, false)
      if (pick === 'Save') await this.save()
      if (pick === 'Options') await this.options()
      if (pick === 'Stop playing') { this.o.onQuit?.(); return }
      if (pick === 'Title screen' && (await this.ui.ask('Return to the title screen? Anything not saved is lost.'))) {
        await this.fadeTo(1)
        this.quit = true
        this.fade = 0
        return
      }
    }
  }
  /** Does what a menu asked for, now that it has closed. */
  private async follow(): Promise<boolean> {
    const go = this.next
    this.next = null
    if (go) await go()
    return !!go
  }
  /** The end of the story: credits roll, then back to the title. */
  async finale() {
    const { p, W, H } = this
    // A saved game goes on from where the player last rested, not from the end.
    if (p.maps[this.s.rest.map]) { await this.veil('black', 400); Object.assign(this.world.player, { x: this.s.rest.x, y: this.s.rest.y, dir: this.s.rest.dir, mv: null, high: false }); this.world.enter(this.s.rest.map, true); await this.prepare(); await this.veil('clear', 0) }
    this.sync()
    if (this.o.save && (await this.ui.ask('Save the game before the credits?'))) await this.save()
    await this.veil('black', 900)
    this.sound.music(musicFor(p, 'title'))
    const lines: [string, string][] = [[p.title, '#f8e8a0'], ...(p.author ? [['', ''], ['Made by', '#a8b8d8'], [p.author, '#fff']] as [string, string][] : []), ['', '']]
    for (const c of p.credits) lines.push([c.what, '#a8b8d8'], ...wrapText(c.who, W - 40).slice(0, 4).map((l): [string, string] => [l, '#fff']), ['', ''])
    lines.push([`Thank you for playing, ${this.s.name}!`, '#f8e8a0'])
    let y = H
    const close = this.overlay(() => {
      this.c.fillStyle = '#101018'; this.c.fillRect(0, 0, W, H)
      lines.forEach(([l, color], i) => { const at = Math.round(y) + i * 14; if (l && at > -12 && at < H) drawText(this.c, l, W / 2, at, { align: 'center', color, shadow: null }) })
    })
    try {
      const stop = H / 2 - (lines.length - 1) * 14
      while (y > stop) { y = Math.max(stop, y - (this.input.held('a') || this.input.held('b') ? 3 : 0.5)); await this.frame() }
      while (!this.input.hit('a') && !this.input.hit('b') && !this.input.hit('start')) await this.frame()
      this.input.swallow()
    } finally { close() }
    this.fade = 1; this.fadeColor = '0,0,0'
    this.events.ended = true
    if (this.o.from) { this.fade = 0; this.stage.veil = 0; this.o.onQuit?.(); return }
    this.quit = true
  }

  /** Writes the save file, or throws. */
  async store() {
    this.sync()
    const slots = [...this.saves.slots]
    slots[this.slot] = structuredClone(this.s)
    const next = { ...this.saves, slots, last: this.slot }
    await this.o.save!.write(next)
    this.saves = next
  }
  friends() { return playTogether(this, this.o.door) }
  /** Saves without asking or telling, after something that must not be undone. */
  async keep() { if (this.o.save) try { await this.store() } catch { await this.ui.say("The game couldn't be saved. Check that there is free disk space.") } }
  private async save() {
    try {
      await this.store()
      this.sound.play('save'); await this.ui.say('{player} saved the game.') }
    catch { await this.ui.say("The game couldn't be saved. Check that there is free disk space.") }
  }
  /** Full-screen text that scrolls. Lines starting with { are headings. */
  private async page(title: string, text: string[]) {
    const wide = this.W - 32
    const lines = text.flatMap((t) => { const head = t.startsWith('{'); return wrapText(head ? t.slice(1) : t, wide).map((l) => ({ l, head })) })
    const rows = Math.floor((this.H - 44) / 14), last = Math.max(0, lines.length - rows)
    let at = 0
    const close = this.overlay(() => {
      panel(this.c, 4, 4, this.W - 8, this.H - 8)
      drawText(this.c, title, this.W / 2, 12, { align: 'center', color: '#3a66b8' })
      lines.slice(at, at + rows).forEach((x, i) => drawText(this.c, x.l, 16, 30 + i * 14, { color: x.head ? '#a8622a' : '#40404e' }))
      if (at < last) drawText(this.c, '▼', this.W - 18, this.H - 20, { color: '#d05048' })
    })
    try {
      for (;;) {
        await this.frame()
        if (this.input.hit('a') || this.input.hit('b') || this.input.hit('start')) break
        if (this.ticks % 4 === 0) at = Math.max(0, Math.min(last, at + (this.input.dir === 'down' ? 1 : this.input.dir === 'up' ? -1 : 0)))
      }
    } finally { close() }
    this.input.swallow()
    this.sound.play('cancel')
  }
  /** Shows what each button does, and lets the player change its key. */
  private async controls() {
    const rows: [Button, string][] = [['up', 'Up'], ['down', 'Down'], ['left', 'Left'], ['right', 'Right'], ['a', 'Talk, choose'], ['b', 'Go back'], ['start', 'Menu'], ...(this.p.rules.running ? [['run', 'Run'] as [Button, string]] : [])]
    const usual: Record<Button, string> = { up: 'ArrowUp', down: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight', a: 'KeyZ', b: 'KeyX', start: 'Escape', run: 'ShiftLeft' }
    let at = 0
    for (;;) {
      const keys = this.saves.keys ?? {}
      at = await this.ui.choose([...rows.map(([, n]) => n), 'Back to usual', 'Done'], { x: 20, w: this.W - 40, y: 4, rows: 9, initial: at, right: [...rows.map(([b]) => keyName(keys[b] ?? usual[b])), '', ''] })
      if (at < 0 || at === rows.length + 1) break
      if (at === rows.length) this.saves = { ...this.saves, keys: undefined }
      else {
        const [button, name] = rows[at]
        await this.ui.say(`Press the new key for "${name}".`, { hold: true })
        const code = await new Promise<string>((done, stop) => { this.input.grab = done; void (async () => { while (this.input.grab) await this.frame() })().catch(stop) })
        this.ui.drop()
        const next = { ...keys }
        for (const k of Object.keys(next) as Button[]) if (next[k] === code) delete next[k]
        next[button] = code
        this.saves = { ...this.saves, keys: next }
        this.sound.play('select')
      }
      this.input.setKeys(this.saves.keys)
      this.input.swallow()
    }
    await this.o.save?.write(this.saves).catch(() => {})
  }
  private async options() {
    let at = 0
    const o = this.s.options
    const pct = (v: number) => (v ? `${Math.round(v * 100)}%` : 'Off')
    for (;;) {
      at = await this.ui.choose(['Text speed', 'Music', 'Sounds', 'Battle effects', 'Controls', 'Back'], { w: 140, y: 4, initial: at, right: [['Slow', 'Medium', 'Fast'][o.textSpeed - 1], pct(o.music), pct(o.sound), o.effects === false ? 'Off' : 'On', '', ''] })
      if (at < 0 || at === 5) return
      if (at === 3) { o.effects = o.effects === false; continue }
      if (at === 4) { await this.controls(); continue }
      if (at === 0) o.textSpeed = ((o.textSpeed % 3) + 1) as 1 | 2 | 3
      const next = (v: number) => (v >= 0.95 ? 0 : Math.round((v + 0.2) * 5) / 5)
      if (at === 1) o.music = next(o.music)
      if (at === 2) o.sound = next(o.sound)
      this.sound.setVolume(o)
    }
  }

  /* --------------------------------------------------- world simulation */

  /** Who walks behind the player, if anyone. */
  private get palSprite(): CharacterSprite | undefined {
    const m = this.p.rules.follow ? this.s.party.find((x) => x.hp > 0) : undefined
    return m && walkerOf(this.p, m.species)
  }
  private moveEntities() {
    const { world } = this, sprite = this.palSprite, me = world.player
    if (!sprite) world.pal = null
    else {
      if (!world.pal) world.pal = entity('pal', me.x, me.y, me.dir)
      if (!this.images.get(sprite.image)) void this.images.load(sprite.image)
    }
    for (const g of world.gates) if (g.t < 1) { if (!g.t) this.sound.play('door'); g.t = Math.min(1, g.t + 1 / 14) }
    for (const e of [me, ...(world.pal ? [world.pal] : []), ...world.entities]) {
      if (e.mv) { if (++e.mv.t >= e.mv.total) e.mv = null; continue }
      const o = e.obj
      if (this.busy || o?.kind !== 'character' || o.movement === 'still' || !world.present(e) || this.random() > 0.012) continue
      const dir = (['down', 'up', 'left', 'right'] as Dir[])[Math.floor(this.random() * 4)]
      e.dir = dir
      if (o.movement === 'wander') {
        const [dx, dy] = DELTA[dir]
        const near = Math.abs(e.x + dx - e.home[0]) <= 2 && Math.abs(e.y + dy - e.home[1]) <= 2
        const clear = !world.objectAt(e.x + dx, e.y + dy, 'door')
        if (near && clear && world.tryStep(e, dir).kind === 'ok') world.begin(e, dir, WALK)
      }
    }
  }

  /* ------------------------------------------------------------ drawing */

  private render() {
    const { c, W, H } = this
    c.globalAlpha = 1
    c.fillStyle = '#101018'
    c.fillRect(0, 0, W, H)
    if (this.inWorld && this.world) {
      const st = this.stage
      c.save()
      if (st.shake) c.translate(st.shake, 0)
      this.drawWorld()
      c.restore()
      if (st.veil > 0) { c.fillStyle = `rgba(${st.color},${st.veil})`; c.fillRect(0, 0, W, H) }
      if (st.picture) this.ui.showcase(st.picture)
      if (st.flash > 0) { c.fillStyle = `rgba(255,255,255,${st.flash})`; c.fillRect(0, 0, W, H) }
    }
    if (this.fade > 0 && !this.overlays.length) this.cover()
    for (const d of this.overlays) d()
    if (this.fade > 0 && this.overlays.length) this.cover()
    const out = this.canvas
    const k = Math.max(1, out.width / W)
    const o = out.getContext('2d')!
    o.imageSmoothingEnabled = false
    o.drawImage(this.buffer, 0, 0, W * k, H * k)
  }
  private cover() { this.c.fillStyle = `rgba(${this.fadeColor},${this.fade})`; this.c.fillRect(0, 0, this.W, this.H) }

  private shift(e: Entity): [number, number] {
    if (!e.mv) return [0, 0]
    const k = 1 - e.mv.t / e.mv.total
    return [Math.round(-e.mv.dx * TILE * k), Math.round(-e.mv.dy * TILE * k)]
  }

  private drawWorld() {
    const { c, W, H, world } = this
    const me = world.player, [ox, oy] = this.shift(me)
    const [px, py] = this.stage.cam
    const camX = me.x * TILE + ox + 8 - W / 2 + Math.round(px * TILE), camY = me.y * TILE + oy + 8 - H / 2 + Math.round(py * TILE)
    const parts = [{ map: world.map, dx: 0, dy: 0 }, ...world.around()]
    this.cam = { x: camX, y: camY }
    this.drawBorder(world.map, camX, camY)
    for (const layer of ['ground', 'detail'] as LayerName[]) for (const q of parts) this.drawLayer(q.map, layer, q.dx * TILE - camX, q.dy * TILE - camY)
    const people = parts.flatMap((q) => world.entitiesOf(q.map.id).filter((e) => world.present(e, q.map) && !(e.obj?.kind === 'item' && e.obj.hidden)).map((e) => ({ e, q })))
    const pal = world.pal
    // Out of sight on the water, and until the first step after a door.
    if (pal && !me.hidden && !world.wet(me) && !world.wet(pal) && !this.lift && (pal.x !== me.x || pal.y !== me.y)) people.push({ e: pal, q: parts[0] })
    if (!me.hidden) people.push({ e: me, q: parts[0] })
    const footY = ({ e, q }: (typeof people)[0]) => (e.size?.flat ? -1e6 : 0) + (e.y + q.dy) * TILE + this.shift(e)[1]
    people.sort((a, b) => footY(a) - footY(b))
    const draw = (high: boolean) => { for (const { e, q } of people) {
      if (e.high !== high) continue
      const [sx, sy] = this.shift(e)
      const x = (e.x + q.dx) * TILE + sx - camX, y = (e.y + q.dy) * TILE + sy - camY
      if (x > -48 && y > -48 && x < W + 48 && y < H + 64) this.drawEntity(e, q.map, Math.round(x), Math.round(y))
    } }
    this.drawCracks(camX, camY)
    for (const g of world.gates) {
      if (!holds(this.s, g.o.showIf)) continue
      const back = g.t < 1 ? (1 - g.t) * (g.way === 'cw' ? -1 : 1) : 0
      drawGate(c, g.o, g.turn + back, Math.round(g.o.x * TILE - camX), Math.round(g.o.y * TILE - camY))
    }
    if (this.s.maze) { const z = this.s.maze.exit, x = Math.round(z.x * TILE - camX), y = Math.round(z.y * TILE - camY), a = 0.5 + 0.3 * Math.sin(this.ticks / 12); c.fillStyle = `rgba(120,220,255,${a})`; c.fillRect(x + 1, y + 1, 14, 14); c.fillStyle = '#ffffff'; for (let i = 0; i < 4; i++) c.fillRect(x + 4 + i, y + 9 - i, 8 - i * 2, 1) }
    draw(false)
    // Bridges cover those below, whichever layer they're painted on.
    for (const q of parts) if (q.map.solid.some((v) => v >= 3)) q.map.solid.forEach((v, i) => { if (v >= 3 && !q.map.layers.over[i]) this.drawTile(q.map, q.map.layers.detail[i], Math.round((q.dx + (i % q.map.w)) * TILE - camX), Math.round((q.dy + Math.floor(i / q.map.w)) * TILE - camY)) })
    for (const q of parts) this.drawLayer(q.map, 'over', q.dx * TILE - camX, q.dy * TILE - camY)
    draw(true)
    if (this.sunlit) multiply(c, W, H, lightAt(dayTime(this.s)))
    if (this.sky) drawWeather(c, W, H, this.sky, this.ticks, camX, camY)
    if (world.map.dark || this.s.light) this.drawDark(Math.round(me.x * TILE + ox + 8 - camX), Math.round(me.y * TILE + oy - camY))
    for (const { e, q } of people) if (e.emote) { const x = Math.round((e.x + q.dx) * TILE - camX), y = Math.round((e.y + q.dy) * TILE - camY); panel(c, x - 1, y - 32, 18, 18, '#e8e4f0'); drawText(c, e.emote, x + 8, y - 27, { color: e.emote === '♪' || e.emote === 'Zz' ? '#4878c8' : e.emote === '…' ? '#605c74' : '#e04848', shadow: null, align: 'center' }) }
    if (this.banner.t > 0) {
      const t = this.banner.t, y = t > 118 ? -((t - 118) * 2) : t < 12 ? -((12 - t) * 2) : 0
      const w = Math.max(80, this.banner.text.length * 6 + 26)
      panel(c, 4, y + 3, w, 22, '#c89858')
      drawText(c, this.banner.text, 4 + w / 2, y + 11, { align: 'center' })
    }
  }

  private drawCracks(camX: number, camY: number) {
    const { c, world } = this
    c.fillStyle = 'rgba(20,30,50,.75)'
    for (const i of world.cracks) { const x = Math.round((i % world.map.w) * TILE - camX), y = Math.round(Math.floor(i / world.map.w) * TILE - camY); for (const [a, b, w, h] of [[7, 2, 2, 4], [5, 6, 3, 2], [8, 6, 4, 2], [3, 8, 2, 3], [11, 8, 2, 4], [6, 10, 2, 4]]) c.fillRect(x + a, y + b, w, h) }
  }
  private frameNow(t: Tileset, i: number) {
    const m = t.moving?.[i]
    return m ? m.frames[Math.floor((this.ticks * 1000) / 60 / m.ms) % m.frames.length] ?? i : i
  }
  /** Leaves a pool of light around the player. */
  private drawDark(x: number, y: number) {
    const { c, W, H } = this
    // A saved game remembers the light but not how far it had spread.
    const shown = this.s.light && !this.s.lit ? this.seen ?? this.s.light.percent / 100 : null, k = shown ?? (this.s.maze ? 0.12 : this.s.lit ? this.glow || 1 : 0)
    if (k >= 1) return
    const rad = shown === null ? 30 + k * Math.max(W, H) : k * Math.hypot(W, H)
    c.fillStyle = '#080810'
    for (let j = 0; j < H; j++) {
      const d = j - y, half = Math.abs(d) < rad ? Math.round(Math.sqrt(rad * rad - d * d)) : 0
      if (!half) { c.fillRect(0, j, W, 1); continue }
      if (x - half > 0) c.fillRect(0, j, x - half, 1)
      if (x + half < W) c.fillRect(x + half, j, W - x - half, 1)
    }
  }
  private drawTile(map: GameMap, v: number, x: number, y: number, rows = TILE) {
    if (!v) return
    const t = this.p.tilesets[map.tilesets[cellSlot(v)]]
    const img = t && this.images.get(t.image)
    if (!img) return
    const i = this.frameNow(t, cellTile(v)), sy = Math.floor(i / t.columns) * TILE
    this.c.drawImage(img, (i % t.columns) * TILE, sy + TILE - rows, TILE, rows, x, y + TILE - rows, TILE, rows)
  }
  private drawLayer(m: GameMap, layer: LayerName, ox: number, oy: number) {
    ox = Math.round(ox); oy = Math.round(oy)
    const x0 = Math.max(0, Math.floor(-ox / TILE)), y0 = Math.max(0, Math.floor(-oy / TILE))
    const x1 = Math.min(m.w, Math.ceil((this.W - ox) / TILE)), y1 = Math.min(m.h, Math.ceil((this.H - oy) / TILE))
    const cells = m.layers[layer]
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) this.drawTile(m, cells[y * m.w + x], ox + x * TILE, oy + y * TILE)
  }
  private drawBorder(m: GameMap, camX: number, camY: number) {
    if (!m.border) return
    const ox = -(((Math.round(camX) % TILE) + TILE) % TILE), oy = -(((Math.round(camY) % TILE) + TILE) % TILE)
    // Borders may be see-through art such as trees, so lay ground down first.
    const under = m.layers.ground.find((v) => v && v !== m.border) ?? 0
    for (let y = oy; y < this.H; y += TILE) for (let x = ox; x < this.W; x += TILE) { this.drawTile(m, under, x, y); this.drawTile(m, m.border, x, y) }
  }

  /** What carries you over water: a round friendly back, seen from above. */
  private raft(x: number, y: number, dir: Dir) {
    const { c } = this
    const oval = (cx: number, cy: number, rx: number, ry: number, color: string) => {
      c.fillStyle = color
      for (let j = -ry; j <= ry; j++) { const half = Math.round(rx * Math.sqrt(1 - (j / (ry + 0.5)) ** 2)); c.fillRect(cx - half, cy + j, half * 2, 1) }
    }
    oval(x, y + 3, 14, 7, 'rgba(255,255,255,.45)')
    const [dx, dy] = DELTA[dir]
    const head = () => { oval(x + dx * 11, y + dy * 6 - 2, 6, 5, '#28586c'); oval(x + dx * 11, y + dy * 6 - 3, 5, 4, '#4c94a8') }
    if (dir === 'up') head()
    oval(x, y, 12, 7, '#28586c')
    oval(x, y - 1, 11, 6, '#4c94a8')
    oval(x, y - 3, 8, 3, '#74bcc8')
    if (dir !== 'up') {
      head()
      c.fillStyle = '#182830'
      if (dir === 'down') { c.fillRect(x - 3, y + 2, 1, 2); c.fillRect(x + 2, y + 2, 1, 2) } else c.fillRect(x + dx * 14, y - 5, 1, 2)
    }
  }

  private drawEntity(e: Entity, map: GameMap, x: number, y: number) {
    const { c } = this
    const o = e.obj
    if (o?.kind === 'item') {
      const img = this.images.get(this.p.items[o.item]?.icon)
      if (img) c.drawImage(img, x - 1, y - 3, 18, 18)
      return
    }
    if (o?.kind === 'character' && o.patch) {
      c.fillStyle = '#8c6844'; c.fillRect(x + 1, y + 5, 14, 9); c.fillStyle = '#a88058'; c.fillRect(x + 2, y + 6, 12, 6)
      const now = this.growing(o, map.id)
      if (!now) return
      if (now.wet > now.part * 4) { c.fillStyle = 'rgba(60,40,30,.35)'; c.fillRect(x + 1, y + 5, 14, 9) }
      const tree = this.p.characters[now.item.grows?.sprite ?? ''], art = tree && this.images.get(tree.image)
      if (now.part >= 1 && tree && art) { const f = spriteFrame(tree, 'down', 0); c.drawImage(art, f.sx, f.sy, tree.frameW, tree.frameH, x + TILE / 2 - tree.frameW / 2, y + TILE - tree.frameH, tree.frameW, tree.frameH); return }
      const h = now.part < 0.25 ? 0 : now.part < 0.5 ? 4 : now.part < 0.75 ? 9 : 15
      if (!h) { c.fillStyle = '#5c4028'; c.fillRect(x + 7, y + 8, 2, 2); return }
      c.fillStyle = '#3c8848'; c.fillRect(x + 7, y + 11 - h, 2, h)
      c.fillStyle = '#58b058'; for (let i = 0; i < h; i += 4) { c.fillRect(x + 3 + (i % 8 ? 1 : 0), y + 8 - i, 4, 3); c.fillRect(x + 9, y + 6 - i, 4, 3) }
      if (now.part >= 0.75) { c.fillStyle = now.part >= 1 ? '#e04850' : '#f8a8c8'; for (const [a, b] of [[4, -3], [10, -1], [7, -7], [11, 4], [3, 3]]) c.fillRect(x + a, y + b, 3, 3) }
      return
    }
    const pal = e === this.world.pal, s = pal ? this.palSprite : this.p.characters[o ? this.world.spriteOf(o) : this.s.sprite]
    const img = s && this.images.get(s.image)
    let lift = 0
    if (e.mv?.hop) {
      lift = Math.round(Math.sin((e.mv.t / e.mv.total) * Math.PI) * 12)
      c.fillStyle = 'rgba(0,0,0,.25)'; c.fillRect(x + 3, y + 13, 10, 3)
    }
    else if (this.p.look?.style && s && img && !e.size && !isWater(kindAt(this.p, map, e.x, e.y, e.high))) shade(c, x + TILE / 2, y + TILE - 2, Math.min(9, Math.round(s.frameW * 0.36)), 2)
    if (!o && !pal) lift += Math.round(this.lift)
    const afloat = !o && !pal && isWater(kindAt(this.p, map, e.x, e.y, e.high))
    if (afloat) {
      const bob = Math.floor(this.ticks / 24) % 2
      this.raft(x + TILE / 2, y + 10 + bob, e.dir)
      lift += 5 - bob
    }
    if (!s || !img) { if (pal) return; c.fillStyle = '#e06058'; c.fillRect(x + 2, y - 6, 12, 20); return }
    // Pokémon shuffle on the spot while they wait.
    const half = pal && !e.mv ? Math.floor(this.ticks / 16) % 2 === 1 : e.mv && e.mv.t / e.mv.total < 0.6
    const f = spriteFrame(s, e.dir, half ? ((e.foot + 1) as 1 | 2) : 0)
    const px = x + TILE / 2 - s.frameW / 2, py = y + TILE - s.frameH - lift
    if (f.flip) { c.save(); c.translate(px + s.frameW, py); c.scale(-1, 1); c.drawImage(img, f.sx, f.sy, s.frameW, s.frameH, 0, 0, s.frameW, s.frameH); c.restore() }
    else c.drawImage(img, f.sx, f.sy, s.frameW, s.frameH, px, py, s.frameW, s.frameH)
    // Tall grass hides your feet.
    if (!e.mv?.hop && kindAt(this.p, map, e.x, e.y, e.high) === 'grass') {
      const i = e.y * map.w + e.x
      for (const l of LAYERS.slice(0, 2)) if (this.p.tilesets[map.tilesets[cellSlot(map.layers[l][i])]]?.kinds[cellTile(map.layers[l][i])] === 'grass') this.drawTile(map, map.layers[l][i], x, y, 7)
    }
  }
}

/** Water you can set out on. */
const swims = (k: TileKind) => isWater(k) && k !== 'waterfall'
/** A key's name as people know it. */
const keyName = (code: string) => ({ Escape: 'Esc', ArrowUp: 'Up arrow', ArrowDown: 'Down arrow', ArrowLeft: 'Left arrow', ArrowRight: 'Right arrow', ShiftLeft: 'Left Shift', ShiftRight: 'Right Shift' } as Record<string, string>)[code] ?? code.replace(/^Key|^Digit/, '').replace(/([a-z])([A-Z0-9])/g, '$1 $2')
