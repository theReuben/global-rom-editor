/**
 * Turns the original story's scripts into events people can read and change.
 * Every jump becomes an "if", every script variable the story keeps becomes
 * a number or a switch, and anything that only the original's own code can
 * do is left out and counted, so the notes can say what's missing.
 *
 * What each command does follows scrcmd.c and asm/macros/event.inc.
 */
import { extras, firstFans, type Scene } from './extras'
import { MAP_MUSIC, nested, mapNested, walkBlocks, type Block, type Condition, type Dir, type MoveStep, type SharedEvent, type Weather } from '../engine/project'

/** Where to look things up; made for one map at a time. */
export interface StoryPlace {
  /** Lines of a script and where its label is. */
  find(label: string): [string[], number] | undefined
  text(label: string, words?: (slot: string) => string): string
  /** The number behind a constant; null when it isn't one. */
  number(name: string): number | null
  species(c: string): string
  item(c: string): string
  trainer(c: string): string
  sound(c: string): string
  /** 'player', 'self', 'camera', or someone on this map. */
  who(id: string): string
  /** The story switch that hides them, if they have one. */
  flagOf(who: string): string
  tile(name: string, solid: boolean): [number, number, number, number] | null
  warp(map: string, a: string, b?: string): { map: string; x: number; y: number; dir: Dir } | null
  /** Where the player wakes up from then on. */
  rest(id: string): { map: string; x: number; y: number; dir: Dir } | null
  choices(id: string): string[]
  /** The badge this flag stands for. */
  badge(flag: string): string
  /** What the player looks like when the original says MALE. */
  boy: string
  /** Another look for this place, '' for its usual one. */
  form(layout: string): string | null
  sky(weather: string): Weather | ''
  left(what: string): void
  /** What a trainer says on losing. */
  loses(trainer: string, text: string): void
  /** Remembers a place to go to later, and says which it is. */
  later(to: { map: string; x: number; y: number; dir: Dir }): number
  /** A safari's rules, and where it lets people out; Hoenn's when nothing's named. */
  safari(id: string): { balls: number; steps: number; exit: { map: string; x: number; y: number; dir: Dir } | null } | null
  /** A trade someone offers. */
  trade(id: string): { want: string; species: string; nickname: string; words: [string, string] } | null
  move(c: string): string
  /** The move or item this menu entry names. */
  spelled?(label: string, what?: 'item'): string
  /** The move a tutor counts as this one. */
  tutor?(n: number): string
  /** What's said about each nature. */
  natures?: Record<string, string>
  kanto?: boolean
  /** Where the ferry calls, in the order the original counts them. */
  ferry: { name: string; to: { map: string; x: number; y: number; dir: Dir } | null }[]
  /** An event that hides two things in neighbouring bins. */
  bins(one: string, two: string): string
  /** What the original's own code does to the place, when it can be told. */
  routine(name: string, arg: number | null): Block[] | null
  /** Read from a ROM: things are known by number, not by name. */
  bare?: boolean
  called?(op: string, n: string): string
  label?(script: string): string
  /** Used more than once, or by itself: becomes a shared event. */
  events: Record<string, SharedEvent>
  switches: Record<string, string>
  numbers: Record<string, string>
}

/** `steps`: the amount only matters by which of these it has reached. `any` and `prize`: an item picked in play. */
export type Val = { c: string } | { yes: number; no: number; when: Condition } | { amount: Condition; steps?: number[]; roll?: [number, number] } | { any: string[] } | { prize: string; items: string[] } | { battle: true } | null
type Env = Map<string, Val>
interface Out { list: Block[]; env: Env | null }

const RESULT = 'VAR_RESULT'
const OPS: Record<string, string> = { eq: '=', ne: '!', lt: '<', le: '<=', gt: '>', ge: '>=' }
const FACING: Record<string, Dir> = { DIR_SOUTH: 'down', DIR_NORTH: 'up', DIR_WEST: 'left', DIR_EAST: 'right', 1: 'down', 2: 'up', 3: 'left', 4: 'right' }
const OUTCOME: Record<string, string> = { B_OUTCOME_WON: 'win', B_OUTCOME_LOST: 'lose', B_OUTCOME_DREW: 'lose', B_OUTCOME_RAN: 'run', B_OUTCOME_CAUGHT: 'caught', 1: 'win', 2: 'lose', 3: 'lose', 4: 'run', 7: 'caught' }
/** Things that only matter to the original's own workings. */
const QUIET = new Set(('setworldmapflag set_gym_trainers lock lockall release releaseall waitmessage closemessage waitse waitfanfare waitmoncry waitstate waitdooranim waitbuttonpress waitbuttonpressorpress faceplayer textcolor closebraillemessage incrementgamestat famechecker nop savebgm copyobjectxytoperm showmoneybox hidemoneybox updatemoneybox showcoinsbox hidecoinsbox updatecoinsbox setescapewarp setdivewarp setholewarp setwarp ' +
  'normalmsg signmsg braillemessage_wait nop1 callnative set_gym_trainers_frlg initrotatingtilepuzzle turnrotatingtileobjects freerotatingtilepuzzle ' +
  'moveobjectoffscreen setobjectpriority resetobjectpriority putitemaway vsseeker_rematchid getbraillestringwidth ' +
  'register_matchcall waitfieldeffect setfieldeffectargument dofieldeffect dofieldeffectsparkle setobjectsubpriority resetobjectsubpriority erasebox drawbox hidemonpic setstepcallback lockfortrainer dotimebasedevents messageautoscroll createvobject turnvobject waitdoor selectapproachingtrainer initclock gettime cleartrainerflags_ fadescreenswapbuffers clearstepcallback setobjectasrespawn').split(' '))
const SPECIAL_QUIET = /^(QuestLog_\w+|HelpSystem_\w+|GetElevatorFloor|DrawElevatorCurrentFloorWindow|CloseElevatorCurrentFloorWindow|AnimateElevator|InitElevatorFloorSelectMenuPos|SetFlavorTextFlagFromSpecialVars|GetQuestLogState|CableCar$|DrawWholeMapView|PlayerFaceTrainerAfterBattle|(Update|Remove|Spawn|Hide|Show)?FollowingPokemon|\w*CameraObject|Script_FacePlayer|Script_ClearHeldMovement|PlayTrainerEncounterMusic|SetTrainerFacingDirection|SetUnlockedPokedexFlags|WaitWeather|TurnOffTVScreen|TurnOnTVScreen|DoPCTurn\w+|CloseDept\w+|Set\w*Flags?|Loop\w+SE|InitBirchState|EnableNationalPokedex|ShowMapNamePopup|Buffer\w+|Get\w+String|TryUpdate\w+|UpdateFollowingPokemon|SavePlayerParty|LoadPlayerParty|ObjectEventInteraction\w+|SetHiddenItemFlag|Script_\w*Flavor\w*|SetCB2WhiteOut|DisableMsBoat|ResetTVShowState|CleanupLinkRoomState|CloseLink|SaveGame|IsWirelessAdapterConnected|\w*UnionRoom\w*|\w*WonderCard\w*|\w*WonderNews\w*|\w*Ereader\w*|IsBadEggInParty|DoesPartyHaveEnigmaBerry|IsEnigmaBerryValid|DisableMsgBoxWalkaway|SetWalkingIntoSignVars|FadeOutOrbEffect|\w*LotteryCorner\w*|TryPut\w+OnAir|\w*DeptStore\w*|(Show|Remove|Scroll|Close)\w*(Records?|Points|Icon|Vendor|Tutor)\w*(Window|Menu)|SetChampionSaveWarp|ClearLinkContestFlags|ResetHealLocationFromDewford|UpdateTrainerCardPhotoIcons|LoadWallyZigzagoon|LookThroughPorthole|GetBattleFrontierTutorMoveIndex|Field_AskSaveTheGame|BrailleCursorToggle|DoBrailleWait|UpdatePickStateFromSpecialVar8005|\w*HelpContext\w*|ReturnToListMenu|\w*(TradeSeat|ColosseumPlayerSpot)\w*|LoopWingFlapSound|\w*EReaderTrainer\w*|Animate(Teleporter|P[Cc])\w*|\w*(Contest|Quiz|Favor)Lady\w*|\w*QuestLogEvent|CallFrontierUtilFunc|ReducePlayerPartyToSelectedMons|DoSpecialTrainerBattle)$/

const id = (name: string) => `ex-${name.toLowerCase().replace(/^(flag|var)_/, '').replace(/_/g, '-')}`
/** "FLAG_RESCUED_BIRCH" reads as "Rescued birch". */
const plain = (name: string) => { const s = name.replace(/^(FLAG|VAR)_/, '').replace(/_/g, ' ').toLowerCase(); return s[0].toUpperCase() + s.slice(1) }
/** ROMs only have furniture's number, and items are numbered too. */
const furnishing = (x: string) => (/^\d+$/.test(x) ? `DECOR_N${x}` : x)
/** How much of the screen each step of darkness leaves (sFlashLevelToRadius). */
const LIGHTS = [200, 72, 64, 56, 48, 40, 32, 24, 0].map((r, i) => (i ? Math.round((r / 288) * 100) : 100))
const KINDS = ['cool', 'beauty', 'cute', 'smart', 'tough'] as const
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

/**
 * Menus only the original can show leave their scripts asking for ever.
 * Any event that would always start itself again stops there instead.
 */
export function unstick(events: Record<string, SharedEvent>) {
  const stuck = (l: Block[], seen: string[]): boolean => {
    for (const b of l) {
      if (b.t === 'end' || b.t === 'warp' || b.t === 'credits') return false
      if (b.t === 'shared' && (seen.includes(b.id) || stuck(events[b.id]?.script ?? [], [...seen, b.id]))) return true
      const ways = b.t === 'safari' || b.t === 'every' ? [] : nested(b)
      if (ways.length > 1 && ways.every((w) => stuck(w, seen))) return true
    }
    return false
  }
  const cut = (l: Block[], from: string): Block[] => l.map((b): Block => (b.t === 'shared' && (b.id === from || stuck(events[b.id]?.script ?? [], [from, b.id])) ? { t: 'end' } : mapNested(b, (x) => cut(x, from))))
  for (const e of Object.values(events)) if (stuck(e.script, [e.id])) e.script = cut(e.script, e.id)
}

/** Makes sense only between consoles, or with a card reader. */
const FAR = /^(\w*(Wonder ?card|EonTicket|Ereader|BerryCrush|BerryPowder|DodrioBerryPicking|PokemonJump|Walda|WirelessMinigame|RecordMixing|LinkBattle|CableClub|Wireless|Union|MysteryGift|Apprentice)\w*|GetPokeNewsActive|IsTrainerRegistered|SwapRegisteredBike|StartWallClock|InitSecretBaseDecorationSprites|RotatingGate_\w+|ShouldTryGetTrainerScript|ResetSSTidalFlag|GetLilycoveSSTidalSelection|ResetTrickHouseNuggetFlag|OpenPokenavForTutorial|SetMauvilleOldManObjEventGfx|SetLilycoveLadyGfx|GetSlotMachineId|GetRandomSlotMachineId|ScriptCheckFreePokemonStorageSpace|GetFirstFreePokeblockSlot|SaveMuseumContestPainting|SetMewAboveGrass|DestroyMewEmergingGrassSprite|CheckPlayerHasSecretBase|GetSecretBaseOwnerAndState|SetSootopolisGymCrackedIceMetatiles|SetIcefallCaveCrackedIceMetatiles|ShouldDoBrailleRegicePuzzle|UpdateBattlePointsWindow|ShowContestPainting|GetNameOfEnigmaBerryInPlayerParty|sub_80(C5568|EB7C4|64EAC|64ED4|83B90|83B5C|BBDD0)|ResetTrickHouseEndRoomFlag|ForcePlayerToStartSurfing|SeafoamIslandsB4F_CurrentDumpsPlayerOnLand)$/

export class Story {
  private pending = ''
  /** A special took over a dark screen; the original brightens it again afterwards. */
  private dark = false
  private budget = 0
  /** The last thing read from raised dots. */
  private carved = ''
  private zone = ''
  private stack: string[] = []
  /** Pokémon readied by setwildbattle. */
  private wild: { species: string; level: number } | null = null
  private scene(into: { push: Scene['push']; set: Scene['set']; env: Env }): Scene {
    return { t: this.t, raw: (v) => this.raw(into.env, v), num: (v) => this.num(into.env, v), get: (v) => into.env.get(v), set: into.set, push: into.push, flag: (f) => this.flag(f), number: (v) => this.number(v), setFlag: (f, on) => this.setFlag(f, on) }
  }
  constructor(readonly t: StoryPlace) {}

  /** A whole script as an event. */
  event(label: string): Block[] {
    this.budget = 4000
    this.dark = this.crushed = false
    this.stack = []
    const { list } = this.play(label, new Map(), 0)
    return tidy(done(list))
  }
  flag(name: string): string {
    const k = id(name)
    this.t.switches[k] ??= plain(name)
    return k
  }
  number(name: string): string {
    const k = id(name)
    this.t.numbers[k] ??= plain(name)
    return k
  }

  private play(label: string, env: Env, depth: number): Out {
    const at = this.t.find(label)
    if (!at) return { list: [], env }
    if (depth > 24 || this.budget <= 0) { this.t.left('scripts that are too long'); return { list: [{ t: 'end' }], env: null } }
    // Going back to something already under way: it plays itself again.
    if (this.stack.includes(label)) return { list: [{ t: 'shared', id: this.share(label) }], env: null }
    this.stack.push(label)
    try { return this.from(at[0], at[1], env, depth) } finally { this.stack.pop() }
  }
  /** The original makes powder with friends; here whoever wants it lends a crusher. */
  private crusher(): Block[] {
    const powder = this.number('VAR_BERRY_POWDER')
    if (this.crushed) return []
    this.crushed = true
    return [{ t: 'ask', text: `You have {var:${powder}} berry powder. Use the berry crusher?`, yes: [{ t: 'crush', id: powder }], no: [] }]
  }
  private crushed = false
  /** A script that does nothing but count which trainers are beaten: where it counts, and who. */
  private tallying(label: string): [string, string[]] | null {
    const at = this.t.find(label)
    if (!at) return null
    const start = at[0].slice(at[1]).findIndex((l) => l && !/::?$/.test(l)) + at[1]
    if (!/^setvar VAR_0x8\w+, 0$/.test(at[0][start]?.replace(/\s+/g, ' ') ?? '')) return null
    const into = /VAR_\w+/.exec(at[0][start])![0], who: string[] = []
    let [lines, i] = [at[0], start + 1]
    for (let n = 0; n < 200 && i < lines.length; n++, i++) {
      const l = lines[i].replace(/\s+/g, ' ')
      if (!l || /::?$/.test(l) || l === `addvar ${into}, 1`) continue
      if (l === 'return') return who.length > 2 ? [into, who] : null
      const on = /^goto (\w+)$/.exec(l), t = /^goto_if_not_defeated (\w+), \w+$/.exec(l), k = t ? this.t.trainer(t[1]) : ''
      if (on) { const to = this.t.find(on[1]); if (!to) return null; lines = to[0]; i = to[1] - 1; continue }
      if (!k) return null
      who.push(k)
    }
    return null
  }
  /** A script that only sees to how bright a place is. */
  private lights(label: string): boolean {
    const body = (l: string): string[] => { const at = this.t.find(l), out: string[] = []; for (let i = at?.[1] ?? 0; at && i < at[0].length && out.length < 60; i++) { const x = at[0][i]; if (/^(return|end|goto \w+)$/.test(x)) break; out.push(x) } return out }
    const own = body(label), glows = (l: string[]) => l.some((x) => /^(setflashlevel|animateflash)\b/.test(x))
    if (own.some((x) => /^(msgbox|message|giveitem|setflag|trainerbattle|applymovement|warp)/.test(x))) return false
    return glows(own) || own.some((x) => { const to = /^goto_if_\w+ .*?(\w+)$/.exec(x)?.[1]; return !!to && glows(body(to)) })
  }
  /** Makes a script an event of its own. */
  private share(label: string): string {
    const k = `ex-${label.toLowerCase().replace(/_/g, '-')}`
    if (!this.t.events[k]) {
      this.t.events[k] = { id: k, name: this.t.label?.(label) ?? label.replace(/_EventScript_|_/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2').trim(), script: [] }
      const own = new Story(this.t)
      this.t.events[k].script = own.event(label)
    }
    return k
  }

  private isItem(x: string) { return /^ITEM_[A-Z]/.test(x) || (!!this.t.bare && /^[1-9]\d*$/.test(x)) }
  private raw(env: Env, x: string): string { const v = env.get(x); return v && 'c' in v ? v.c : x }
  /** The number something stands for, if it's settled. */
  private num(env: Env, x: string): number | null {
    const r = this.raw(env, x)
    return /^VAR_/.test(r) ? null : this.t.number(r)
  }
  private kept = (v: string) => /^VAR_/.test(v) && !/^VAR_(0x8|(PREV_)?TEXT_COLOR$|RESULT$|FACING$|LAST_TALKED$|ITEM_ID$)/.test(v)

  /** A comparison as a condition, or already settled. `flip` swaps the two sides. */
  private compare(env: Env, name: string, how: string, value: string): { when: Condition; flip?: boolean } | boolean {
    if (this.raw(env, name) === 'VAR_FACING') name = 'VAR_FACING'
    const v = env.get(name), n = this.num(env, value), op = OPS[how] ?? '='
    const settled = (a: number, b: number) => ({ '=': a === b, '!': a !== b, '<': a < b, '<=': a <= b, '>': a > b, '>=': a >= b })[op]!
    const amount = (c: Condition) => (n === null ? false : op === '!' ? { when: { ...c, op: '=' as const, value: n }, flip: true } : { when: { ...c, op: (op === '<' ? '<=' : op === '>' ? '>=' : op) as '=', value: op === '<' ? n - 1 : op === '>' ? n + 1 : n } })
    if (v && 'c' in v) { const a = this.num(env, name); return a === null || n === null ? (op === '=' ? this.raw(env, name) === this.raw(env, value) : op === '!') : settled(a, n) }
    if (v && 'when' in v) {
      if (n === null) return false
      const [a, b] = [settled(v.yes, n), settled(v.no, n)]
      return a === b ? a : a ? { when: v.when } : { when: v.when, flip: true }
    }
    if (v && 'battle' in v) {
      const o = OUTCOME[value]
      return o ? { when: { kind: 'result', id: o, value: true }, flip: op === '!' } : op === '!'
    }
    if (v && 'amount' in v && v.steps) {
      if (n === null) return false
      const s = v.steps, from = (k: number): Condition => ({ ...v.amount, op: '>=', value: s[k] }), below = (k: number): Condition => ({ ...v.amount, op: '<=', value: s[k] - 1 })
      const atLeast = (k: number) => (k <= 0 ? true : k >= s.length ? false : { when: from(k) }), under = (k: number) => (k <= 0 ? false : k >= s.length ? true : { when: below(k) })
      if (op === '>=') return atLeast(n)
      if (op === '>') return atLeast(n + 1)
      if (op === '<') return under(n)
      if (op === '<=') return under(n + 1)
      if (n < 0 || n >= s.length) return op === '!'
      return { when: n === 0 ? below(1) : { ...from(n), ...(n + 1 < s.length ? { and: [below(n + 1)] } : {}) }, flip: op === '!' }
    }
    if (v && 'amount' in v) return amount(v.amount)
    if (name === 'VAR_FACING') { const d = FACING[value]; return d ? { when: { kind: 'facing', id: d, value: true }, flip: op === '!' } : false }
    if (this.kept(name)) return amount({ kind: 'var', id: this.number(name) })
    return false
  }

  private from(lines: string[], start: number, env: Env, depth: number): Out {
    const list: Block[] = []
    const push = (...b: Block[]) => { this.budget -= b.length; list.push(...b) }
    const words = (slot: string) => { const v = env.get(slot); return v && 'c' in v ? v.c : '' }
    const say = (label: string) => { const text = this.t.text(this.raw(env, label), words); if (text) push({ t: 'say', text }) }
    const set = (v: string, val: Val) => { env.set(v, val) }
    /** What was just said becomes the question. */
    const question = () => { const last = list[list.length - 1]; if (last?.t !== 'say') return ''; list.pop(); return last.text }
    /** Splits the rest of the script by an answer. */
    const split = (values: { env: Env }[], i: number): Out[] => values.map((v) => this.from(lines, i, v.env, depth + 1))
    const withResult = (n: number) => { const e = new Map(env); e.set(RESULT, { c: String(n) }); return { env: e } }
    const branch = (test: { when: Condition; flip?: boolean }, yes: Out, no: Out): Block => {
      const [a, b] = test.flip ? [no, yes] : [yes, no]
      return { t: 'if', cond: test.when, then: a.list, else: b.list }
    }

    for (let i = start; i < lines.length; i++) {
      const m = /^(\w+)\s*(.*)$/.exec(lines[i])
      if (!m || lines[i].startsWith('.') || /^\w+::?$/.test(lines[i])) continue
      const op = m[1], a = m[2] ? m[2].split(',').map((x) => x.trim()) : []
      if (this.budget-- <= 0) { this.t.left('scripts that are too long'); return { list: [...list, { t: 'end' }], env: null } }
      if (op === 'end') return { list: depth && this.called ? [...list, { t: 'end' }] : list, env: null }
      if (op === 'return' || op === 'step_end' || op === 'pokemartlistend') return { list, env }
      if (op === 'goto') { const r = this.play(a[0], env, depth + 1); return { list: [...list, ...r.list], env: r.env } }
      if (op === 'call') {
        if (/PkmnCenterNurse(_Frlg)?$/.test(a[0])) { push(...NURSE()); continue }
        if (this.lights(a[0])) { push({ t: 'shared', id: this.share(a[0]) }); for (const k of [...env.keys()]) if (/^VAR_0x8/.test(k)) env.delete(k); continue }
        const tally = this.tallying(a[0])
        if (tally) {
          const k = this.number('VAR_TRAINERS_BEATEN')
          push({ t: 'var', id: k, op: 'set', value: 0 }, ...tally[1].map((x): Block => ({ t: 'if', cond: { kind: 'beaten', id: x, value: true }, then: [{ t: 'var', id: k, op: 'add', value: 1 }], else: [] })))
          set(tally[0], { amount: { kind: 'var', id: k } }); continue
        }
        const r = this.sub(a[0], env, depth)
        push(...r)
        continue
      }
      const jump = /^(goto|call)_if_(\w+)$/.exec(op)
      if (jump) {
        const [, kind, how] = jump
        let test: { when: Condition; flip?: boolean } | boolean
        if (how === 'set' || how === 'unset') test = this.onFlag(a[0], how === 'set')
        else if (how === 'defeated' || how === 'not_defeated') { const k = this.t.trainer(this.raw(env, a[0])); test = k ? { when: { kind: 'beaten', id: k, value: how === 'defeated' } } : how !== 'defeated' }
        else if (/^(not)?between$/.test(how) && a.length >= 4) {
          const low = this.compare(env, a[0], 'ge', a[1]), high = this.compare(env, a[0], 'le', a[2]), out = how === 'notbetween'
          test = typeof low === 'boolean' ? (low ? high : false) : typeof high === 'boolean' ? (high ? low : false) : low.flip || high.flip ? low : { when: { ...low.when, and: [high.when] } }
          if (out) test = typeof test === 'boolean' ? !test : { when: test.when, flip: !test.flip }
        } else if (OPS[how] && a.length === 3) test = this.compare(env, a[0], how, a[1])
        else if (OPS[how] && a.length === 1 && this.compared) test = this.compare(env, this.compared[0], how, this.compared[1])
        else { this.t.left(op); test = false }
        const to = a[a.length - 1]
        if (test === false) continue
        if (kind === 'goto') {
          if (test === true) { const r = this.play(to, env, depth + 1); return { list: [...list, ...r.list], env: r.env } }
          const yes = this.play(to, new Map(env), depth + 1), no = this.from(lines, i + 1, new Map(env), depth + 1)
          return join([...list, branch(test, yes, no)], yes, no)
        }
        if (test === true) push(...this.sub(to, env, depth))
        else {
          const e = new Map(env), then = this.sub(to, e, depth)
          // It leaves something behind that the other way has differently: carry on apart.
          if (depth < 12 && [...e].some(([k, v]) => v && /^VAR_0x8/.test(k) && env.get(k) && !same(v, env.get(k)))) {
            const yes = this.from(lines, i + 1, e, depth + 1), no = this.from(lines, i + 1, new Map(env), depth + 1)
            yes.list.unshift(...then)
            return join([...list, branch(test, yes, no)], yes, no)
          }
          const [b, c] = test.flip ? [[], then] : [then, []]
          if (then.length) push({ t: 'if', cond: test.when, then: b, else: c })
          // What the step counted or forgot isn't settled any more.
          for (const k of [...env.keys()]) if (!e.has(k)) env.set(k, null)
          for (const [k, v] of e) if (!same(v, env.get(k))) env.set(k, env.has(k) ? null : v)
        }
        continue
      }
      if (op === 'compare') { this.compared = [a[0], a[1]]; continue }
      if (op === 'switch') { this.compared = [a[0], '']; continue }
      if (op === 'case') {
        const test = this.compare(env, this.compared?.[0] ?? RESULT, 'eq', a[0])
        if (test === false) continue
        if (test === true) { const r = this.play(a[1], env, depth + 1); return { list: [...list, ...r.list], env: r.env } }
        const on = this.compared, yes = this.play(a[1], new Map(env), depth + 1)
        this.compared = on
        const no = this.from(lines, i + 1, new Map(env), depth + 1)
        return join([...list, branch(test, yes, no)], yes, no)
      }

      if (op === 'pokenavcall') { const text = this.t.text(a[0], words); if (text) list.push({ t: 'call', name: '', text }); continue }
      if (op === 'msgbox' || op === 'message') {
        if (a[1] !== 'MSGBOX_YESNO') { say(a[0]); continue }
        say(a[0])
      }
      if (op === 'yesnobox' || (op === 'msgbox' && a[1] === 'MSGBOX_YESNO')) {
        // The engine offers a nickname by itself whenever a Pokémon joins.
        if (list.some((b) => b.t === 'say' && /nickname/i.test(b.text)) && /nickname/i.test((list[list.length - 1] as { text?: string }).text ?? '')) { list.pop(); set(RESULT, { c: '0' }); continue }
        const text = question() || 'Yes or no?', [yes, no] = split([withResult(1), withResult(0)], i + 1)
        return join([...list, { t: 'ask', text, yes: yes.list, no: no.list }], yes, no)
      }
      if (/^(multichoice|dynmultichoice)/.test(op) || op === 'dynmultistack') {
        const labels = op.startsWith('multi') ? this.t.choices(this.raw(env, a[2])) : a.slice(6).map((x) => this.t.text(x, words)).filter(Boolean)
        const text = question()
        if (!labels.length) { this.t.left('menus made by code'); set(RESULT, { c: '127' }); if (text) push({ t: 'say', text }); continue }
        const outs = split(labels.map((_, k) => withResult(k)), i + 1)
        return join([...list, { t: 'choose', text, options: labels.map((label, k) => ({ label, then: outs[k].list })) }], ...outs)
      }

      switch (op) {
        case 'setvar': case 'setorcopyvar':
          if (/^VAR_OBJ_GFX/.test(a[0]) || this.kept(a[0])) { const n = this.num(env, a[1]); if (n !== null) push({ t: 'var', id: this.number(a[0]), op: 'set', value: n }) }
          set(a[0], /^VAR_/.test(a[1]) ? (env.get(a[1]) ?? null) : { c: a[1] })
          continue
        case 'copyvar': {
          // Kept aside because the original is about to change.
          if (/^VAR_0x8/.test(a[0]) && this.kept(a[1]) && !env.get(a[1]) && lines.slice(i + 1, i + 30).some((l) => new RegExp(`^(setvar|copyvar|addvar)\\s+${a[1]}\\b`).test(l))) {
            const k = this.number(`VAR_ASIDE_${a[0].slice(6)}`)
            push({ t: 'var', id: k, op: 'set', value: 0, from: this.number(a[1]) }); set(a[0], { amount: { kind: 'var', id: k } }); continue
          }
          const src = env.get(a[1]), other = src && 'amount' in src && src.amount.kind === 'var' && !src.amount.and ? src.amount.id : !src && this.kept(a[1]) ? this.number(a[1]) : ''
          const v = env.get(a[1]) ?? null
          set(a[0], v ?? (this.kept(a[1]) ? { amount: { kind: 'var', id: this.number(a[1]) } } : a[1] === 'VAR_FACING' ? { c: 'VAR_FACING' } : null))
          if (this.kept(a[0])) { const n = this.num(env, a[1]); if (n !== null) push({ t: 'var', id: this.number(a[0]), op: 'set', value: n }); else if (other) push({ t: 'var', id: this.number(a[0]), op: 'set', value: 0, from: other }); else if (/^VAR_0x8/.test(a[1])) push({ t: 'var', id: this.number(a[0]), op: 'set', value: 0, from: this.number(`VAR_ASIDE_${a[1].slice(6)}`) }); else if (/^VAR_/.test(a[1])) this.t.left('copying a number') }
          continue
        }
        case 'addvar': case 'subvar': {
          const n = this.num(env, a[1]), was = env.get(a[0])
          // Something picked at random is one of the numbers that follow on from here.
          if (was && 'amount' in was && was.roll && n !== null && !this.kept(a[0])) { const by = op === 'addvar' ? n : -n; push({ t: 'var', id: was.amount.id, op: 'add', value: by }); set(a[0], { amount: was.amount, roll: [was.roll[0] + by, was.roll[1]] }); continue }
          const settled = this.num(env, a[0])
          if (n !== null && settled !== null && !this.kept(a[0]) && was) { set(a[0], { c: String(settled + (op === 'addvar' ? n : -n)) }); continue }
          if (this.kept(a[0]) && n !== null) push({ t: 'var', id: this.number(a[0]), op: 'add', value: op === 'addvar' ? n : -n }); env.delete(a[0]); continue }
        case 'random': { const n = this.num(env, a[0]) ?? 2, k = this.number('VAR_ROLL'); push({ t: 'var', id: k, op: 'random', value: n }); set(RESULT, { amount: { kind: 'var', id: k }, roll: [0, n] }); continue }
        case 'setflag': case 'clearflag': push(...this.setFlag(a[0], op === 'setflag')); continue
        case 'settrainerflag': case 'cleartrainerflag': { const k = this.t.trainer(this.raw(env, a[0])); if (k) push({ t: 'beat', trainer: k, on: op === 'settrainerflag' }); continue }
        case 'checktrainerflag': { const k = this.t.trainer(this.raw(env, a[0])); set(RESULT, k ? { yes: 1, no: 0, when: { kind: 'beaten', id: k, value: true } } : { c: '0' }); continue }
        case 'checkflag': { const f = this.onFlag(a[0], true); set(RESULT, typeof f === 'boolean' ? { c: f ? '1' : '0' } : { yes: 1, no: 0, when: f.when }); continue }
        case 'checkplayergender': set(RESULT, { yes: this.t.number('MALE') ?? 0, no: this.t.number('FEMALE') ?? 1, when: { kind: 'look', id: this.t.boy, value: true } }); continue
        case 'giveitem': case 'additem': case 'giveitem_msg': case 'finditem': {
          const k = op === 'giveitem_msg' ? 1 : 0, it = this.raw(env, a[k]), one = env.get(a[k])
          const rolled = one && 'amount' in one && one.roll ? Array.from({ length: one.roll[1] }, (_, j) => this.t.item(String(one.roll![0] + j))).filter(Boolean) : []
          if (rolled.length) push({ t: 'giveItem', item: rolled[0], qty: 1, any: rolled })
          else if (one && 'any' in one) push({ t: 'giveItem', item: one.any[0], qty: 1, any: one.any })
          else if (one && 'prize' in one) push(...one.items.map((x, i): Block => ({ t: 'if', cond: { kind: 'var', id: one.prize, op: '=', value: i + 1 }, then: [{ t: 'giveItem', item: x, qty: 1 }], else: [] })))
          else if (this.isItem(it) && it !== 'ITEM_NONE') { const item = this.t.item(it); if (item) push({ t: 'giveItem', item, qty: this.num(env, a[k + 1] ?? '1') || 1 }) }
          // The bag never fills up, so nothing is ever held back for later.
          else if (!/VAR_(POKELOT|LOTTERY)_PRIZE/.test(lines.slice(Math.max(0, i - 3), i + 1).join())) this.t.left('presents chosen by code')
          set(RESULT, { c: '1' })
          continue
        }
        case 'giverandomberry': {
          const at = (x: string) => BERRIES.indexOf(x.replace(/^BERRY_ID_/, '')), any = BERRIES.slice(at(a[0]), at(a[1]) + 1).map((x) => this.t.item(`ITEM_${x}_BERRY`)).filter(Boolean)
          if (at(a[0]) >= 0 && any.length) push({ t: 'giveItem', item: any[0], qty: 1, any })
          set(RESULT, { c: '1' })
          continue
        }
        case 'setflashlevel': case 'animateflash': { const n = this.num(env, a[0]); if (n !== null) push({ t: 'light', percent: LIGHTS[n] ?? 0, ...(op === 'setflashlevel' ? { now: true } : {}) }); continue }
        case 'showcontestpainting': case 'showcontestwinner': {
          const n = this.num(env, a[0]) ?? 0
          this.dark = false
          push({ t: 'fade', to: 'clear', ms: 300 }, { t: 'painting', of: n >= 9 ? KINDS[n - 9] ?? 1 : Math.max(1, n) }); continue
        }
        case 'getpricereduction': set(RESULT, { c: '0' }); continue
        case 'showmonpic': { const s = this.t.species(this.raw(env, a[0])); if (s) push({ t: 'picture', species: s }); continue }
        case 'hidemonpic': push({ t: 'picture', species: '' }); continue
        case 'removeitem': { const it = this.raw(env, a[0]); if (this.isItem(it)) push({ t: 'takeItem', item: this.t.item(it), qty: this.num(env, a[1] ?? '1') || 1 }); set(RESULT, { c: '1' }); continue }
        case 'checkitem': { const it = this.raw(env, a[0]); set(RESULT, this.isItem(it) ? { yes: 1, no: 0, when: { kind: 'item', id: this.t.item(it), value: true } } : { c: '0' }); continue }
        case 'checkitemspace': case 'checkpcitem': case 'checkdecorspace': set(RESULT, { c: op === 'checkpcitem' ? '0' : '1' }); continue
        case 'addmoney': case 'removemoney': { const n = this.num(env, a[0]); if (n) push({ t: 'money', amount: op === 'addmoney' ? n : -n }); continue }
        case 'checkmoney': { const n = this.num(env, a[0]); set(RESULT, { yes: 1, no: 0, when: { kind: 'money', id: '', op: '>=', value: n ?? 0 } }); continue }
        case 'givemon': case 'giveegg': {
          const s = this.t.species(this.raw(env, a[0]))
          if (s) push({ t: 'givePokemon', species: s, level: op === 'giveegg' ? 5 : (this.num(env, a[1]) ?? 5), ...(op === 'giveegg' ? { egg: true } : {}) })
          else this.t.left('Pokémon chosen by code')
          set(RESULT, { c: String(this.t.number('MON_GIVEN_TO_PARTY') ?? 0) })
          continue
        }
        case 'setwildbattle': case 'seteventmon': { const s = this.t.species(this.raw(env, a[0])); this.wild = s ? { species: s, level: this.num(env, a[1]) ?? 5 } : null; continue }
        case 'dowildbattle': this.fightWild(push, set); continue
        case 'pokemart': {
          const shop = this.t.find(a[0]), items: string[] = []
          for (let j = shop?.[1] ?? 0; shop && j < shop[0].length; j++) { const it = /^\.2byte\s+(ITEM_\w+)/.exec(shop[0][j]); if (it) { if (it[1] !== 'ITEM_NONE') items.push(this.t.item(it[1])) } else if (shop[0][j] && !shop[0][j].startsWith('.align')) break }
          if (items.length) push({ t: 'shop', items })
          continue
        }
        case 'playse': case 'playfanfare': { const s = this.t.sound(this.raw(env, a[0])); if (s) push({ t: 'sound', id: s }); continue }
        case 'playbgm': { const s = this.t.sound(a[0]); if (s) push({ t: 'music', id: s }); continue }
        case 'fadedefaultbgm': case 'fadeinbgm': push({ t: 'music', id: MAP_MUSIC }); continue
        case 'fadenewbgm': { const s = this.t.sound(a[0]); if (s) push({ t: 'music', id: s }); continue }
        case 'fadeoutbgm': push({ t: 'music', id: '' }); continue
        case 'playmoncry': { const s = this.t.species(this.raw(env, a[0])); if (s) push({ t: 'cry', species: s }); continue }
        case 'delay': { const n = this.num(env, a[0]) ?? 0; if (n) push({ t: 'wait', ms: Math.max(100, Math.round((n * 1000) / 60)) }); continue }
        case 'fadescreen': case 'fadescreenspeed': this.dark = /TO_(BLACK|WHITE)/.test(a[0]); push({ t: 'fade', to: /TO_BLACK/.test(a[0]) ? 'black' : /TO_WHITE/.test(a[0]) ? 'white' : 'clear', ms: 400 }); continue
        case 'setweather': this.pending = a[0]; continue
        case 'doweather': push({ t: 'weather', kind: this.t.sky(this.pending) }); continue
        case 'resetweather': continue
        case 'setdynamicwarp': { const to = this.t.warp(a[0], this.raw(env, a[1] ?? '0'), a[2] === undefined ? undefined : this.raw(env, a[2])); if (to) push({ t: 'var', id: this.number('VAR_WAY_OUT'), op: 'set', value: this.t.later(to) }); continue }
        case 'opendoor': case 'closedoor': { const s = this.t.sound('SE_DOOR'); if (s && op === 'opendoor') push({ t: 'sound', id: s }); continue }
        case 'applymovement': this.move(env, a, push); continue
        case 'waitmovement': push({ t: 'settle' }); continue
        case 'turnobject': { const w = this.t.who(this.raw(env, a[0])), d = FACING[this.raw(env, a[1])]; if (w && w !== 'camera' && d) push({ t: 'face', who: w, dir: d }); continue }
        case 'setobjectmovementtype': { const w = this.t.who(this.raw(env, a[0])), d = /FACE_(UP|DOWN|LEFT|RIGHT)$/.exec(a[1] ?? '')?.[1]; if (w && w !== 'camera' && d) push({ t: 'face', who: w, dir: d.toLowerCase() as Dir }); continue }
        case 'setobjectxy': case 'setobjectxyperm': { const w = this.t.who(this.raw(env, a[0])), x = this.num(env, a[1]), y = this.num(env, a[2]); if (w && w !== 'camera' && x !== null && y !== null) push({ t: 'place', who: w, x, y, dir: 'down' }); continue }
        case 'addobject': case 'showobjectat': case 'showobject': case 'showplayer': { const w = op === 'showplayer' ? 'player' : this.t.who(this.raw(env, a[0])); if (w && w !== 'camera') push({ t: 'vanish', who: w, gone: false, brief: true }); continue }
        case 'removeobject': case 'hideobjectat': case 'hideobject': case 'hideplayer': {
          const w = op === 'hideplayer' ? 'player' : this.t.who(this.raw(env, a[0]))
          if (!w || w === 'camera') continue
          push({ t: 'vanish', who: w, gone: true, brief: true })
          // The original switches on whatever keeps them hidden.
          const f = op === 'removeobject' ? this.t.flagOf(w) : ''
          if (f) push(...this.setFlag(f, true))
          continue
        }
        case 'moverotatingtileobjects': push(...(this.t.routine(op, this.num(env, a[0])) ?? [])); continue
        case 'setmaplayoutindex': { const id = this.t.form(a[0]); if (id !== null) push({ t: 'form', id }); continue }
        case 'setmetatile': {
          const x = this.num(env, a[0]), y = this.num(env, a[1]), cells = this.t.tile(this.raw(env, a[2]), /^(TRUE|1)$/.test(a[3] ?? ''))
          if (x !== null && y !== null && cells) push({ t: 'tile', x, y, cells })
          continue
        }
        case 'setrespawn': { const to = this.t.rest(a[0]); if (to) push({ t: 'rest', ...to }); continue }
        case 'braillemsgbox': case 'braillemessage': {
          const said = this.t.text(a[0] ?? '').replace(/\n/g, ' ')
          if (said) push({ t: 'say', text: `The dots on the wall read:\n“${said}”` })
          this.carved = said
          continue
        }
        case 'chooseboxmon': case 'special': {
          if (op === 'chooseboxmon' || a[0] === 'ChoosePartyMon') {
            const text = question(), none = this.t.bare ? '255' : String(this.t.number('PARTY_SIZE') ?? 6), way = (v: string) => { const e = new Map(env); e.set('VAR_0x8004', { c: v }); e.set(RESULT, { c: v }); return { env: e } }, [yes, no] = split([way('0'), way(none)], i + 1)
            return join([...list, { t: 'pick', text, then: yes.list, else: no.list }], yes, no)
          }
          if (a[0] === 'ScriptMenu_CreateLilycoveSSTidalMultichoice') {
            // Where the ship goes depends on what's in the bag.
            const first = this.num(env, 'VAR_0x8004') === 1, need = (item: string): Condition | null => { const it = this.t.item(item); return it ? { kind: 'item', id: it, value: true } : null }
            const trips: { label: string; k: number; when: Condition | null }[] = [...(first ? [] : [{ label: 'Slateport City', k: 0, when: null }, { label: 'Battle Frontier', k: 1, when: { kind: 'switch' as const, id: this.flag('FLAG_MET_SCOTT_ON_SS_TIDAL'), value: true } }]),
              ...([['Southern Island', 'EON_TICKET'], ['Navel Rock', 'MYSTIC_TICKET'], ['Birth Island', 'AURORA_TICKET'], ['Faraway Island', 'OLD_SEA_MAP']].map(([label, it], k) => ({ label, k: k + 2, when: need(`ITEM_${it}`) })).filter((x) => x.when)), { label: 'Exit', k: 6, when: null }]
            const text = question(), outs = split(trips.map((o) => withResult(o.k)), i + 1)
            return join([...list, { t: 'choose', text: text || 'Where to?', options: trips.map((o, k) => ({ label: o.label, then: o.when ? [{ t: 'if', cond: o.when, then: outs[k].list, else: [{ t: 'say', text: 'You need a special ticket to go there.' }] } as Block] : outs[k].list })) }], ...outs)
          }
          // Menus the original draws from code, with an answer like any other.
          const found = a[0] === 'ListMenu' || a[0] === 'ShowScrollableMultichoice' ? this.t.choices(`scroll-${this.num(env, 'VAR_0x8004')}`) : a[0] === 'ShowGlassWorkshopMenu' ? ['Blue Flute', 'Yellow Flute', 'Red Flute', 'White Flute', 'Black Flute', 'Pretty Chair', 'Pretty Desk', 'Exit'] : [], here = this.num(env, 'VAR_0x8004')
          const go = a[0] === 'DrawSeagallopDestinationMenu' ? this.t.ferry.slice(0, 8).map((f, k) => ({ label: f.name, k })).filter((f) => f.label && f.k !== here) : found.map((label, k) => ({ label, k }))
          /* Moves for Battle Points, and things for berry powder: a price at the end of each. */
          const priced = a[0] === 'ShowScrollableMultichoice' ? found.flatMap((l) => { const m = /^(.*?\D)\s*([\d,]+)\s*(BP)?$/.exec(l); return m ? [{ name: m[1].trim(), cost: Number(m[2].replace(',', '')), bp: !!m[3] }] : [] }) : []
          if (priced.length > 3 && priced.length >= found.length - 1) {
            const moves = priced.flatMap((x) => { const m = x.bp ? this.t.spelled?.(x.name) : ''; return m ? [{ ...x, m }] : [] }), things = priced.flatMap((x) => { const m = x.bp ? '' : this.t.spelled?.(x.name, 'item'); return m ? [{ ...x, m }] : [] })
            const leave = split([withResult(127)], i + 1)[0], text = question() || 'Which would you like?'
            if (moves.length) {
              const points = this.number('VAR_BATTLE_POINTS')
              return join([...list, { t: 'choose', text, options: [...moves.map((x) => ({ label: `${x.name} ${x.cost} BP`, then: [{ t: 'if', cond: { kind: 'var', id: points, op: '>=', value: x.cost }, then: [{ t: 'teach', move: x.m, then: [{ t: 'var', id: points, op: 'add', value: -x.cost }], else: [] }], else: [{ t: 'say', text: "You don't have enough Battle Points for that." }] } as Block] })), { label: 'Exit', then: leave.list }] }], leave)
            }
            if (things.length) push(...this.crusher(), { t: 'say', text }, { t: 'shop', items: things.map((x) => x.m), points: { id: this.number('VAR_BERRY_POWDER'), cost: Object.fromEntries(things.map((x) => [x.m, x.cost])) } })
            return join([...list, ...leave.list], leave)
          }
          if (go.length) {
            if (a[0] === 'DrawSeagallopDestinationMenu') go.push({ label: 'Exit', k: 127 })
            const text = question(), outs = split(go.map((o) => withResult(o.k)), i + 1)
            return join([...list, { t: 'choose', text, options: go.map((o, k) => ({ label: o.label, then: outs[k].list })) }], ...outs)
          }
          if (a[0] === 'ChooseMonForMoveTutor') {
            const v = this.raw(env, 'VAR_0x8005'), m = this.t.tutor && /^\d+$/.test(v) ? this.t.tutor(Number(v)) : this.t.move(v)
            if (!m) { this.t.left('moves that couldn’t be told'); set(RESULT, { c: '0' }); continue }
            const [yes, no] = split([withResult(1), withResult(0)], i + 1)
            return join([...list, { t: 'teach', move: m, then: yes.list, else: no.list }], yes, no)
          }
          if (this.dark && !SPECIAL_QUIET.test(a[0])) { this.dark = false; push({ t: 'fade', to: 'clear', ms: 400 }) } this.special(a[0], RESULT, push, set, env)
          continue
        }
        case 'specialvar': this.special(a[1], a[0], push, set, env); continue
        case 'getpartysize': set(RESULT, { amount: { kind: 'team', id: '' } }); continue
        case 'checkpartymove': case 'checkfieldmove': { const m = this.t.move(this.raw(env, a[0])); set(RESULT, m ? { yes: 0, no: this.t.number('PARTY_SIZE') ?? 6, when: { kind: 'knows', id: m, value: true } } : { c: 'PARTY_SIZE' }); continue }
        case 'checkcoins': set(a[0] ?? RESULT, { amount: { kind: 'coins', id: '' } }); continue
        case 'addcoins': case 'removecoins': { const n = this.num(env, a[0]); if (n) push({ t: 'coins', amount: op === 'addcoins' ? n : -n }); continue }
        case 'playslotmachine': push({ t: 'arcade', game: 'slots', luck: 2 }); continue
        case 'ingame_trade': {
          const deal = this.t.trade(this.raw(env, a[0]))
          if (!deal) { this.t.left('trades that couldn’t be read'); continue }
          env.set('STR_VAR_1', { c: deal.words[0] }); env.set('STR_VAR_2', { c: deal.words[1] })
          const no = this.play(a[2], new Map(env), depth + 1), wrong = this.play(a[3], new Map(env), depth + 1), rest = this.from(lines, i + 1, new Map(env), depth + 1), thanks = this.t.text(a[4])
          return { list: [...list, { t: 'ask', text: this.t.text(a[1], (k) => ({ STR_VAR_1: deal.words[0], STR_VAR_2: deal.words[1] })[k] ?? ''), yes: [{ t: 'trade', want: deal.want, species: deal.species, nickname: deal.nickname, then: [...(thanks ? [{ t: 'say', text: thanks } as Block] : []), ...rest.list], else: wrong.list }], no: no.list }], env: null }
        }
        case 'move_tutor': {
          const m = this.t.move(a[0]), taught = this.play(a[4], new Map(env), depth + 1), no = this.play(a[3], new Map(env), depth + 1), f = /^FLAG_/.test(a[5] ?? '') ? this.onFlag(a[5], true) : false
          if (!m) continue
          const offer: Block = { t: 'ask', text: this.t.text(a[1]), yes: [{ t: 'teach', move: m, then: [...(a[5] ? this.setFlag(a[5], true) : []), ...taught.list] }], no: no.list }
          return { list: [...list, typeof f === 'boolean' ? offer : { t: 'if', cond: f.when, then: structuredClone(taught.list), else: [offer] }], env: null }
        }
        case 'bufferitemname': case 'bufferspeciesname': case 'bufferstdstring': case 'bufferstring': case 'buffernumberstring': case 'buffermovename': case 'bufferleadmonspeciesname': case 'bufferpartymonnick': case 'bufferitemnameplural': case 'buffertrainername': case 'buffertrainerclassname': {
          const k = /^STR_VAR/.test(a[0]) ? a[0] : `STR_VAR_${Number(/\d/.exec(a[0])?.[0] ?? 0) + 1}`, v = this.raw(env, a[1] ?? '')
          const held = env.get(a[1] ?? ''), amount = held && 'amount' in held && !held.steps ? held.amount : null
          const w = v === 'YOUR_FIRST' ? 'your first Pokémon' : op === 'buffernumberstring' && v[0] === '{' ? v : op === 'buffernumberstring' && amount && (amount.kind === 'var' || amount.kind === 'owned') ? (amount.kind === 'owned' ? '{caught}' : `{var:${amount.id}}`) : op === 'bufferleadmonspeciesname' || op === 'bufferpartymonnick' ? '{lead}' : op === 'bufferstring' ? this.t.text(v, words) : op === 'buffernumberstring' ? (this.num(env, v) !== null ? String(this.num(env, v)) : this.kept(v) ? `{var:${this.number(v)}}` : '')
            : this.t.called && /^\d+$/.test(v) ? this.t.called(op, v) : /^(ITEM|SPECIES|MOVE|STDSTRING)_/.test(v) ? v.replace(/^[A-Z]+_/, '').split('_').map((x) => x[0] + x.slice(1).toLowerCase()).join(' ') : ''
          set(k, w ? { c: w } : null)
          continue
        }
        case 'safari_enter': {
          const z = this.t.safari(a[0])
          if (z) { const was = this.zone; this.zone = a[0]; push({ t: 'safari', balls: z.balls, steps: z.steps, then: this.sub('SafariZone_EventScript_TimesUp', new Map(), depth) }); this.zone = was }
          continue
        }
        case 'safari_exit': case 'safari_exitnowarp': {
          const to = op === 'safari_exit' ? this.t.safari(this.zone)?.exit : null
          push({ t: 'safari', balls: 0, steps: 0, then: [] }, ...(to ? [{ t: 'settle' } as Block, { t: 'warp', ...to } as Block] : []))
          continue
        }
        case 'pokemartdecoration': case 'pokemartdecoration2': {
          const shop = this.t.find(a[0]), items: string[] = []
          for (let j = shop?.[1] ?? 0; shop && j < shop[0].length; j++) { const d = /^\.2byte\s+(DECOR_\w+)/.exec(shop[0][j]); if (d) { const it = d[1] === 'DECOR_NONE' ? '' : this.t.item(d[1]); if (it) items.push(it) } else if (shop[0][j] && !shop[0][j].startsWith('.align')) break }
          if (items.length) push({ t: 'shop', items })
          else this.t.left('furniture without a sprite')
          continue
        }
        case 'givedecoration': case 'adddecoration': { const it = this.t.item(furnishing(this.raw(env, a[0]))); if (it) push({ t: 'giveItem', item: it, qty: 1 }); set(RESULT, { c: '1' }); continue }
        case 'getplayerxy': for (const [k, kind] of [[a[0], 'x'], [a[1], 'y']] as const) { set(k, { amount: { kind, id: '' } }); if (this.kept(k)) { push({ t: 'var', id: this.number(k), op: 'set', value: 0, of: kind }); env.delete(k) } } continue
        case 'warphole': case 'trywondercardscript': case 'getpokenewsactive': case 'getdaycaregfx': continue
        case 'bufferdecorationname': set(/^STR_VAR/.test(a[0]) ? a[0] : `STR_VAR_${Number(a[0]) + 1}`, { c: this.t.called?.(op, this.raw(env, a[1])) || this.raw(env, a[1]).replace(/^DECOR_/, '').split('_').map((x) => x.slice(0, 1) + x.slice(1).toLowerCase()).join(' ') }); continue
        case 'msgreceiveditem': case 'addgivedecoration': set(RESULT, { c: '1' }); continue
      }
      if (/^warp/.test(op) && op !== 'warphole') {
        const to = this.t.warp(a[0], this.raw(env, a[1] ?? '0'), a[2] === undefined ? undefined : this.raw(env, a[2]))
        this.dark = false
        if (to) push({ t: 'settle' }, { t: 'warp', ...to })
        continue
      }
      if (/^multi_\d_vs_\d$/.test(op)) {
        const two = op.endsWith('2'), one = this.t.trainer(a[0] ?? ''), other = two ? this.t.trainer(a[2] ?? '') : '', friend = this.t.trainer(a[two ? 4 : 2] ?? '')
        if (one) push({ t: 'settle' }, { t: 'trainerBattle', trainer: one, ...(other ? { second: other } : {}), ...(friend ? { partner: friend } : {}) })
        this.t.loses(one, this.t.text(a[1] ?? '')); if (other) this.t.loses(other, this.t.text(a[3] ?? ''))
        set(RESULT, { c: '1' })
        continue
      }
      if (op === 'choosepartyforbattle') { set(RESULT, { c: '1' }); continue }
      if (/^trainerbattle/.test(op)) {
        const done = this.fight(op, a, env, push)
        if (done) { const r = this.from(lines, i + 1, new Map(env), depth + 1); push({ t: 'if', cond: { kind: 'beaten', id: done.id, value: true }, then: r.list, else: done.first }); return { list, env: null } }
        continue
      }
      if (op === 'dotrainerbattle' || op === 'gotopostbattlescript' || op === 'gotobeatenscript') continue
      if (!QUIET.has(op) && !/^(frontier|apprentice|tower|pike|dome|pyramid|factory|palace|arena|battletent|v?message|vmsg|vgoto|vcall|contest)/.test(op)) this.t.left(op)
    }
    return { list, env }
  }
  private compared: [string, string] | null = null
  /** How deep we are in calls: an "end" there has to stop the caller too. */
  private called = 0

  /** Runs a script as a part of this one; the environment carries on. */
  private sub(label: string, env: Env, depth: number): Block[] {
    this.called++
    const inner = new Map(env)
    let r: Out
    try { r = this.play(label, inner, depth + 1) } finally { this.called-- }
    let list = r.list
    if (r.env) { env.clear(); for (const [k, v] of r.env) env.set(k, v) }
    else {
      // Different ways through left different answers behind; write the last one down.
      if ([...answers(list)].length) { const k = this.number('VAR_ANSWER'); list = keepAnswers(list, k); env.set(RESULT, { amount: { kind: 'var', id: k } }) }
      else env.delete(RESULT)
    }
    return forget(list)
  }

  private onFlag(name: string, on: boolean): { when: Condition } | boolean {
    const kind = /^FLAG_(\w+)_PAINTING_MADE$/.exec(name)?.[1].toLowerCase()
    if (kind) return { when: { kind: 'painting', id: kind, value: on } }
    if (!/^(FLAG|TRAINER_FLAG)_/.test(name)) return !on
    // The ticket itself is what counts here.
    if (/^FLAG_ENABLE_SHIP_/.test(name)) return on
    const b = this.t.badge(name)
    return { when: b ? { kind: 'badge', id: b, value: on } : { kind: 'switch', id: this.flag(name), value: on } }
  }
  private setFlag(name: string, on: boolean): Block[] {
    if (!/^FLAG_/.test(name) || /^FLAG_(\w+_PAINTING_MADE|HIDE_MAP_NAME_POPUP|0x4|SPECIAL_FLAG|DONT_|SAFE_FOLLOWER|SYS_(TV|CTRL|USE_FLASH|STORAGE|GAME_CLEAR_|MYSTERY)|ENABLE_(?!\w+_(MATCH_CALL|POKENAV|FIRST_CALL)))/.test(name)) return []
    const b = this.t.badge(name)
    return [b ? { t: 'badge', id: b, on, quiet: true } : { t: 'switch', id: this.flag(name), on }]
  }

  private move(env: Env, a: string[], push: (...b: Block[]) => void) {
    const who = this.t.who(this.raw(env, a[0])), at = this.t.find(this.raw(env, a[1]))
    if (!who || !at) return
    const steps: MoveStep[] = []
    let feeling: '!' | '?' | '♥' | null = null, dx = 0, dy = 0, n = 0
    const wait = (k: number) => { for (let i = 0; i < k; i++) steps.push('wait') }
    for (let i = at[1]; i < at[0].length && steps.length < 400; i++) {
      const s = at[0][i]
      if (!s || s.startsWith('.') || s.startsWith('#')) continue
      if (/^step_end/.test(s) || /::?$/.test(s)) break
      const d = /_(up|down|left|right)(?:_affine|_start_affine)?$/.exec(s)?.[1] as Dir | undefined
      if (/^delay_/.test(s)) { wait(Math.max(1, Math.round(Number(s.slice(6)) / 8))); continue }
      if (s === 'set_invisible') { steps.push('hide'); continue }
      if (s === 'set_visible') { steps.push('show'); continue }
      if (/^emote_/.test(s)) { feeling = /question/.test(s) ? '?' : /heart/.test(s) ? '♥' : '!'; continue }
      const diag = /^walk_(?:slow_)?diag_(north|south)(east|west)$/.exec(s)
      if (diag) { steps.push(diag[1] === 'north' ? 'up' : 'down', diag[2] === 'east' ? 'right' : 'left'); continue }
      if (!d) continue
      if (/^jump_in_place/.test(s)) steps.push('hop')
      else if (/^(face|walk_in_place)/.test(s)) steps.push(`look ${d}`)
      else {
        const pace = /^jump/.test(s) ? 'jump ' : /slow/.test(s) ? 'slow ' : /fast|slide|run|current/.test(s) ? 'fast ' : ''
        for (let k = 0; k < (/^jump_2/.test(s) ? 2 : 1); k++) steps.push(`${pace}${d}` as MoveStep)
        dx += d === 'left' ? -1 : d === 'right' ? 1 : 0; dy += d === 'up' ? -1 : d === 'down' ? 1 : 0; n += /slow/.test(s) ? 32 : /fast/.test(s) ? 8 : 16
      }
    }
    if (who === 'camera') { this.view[0] += dx; this.view[1] += dy; if (n) push({ t: 'camera', dx: this.view[0], dy: this.view[1], ms: Math.max(100, Math.round((n * 1000) / 60)) }); return }
    if (feeling) push({ t: 'emote', who, emote: feeling })
    if (steps.some((s) => s !== 'wait') || (steps.length && !feeling)) push({ t: 'move', who, steps, through: true, meanwhile: true })
  }
  private view: [number, number] = [0, 0]

  private fightWild(push: (...b: Block[]) => void, set: (v: string, val: Val) => void) {
    if (this.wild) push({ t: 'settle' }, { t: 'wildBattle', ...this.wild })
    set(RESULT, { battle: true })
  }

  private fight(op: string, a: string[], env: Env, push: (...b: Block[]) => void): { id: string; first: Block[] } | null {
    if (/_(tower|dome|palace|arena|factory|pike|pyramid|set_trainer_a|set_trainer_b)/.test(op)) return null
    const at = a.findIndex((x) => /^TRAINER_/.test(this.raw(env, x))), k = at < 0 ? '' : this.t.trainer(this.raw(env, a[at]))
    if (!k) { this.t.left('trainers chosen by code'); return null }
    const lost = a.slice(at + 1).map((x) => this.t.text(x)).filter(Boolean)
    if (lost.length) this.t.loses(k, lost[op === 'trainerbattle_no_intro' || op === 'trainerbattle_earlyrival' ? 0 : 1] ?? '')
    if (op === 'trainerbattle_two_trainers') { const b = this.t.trainer(a[2]); push({ t: 'settle' }, { t: 'trainerBattle', trainer: k, ...(b ? { second: b } : {}) }); return null }
    if (op === 'trainerbattle_earlyrival') { push({ t: 'settle' }, { t: 'trainerBattle', trainer: k, canLose: true }); return null }
    if (op === 'trainerbattle_no_intro') { push({ t: 'settle' }, { t: 'trainerBattle', trainer: k }); return null }
    if (/rematch/.test(op)) return null
    const rest = a.slice(at + 1), intro = this.t.text(rest[0] ?? ''), more = rest.slice(op === 'trainerbattle_double' ? 3 : 2).find((x) => this.t.find(x) && !this.t.text(x))
    const after = more ? this.sub(more, new Map(env), 1) : []
    return { id: k, first: [...(intro ? [{ t: 'say', text: intro } as Block] : []), { t: 'trainerBattle', trainer: k }, ...after] }
  }

  /** The clock-like and one-of-a-kind parts of the original that its own code does. */
  private rare(name: string, into: string, push: (...b: Block[]) => void, set: (v: string, val: Val) => void, env: Env): boolean {
    const yes = (when: Condition | null) => { set(into, when ? { yes: 1, no: 0, when } : { c: '0' }); return true }
    const on = (f: string, value: boolean): Block => ({ t: 'switch', id: this.flag(f), on: value }), one = (id: string, op: 'set' | 'random' | 'add', value: number): Block => ({ t: 'var', id, op, value })
    const flair = /^CheckLeadMon(Cool|Beauty|Cute|Smart|Tough)$/.exec(name)?.[1]
    if (flair) return yes({ kind: 'flair', id: flair.toLowerCase(), op: '>=', value: 200 })
    const key = /^FoundAbandonedShipRoom(\d)Key$/.exec(name)?.[1], find = key ? this.t.item(`ITEM_RM_${key}_KEY`) || this.t.item(`ITEM_ROOM_${key}_KEY`) : name === 'FoundBlackGlasses' ? this.t.item('ITEM_BLACK_GLASSES') : ''
    if (find) return yes({ kind: 'item', id: find, value: true })
    const species = () => this.t.species(this.raw(env, 'VAR_0x8004'))
    switch (name.replace(/^Script_/, '')) {
      case 'HasEnoughMonsForDoubleBattle': set(into, { yes: 0, no: 1, when: { kind: 'able', id: '', op: '>=', value: 2 } }); return true
      case 'GetLeadMonFriendshipScore': case 'GetLeadMonFriendship': set(into, { amount: { kind: 'friendship', id: '' }, steps: [0, 1, 50, 100, 150, 200, 255] }); return true
      case 'DaisyMassageServices': push({ t: 'befriend', amount: 3 }); return true
      case 'Special_AreLeadMonEVsMaxedOut': return yes({ kind: 'trained', id: '', op: '>=', value: 510 })
      case 'IsGrassTypeInParty': return yes({ kind: 'type', id: 'Grass', value: true })
      case 'DoesPlayerPartyContainSpecies': case 'PlayerPartyContainsSpeciesWithPlayerID': return yes(species() ? { kind: 'species', id: species(), value: true } : null)
      case 'HasAllHoennMons': return yes({ kind: 'owned', id: '', op: '>=', value: 200 })
      case 'HasAllMons': return yes({ kind: 'owned', id: '', op: '>=', value: 380 })
      case 'CheckFreePokemonStorageSpace': case 'IsThereRoomInAnyBoxForMorePokemon': set(into, { c: '1' }); return true
      case 'HasAllKantoMons': return yes({ kind: 'owned', id: '', op: '>=', value: 150 })
      case 'IsNationalPokedexEnabled': return yes({ kind: 'switch', id: this.flag('FLAG_SYS_NATIONAL_DEX'), value: true })
      case 'GetPlayerAvatarBike': set(into, { yes: 2, no: 0, when: { kind: 'riding', id: '', value: true } }); return true
      case 'GetFrlgPokedexCount': case 'ScriptGetPokedexInfo':
        set('VAR_0x8005', { c: '{seen}' }); set('VAR_0x8006', { amount: { kind: 'owned', id: '' } }); set(into, { c: '0' }); return true
      case 'ShowPokedexRatingMessage': case 'GetProfOaksRatingMessage': {
        const of = name[0] === 'S' ? 'gBirchDexRatingText' : 'PokedexRating_Text', marks: number[] = []
        for (let n = 10; n <= 200; n += 10) if (this.t.text(`${of}_LessThan${n}`)) marks.push(n)
        const from = (k: number): Block[] => (k >= marks.length ? [{ t: 'say', text: this.t.text(`${of}_${name[0] === 'S' ? 'DexCompleted' : 'Complete'}`) }] : [{ t: 'if', cond: { kind: 'owned', id: '', op: '<=', value: marks[k] - 1 }, then: [{ t: 'say', text: this.t.text(`${of}_LessThan${marks[k]}`) }], else: from(k + 1) }])
        if (!marks.length) {
          // A ROM doesn't say which words are for how many.
          const rate = ([n, text]: [number, string], other: Block[]): Block[] => [{ t: 'if', cond: { kind: 'owned', id: '', op: '>=', value: n }, then: [{ t: 'say', text }], else: other }]
          const steps: [number, string][] = [[10, 'You are off to a good start. Look in tall grass everywhere you go!'], [30, 'Good going! Try fishing, too. Water hides plenty of Pokémon.'], [60, 'You are getting the hang of this. Have you tried evolving a few?'], [100, 'A hundred kinds! Few Trainers ever get that far.'], [150, 'Remarkable! Only the rarest are still missing.'], [200, 'Your Pokédex is a wonder. I am proud to have given it to you!']]
          push(...steps.reduce((l, x) => rate(x, l), [{ t: 'say', text: 'You have only just begun. Go out and meet some Pokémon!' } as Block])); set(into, { c: '0' }); return true
        }
        push(...from(0)); set(into, { c: '0' }); return true
      }
      case 'DoWhiteFlash': push({ t: 'flash' }); return true
      case 'IsPlayerNotInTrainerTowerLobby': set(into, { c: '1' }); return true
      case 'HasEnoughBerryPowder': {
        const powder = this.number('VAR_BERRY_POWDER'), need = this.num(env, 'VAR_0x8004') ?? 1
        if (need <= 1) push(...this.crusher())
        return yes({ kind: 'var', id: powder, op: '>=', value: need })
      }
      case 'TakeBerryPowder': push(one(this.number('VAR_BERRY_POWDER'), 'add', -(this.num(env, 'VAR_0x8004') ?? 0))); set(into, { c: '1' }); return true
      case 'UpdateLoreleiDollCollection':
        for (const [i, d] of ['LORELEI_HOUSE_MEOWTH', 'LORELEI_HOUSE_CHANSEY', 'LORELEIS_HOUSE_NIDORAN_F', 'LORELEI_HOUSE_JIGGLYPUFF', 'LORELEIS_HOUSE_NIDORAN_M', 'LORELEIS_HOUSE_FEAROW', 'LORELEIS_HOUSE_PIDGEOT', 'LORELEIS_HOUSE_LAPRAS'].entries()) push({ t: 'if', cond: { kind: 'tally', id: 'fame', op: '>=', value: (i + 1) * 25 }, then: [on(`FLAG_HIDE_${d}_DOLL`, false)], else: [] })
        return true
      case 'StickerManGetBragFlags': {
        const v = this.number('VAR_THINGS_TO_BRAG_ABOUT')
        push(one(v, 'set', 0))
        for (const [i, k] of ['fame', 'eggs', 'links'].entries()) { set(`VAR_0x800${i + 4}`, { amount: { kind: 'tally', id: k } }); push({ t: 'if', cond: { kind: 'tally', id: k, op: '>=', value: 1 }, then: [one(v, 'add', 1 << i)], else: [] }) }
        set(into, { amount: { kind: 'var', id: v } }); return true
      }
      case 'UpdateShoalTideFlag': {
        // High from 9 to 15 and from 21 to 3.
        const f = 'FLAG_SYS_SHOAL_TIDE', low = (a: number, b: number): Condition => ({ kind: 'hour', id: '', op: '>=', value: a, and: [{ kind: 'hour', id: '', op: '<=', value: b }] })
        push(on(f, true), { t: 'if', cond: low(3, 8), then: [on(f, false)], else: [] }, { t: 'if', cond: low(15, 20), then: [on(f, false)], else: [] }); return true
      }
      case 'SetMirageTowerVisibility': {
        const f = 'FLAG_MIRAGE_TOWER_VISIBLE'
        push({ t: 'if', cond: { kind: 'var', id: this.number('VAR_MIRAGE_TOWER_STATE'), op: '>=', value: 1 }, then: [on(f, false)], else: [{ t: 'if', cond: { kind: 'switch', id: this.flag('FLAG_FORCE_MIRAGE_TOWER_VISIBLE'), value: true }, then: [on(f, true)], else: [{ t: 'random', percent: 50, then: [on(f, true)], else: [on(f, false)] }] }] }); return true
      }
      case 'IsMirageIslandPresent': {
        // The original's odds are 1 in 65,536 a day; this gives players a fair chance.
        const v = this.number('VAR_MIRAGE_ISLAND')
        push({ t: 'every', hours: 24, key: '~mirage', then: [one(v, 'random', 24)], else: [] }); return yes({ kind: 'var', id: v, op: '=', value: 1 })
      }
      case 'SetPacifidlogTMReceivedDay': push({ t: 'every', hours: 168, key: '~weekly-gift', then: [], else: [] }); return true
      case 'GetDaysUntilPacifidlogTMAvailable': {
        const v = this.number('VAR_DAYS_TO_WAIT')
        push({ t: 'every', hours: 168, key: '~weekly-gift', then: [one(v, 'set', 0)], else: [one(v, 'set', 7)] }); set(into, { amount: { kind: 'var', id: v } }); return true
      }
      case 'GetPlayerTrainerIdOnesDigit': { const v = this.number('VAR_LUCKY_DIGIT'); push({ t: 'every', hours: 24, key: '~digit', then: [one(v, 'random', 10)], else: [] }); set(into, { amount: { kind: 'var', id: v } }); return true }
      case 'CreateAbnormalWeatherEvent': {
        const v = this.number('VAR_ABNORMAL_WEATHER_LOCATION'), land = [one(v, 'random', 8), one(v, 'add', 1)], sea = [one(v, 'random', 8), one(v, 'add', 9)], gone = (f: string): Condition => ({ kind: 'switch', id: this.flag(f), value: true })
        push({ t: 'if', cond: gone('FLAG_DEFEATED_KYOGRE'), then: land, else: [{ t: 'if', cond: gone('FLAG_DEFEATED_GROUDON'), then: sea, else: [{ t: 'random', percent: 50, then: land, else: sea }] }] }); return true
      }
      case 'GetAbnormalWeatherMapNameAndType': {
        const v = this.number('VAR_ABNORMAL_WEATHER_LOCATION')
        for (const [i, n] of [114, 115, 116, 118, 105, 125, 127, 129].entries()) push({ t: 'if', cond: { kind: 'var', id: v, op: '>=', value: i * 2 + 1, and: [{ kind: 'var', id: v, op: '<=', value: i * 2 + 2 }] }, then: [{ t: 'word', id: 'ex-strange-weather', text: `Route ${n}` }], else: [] })
        set('STR_VAR_1', { c: '{text:ex-strange-weather}' }); return yes({ kind: 'var', id: v, op: '>=', value: 9 })
      }
      case 'RetrieveLotteryNumber': push({ t: 'lottery', id: this.number('VAR_LOTTERY'), ticket: 'ex-ticket' }); set('STR_VAR_1', { c: '{text:ex-ticket}' }); return true
      case 'PickLotteryCornerTicket': {
        const v = this.number('VAR_LOTTERY')
        // One matching digit wins nothing.
        push({ t: 'if', cond: { kind: 'var', id: v, op: '>=', value: 1 }, then: [one(v, 'add', -1)], else: [] })
        set('VAR_0x8004', { amount: { kind: 'var', id: v } }); set('VAR_0x8006', { c: '0' }); set('VAR_0x8005', { prize: v, items: ['PP_UP', 'EXP_SHARE', 'MAX_REVIVE', 'MASTER_BALL'].map((x) => this.t.item(`ITEM_${x}`)).filter(Boolean) }); set('STR_VAR_2', { c: 'one of your Pokémon' }); return true
      }
      case 'Special_BeginCyclingRoadChallenge': push({ t: 'clock', go: true, id: '' }); return true
      case 'FinishCyclingRoadChallenge': case 'GetRecordedCyclingRoadResults': {
        const [secs, bumps, best, score] = ['VAR_RACE_SECONDS', 'VAR_RACE_BUMPS', 'VAR_CYCLING_ROAD_RECORD', 'VAR_RACE_SCORE'].map((x) => this.number(x)), end = name[0] === 'F', most = (id: string, value: number): Condition => ({ kind: 'var', id, op: '<=', value })
        set('STR_VAR_1', { c: `{var:${end ? bumps : this.number('VAR_CYCLING_ROAD_RECORD_BUMPS')}} times` }); set('STR_VAR_2', { c: `{var:${end ? secs : best}} seconds` })
        const rank = (id: string, marks: number[]): Block[] => marks.map((m): Block => ({ t: 'if', cond: most(id, m), then: [one(score, 'add', 1)], else: [] }))
        const mine = [one(score, 'set', 0), ...rank(end ? bumps : this.number('VAR_CYCLING_ROAD_RECORD_BUMPS'), [99, 19, 9, 3, 0]), ...rank(end ? secs : best, [59, 40, 20, 15, 10])]
        if (end) {
          const keep: Block[] = [{ t: 'var', id: best, op: 'set', value: 0, from: secs }, { t: 'var', id: this.number('VAR_CYCLING_ROAD_RECORD_BUMPS'), op: 'set', value: 0, from: bumps }]
          push({ t: 'clock', go: false, id: secs, bumps }, ...mine)
          push({ t: 'if', cond: { kind: 'var', id: best, op: '=', value: 0 }, then: keep, else: [{ t: 'if', cond: { kind: 'var', id: secs, op: '<=', than: best }, then: keep, else: [] }] })
          set(RESULT, { amount: { kind: 'var', id: score } })
        } else { push(...mine); set(into, { yes: 1, no: 0, when: { kind: 'var', id: best, op: '>=', value: 1 } }) }
        return true
      }
      case 'UpdateCyclingRoadState': return true
      case 'DoDeoxysRockInteraction': {
        // Follow it around; ten touches and it opens.
        const v = this.number('VAR_STRANGE_ROCK')
        push(one(v, 'add', 1), { t: 'shake', ms: 300 }); set(into, { yes: 2, no: 1, when: { kind: 'var', id: v, op: '>=', value: 10 } }); return true
      }
      case 'StartWallyTutorialBattle': case 'StartOldManTutorialBattle': {
        const wally = name.includes('Wally'), foe = this.t.species(wally ? 'SPECIES_RALTS' : 'SPECIES_WEEDLE'), own = this.t.species(wally ? 'SPECIES_ZIGZAGOON' : 'SPECIES_PIKACHU')
        if (foe && own) push({ t: 'settle' }, { t: 'wildBattle', species: foe, level: 5, demo: { name: wally ? 'Wally' : 'The old man', species: own, level: wally ? 7 : 6 } })
        return true
      }
      case 'DoRayquazaScene': for (const x of ['GROUDON', 'KYOGRE', 'RAYQUAZA']) { const s = this.t.species(`SPECIES_${x}`); if (s) push({ t: 'cry', species: s }, { t: 'shake', ms: 900 }) } push({ t: 'flash' }, { t: 'wait', ms: 800 }); return true
      case 'DoOrbEffect': case 'DoPokemonLeagueLightingEffect': push({ t: 'flash' }); return true
      case 'MoveElevator': case 'ShakeScreen': case 'DoSealedChamberShakingEffect_Long': case 'DoSealedChamberShakingEffect_Short': case 'StartMirageTowerShake': case 'DoMirageTowerCeilingCrumble': push({ t: 'shake', ms: name.endsWith('Short') ? 400 : 1200 }); return true
      case 'StartMirageTowerDisintegration': push({ t: 'shake', ms: 1500 }, { t: 'fade', to: 'white', ms: 700 }, { t: 'fade', to: 'clear', ms: 700 }); return true
      case 'OpenMuseumFossilPic': if (species()) push({ t: 'picture', species: species() }); return true
      case 'CloseMuseumFossilPic': push({ t: 'picture', species: '' }); return true
      case 'CB2_StartCreditsSequence': push({ t: 'credits' }); return true
      case 'Special_ShowDiploma': push({ t: 'say', text: 'This certifies that {player} has completed the Pokédex. Congratulations!' }); return true
      case 'BedroomPC': case 'PlayerPC': push({ t: 'storage' }); return true
      case 'Special_ViewWallClock': push({ t: 'say', text: 'The clock says {time}.' }); return true
      case 'DoSSAnneDepartureCutscene': push({ t: 'fade', to: 'black', ms: 700 }, { t: 'wait', ms: 500 }, { t: 'fade', to: 'clear', ms: 700 }); return true
    }
    return false
  }

  private special(name: string, into: string, push: (...b: Block[]) => void, set: (v: string, val: Val) => void, env: Env) {
    const team: Val = { amount: { kind: 'team', id: '' } }
    const known = this.t.routine(name, this.num(env, 'VAR_0x8004'))
    if (known) { push(...known); return }
    if (extras(name, into, this.scene({ push, set, env })) || this.rare(name, into, push, set, env)) return
    switch (name) {
      case 'PlayRoulette': push({ t: 'arcade', game: 'roulette', luck: this.num(env, 'VAR_0x8004') === 1 ? 2 : 3 }); return
      case 'GetInGameTradeSpeciesInfo': case 'GetTradeSpecies': {
        const deal = this.t.trade(this.raw(env, env.has('VAR_0x8008') ? 'VAR_0x8008' : 'VAR_0x8005'))
        if (deal) { env.set('STR_VAR_1', { c: deal.words[0] }); env.set('STR_VAR_2', { c: deal.words[1] }) }
        set(into, { c: '1' }); return
      }
      case 'CreateInGameTradePokemon': {
        const deal = this.t.trade(this.raw(env, env.has('VAR_0x8008') ? 'VAR_0x8008' : 'VAR_0x8005'))
        if (deal) push({ t: 'trade', want: deal.want, species: deal.species, nickname: deal.nickname, then: [], else: [{ t: 'end' }] }); else this.t.left('trades that couldn’t be read')
        return
      }
      case 'CreateEnemyEventMon': { const s = this.t.species(this.raw(env, 'VAR_0x8004')); this.wild = s ? { species: s, level: this.num(env, 'VAR_0x8005') ?? 5 } : null; return }
      case 'DoInGameTradeScene': return
      case 'EnterSafariMode': { const z = this.t.safari(''); if (z) push({ t: 'safari', balls: z.balls, steps: z.steps, then: z.exit ? [{ t: 'say', text: "Time's up! Your safari game is over." }, { t: 'warp', ...z.exit }] : [] }); return }
      case 'ExitSafariMode': push({ t: 'safari', balls: 0, steps: 0, then: [] }); return
      case 'ChooseHalfPartyForBattle': set(RESULT, { c: '1' }); return
      case 'CheckRelicanthWailord': {
        const [first, last] = /FIRST COMES REL/i.test(this.carved) ? ['relicanth', 'wailord'] : ['wailord', 'relicanth']
        set(into, { yes: 1, no: 0, when: { kind: 'first', id: first, value: true, and: [{ kind: 'last', id: last, value: true }] } }); return
      }
      case 'HealPlayerParty': case 'ScrSpecial_HealPlayerParty': push({ t: 'heal', stay: true }); return
      case 'ShowPokemonStorageSystemPC': push({ t: 'storage' }); return
      case 'BattleSetup_StartLegendaryBattle': case 'StartGroudonKyogreBattle': case 'StartRegiBattle': case 'BattleSetup_StartLatiBattle': case 'StartSpecialBattle': this.fightWild(push, set); return
      case 'ChooseStarter': push(...this.t.events['ex-choose-starter'] ? [{ t: 'shared', id: 'ex-choose-starter' } as Block] : []); return
      case 'CalculatePlayerPartyCount': case 'CountPartyNonEggMons': case 'CountPartyAliveNonEggMons_IgnoreVar0x8004Slot': set(into, team); return
      case 'GetBattleOutcome': set(into, { battle: true }); return
      case 'GameClear': case 'EnterHallOfFame': push(...(this.t.kanto ? [] : firstFans(this.scene({ push, set, env }))), { t: 'fame' }, { t: 'credits' }); return
      case 'InitRoamer': push({ t: 'roam', species: this.t.species(this.num(env, 'VAR_0x8004') === 0 ? 'SPECIES_LATIAS' : 'SPECIES_LATIOS'), level: 40, on: true }); return
      case 'FadeOutOrchidIslandMusic': case 'Script_FadeOutMapMusic': push({ t: 'music', id: '' }); return
      case 'ShakeCamera': push({ t: 'shake', ms: 700 }); return
      case 'ShouldTryRematchBattle': case 'IsTrainerReadyForRematch': set(into, { c: '0' }); return
      // The original only goes on once the PokéNav is picked.
      case 'ScriptMenu_CreateStartMenuForPokenavTutorial': set(into, { c: '3' }); return
      // Menus that can't be shown are backed out of (MULTI_B_PRESSED).
      case 'ShowScrollableMultichoice': set(into, { c: '127' }); break
      case 'GetSelectedSeagallopDestination': set(into, env.get(RESULT) ?? null); return
      case 'GetSeagallopNumber': set(into, { c: '7' }); return
      case 'DoSeagallopFerryScene': { const to = this.t.ferry[this.num(env, 'VAR_0x8006') ?? -1]?.to; if (to) push({ t: 'settle' }, { t: 'warp', ...to }); return }
      case 'SetVermilionTrashCans': {
        // Two bins next to each other, five to a row.
        const [one, two] = [this.number('VAR_FIRST_BIN'), this.number('VAR_SECOND_BIN')]
        push({ t: 'shared', id: this.t.bins(one, two) })
        set('VAR_0x8004', { amount: { kind: 'var', id: one } }); set('VAR_0x8005', { amount: { kind: 'var', id: two } }); return
      }
      case 'StartMarowakBattle': {
        const it = this.t.item(this.t.bare ? '359' : 'ITEM_SILPH_SCOPE'), wild = this.wild
        if (!wild) { set(into, { c: '1' }); return }
        const fight: Block = { t: 'wildBattle', ...wild }
        push({ t: 'settle' }, it ? { t: 'if', cond: { kind: 'item', id: it, value: true }, then: [fight], else: [{ t: 'say', text: "Your Pokémon are too scared to move! You can't tell what it is." }] } : fight)
        set(into, { yes: 0, no: 1, when: it ? { kind: 'item', id: it, value: true, and: [{ kind: 'result', id: 'win', value: true }] } : { kind: 'result', id: 'win', value: true } }); return
      }
      case 'GetWeekCount': case 'GetPlayerFacingDirection': set(into, null); return
      case 'GetPokedexCount': set(into, { amount: { kind: 'owned', id: '' } }); return
    }
    if (name !== 'ShowScrollableMultichoice' && !(into === RESULT && /^(Close|Remove|Hide)/.test(name))) set(into, { c: '0' })
    if (!SPECIAL_QUIET.test(name) && !FAR.test(name.replace(/^Script_/, ''))) this.t.left(`“${name.replace(/^Script_/, '').replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase()}”`)
  }
}

const BERRIES = 'CHERI CHESTO PECHA RAWST ASPEAR LEPPA ORAN PERSIM LUM SITRUS FIGY WIKI MAGO AGUAV IAPAPA RAZZ BLUK NANAB WEPEAR PINAP POMEG KELPSY QUALOT HONDEW GREPA TAMATO CORNN MAGOST RABUTA NOMEL'.split(' ')
const NURSE = (): Block[] => [{ t: 'ask', text: 'Welcome! Shall I heal your Pokémon?', yes: [{ t: 'heal' }, { t: 'say', text: 'Your Pokémon are fighting fit. We hope to see you again!' }], no: [{ t: 'say', text: 'We hope to see you again!' }] }]

/* ------------------------------------------------------------- tidying */

/** Two or more ways through a script, put back together. */
function join(list: Block[], ...ways: Out[]): Out {
  const live = ways.filter((w) => w.env)
  if (!live.length) return { list, env: null }
  const env: Env = new Map(live[0].env!)
  for (const w of live.slice(1)) for (const [k, v] of env) if (!same(v, w.env!.get(k) ?? null)) { env.delete(k) }
  const split = live.length > 1 && live.some((w) => !same(w.env!.get(RESULT) ?? null, live[0].env!.get(RESULT) ?? null))
  if (split || (live.length < ways.length && live[0].env!.get(RESULT))) {
    // Remember each way's answer where it's settled; see sub().
    for (const w of live) { const v = w.env!.get(RESULT); if (v && 'c' in v) w.list.push({ t: 'var', id: ANSWER, op: 'set', value: 0, was: v.c } as unknown as Block) }
    if (split) return { list, env: null }
  }
  return { list, env }
}
const ANSWER = '\0answer'
function* answers(l: Block[]): Generator<{ value: number; id: string; was?: string }> { for (const b of walkBlocks(l)) if (b.t === 'var' && b.id === ANSWER) yield b as never }
function keepAnswers(l: Block[], k: string): Block[] {
  return l.map((b) => {
    if (b.t === 'var' && b.id === ANSWER) { const was = (b as unknown as { was: string }).was, n = /^\d+$/.test(was) ? Number(was) : /^(TRUE|YES)$/.test(was) ? 1 : 0; return { t: 'var', id: k, op: 'set', value: n } }
    return mapNested(b, (x) => keepAnswers(x, k))
  })
}
const forget = (l: Block[]): Block[] => l.filter((b) => !(b.t === 'var' && b.id === ANSWER)).map((b) => mapNested(b, forget))

/** Makes a translated script short: shared endings once, empty questions gone, and a walk on its own simply waits. */
export function tidy(input: Block[]): Block[] { return neat(settled(forget(input))) }
/** Stopping where nothing follows says nothing. */
function done(l: Block[]): Block[] {
  const last = l[l.length - 1]
  return !last ? l : last.t === 'end' ? done(l.slice(0, -1)) : [...l.slice(0, -1), mapNested(last, done)]
}
/** What's already known on the way in isn't asked again: who the player is, and switches nothing has changed since. */
function settled(l: Block[], known: Map<string, boolean> = new Map()): Block[] {
  const out: Block[] = [], key = (c: Condition) => (c.kind === 'look' || c.kind === 'switch' || c.kind === 'badge' || c.kind === 'beaten') && !c.and && typeof (c.value ?? true) === 'boolean' ? `${c.kind} ${c.id}` : ''
  /** After these, only who the player is stays certain. */
  const changed = (b: Block) => {
    for (const x of walkBlocks([b])) {
      if (x.t === 'switch' || x.t === 'badge') known.delete(`${x.t} ${x.id}`)
      else if (x.t === 'beat' || x.t === 'trainerBattle') known.delete(`beaten ${x.trainer}`)
      else if (x.t === 'shared' || x.t === 'warp' || x.t === 'look') for (const k of [...known.keys()]) if (x.t === 'look' || !k.startsWith('look')) known.delete(k)
    }
  }
  for (const b of l) {
    const k = b.t === 'if' ? key(b.cond) : ''
    if (b.t !== 'if' || !k) { out.push(mapNested(b, (x) => settled(x, new Map(known)))); changed(b); continue }
    const yes = b.cond.value !== false, [a, c] = yes ? [b.then, b.else] : [b.else, b.then], sure = known.get(k)
    if (sure !== undefined) { out.push(...settled(sure ? a : c, new Map(known))); changed(b); continue }
    const both = { a: settled(a, new Map([...known, [k, true]])), c: settled(c, new Map([...known, [k, false]])) }, last = out[out.length - 1]
    if (last?.t === 'if' && k.startsWith('look') && key(last.cond) === k) { last.then.push(...both.a); last.else.push(...both.c) } else out.push({ t: 'if', cond: { ...b.cond, value: true }, then: both.a, else: both.c })
    changed(b)
  }
  return out
}
function neat(input: Block[]): Block[] {
  let list = input.map((b) => mapNested(b, neat))
  // Every way ends the same: do that part once, afterwards.
  list = list.flatMap((b): Block[] => {
    const ways = nested(b)
    if (ways.length < 2 || b.t === 'random') return [b]
    const tail: Block[] = []
    while (ways.every((w) => w.length > tail.length) && ways.every((w) => same(w[w.length - 1 - tail.length], ways[0][ways[0].length - 1 - tail.length]))) tail.unshift(ways[0][ways[0].length - 1 - tail.length])
    return tail.length ? [mapNested(b, (w) => w.slice(0, w.length - tail.length)), ...tail] : [b]
  })
  // Yes to nothing and no to nothing isn't worth asking the game.
  list = list.filter((b) => !(b.t === 'if' && !b.then.length && !b.else.length))
  // "If not X" reads better than "if X, nothing, otherwise".
  list = list.map((b) => (b.t === 'if' && !b.then.length && typeof b.cond.value === 'boolean' ? { ...b, cond: { ...b.cond, value: !b.cond.value }, then: b.else, else: [] } : b))
  list = list.map((b) => (b.t === 'if' && !b.then.length && !b.cond.and && b.cond.value !== undefined && (b.cond.op === '>=' || b.cond.op === '<=') ? { ...b, cond: { ...b.cond, op: b.cond.op === '>=' ? '<=' as const : '>=' as const, value: Number(b.cond.value) + (b.cond.op === '>=' ? -1 : 1) }, then: b.else, else: [] } : b))
  const out: Block[] = []
  let moving = 0
  for (const b of list) {
    const last = out[out.length - 1]
    if (b.t === 'settle') {
      if (!moving && last?.t !== 'if' && last?.t !== 'shared') continue
      if (moving === 1 && last?.t === 'move' && last.meanwhile) { const { meanwhile: _, ...alone } = last; out[out.length - 1] = alone; moving = 0; continue }
      moving = 0
    }
    if (b.t === 'vanish' && same(b, last)) continue
    if (b.t === 'move' && b.meanwhile) moving++
    out.push(b)
  }
  return out
}
