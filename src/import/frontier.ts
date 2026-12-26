/** The Battle Frontier: who fights there, and ready-made events for the people at the counters. */
import { NATURES } from '../engine/battle/formulas'
import type { Block, GameMap, MapObject, Trainer, TrainerMon } from '../engine/project'
import { clean } from './cpp'
import { GAMBLES } from './extras'
import { mapId } from './maps'

export interface FrontierTools {
  read(p: string): Promise<string>
  species(c: string): string
  move(c: string): string
  /** Marks an item as needed, and gives our name for it. */
  item(c: string): string
  /** What's behind a prize, or '' when it can't be brought in. */
  prize(c: string): string
  portrait(slug: string): string
  character(gfx: string): string
  /** The song for a kind of trainer. */
  music(cls: string): string
  title(s: string): string
  note(kind: string, what: string): void
  trainers: Record<string, Trainer>
  maps: Record<string, GameMap>
  /** The same places as the story has them. */
  objects: Record<string, MapObject[]>
  variables: Record<string, string>
  switches: Record<string, string>
}
/** Who is in charge of a place, and when they show up. */
export interface Head { flags: [string, string]; at: [number, number]; leader?: Trainer; walk: string; party: TrainerMon[]; said: string[] }
export interface Frontier {
  /** Everyone who fights there, from the easiest. */
  everyone: string[]
  heads: Map<Kind, Head>
  /** Points for each run in a row. */
  award(kind: Kind, double: boolean): number[]
  /** Pieces the maze is laid from. */
  pieces: string[]
  /** What tents and the hill give away. */
  gifts: Record<string, string>
  shelves: Map<string, [string, number][]>
  /** Gives the people at a counter their new job. False when there's nobody. */
  desk(where: Desk, make: () => Block[]): boolean
}
export type Desk = { kind: Kind; double: boolean } | { stop: string } | { shelf: string }
export type Kind = 'tower' | 'dome' | 'palace' | 'arena' | 'factory' | 'pike' | 'pyramid'
type Series = Extract<Block, { t: 'series' }>
const POINTS = 'ex-battle-points'
export const KINDS: Kind[] = ['tower', 'dome', 'palace', 'arena', 'factory', 'pike', 'pyramid']
const PLACES: { kind: Kind; name: string; symbol: string; blurb: string; how: Partial<Series> & Pick<Series, 'battles' | 'team'> }[] = [
  { kind: 'tower', name: 'Battle Tower', symbol: 'Ability', blurb: 'Seven battles in a row, with three Pokémon of your choice.', how: { battles: 7, team: 3 } },
  { kind: 'dome', name: 'Battle Dome', symbol: 'Tactics', blurb: 'A knockout tournament. Enter with three Pokémon, and pick two for each match.', how: { battles: 4, team: 2, bring: 3, shape: 'bracket' } },
  { kind: 'palace', name: 'Battle Palace', symbol: 'Spirits', blurb: 'Seven battles in which your three Pokémon choose their own moves.', how: { battles: 7, team: 3, rule: 'instinct' } },
  { kind: 'arena', name: 'Battle Arena', symbol: 'Guts', blurb: 'Seven short battles, settled by judges when time runs out.', how: { battles: 7, team: 3, rule: 'judged' } },
  { kind: 'factory', name: 'Battle Factory', symbol: 'Knowledge', blurb: 'Seven battles with three borrowed Pokémon. Swap one for a rival’s after each win.', how: { battles: 7, team: 3, borrow: true } },
  { kind: 'pike', name: 'Battle Pike', symbol: 'Luck', blurb: 'Fourteen rooms, each with three doors. Anything could be behind them.', how: { battles: 14, team: 3, shape: 'doors' } },
  { kind: 'pyramid', name: 'Battle Pyramid', symbol: 'Brave', blurb: 'Seven dark floors with three Pokémon and an empty bag. Find the way up on each.', how: { battles: 7, team: 3, shape: 'maze' } },
]

/** `[NAME] = { … }` entries, with their fields as text. */
function entries(text: string): [string, string][] {
  const out: [string, string][] = []
  for (const m of text.matchAll(/\[(\w+)\]\s*=\s*\{/g)) {
    let i = m.index! + m[0].length, depth = 1
    const from = i
    for (; i < text.length && depth; i++) depth += text[i] === '{' ? 1 : text[i] === '}' ? -1 : 0
    out.push([m[1], text.slice(from, i - 1)])
  }
  return out
}
const field = (body: string, k: string) => new RegExp(`\\.${k}\\s*=\\s*(?:_\\("([^"]*)"\\)|(?:\\w+\\()?\\s*\\{?([^{};]*?)[)}]?\\s*(?:,\\s*(?=\\.|$)|$))`, 'm').exec(body)?.slice(1).find((x) => x !== undefined)?.trim() ?? ''
const list = (s: string) => s.split(',').map((x) => x.trim()).filter(Boolean)
/** Sentences are kept as lists of words. */
export function sentence(words: string): string {
  const s = [...words.matchAll(/EC_(WORD|MOVE\w*|POKEMON\w*|EMPTY)_?(\w*)(?:\((\w+)\))?/g)].map(([, kind, w, arg]) => {
    if (kind === 'EMPTY') return ''
    if (kind !== 'WORD') return (arg ?? '').toLowerCase().split('_').map((x) => (kind.startsWith('POKEMON') ? x.slice(0, 1).toUpperCase() + x.slice(1) : x)).join(' ')
    if (/^(EXCL|QUES|ELLIPSIS)(_(EXCL|QUES|ELLIPSIS))*$/.test(w)) return w.split('_').map((x) => ({ EXCL: '!', QUES: '?', ELLIPSIS: '…' })[x as 'EXCL']).join('')
    return w.replace(/_QUES$/, '?').replace(/_EXCL$/, '!').toLowerCase().replace(/_(s|t|re|ll|ve|m|d)(?=_|$)/g, "'$1").replace(/_/g, ' ').replace(/\bi\b/g, 'I').replace(/pok[eé](mon|dex|nav)\b/g, (_, x) => `Pok${x === 'nav' ? 'éNav' : `é${x}`}`)
  }).filter(Boolean).join(' ').replace(/ ([!?…]+)/g, '$1').replace(/\bI am(?= \w)/g, "I'm").replace(/(^|[!?]\s)([a-z])/g, (_, a, b) => a + b.toUpperCase())
  return !s || /[!?…]$/.test(s) ? s : `${s}.`
}

export async function readFrontier(t: FrontierTools): Promise<void> {
  const base = 'src/data/battle_frontier/battle_frontier_', who = clean(await t.read(`${base}trainers.h`)), sets = clean(await t.read(`${base}trainer_mons.h`)), kinds = clean(await t.read(`${base}mons.h`))
  if (!who || !sets || !kinds) return
  const mon = (body: string, evs: string[], level = 50): TrainerMon | null => {
    const species = t.species(field(body, 'species')), item = field(body, 'heldItem'), nature = field(body, 'nature').replace('NATURE_', '').toLowerCase(), fixed = parseInt(field(body, 'fixedIV'), 10), iv = Number.isNaN(fixed) ? 31 : fixed
    if (!species) return null
    const [hp, atk, def, spa, spd, spe] = evs.map((x) => Number(x) || 0)
    return { species, level, item: item && item !== 'ITEM_NONE' ? t.item(item) : '', moves: list(field(body, 'moves')).filter((m) => m !== 'MOVE_NONE').map(t.move).filter(Boolean).slice(0, 4), ...(NATURES[nature] ? { nature } : {}), ...(evs.length === 6 ? { evs: { hp, atk, def, spa, spd, spe } } : {}), ivs: { hp: iv, atk: iv, def: iv, spa: iv, spd: iv, spe: iv } }
  }
  const mons = new Map(entries(kinds).map(([k, b]) => { const e = list(field(b, 'ev')); return [k, mon(b, e.length === 6 ? [e[0], e[1], e[2], e[4], e[5], e[3]] : [])] as const }))
  const pools = new Map([...sets.matchAll(/#define\s+(FRONTIER_MONS_\w+)((?:[^\n]*\\\n)*[^\n]*)/g)].map((m) => [m[1], m[2].match(/FRONTIER_MONS?_\w+/g) ?? []]))
  const poolOf = (k: string, depth = 0): string[] => (pools.get(k) ?? []).flatMap((x) => (x.startsWith('FRONTIER_MONS_') ? (depth < 4 ? poolOf(x, depth + 1) : []) : [x]))
  const look = clean(await t.read('src/data/pokemon/trainer_class_lookups.h')), table = (from: string) => new Map([...(look.split(from)[1] ?? '').split('};')[0].matchAll(/\[(\w+)\]\s*=\s*(\w+)/g)].map((m) => [m[1], m[2]]))
  const pics = table('gFacilityClassToPicIndex'), classes = table('gFacilityClassToTrainerClass')
  const walks = new Map([...clean(await t.read('src/battle_tower.c')).matchAll(/\{\s*(FACILITY_CLASS_\w+)\s*,\s*(OBJ_EVENT_GFX_\w+)\s*\}/g)].map((m) => [m[1], m[2]]))

  const everyone: string[] = []
  entries(who).forEach(([k, b], n) => {
    const cls = field(b, 'facilityClass'), all = [...new Set(poolOf(field(b, 'monSet').replace(/^.*\{/, '').trim() || (/FRONTIER_MONS_\w+/.exec(b)?.[0] ?? '')))].map((m) => mons.get(m)).filter((m): m is TrainerMon => !!m)
    // Six of theirs, spread through the list, no two alike.
    const party: TrainerMon[] = []
    const order = [...all.map((_, i) => all[(n * 5 + i * 7 + Math.floor((i * 7) / all.length)) % all.length]), ...all]
    for (const m of order) { if (party.length === 6) break; if (!party.some((x) => x.species === m.species || (x.item && x.item === m.item))) party.push(structuredClone(m)) }
    if (party.length < 3) { t.note('Battle Frontier trainers left out', k); return }
    const id = `ex-frontier-${k.replace('FRONTIER_TRAINER_', '').toLowerCase().replace(/[^a-z0-9]/g, '')}`, tc = classes.get(cls) ?? '', walk = t.character(walks.get(cls) ?? '')
    t.trainers[id] = {
      id, name: t.title(field(b, 'trainerName')), title: t.title(tc.replace('TRAINER_CLASS_', '').replace(/_/g, ' ')).replace(/^Pkmn/i, 'Pokémon'), sprite: t.portrait(pics.get(cls)?.replace('TRAINER_PIC_', '') ?? ''), party, money: 0,
      before: sentence(field(b, 'speechBefore')) || "Let's battle!", defeat: sentence(field(b, 'speechLose')) || 'I lost!', after: '', skill: n > 199 ? 'smart' : n > 79 ? 'normal' : 'easy', music: t.music(tc), ...(walk ? { walk } : {}),
    }
    everyone.push(id)
  })
  if (everyone.length < 8) return

  /* The people in charge, each with two teams */
  const util = clean(await t.read('src/frontier_util.c')), heads = util.split(/gFrontierBrainInfo\[\w*\]\s*=/)[1]?.split(/^\};/m)[0] ?? '', teams = util.split(/sFrontierBrainsMons\[\][^=]*=/)[1]?.split(/^\};/m)[0] ?? '', awards = util.split(/sBattlePointAwards\[[^=]*=/)[1]?.split(/^\};/m)[0] ?? ''
  const of = (text: string) => new Map(entries(text).filter(([k]) => k.startsWith('FRONTIER_FACILITY_')).map(([k, b]) => [k.replace('FRONTIER_FACILITY_', '').toLowerCase(), b]))
  const head = of(heads), team = of(teams), award = of(awards)
  const pieces = Object.keys(t.maps).filter((k) => /^ex-battlepyramidsquare\d+$/.test(k)).sort()
  const leaders = new Map<Kind, Head>()
  for (const kind of KINDS) {
    const info = head.get(kind) ?? '', [silver, gold] = list(field(info, 'streakAppearances')).map(Number)
    leaders.set(kind, {
      flags: [field(info, 'silverSymbolFlag'), field(info, 'goldSymbolFlag')].map((x) => `ex-${x.replace('FLAG_', '').toLowerCase().replace(/_/g, '-')}`) as [string, string], at: [silver || 0, gold || 0],
      leader: t.trainers[`ex-${field(info, 'trainerId').replace('TRAINER_', '').toLowerCase().replace(/[^a-z0-9]/g, '')}`], walk: t.character(field(info, 'objEventGfx')),
      party: [...(team.get(kind) ?? '').matchAll(/\{([^{}]*\.species(?:[^{}]|\{[^{}]*\})*)\}/g)].map((m) => mon(m[1], list(field(m[1], 'evs')))).filter((m): m is TrainerMon => !!m),
      said: (info.split(/\.lostTexts/)[1]?.split(/\.wonTexts/)[0] ?? '').split('COMPOUND_STRING').slice(1).map((x) => [...x.matchAll(/"([^"]*)"/g)].map((m) => m[1]).join('').replace(/\\[nlp]/g, ' ')),
    })
  }
  const tents = clean(await t.read('src/battle_tent.c')), hill = clean(await t.read('src/trainer_hill.c')), first = (re: RegExp, x: string) => { const c = re.exec(x)?.[1]; return c ? t.prize(c) : '' }
  const gifts = { slateport: first(/sSlateportTentRewards\[\]\s*=\s*\{\s*(\w+)/, tents), verdanturf: first(/sVerdanturfTentRewards\[\]\s*=\s*\{\s*(\w+)/, tents), fallarbor: first(/sFallarborTentRewards\[\]\s*=\s*\{\s*(\w+)/, tents), hill: first(/sPrizeList\w*\[\w*\]\s*=\s*\{\s*(\w+)/, hill) }
  const shelves = new Map<string, [string, number][]>()
  let shelf = ''
  for (const l of (await t.read('data/maps/BattleFrontier_ExchangeServiceCorner/scripts.inc')).split('\n')) {
    shelf = /EventScript_Choose(\w+)::/.exec(l)?.[1] ?? shelf
    const m = /^\s*setitemandprice\s+(\w+)\s*,\s*(\d+)/.exec(l), id = m && t.prize(m[1])
    if (m && id) shelves.set(shelf, [...(shelves.get(shelf) ?? []), [id, Number(m[2])]])
  }
  const STOPS: Record<string, string> = { slateport: 'SlateportCity_BattleTentLobby', verdanturf: 'VerdanturfTown_BattleTentLobby', fallarbor: 'FallarborTown_BattleTentLobby', hill: 'TrainerHill_Entrance' }
  layFrontier(t, {
    everyone, heads: leaders, pieces, gifts, shelves, award: (kind, double) => list(new RegExp(`\\[FRONTIER_MODE_${double ? 'DOUBLES' : 'SINGLES'}\\]\\s*=\\s*\\{([^}]*)\\}`).exec(award.get(kind) ?? '')?.[1] ?? '').map(Number),
    desk: (d, make) => 'kind' in d ? patch(t, mapId(`BattleFrontier_Battle${d.kind.slice(0, 1).toUpperCase()}${d.kind.slice(1)}Lobby`), d.double ? /_EventScript_DoublesAttendant$/ : /_EventScript_(?:Singles)?Attendant$/, make)
      : 'stop' in d ? patch(t, mapId(STOPS[d.stop]), /_EventScript_Attendant$/, make) : patch(t, mapId('BattleFrontier_ExchangeServiceCorner'), new RegExp(`_EventScript_${d.shelf.replace(/(\d)$/, 'Clerk$1').replace(/([a-z])$/, '$1Clerk')}$`), make),
  })
}

/** Events for everyone at a counter. */
export function layFrontier(t: Pick<FrontierTools, 'trainers' | 'variables' | 'switches'>, d: Frontier): void {
  const { everyone, pieces, gifts } = d
  t.variables[POINTS] = 'Battle Points'
  PLACES.forEach(({ kind, name, symbol, blurb, how }, f) => {
    if (kind === 'pyramid' && !pieces.length) return
    const h = d.heads.get(kind), leader = h?.leader, flags = h?.flags ?? ['', ''], [silver, gold] = h?.at ?? [0, 0]
    // Tournaments are counted whole, everything else battle by battle.
    const at = [silver, gold].map((n) => (kind === 'dome' ? (n + 1) * how.battles : n))
    const bosses: { trainer: string; at: number }[] = []
    const members = [...(h?.party ?? [])]
    // One place lends its leader Pokémon too, so there's no team to find: they get the strongest on loan.
    if (kind === 'factory') members.splice(0, 6, ...everyone.slice(-2).flatMap((x) => structuredClone(t.trainers[x].party.slice(0, 3))))
    if (leader && silver && gold && members.length === 6 && !flags.includes('ex-')) [members.slice(0, 3), members.slice(3)].forEach((party, i) => {
      const id = `ex-frontier-${kind}-${i ? 'gold' : 'silver'}`, walk = h?.walk
      t.trainers[id] = { ...structuredClone(leader), id, party, money: 0, before: i ? 'You came back! This time I will hold nothing back.' : 'So you made it this far. Show me what you can do!', defeat: h?.said[i] || leader.defeat, skill: 'smart', ...(walk ? { walk } : {}) }
      bosses.push({ trainer: id, at: at[i] })
    })
    // Everybody fights somewhere, and each place sees the whole range.
    const trainers = everyone.filter((_, i) => i % 4 === f % 4)
    const script = (double: boolean): Block[] => {
      const wins = `ex-${kind}-wins${double ? '-double' : ''}`, tier = d.award(kind, double)
      t.variables[wins] = `${name}: wins in a row${double ? ' (doubles)' : ''}`
      const points = (n: number): Block => ({ t: 'var', id: POINTS, op: 'add', value: tier[n - 1] ?? Math.min(15, 2 + n) })
      // More for each run, up to a point.
      const pay = [10, 6, 3].reduceRight<Block[]>((less, n) => [{ t: 'if', cond: { kind: 'var', id: wins, op: '>=', value: n * how.battles }, then: [points(n)], else: less }], [points(1)])
      const medal = double ? [] : bosses.map((b, i): Block => {
        const metal = i ? 'Gold' : 'Silver'
        t.switches[flags[i]] = `${metal} ${symbol} Symbol`
        return { t: 'if', cond: { kind: 'var', id: wins, op: '>=', value: b.at, and: [{ kind: 'switch', id: flags[i], value: false }] }, then: [{ t: 'switch', id: flags[i], on: true }, { t: 'var', id: POINTS, op: 'add', value: 10 }, { t: 'say', text: `{player} received the ${metal} ${symbol} Symbol!` }], else: [] }
      })
      // Someone in a lounge may have wagered on this very challenge.
      const mine = GAMBLES.map((g, i) => (g.toLowerCase().startsWith(kind) && /Double|Multi/.test(g) === double ? i : -1)).filter((i) => i >= 0)
      const bet = (to: number): Block[] => mine.map((i) => ({ t: 'if', cond: { kind: 'var', id: 'ex-frontier-gambler-state', op: '=', value: 1, and: [{ kind: 'var', id: 'ex-frontier-gambler-challenge', op: '=', value: i }] }, then: [{ t: 'var', id: 'ex-frontier-gambler-state', op: 'set', value: to }], else: [] }))
      const play: Block = { t: 'series', level: 50, trainers, wins, climb: true, ...how, ...(double ? { double: true, team: kind === 'dome' ? 2 : 4 } : {}), ...(kind === 'pyramid' ? { pieces } : {}), ...(bosses.length && !double ? { bosses } : {}),
        then: [...bet(2), { t: 'say', text: 'Congratulations! Here are your Battle Points.' }, ...pay, ...medal, { t: 'heal' }], else: [...bet(3), { t: 'var', id: wins, op: 'set', value: 0 }, { t: 'heal' }, { t: 'say', text: 'What a shame! Please try again soon.' }] }
      return [{ t: 'say', text: `Welcome to the ${name}! ${double ? 'Here, everyone battles two against two. ' : ''}${blurb}${double && kind !== 'dome' ? ' Doubles need four.' : ''}` }, { t: 'ask', text: 'All Pokémon are set to level 50. Would you like to take part?', yes: [play], no: [{ t: 'say', text: 'We hope to see you another time.' }] }]
    }
    d.desk({ kind, double: false }, () => script(false))
    d.desk({ kind, double: true }, () => script(true))
  })

  /* Smaller places along the way */
  const beginners = everyone.slice(0, 60)
  const stops: { at: string; name: string; blurb: string; who: string[]; how: Partial<Series> & Pick<Series, 'battles' | 'team' | 'level'> }[] = [
    { at: 'slateport', name: 'Slateport Battle Tent', blurb: 'Three battles with borrowed Pokémon.', who: beginners, how: { battles: 3, team: 3, level: 30, borrow: true } },
    { at: 'verdanturf', name: 'Verdanturf Battle Tent', blurb: 'Three battles in which your Pokémon choose their own moves.', who: beginners, how: { battles: 3, team: 3, level: 30, rule: 'instinct' } },
    { at: 'fallarbor', name: 'Fallarbor Battle Tent', blurb: 'Three short battles, settled by judges when time runs out.', who: beginners, how: { battles: 3, team: 3, level: 30, rule: 'judged' } },
    { at: 'hill', name: 'Trainer Hill', blurb: 'Eight Trainers wait between here and the roof.', who: everyone.slice(100, 240), how: { battles: 8, team: 3, level: 50 } },
  ]
  for (const s of stops) {
    const prize = gifts[s.at]
    d.desk({ stop: s.at }, () => [{ t: 'say', text: `Welcome to ${s.name.startsWith('Trainer') ? '' : 'the '}${s.name}! ${s.blurb}` }, { t: 'ask', text: `All Pokémon are set to level ${s.how.level}. Would you like to take part?`, no: [{ t: 'say', text: 'We hope to see you another time.' }],
      yes: [{ t: 'series', trainers: s.who, ...s.how, then: [{ t: 'heal' }, { t: 'say', text: 'Congratulations! You beat them all.' }, ...(prize ? [{ t: 'giveItem', item: prize, qty: 1 } as Block] : [])], else: [{ t: 'heal' }, { t: 'say', text: 'What a shame! Please try again soon.' }] }] }])
  }

  /* What Battle Points buy */
  for (const [shelf, stock] of d.shelves) d.desk({ shelf }, () => [{ t: 'say', text: 'Welcome! We swap Battle Points for prizes.' }, { t: 'shop', items: stock.map((x) => x[0]), points: { id: POINTS, cost: Object.fromEntries(stock) } }])
}


/** Gives whoever has this script another one, in both tellings of a place. */
function patch(t: FrontierTools, map: string, script: RegExp, make: () => Block[]): boolean {
  const who = t.maps[map]?.objects.filter((o) => o.kind === 'character' && script.test(ORIGIN.get(o) ?? '')) ?? []
  for (const o of who) for (const x of [o, ...(t.objects[map] ?? []).filter((x) => x.kind === 'character' && x.id === o.id)]) if (x.kind === 'character') { x.script = make(); x.trainer = null; x.name = 'Attendant' }
  return who.length > 0
}
/** Which script each person came with. */
export const ORIGIN = new WeakMap<MapObject, string>()
