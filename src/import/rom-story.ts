/**
 * Writes a ROM's scripts out the way their source files would have them, so
 * the same reader (story.ts) can turn both into events. Labels carry what
 * they point at: S_ a script, T_ words, M_ steps, I_ a shop's shelf.
 *
 * What each command holds comes from the generated tables; what the numbers
 * mean follows asm/macros/event.inc in the decompilations.
 */
import type { Lines } from './maps'
import { ptr, u16, u32, words } from './rom-bytes'
import type { RomFamily } from './rom-tables'

const hex = (n: number) => n.toString(16).toUpperCase()
const HOW = ['lt', 'eq', 'gt', 'le', 'ge', 'ne']
const FADES = ['FADE_FROM_BLACK', 'FADE_TO_BLACK', 'FADE_FROM_WHITE', 'FADE_TO_WHITE']
/** The ready-made scripts that `callstd` runs, by number; the rest differ between games. */
const BOXES = ['', '', 'MSGBOX_NPC', 'MSGBOX_SIGN', 'MSGBOX_DEFAULT', 'MSGBOX_YESNO', 'MSGBOX_AUTOCLOSE']
/** Kinds of trainer battle: what the macro is called and what its pointers are. */
const FIGHTS: Record<number, [string, string]> = {
  0: ['single', 'TT'], 1: ['single', 'TTS'], 2: ['single', 'TTS'], 3: ['no_intro', 'T'], 4: ['double', 'TTT'], 5: ['rematch', 'TT'], 6: ['double', 'TTTS'], 7: ['rematch_double', 'TTT'], 8: ['double', 'TTTS'],
  9: ['earlyrival', 'TT'], 10: ['set_trainer_a', 'TT'], 11: ['set_trainer_b', 'TT'], 12: ['tower', 'TT'],
}
const SKIP = new Set('nop nop1 loadbyte loadword setptr loadbytefromptr setptrbyte copylocal copybyte compare_local_to_local compare_local_to_value compare_local_to_ptr compare_ptr_to_local compare_ptr_to_value compare_ptr_to_ptr writebytetoaddr loadbytefromaddr compare_local_to_addr compare_addr_to_local compare_addr_to_value compare_addr_to_addr signmsg normalmsg loadhelp unloadhelp setmysteryeventstatus setvaddress comparestat comparehiddenvar gotonative'.split(' '))

export interface Header { key: string; at: number }
export interface Call { name: string; args: number[]; next: number; kind?: number; flags?: number }

/** What the older games call routines that later ones have under another name. */
const NOW: Record<string, string> = {
  StartLegendaryBattle: 'BattleSetup_StartLegendaryBattle', StartRayquazaBattle: 'BattleSetup_StartLegendaryBattle', StartSouthernIslandBattle: 'BattleSetup_StartLatiBattle',
  AreLeadMonEVsMaxedOut: 'Special_AreLeadMonEVsMaxedOut', GivLeadMonEffortRibbon: 'GiveLeadMonEffortRibbon', LeadMonNicknamed: 'IsLeadMonNicknamedOrNotEnglish', BeginCyclingRoadChallenge: 'Special_BeginCyclingRoadChallenge', ViewWallClock: 'Special_ViewWallClock', ShowDiploma: 'Special_ShowDiploma',
  GetPartyMonSpecies: 'ScriptGetPartyMonSpecies', GetStarterSpecies: 'GetStarterPokemon', DoDeoxysTriangleInteraction: 'DoDeoxysRockInteraction', ShakeScreenInElevator: 'ShakeScreen', DoSealedChamberShakingEffect1: 'DoSealedChamberShakingEffect_Long', DoSealedChamberShakingEffect2: 'DoSealedChamberShakingEffect_Short',
  CompletedHoennPokedex: 'HasAllHoennMons', SelectMonForNPCTrade: 'ChoosePartyMon', PutZigzagoonInPlayerParty: 'LoadWallyZigzagoon', sub_80C7958: 'LookThroughPorthole', sub_80818A4: 'DoOrbEffect', sub_80818FC: 'FadeOutOrbEffect', sub_8081924: 'Script_FadeOutMapMusic', sub_807E25C: 'DoWhiteFlash',
  SetDepartmentStoreFloorVar: 'SetDeptStoreFloor', DisplayCurrentElevatorFloor: 'DrawElevatorCurrentFloorWindow', SpawnCameraDummy: 'SpawnCameraObject', RemoveCameraDummy: 'RemoveCameraObject', DoCredits: 'CB2_StartCreditsSequence', GetContestWinnerNick: 'BufferContestWinner',
  ShouldMoveLilycoveFanClubMember: 'IsFanClubMemberFanOfPlayer', GetNumMovedLilycoveFanClubMembers: 'GetNumFansOfPlayerInTrainerFanClub', UpdateMovedLilycoveFanClubMembers: 'TryLoseFansFromPlayTime', sub_810FF48: 'UpdateTrainerFanClubGameClear', sub_810FF60: 'TryGainNewFanFromCounter',
}
export class RomLines implements Lines {
  private seen = new Map<string, [string[], number]>()
  private sizes: ({ name: string; args: number[] } | null)[]
  private lengths = new Map<number, number>()
  /** Where the counter where Pokémon are healed begins, once known. */
  nurse = new Set<number>()
  /** People whose job only shows in what their script does. */
  jobs = new Map<number, string>()
  constructor(readonly b: Uint8Array, readonly f: RomFamily, readonly wide: boolean, private readonly names: string[]) {
    this.sizes = f.commands.map((c) => { const [name, ...a] = c.split(' '); return name ? { name, args: a[0] === '?' ? [] : a.map(Number) } : null })
  }
  private to = (v: number) => (v >= 0x08000000 && v < 0x08000000 + this.b.length ? v - 0x08000000 : null)
  private label = (kind: 'S' | 'T' | 'M' | 'I' | 'D' | 'B', v: number): string => {
    const p = this.to(v)
    return p === null ? 'NULL' : `${kind}_${hex(p)}${kind === 'S' && this.nurse.has(p) ? '_PkmnCenterNurse' : kind === 'S' && this.jobs.has(p) ? `_EventScript_${this.jobs.get(p)}` : ''}`
  }
  script = (at: number | null) => (at === null ? '0x0' : this.label('S', at + 0x08000000))
  flag = (n: number) => `FLAG_${this.f.flags[n] && this.f.flags[n] !== '-' ? this.f.flags[n] : `0x${hex(n)}`}`
  variable = (n: number) => { const s = n >= 0x8000 ? this.f.hands[n - 0x8000] : this.f.vars[n - 0x4000]; return `VAR_${s && s !== '-' ? s : `0x${hex(n)}`}` }
  /** Many commands take either a number or somewhere to find one. */
  value = (n: number) => (n >= 0x4000 && n < 0xc000 ? this.variable(n) : String(n))

  /** One command, or null where there isn't a proper one. */
  read(at: number): Call | null {
    const { b } = this, c = this.sizes[b[at]]
    if (!c || at < 0 || at >= b.length) return null
    if (c.name === 'trainerbattle' && !c.args.length) {
      const f = FIGHTS[b[at + 1]]
      if (!f) return null
      const next = at + 6 + f[1].length * 4
      return { name: c.name, kind: b[at + 1], args: [u16(b, at + 2), ...[...f[1]].map((_, i) => u32(b, at + 6 + i * 4))], next }
    }
    let o = at + 1
    const args = c.args.map((n) => { const v = n === 1 ? b[o] : n === 2 ? u16(b, o) : u32(b, o); o += n; return v })
    if (c.name === 'callnative' && this.wide) {
      // Newer routines keep what they need right behind the call. This is the one that makes a Pokémon.
      const bits = u32(b, o + 6)
      if (b[o] <= 1 && b[o + 1] <= 6 && u16(b, o + 2) > 0 && u16(b, o + 2) < 0xc000 && u16(b, o + 4) > 0 && bits < 1 << 27 && (bits & 0x14) === 0x14) {
        let n = 0
        for (let k = 0; k < 26; k++) if ((bits >> k) & 1) n++
        return { name: 'givemon', args: [u16(b, o + 2), u16(b, o + 4)], next: o + 10 + n * 2, flags: bits }
      }
      o += this.lengths.get(args[0]) ?? 0
    }
    return o <= b.length ? { name: c.name, args, next: o } : null
  }

  /** Works out how much each newer routine keeps behind its call: the least that lets every script using it go on properly. */
  learn(starts: Iterable<number>) {
    const uses = new Map<number, Set<number>>()
    const follow = (at: number, most: number): { ok: boolean; stop?: [number, number] } => {
      for (let o = at, n = 0; n < most; n++) {
        const c = this.read(o)
        if (!c) return { ok: false }
        if (c.name === 'callnative' && !this.lengths.has(c.args[0])) return { ok: true, stop: [c.args[0], c.next] }
        if (!this.sane(c)) return { ok: false }
        if (/^(end|return|goto|gotostd|returnram|endram)$/.test(c.name)) return { ok: true }
        o = c.next
      }
      return { ok: true }
    }
    for (let round = 0; round < 40; round++) {
      uses.clear()
      for (const s of this.reach(starts)) { const r = follow(s, 400); if (r.stop) uses.set(r.stop[0], (uses.get(r.stop[0]) ?? new Set()).add(r.stop[1])) }
      if (!uses.size) return
      for (const [fn, places] of uses) {
        let best = 0, most = -1
        for (let n = 0; n <= 12; n++) { let good = 0; for (const p of places) if (follow(p + n, 12).ok) good++; if (good > most) { most = good; best = n } }
        this.lengths.set(fn, best)
      }
    }
  }
  /** Whether a command makes sense: pointers point somewhere and choices are ones there are. */
  private sane(c: Call): boolean {
    const p = (v: number) => this.to(v) !== null
    switch (c.name) {
      case 'nop': case 'nop1': return false
      case 'call': case 'goto': return p(c.args[0])
      case 'goto_if': case 'call_if': return c.args[0] < 6 && p(c.args[1])
      case 'applymovement': return p(c.args[1])
      case 'loadword': return c.args[0] < 4
      case 'message': return !c.args[0] || p(c.args[0])
      case 'callstd': case 'gotostd': return c.args[0] < 12
      case 'special': return c.args[0] < this.f.specials.length + 200
      case 'setvar': case 'addvar': case 'subvar': case 'compare_var_to_value': case 'setorcopyvar': case 'copyvar': case 'specialvar': return (c.args[0] >= 0x4000 && c.args[0] < 0x4400) || (c.args[0] >= 0x8000 && c.args[0] < 0x8020)
      case 'setflag': case 'clearflag': case 'checkflag': return c.args[0] < 0x5000
    }
    return true
  }
  /** Every script that can be got to from these. */
  reach(starts: Iterable<number>): Set<number> {
    const out = new Set<number>(), todo = [...starts]
    while (todo.length) {
      const s = todo.pop()!
      if (out.has(s)) continue
      out.add(s)
      for (let o = s, n = 0; n < 500; n++) {
        const c = this.read(o)
        if (!c) break
        const go = c.name === 'goto' || c.name === 'call' ? c.args[0] : c.name === 'goto_if' || c.name === 'call_if' ? c.args[1] : c.name === 'trainerbattle' && c.kind !== undefined && FIGHTS[c.kind][1].endsWith('S') ? c.args[c.args.length - 1] : 0
        const p = go ? this.to(go) : null
        if (p !== null) todo.push(p)
        if (/^(end|return|goto|gotostd|returnram|endram)$/.test(c.name)) break
        o = c.next
      }
    }
    return out
  }
  /** Everything a script and what it calls does, in no special order. */
  *all(start: number): Generator<Call> {
    for (const s of this.reach([start])) for (let o = s, n = 0; n < 500; n++) { const c = this.read(o); if (!c) break; yield c; if (/^(end|return|goto|gotostd)$/.test(c.name)) break; o = c.next }
  }

  find(label: string): [string[], number] | undefined {
    const m = /^([SMID])_([0-9A-F]+)/.exec(label)
    if (!m) return this.seen.get(label)
    let at = this.seen.get(label)
    if (!at) { const o = parseInt(m[2], 16); at = [m[1] === 'S' ? this.write(o) : m[1] === 'M' ? this.steps(o) : this.shelf(o, m[1] === 'D' ? 'DECOR' : 'ITEM'), 0]; this.seen.set(label, at) }
    return at
  }
  /** Lines under a name of our own, such as what a map does by itself. */
  put(label: string, lines: string[]) { this.seen.set(label, [lines, 0]) }
  /** The same, for one place: only what can happen there is looked through. */
  at(starts: number[]): Lines {
    const own = () => [...this.reach(starts)].map((s) => this.find(this.script(s))![0])
    return { find: (l) => this.find(l), text: (l, s, f) => this.text(l, s, f), has: (l) => this.has(l, own()), said: (r) => this.said(r, own()) }
  }
  has(line: string, among = [...this.seen.values()].map((x) => x[0])): boolean { return among.some((l) => l.includes(line)) }
  said(what: RegExp, among = [...this.seen.values()].map((x) => x[0])): string {
    for (const l of among) for (const x of l) for (const t of x.match(/\bT_[0-9A-F]+/g) ?? []) { const m = what.exec(this.text(t, false, () => '').replace(/\n/g, ' ')); if (m) return m[1] ?? '' }
    return ''
  }
  text(label: string, sign = false, fill?: (slot: string) => string): string {
    // Raised dots, after six numbers about the box they're in.
    if (/^B_/.test(label)) { let s = ''; for (let o = parseInt(label.slice(2), 16) + 6, n = 0; n < 300 && this.b[o] !== 0xff; o++, n++) s += this.b[o] === 0xfe || this.b[o] === 0xfb || this.b[o] === 0xfa ? '\n' : (DOTS[this.b[o]] ?? ''); return s.trim() }
    if (!/^T_/.test(label)) return ''
    const at = parseInt(label.slice(2), 16), s = words(this.b, at, sign, fill && ((n) => (n >= 2 && n <= 4 ? fill(`STR_VAR_${n - 1}`) || '…' : n === 6 ? '{text:ex-rival}' : n >= 7 && n <= 13 ? this.names[n - 7] : null)))
    return s ?? ''
  }

  private steps(at: number): string[] {
    const out: string[] = []
    for (let o = at; o < at + 200 && this.b[o] !== 0xfe; o++) out.push(this.f.steps[this.b[o]] || 'step')
    return [...out, 'step_end']
  }
  private shelf(at: number, what = 'ITEM'): string[] {
    const out: string[] = []
    for (let o = at; o < at + 100 && u16(this.b, o); o += 2) out.push(`.2byte ${what}_N${u16(this.b, o)}`)
    return [...out, '']
  }
  /** Two opponents at once: code picks them up from two lone lines near the script that asks for it. */
  private pair(from: number): [number, number][] | null {
    const at = (o: number, kind: number) => this.b[o] === 0x5c && this.b[o + 1] === kind && this.to(u32(this.b, o + 6)) !== null && this.to(u32(this.b, o + 10)) !== null && this.b[o + 14] === 2
    for (let o = from; o < from + 0x800; o++) if (at(o, 10)) for (let p = o + 15; p < o + 24; p++) if (at(p, 11)) return [o, p].map((q) => [u16(this.b, q + 2), u32(this.b, q + 10)])
    return null
  }
  private write(start: number): string[] {
    const out: string[] = [], { label, value, variable, flag } = this
    const place = (g: number, n: number) => (g === 0x7f && n === 0x7f ? 'MAP_DYNAMIC' : `MAP_${g}_${n}`)
    let loaded = 0, test: string[] | null = null
    for (let o = start, n = 0; n < 500; n++) {
      const c = this.read(o)
      if (!c) return [...out, 'end']
      const a = c.args
      o = c.next
      const put = (...x: (string | number)[]) => out.push(x.length ? `${c.name} ${x.join(', ')}` : c.name)
      if (SKIP.has(c.name)) { if (c.name === 'loadword' && a[0] === 0) loaded = a[1]; continue }
      switch (c.name) {
        case 'end': case 'return': put(); return out
        case 'returnram': case 'endram': case 'killscript': out.push('end'); return out
        case 'goto': put(label('S', a[0])); return out
        case 'call': put(label('S', a[0])); break
        case 'goto_if': case 'call_if': {
          const to = label('S', a[1]), kind = c.name.slice(0, 4), how = HOW[a[0]]
          if (!test || !how) { out.push(`${kind}_if_unknown ${to}`); break }
          const [what, x, y] = test
          if (what === 'compare') out.push(`${kind}_if_${how} ${x}, ${y}, ${to}`)
          // These answer 1 for yes and 0 for no.
          else { const yes = (how === 'eq') || how === 'ge' || how === 'gt'; out.push(`${kind}_if_${what === 'flag' ? (yes ? 'set' : 'unset') : yes ? 'defeated' : 'not_defeated'} ${x}, ${to}`) }
          break
        }
        case 'compare_var_to_value': test = ['compare', variable(a[0]), String(a[1])]; break
        case 'compare_var_to_var': test = ['compare', variable(a[0]), variable(a[1])]; break
        case 'checkflag': test = ['flag', flag(a[0])]; break
        case 'checktrainerflag': test = ['trainer', `TRAINER_N${a[0]}`]; break
        // Ruby and Sapphire have four lights where later games have seven.
        case 'setflashradius': out.push(`setflashlevel ${a[0] ? a[0] * 2 - 1 : 0}`); break
        case 'animateflash': put(a[0] && this.f.commands.some((x) => x.startsWith('setflashradius')) ? a[0] * 2 - 1 : a[0]); break
        case 'setvar': put(variable(a[0]), a[1]); break
        case 'addvar': case 'subvar': put(variable(a[0]), a[1]); break
        case 'copyvar': // Copying from “variable 1” is a slip in the original scripts for setting it to 1.
          out.push(`${a[1] < 0x4000 ? 'setvar' : 'copyvar'} ${variable(a[0])}, ${a[1] < 0x4000 ? a[1] : variable(a[1])}`); break
        case 'setorcopyvar': put(variable(a[0]), value(a[1])); break
        case 'setflag': case 'clearflag': put(flag(a[0])); break
        case 'settrainerflag': case 'cleartrainerflag': put(`TRAINER_N${a[0]}`); break
        case 'callstd': case 'gotostd': {
          const k = a[0]
          if (k === 0 || k === 1) out.push(`${k ? 'finditem' : 'giveitem'} VAR_0x8000, VAR_0x8001`)
          else if (BOXES[k]) out.push(`msgbox ${label('T', loaded)}, ${BOXES[k]}`)
          else if (k === 7) out.push('givedecoration VAR_0x8000')
          else if (loaded) { out.push(`message ${label('T', loaded)}`); loaded = 0 }
          if (c.name === 'gotostd') { out.push('end'); return out }
          break
        }
        case 'message': case 'messageinstant': case 'messageautoscroll': out.push(`message ${label('T', a[0] || loaded)}`); break
        case 'braillemessage': put(label('B', a[0])); break
        case 'pokenavcall': out.push(`pokenavcall ${label('T', a[0])}`); break
        case 'special': {
          const pair = this.special(a[0]) === 'DoSpecialTrainerBattle' ? this.pair(o) : null
          if (pair) out.push(`multi_2_vs_2 ${pair.map(([n, t]) => `TRAINER_N${n}, ${label('T', t)}`).join(', ')}, TRAINER_PARTNER`)
          else put(this.special(a[0]))
          break
        }
        case 'specialvar': put(variable(a[0]), this.special(a[1])); break
        case 'applymovement': put(this.who(a[0], a.slice(2)), label('M', a[1])); break
        case 'removeobject': case 'addobject': case 'showobjectat': case 'hideobjectat': put(this.who(a[0], a.slice(1))); break
        // Which scene brings the player into view is told by who it names.
        case 'showplayer': case 'hideplayer': out.push(`${c.name === 'showplayer' ? 'addobject' : 'removeobject'} ${this.who(a[0], a.slice(1))}`); break
        case 'setobjectxy': case 'setobjectxyperm': case 'turnobject': put(...a.map(value)); break
        case 'setobjectmovementtype': put(value(a[0]), `MOVEMENT_TYPE_${this.f.movements[a[1]] ?? ''}`); break
        case 'warphole': put(place(a[0], a[1])); break
        case 'fadescreen': case 'fadescreenspeed': case 'fadescreenswapbuffers': put(FADES[a[0]] ?? a[0]); break
        case 'setweather': put(weather(a[0])); break
        case 'pokemart': put(label('I', a[0])); break
        case 'pokemartdecoration': case 'pokemartdecoration2': put(label('D', a[0])); break
        case 'bufferstring': put(a[0], label('T', a[1])); break
        case 'trainerbattle': {
          if (c.kind === undefined) {
            // Newer versions spell every part out: opponents, words, scripts and switches.
            const [bits, , one, intro, lose, then, , two, , lose2, , , few] = a, on = (k: number) => !!((bits >> k) & 1)
            if (two) out.push(`trainerbattle_two_trainers TRAINER_N${one}, ${label('T', lose)}, TRAINER_N${two}, ${label('T', lose2)}`)
            else if (on(6)) out.push(`trainerbattle_earlyrival TRAINER_N${one}, ${label('T', lose)}, NULL`)
            else if (!this.to(intro)) out.push(`trainerbattle_no_intro TRAINER_N${one}, ${label('T', lose)}`)
            else out.push(`trainerbattle_${on(0) ? 'double' : on(1) ? 'rematch' : 'single'} TRAINER_N${one}, ${label('T', intro)}, ${label('T', lose)}${on(0) ? `, ${label('T', few)}` : ''}${this.to(then) !== null ? `, ${label('S', then)}` : ''}`)
            if (!on(4) && this.to(then) !== null) { /* what follows waits for the battle either way */ }
          } else { const [name, kinds] = FIGHTS[c.kind]; out.push(`trainerbattle_${name} TRAINER_N${a[0]}, ${[...kinds].map((k, i) => label(k as 'T', a[i + 1])).join(', ')}`) }
          break
        }
        case 'callnative': put(`N${hex(a[0])}`); break
        case 'dynmultipush': break
        default:
          if (/^(warp|set\w*warp)/.test(c.name) && a.length === 5) put(place(a[0], a[1]), ...(a[2] !== 255 ? [a[2]] : [value(a[3]), value(a[4])]))
          else put(...a.map(value))
      }
    }
    return [...out, 'end']
  }
  private special(n: number): string { const s = this.f.specials[n]; return s && s !== '-' ? NOW[s] ?? s : `Routine${n}` }
  /** Someone, and which map they're on when it's said. */
  private who(n: number, at: number[]): string { return at.length === 2 ? `MAP_${at[0]}_${at[1]}/${value0(n)}` : this.value(n) }
}
/** Raised dots by number, each bit a dot. */
const DOTS: Record<number, string> = Object.fromEntries([...' A,CBIFE'.split('').map((c, i) => [[0, 1, 4, 3, 5, 6, 7, 9][i], c]), ...'DHJGKMLSPONRTQ.W-UXVZY'.split('').map((c, i) => [[11, 13, 14, 15, 17, 19, 21, 22, 23, 25, 27, 29, 30, 31, 44, 46, 48, 49, 51, 53, 57, 59][i], c])])
const SKY = ['NONE', 'SUNNY_CLOUDS', 'SUNNY', 'RAIN', 'SNOW', 'RAIN_THUNDERSTORM', 'FOG_HORIZONTAL', 'VOLCANIC_ASH', 'SANDSTORM', 'FOG_DIAGONAL', 'UNDERWATER', 'SHADE', 'DROUGHT', 'DOWNPOUR', 'UNDERWATER_BUBBLES']
export const weather = (n: number) => `WEATHER_${SKY[n] ?? 'NONE'}`
const value0 = (n: number) => String(n)

/* ------------------------------------------------------------- tables */

/**
 * The menus scripts can open. Each is a list of words and where it's kept, and
 * the lists sit just before the table that names them, which is the second sign
 * that this is the right one.
 */
export function findMenus(b: Uint8Array): Map<string, string[]> {
  const list = (at: number): string[] | null => {
    const p = ptr(b, at), n = b[at + 4]
    if (p === null || !n || n > 16 || b[at + 5] || b[at + 6] || b[at + 7] || (p & 3)) return null
    const out: string[] = []
    for (let i = 0; i < n; i++) {
      const t = ptr(b, p + i * 8)
      if (t === null || (u32(b, p + i * 8 + 4) && i < 0)) return null
      const s = words(b, t, false, () => '…')
      if (s === null || s.length > 40) return null
      out.push(s.trim() || '…')
    }
    return out
  }
  const quick = (at: number) => (b[at + 3] === 8 || b[at + 3] === 9) && b[at + 4] > 0 && b[at + 4] <= 16 && !b[at + 5] && !b[at + 6] && !b[at + 7]
  let best = new Map<string, string[]>()
  for (let o = 0; o + 8 <= b.length; o += 4) {
    if (!quick(o) || (o >= 8 && quick(o - 8) && list(o - 8))) continue
    let n = 0
    while (quick(o + n * 8)) n++
    if (n < 40 || n <= best.size) continue
    const all: string[][] = []
    for (let i = 0; i < n; i++) { const l = list(o + i * 8); if (!l) break; all.push(l) }
    if (all.length < 40 || all.length <= best.size) continue
    const near = all.filter((_, i) => { const p = ptr(b, o + i * 8)!; return Math.abs(p - o) < 0x4000 }).length
    if (near > all.length * 0.6) best = new Map(all.map((l, i) => [String(i), l]))
  }
  return best
}

/** The three Pokémon in the professor's bag: after where the balls and the names are drawn. */
export function findStarters(b: Uint8Array): number[] | null {
  const is = (o: number, want: number[]) => want.every((v, i) => b[o + i] === v)
  const three = (p: number) => { const s = [u16(b, p), u16(b, p + 2), u16(b, p + 4)]; return !(p & 1) && s.every((x) => x > 0 && x < 3000) && new Set(s).size === 3 ? s : null }
  for (let o = 0; o + 32 <= b.length; o++) {
    if (b[o] !== 60 || b[o + 1] !== 64 || !is(o, [60, 64, 120, 88, 180, 64])) continue
    // The names' places are next to the balls', before or after; so are the Pokémon.
    let names = -1
    for (let p = Math.max(0, o - 64); p <= o + 64 && names < 0; p++) if (is(p, [0, 9, 16, 10, 8, 4])) names = p
    if (names < 0) continue
    if (names > o && names - o <= 8) for (let p = names + 6; p <= names + 10; p++) { const s = three(p); if (s) return s }
    // Newer builds lay it out backwards, with the window's own eight bytes between.
    if (names < o || names - o > 8) { const s = o >= 16 ? three(o - 16) : null; if (s && !u16(b, o - 10)) return s }
  }
  return null
}

/** The three Pokémon of someone who fights at your side: twenty bytes each, with full potential and a proper spread of training. */
export function findPartner(b: Uint8Array, known: (species: number) => boolean): { species: number; level: number; nature: number; evs: number[]; moves: number[] }[] | null {
  const at = (o: number) => {
    const evs = [...b.subarray(o + 5, o + 11)], moves = [12, 14, 16, 18].map((k) => u16(b, o + k)), sum = evs.reduce((x, y) => x + y, 0)
    if (b[o + 2] !== 31 || b[o + 3] < 1 || b[o + 3] > 100 || b[o + 4] > 24 || b[o + 11] || sum < 500 || sum > 510 || !known(u16(b, o)) || new Set(moves).size !== 4 || moves.some((m) => !m || m > 1500)) return null
    return { species: u16(b, o), level: b[o + 3], nature: b[o + 4], evs, moves }
  }
  for (let o = 0; o + 60 <= b.length; o += 2) if (b[o + 2] === 31 && b[o + 22] === 31 && b[o + 42] === 31) { const l = [at(o), at(o + 20), at(o + 40)]; if (l.every(Boolean)) return l as NonNullable<ReturnType<typeof at>>[] }
  return null
}

export interface RomBerry { name: string; hours: number; crop: number; flavour: [number, number, number, number, number] }
/** Every berry, in the order of the items: 28 bytes each, told by their names, two descriptions and small numbers. */
export function findBerries(b: Uint8Array): RomBerry[] {
  const at = (o: number): RomBerry | null => {
    if (o + 28 > b.length || ptr(b, o + 12) === null || ptr(b, o + 16) === null || b[o] < 0xa1 || b[o] === 255 || b[o + 7] > 5 || !b[o + 11] || b[o + 10] < b[o + 11] || b[o + 10] > 30 || !b[o + 20] || b[o + 20] > 48 || b.subarray(o + 21, o + 26).some((x) => x > 60) || !b.subarray(o, o + 7).includes(255)) return null
    const name = words(b, o)
    return name ? { name, hours: b[o + 20], crop: b[o + 11], flavour: [...b.subarray(o + 21, o + 26)] as RomBerry['flavour'] } : null
  }
  for (let o = 0; o + 28 * 20 <= b.length; o += 4) {
    if (b[o + 15] !== 8 && b[o + 15] !== 9) continue
    if (!at(o) || !at(o + 28) || !at(o + 56)) continue
    const out: RomBerry[] = []
    for (let p = o; ; p += 28) { const x = at(p); if (!x) break; out.push(x) }
    if (out.length >= 20) return out
  }
  return []
}
/** What full-grown trees look like: lists of nine pictures, then for each the colours it uses as it grows. */
export function findTrees(b: Uint8Array): { pic: number; slot: number }[] {
  const list = (o: number) => { const p = ptr(b, o); return p !== null && [0, 1, 2, 3, 4, 5, 6, 7, 8].every((i) => ptr(b, p + i * 8) !== null && u16(b, p + i * 8 + 4) === (i < 3 ? 128 : 256)) ? p : null }
  const slots = (o: number) => { const p = ptr(b, o); return p !== null && [0, 1, 2, 3, 4].every((i) => b[p + i] >= 2 && b[p + i] <= 5) ? b[p + 4] : null }
  for (let o = 0; o + 160 <= b.length; o += 4) {
    if ((b[o + 3] !== 8 && b[o + 3] !== 9) || list(o) === null) continue
    let n = 0
    while (list(o + n * 4) !== null) n++
    if (n < 20) { o += n * 4; continue }
    const looks = Array.from({ length: n }, (_, i) => ({ pic: ptr(b, list(o + i * 4)! + 64)!, slot: slots(o + (n + i) * 4) }))
    return looks.every((x) => x.slot !== null) ? (looks as { pic: number; slot: number }[]) : []
  }
  return []
}
/** What grows where when a game begins: tree, then which berry. */
export function findPlanted(b: Uint8Array, op: number): Map<number, number> {
  const ok = (o: number) => b[o] === op && b[o + 1] > 0 && b[o + 1] < 128 && b[o + 2] > 0 && b[o + 2] < 100 && b[o + 3] <= 5
  for (let o = 0; op > 0 && o + 40 <= b.length; o++) {
    if (!ok(o) || !ok(o + 4) || !ok(o + 8)) continue
    let n = 0
    while (ok(o + n * 4)) n++
    if (n >= 20) return new Map(Array.from({ length: n }, (_, i) => [b[o + i * 4 + 1], b[o + i * 4 + 2]]))
    o += n * 4
  }
  return new Map()
}

/** Where a lost battle ends up: map, then across and down, for every town. */
export function findRests(b: Uint8Array, there: (group: number, map: number, x: number, y: number) => boolean): Map<string, [string, string, string]> {
  const ok = (o: number) => o + 8 <= b.length && b[o + 6] === 0 && b[o + 7] === 0 && b[o + 3] === 0 && b[o + 5] === 0 && b[o + 2] > 0 && b[o + 4] > 0 && there(b[o], b[o + 1], b[o + 2], b[o + 4])
  for (let o = 0; o < b.length; o += 4) {
    let n = 0
    while (ok(o + n * 8)) n++
    if (n < 15) continue
    // Every town once, and at most two beds in one place.
    const l = Array.from({ length: n }, (_, i) => o + i * 8)
    if (new Set(l.map((q) => `${b[q]}.${b[q + 1]}`)).size >= n - 2) return new Map(l.map((q, i) => [String(i + 1), [`MAP_${b[q]}_${b[q + 1]}`, String(b[q + 2]), String(b[q + 4])]]))
    o += n * 8 - 4
  }
  return new Map()
}
/** The ferry's stops: eleven places, seven of them harbours where you land on the same spot. */
export function findFerry(b: Uint8Array, there: (group: number, map: number, x: number, y: number) => boolean): [string, string, string][] {
  for (let o = 0; o + 44 <= b.length; o++) {
    const x = b[o + 6], y = b[o + 7]
    if (!x || !y || x > 63 || b[o + 10] !== x || b[o + 11] !== y) continue
    let k = 1
    while (k < 8 && b[o + k * 4 + 2] === x && b[o + k * 4 + 3] === y) k++
    const l = Array.from({ length: 11 }, (_, i) => o + i * 4)
    if (k === 8 && b[o + 2] !== x && new Set(l.map((q) => `${b[q]}.${b[q + 1]}`)).size === 11 && l.every((q) => there(b[q], b[q + 1], b[q + 2], b[q + 3]))) return l.map((q) => [`MAP_${b[q]}_${b[q + 1]}`, String(b[q + 2]), String(b[q + 3])])
  }
  return []
}
/** Longer menus, in a table of equal rows with room to spare at the end of most. */
export function findLists(b: Uint8Array): Map<string, string[]> {
  const row = (o: number, wide: number): string[] | null => {
    let n = 0
    while (n < wide && ptr(b, o + n * 4) !== null) n++
    for (let i = n; i < wide; i++) if (u32(b, o + i * 4)) return null
    if (!n) return null
    const l = Array.from({ length: n }, (_, i) => words(b, ptr(b, o + i * 4)!, false, () => '…'))
    return l.every((s) => s && s.length < 25 && !s.includes('\n')) ? l.map((s) => s!.trim()) : null
  }
  for (const [wide, least] of [[16, 10], [12, 7]]) for (let o = 0; o + wide * 4 * least <= b.length; o += 4) {
    // Rows of one word come first in one, of nine in the other; what follows a short row is empty.
    if ((b[o + 3] !== 8 && b[o + 3] !== 9) || u32(b, o + wide * 4 - 4)) continue
    const out: string[][] = []
    for (let r = row(o, wide); r; r = row(o + out.length * wide * 4, wide)) out.push(r)
    // The way out is always the last choice.
    if (out.length >= least && out.filter((l) => /^(exit|quit|cancel|none)$/i.test(l[l.length - 1])).length >= out.length * 0.6) return new Map(out.map((l, i) => [`scroll-${i}`, l]))
  }
  return new Map()
}
/** Trades people offer: sixty bytes each, told by their potentials, names and Pokémon. */
export function findTrades(b: Uint8Array, known: (species: number) => boolean): { want: number; species: number; nickname: string }[] {
  const at = (o: number) => {
    if (o + 60 > b.length || !known(u16(b, o + 12)) || !known(u16(b, o + 56))) return null
    for (let i = 14; i < 20; i++) if (b[o + i] > 31) return null
    if (b[o + 20] > 1 || b[o + 54] > 1 || b[o + 58] || b[o + 59] || !b.subarray(o, o + 11).includes(255) || !b.subarray(o + 43, o + 54).includes(255) || b[o] < 0xa1 || b[o + 43] < 0xa1 || b[o] === 255) return null
    const nickname = words(b, o)
    return nickname && /^[\w .'é’!?-]+$/i.test(nickname) ? { want: u16(b, o + 56), species: u16(b, o + 12), nickname } : null
  }
  for (let o = 0; o + 180 <= b.length; o += 4) {
    if (b[o] < 0xa1 || b[o] === 255 || !at(o) || !at(o + 60) || !at(o + 120)) continue
    const out = []
    for (let p = o; ; p += 60) { const t = at(p); if (!t) break; out.push(t) }
    return out
  }
  return []
}

/** The list of every ground plan, found from the ones maps say they use. */
export function findLayouts(b: Uint8Array, maps: { id: number; at: number }[]): ((id: number) => number | null) | null {
  const two = maps.filter((m, i) => m.id > 0 && maps.findIndex((x) => x.id === m.id) === i)
  if (two.length < 3) return null
  const want = two[0].at + 0x08000000
  for (let o = 0; o + 4 <= b.length; o += 4) {
    if (u32(b, o) !== want) continue
    const base = o - (two[0].id - 1) * 4
    if (base >= 0 && two.every((m) => ptr(b, base + (m.id - 1) * 4) === m.at)) return (id) => (id > 0 ? ptr(b, base + (id - 1) * 4) : null)
  }
  return null
}

/** Which room each secret base leads to and where you come in: four bytes for each of 24 rooms. */
export function findBases(b: Uint8Array, rooms: Map<number, { w: number; h: number }>): { map: number; x: number; y: number }[] {
  if (rooms.size !== 24) return []
  for (let o = 0; o + 96 <= b.length; o++) {
    if (b[o + 1] || b[o + 5] || !rooms.has(b[o])) continue
    const out: { map: number; x: number; y: number }[] = []
    for (let p = o; out.length < 24; p += 4) { const r = rooms.get(b[p]); if (!r || b[p + 1] || !b[p + 3] || b[p + 2] >= r.w || b[p + 3] >= r.h) break; out.push({ map: b[p], x: b[p + 2], y: b[p + 3] }) }
    if (out.length === 24 && new Set(out.map((x) => x.map)).size === 24) return out
  }
  return []
}

/**
 * The moves tutors teach, which they count by themselves. Who can learn them
 * comes right after, a bit for each move, and that is the second sign.
 */
export function findTutors(b: Uint8Array, known: (move: number) => boolean): { moves: number[]; of: (species: number) => number[] } | null {
  for (let o = 0; o + 1200 < b.length; o += 2) {
    if (b[o] !== 5 || b[o + 1] || u16(b, o + 2) !== 14 || u16(b, o + 4) !== 25 || u16(b, o + 6) !== 34) continue
    const moves: number[] = []
    while (moves.length < 32 && known(u16(b, o + moves.length * 2))) moves.push(u16(b, o + moves.length * 2))
    for (let n = moves.length; n >= 8; n--) {
      const size = n > 16 ? 4 : 2, near = (o + n * 2 + size - 1) & ~(size - 1), far = (o + n * 2 + 3) & ~3
      // Some compilers leave a gap first, which looks like a Pokémon that learns nothing. Only number 0 is one.
      const at = far > near && u16(b, near) === 0 && u16(b, far) === 0 && u16(b, far + 2) ? far : near, bits = (i: number) => (size === 4 ? u32(b, at + i * 4) : u16(b, at + i * 2))
      let some = 0, bad = bits(0) !== 0 || new Set(moves.slice(0, n)).size !== n
      for (let i = 1; i < 252 && !bad; i++) { if (n < size * 8 && bits(i) >= 2 ** n) bad = true; if (bits(i)) some++ }
      if (!bad && some > 180) return { moves: moves.slice(0, n), of: (i) => moves.slice(0, n).filter((_, k) => at + i * size + size <= b.length && Math.floor(bits(i) / 2 ** k) % 2) }
    }
  }
  return null
}
