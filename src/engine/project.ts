/**
 * The game project: everything a creator makes, as plain JSON plus a bag of
 * binary assets. The editor edits it, the runtime plays it, the exporter
 * ships it. Nothing in here depends on the DOM.
 */

export const PROJECT_FORMAT = 1
export const TILE = 16

export type Dir = 'down' | 'up' | 'left' | 'right'
export const DIRS: Dir[] = ['down', 'up', 'left', 'right']
export const DELTA: Record<Dir, [number, number]> = { down: [0, 1], up: [0, -1], left: [-1, 0], right: [1, 0] }
export const OPPOSITE: Record<Dir, Dir> = { down: 'up', up: 'down', left: 'right', right: 'left' }

/* ------------------------------------------------------------- tilesets */

/** What a tile does when something stands on it or walks into it. */
export type TileKind =
  | 'floor'
  | 'wall'
  | 'grass'
  | 'cave'
  | 'water'
  | 'waterfall'
  | 'ledge-down'
  | 'ledge-left'
  | 'ledge-right'
  /** Solid, but you can talk to someone standing behind it. */
  | 'counter'
  /** Water you can dive into, where the map leads somewhere below. */
  | 'deep'
  /** You slide on in the same direction until something stops you. */
  | 'ice'
  /** Carries whoever stands on it; on water, a current. */
  | `push-${Dir}`
  | `current-${Dir}`
  /** Sends you spinning until you hit a wall or a stopping tile. */
  | `spin-${Dir}`
  | 'spin-stop'
  /** Cracks under the first step and gives way under the second. */
  | 'thin'
  /** Gives way at once, unless you ride across it. */
  | 'cracked'

export const TILE_KINDS: { id: TileKind; label: string; hint: string }[] = [
  { id: 'floor', label: 'Walkable', hint: 'Anyone can walk here' },
  { id: 'wall', label: 'Solid', hint: 'Blocks movement' },
  { id: 'grass', label: 'Tall grass', hint: 'Wild Pokémon appear here' },
  { id: 'cave', label: 'Cave floor', hint: 'Walkable; wild Pokémon appear here' },
  { id: 'water', label: 'Water', hint: 'Crossed by surfing; wild Pokémon appear here' },
  { id: 'waterfall', label: 'Waterfall', hint: 'Surf down it, or up with Waterfall' },
  { id: 'ledge-down', label: 'Ledge ↓', hint: 'Can only be hopped downwards' },
  { id: 'ledge-left', label: 'Ledge ←', hint: 'Can only be hopped to the left' },
  { id: 'ledge-right', label: 'Ledge →', hint: 'Can only be hopped to the right' },
  { id: 'counter', label: 'Counter', hint: 'Solid, but you can talk across it' },
  { id: 'deep', label: 'Deep water', hint: 'Water you can also dive into (see Map settings)' },
  { id: 'ice', label: 'Ice', hint: 'You slide until something stops you' },
  ...ways('push', 'Moving floor', 'Carries you along'),
  ...ways('current', 'Current', 'Water that sweeps you along'),
  ...ways('spin', 'Spinner', 'Sends you spinning until you hit a wall or a stopping tile'),
  { id: 'spin-stop', label: 'Spinner stop', hint: 'Walkable; ends a spin' },
  { id: 'thin', label: 'Thin floor', hint: 'Cracks at the first step, gives way at the second' },
  { id: 'cracked', label: 'Cracked floor', hint: 'Gives way at once, unless you cycle across' },
]
function ways<K extends 'push' | 'current' | 'spin'>(k: K, label: string, hint: string): { id: `${K}-${Dir}`; label: string; hint: string }[] {
  return (['up', 'down', 'left', 'right'] as Dir[]).map((d) => ({ id: `${k}-${d}` as const, label: `${label} ${{ up: '↑', down: '↓', left: '←', right: '→' }[d]}`, hint }))
}

export type LayerName = 'ground' | 'detail' | 'over'
export const LAYERS: LayerName[] = ['ground', 'detail', 'over']

/** Smart terrain: paints matching edges by itself. */
export interface Terrain {
  id: string
  name: string
  layer: LayerName
  /** Tile index per entry of BLOB_MASKS (see terrain.ts), 47 long, or 1 for a plain fill. */
  tiles: number[]
  /** Extra look-alike tiles sprinkled in when filling plain terrain. */
  variants?: number[]
}

/** A multi-tile object that is dropped on the map in one go. */
export interface Stamp {
  id: string
  name: string
  category: string
  w: number
  h: number
  /** w*h tile indices per layer; -1 leaves the map alone. */
  layers: Partial<Record<LayerName, number[]>>
  /** Where the door is, relative to the top-left, for buildings you can enter. */
  door?: [number, number]
  /** Interior template offered when the building is dropped. */
  interior?: string
}

export interface Tileset {
  id: string
  name: string
  /** Asset path of the tile sheet (16×16 tiles). */
  image: string
  columns: number
  count: number
  kinds: Record<number, TileKind>
  terrains: Terrain[]
  stamps: Stamp[]
  /** Tiles that move: what to show in turn, and for how long each. Frames may lie past `count`, where the editor doesn't list them. */
  moving?: Record<number, { frames: number[]; ms: number }>
}

/* ----------------------------------------------------------------- maps */

/** A cell holds 0 (empty) or `(tilesetSlot << 16) | (tileIndex + 1)`. */
export const cell = (slot: number, tile: number) => (slot << 16) | (tile + 1)
export const cellSlot = (v: number) => v >>> 16
export const cellTile = (v: number) => (v & 0xffff) - 1

export type ConditionKind = 'switch' | 'var' | 'item' | 'party' | 'badge' | 'badges' | 'tally' | 'painting' | 'species' | 'beaten' | 'money' | 'owned' | 'time' | 'result' | 'look' | 'facing' | 'team' | 'form' | 'coins' | 'knows' | 'first' | 'last' | 'type' | 'able' | 'hour' | 'friendship' | 'trained' | 'flair' | 'riding' | 'text' | 'x' | 'y' | 'size' | 'nature' | 'named' | 'ribbon' | 'talent'
export interface Condition {
  /**
   * 'switch' tests a story switch, 'var' a number, 'item' the bag, 'party' that you own a Pokémon,
   * 'tally' how often something happened (see TALLIES), 'painting' whether a winner of that contest was painted,
   * 'badge' one badge, 'badges', 'money' and 'owned' (kinds caught) an amount, 'species' who is in the party,
   * 'beaten' a trainer, 'time' the part of the day, 'result' how the last battle ended, 'look' the player's character,
   * 'facing' which way the player looks, 'team' how many Pokémon are in the party,
   * 'form' which of its other looks this place has, 'coins' an amount, 'knows' a move someone in the party has,
   * 'first' and 'last' who leads the party and who comes at the end, 'type' whether anyone in the party has it,
   * 'able' how many can still battle, 'hour' the hour of the day; and of the Pokémon in front: 'friendship' (0 to 255),
   * 'trained' its training so far (0 to 510) and 'flair' its polish for one kind of contest. 'riding' is on a bike.
   * 'text' a word matches `word`, 'x' and 'y' where the player stands; and of the Pokémon in front, or the one just chosen:
   * 'size' in millimetres, 'nature', 'named' whether it has a nickname, 'ribbon' one it has won, 'talent' all its natural gifts (0 to 186).
   */
  kind: ConditionKind
  /** What it tests: a switch, item, trainer… */
  id: string
  op?: '>=' | '<=' | '='
  value?: number | boolean
  /** Compared with this number of the story instead of `value`. */
  than?: string
  /** What a word has to be; capitals and punctuation don't matter. */
  word?: string
  /** These must be true as well. */
  and?: Condition[]
}

/** Checks that compare an amount. */
/** What is counted all through the game. */
export const TALLIES = [{ id: 'fame', name: 'Hall of Fame visits' }, { id: 'eggs', name: 'Eggs hatched' }, { id: 'links', name: 'Battles won against friends' }] as const
export type TallyKind = (typeof TALLIES)[number]['id']
export const AMOUNTS = ['var', 'tally', 'badges', 'owned', 'money', 'team', 'coins', 'able', 'hour', 'friendship', 'trained', 'flair', 'size', 'x', 'y', 'talent'] as const
export type Amount = (typeof AMOUNTS)[number]

interface ObjectBase {
  id: string
  name: string
  x: number
  y: number
  /** Only present in the world while this holds. */
  showIf?: Condition | null
}
/** Moves that do something outside battle. A tool item can stand in for each. */
export const FIELD_MOVES = [{ id: 'surf', name: 'Surf' }, { id: 'waterfall', name: 'Waterfall' }, { id: 'cut', name: 'Cut' }, { id: 'rocksmash', name: 'Rock Smash' }, { id: 'strength', name: 'Strength' },
  { id: 'fly', name: 'Fly' }, { id: 'flash', name: 'Flash' }, { id: 'dig', name: 'Dig' }, { id: 'teleport', name: 'Teleport' }, { id: 'sweetscent', name: 'Sweet Scent' }, { id: 'dive', name: 'Dive' }] as const
export type FieldMove = (typeof FIELD_MOVES)[number]['id']
export type Obstacle = 'cut' | 'rocksmash' | 'strength'

export interface CharacterObject extends ObjectBase {
  kind: 'character'
  sprite: string
  /** Looks different while something holds; the first that does wins. */
  looks?: { when: Condition; sprite: string }[]
  dir: Dir
  movement: 'still' | 'look' | 'wander'
  script: Block[]
  /** Makes them battle when they spot the player. */
  trainer?: { id: string; sight: number } | null
  /** Soft soil: berries can be planted and picked here. Holds this one, ripe, to begin with. */
  patch?: { item: string } | null
  /** In the way until this field move clears it; Strength pushes it instead, and with a script it can go down a hole, which runs it. */
  obstacle?: Obstacle | null
}
export interface DoorObject extends ObjectBase {
  kind: 'door'
  to: { map: string; x: number; y: number; dir: Dir } | null
  /** Walk onto it, or press towards it from this side (used for exit mats). */
  exit?: Dir | null
  /** Just a wall until an event changes its tile. */
  shut?: boolean
  /** Sets a number on the way through, so the place beyond can tell which door was used. */
  sets?: { id: string; value: number }
  /** To another spot on the same map: people and moved things stay where they are. */
  keep?: boolean
}
export interface SignObject extends ObjectBase {
  kind: 'sign'
  script: Block[]
}
export interface ItemObject extends ObjectBase {
  kind: 'item'
  item: string
  qty: number
  hidden?: boolean
  /** A switch that comes on once it's picked up. */
  sets?: string
}
export interface TriggerObject extends ObjectBase {
  kind: 'trigger'
  w: number
  h: number
  once: boolean
  /** 'arrive' runs on coming to the map, wherever the player stands; 'before' just before it's seen; 'push' once a boulder is on it. */
  when?: 'step' | 'arrive' | 'before' | 'push'
  script: Block[]
}
/** Arms on a post that turn when someone walks into them. */
export interface GateObject extends ObjectBase {
  kind: 'gate'
  /** How many tiles long each arm is: up, right, down, left. */
  arms: [number, number, number, number]
  /** Quarter turns clockwise at the start of each visit. */
  turn: 0 | 1 | 2 | 3
}
export type MapObject = CharacterObject | DoorObject | SignObject | ItemObject | TriggerObject | GateObject
/** Ground, detail and over tiles, then whether people can go there (as in a map's `solid`). */
export type Cells = [number, number, number, number]
export type ObjectKind = MapObject['kind']

export interface Encounter {
  species: string
  min: number
  max: number
  weight: number
}

/** 1 is an old rod, 3 the best. */
export type Rod = 1 | 2 | 3

export type Edge = 'north' | 'south' | 'west' | 'east'
export interface Connection {
  map: string
  /** Shift of the neighbour along the shared edge, in tiles. */
  offset: number
  /** A long side can lead to several maps. */
  also?: Connection[]
}
export type Join = { edge: Edge; map: string; offset: number }
/** Every map joined to this one, however many share a side. */
export const joins = (m: Pick<GameMap, 'connections'>): Join[] =>
  (Object.entries(m.connections) as [Edge, Connection][]).flatMap(([edge, c]) => (c ? [c, ...(c.also ?? [])].map(({ map, offset }) => ({ edge, map, offset })) : []))
export function joinUp(list: Join[]): GameMap['connections'] {
  const out: GameMap['connections'] = {}
  for (const { edge, map, offset } of list) { const c = out[edge]; if (c) (c.also ??= []).push({ map, offset }); else out[edge] = { map, offset } }
  return out
}

export const WEATHERS = [
  { id: 'rain', name: 'Rain' }, { id: 'storm', name: 'Thunderstorm' }, { id: 'snow', name: 'Snow' }, { id: 'sandstorm', name: 'Sandstorm' }, { id: 'fog', name: 'Fog' }, { id: 'sun', name: 'Harsh sun' },
  { id: 'shade', name: 'Cloudy' }, { id: 'ash', name: 'Falling ash' }, { id: 'petals', name: 'Petals' }, { id: 'bubbles', name: 'Underwater' },
] as const
export type Weather = (typeof WEATHERS)[number]['id']

export interface Below { map: string; at?: { x: number; y: number }; /** From these tiles it leads elsewhere. */ also?: { x: number; y: number; map: string; at?: { x: number; y: number } }[] }

/** Another look for a map: another map the same size to copy the ground of, or the tiles that differ (across, down, ground, detail, over, solid). */
export interface MapForm { id: string; name: string; map?: string; cells: [number, number, number, number, number, number][] }
/** A map in one of its other looks. */
export function reform(p: Project, m: GameMap, id: string | undefined): GameMap {
  const f = id ? m.forms?.find((x) => x.id === id) : undefined
  if (!f) return m
  const from = f.map ? p.maps[f.map] : undefined
  if (from && from.w === m.w && from.h === m.h) return { ...m, tilesets: from.tilesets, layers: from.layers, solid: from.solid, edges: from.edges, border: from.border }
  const { ground, detail, over } = m.layers, l = { ground: ground.slice(), detail: detail.slice(), over: over.slice() }, solid = m.solid.slice()
  for (const [x, y, g, d, o, s] of f.cells) { const i = y * m.w + x; if (x < 0 || y < 0 || x >= m.w || y >= m.h) continue; l.ground[i] = g; l.detail[i] = d; l.over[i] = o; solid[i] = s }
  return { ...m, layers: l, solid }
}
export interface GameMap {
  id: string
  name: string
  w: number
  h: number
  /** Tileset ids; cells refer to them by position. */
  tilesets: string[]
  layers: Record<LayerName, number[]>
  /**
   * Per-cell override: 0 = follow the tiles, 1 = solid, 2 = walkable,
   * 3 = a bridge walked over from left to right, 4 = one from top to bottom.
   * Others can pass underneath a bridge, on whatever the tiles are.
   */
  solid: number[]
  /** Sides nobody can cross, by cell: 1 = its right side, 2 = its bottom. */
  edges?: Record<number, number>
  /** Other ways this place can look, which events switch between. */
  forms?: MapForm[]
  /** What fills the view beyond the edge of the map. */
  border: number
  objects: MapObject[]
  connections: Partial<Record<Edge, Connection>>
  /** In tall grass and on cave floors. */
  encounters: { rate: number; list: Encounter[] }
  /** While surfing. */
  water?: { rate: number; list: Encounter[] }
  /** What each fishing rod can catch. */
  fishing?: (Encounter & { rod: Rod })[]
  music: string
  backdrop: 'field' | 'cave' | 'indoor'
  indoor: boolean
  weather?: Weather
  /** Picture behind battles here. */
  scene?: string
  /** Pitch black until lit with Flash. */
  dark?: boolean
  /** Where players flying here land; left out, outside a place that heals; null, nowhere. */
  landing?: { x: number; y: number } | null
  /** Where diving in deep water leads; the same spot there unless one is given. */
  dive?: Below
  /** This place is under water, and this is what's above. */
  surface?: Below
  /** Where you land when the floor gives way. */
  hole?: Below
  /** A number that goes up by one for every thin tile cracked here. */
  cracks?: string
  /** Replaces the wild Pokémon on land after dark. */
  night?: { rate: number; list: Encounter[] }
}

/* --------------------------------------------------------------- events */

export type Block =
  | { t: 'say'; text: string; name?: string }
  | { t: 'ask'; text: string; yes: Block[]; no: Block[] }
  | { t: 'if'; cond: Condition; then: Block[]; else: Block[] }
  | { t: 'switch'; id: string; on: boolean }
  /** 'random' picks from 0 up to one below the value. */
  /** `from` takes the amount from another number. */
  | { t: 'var'; id: string; op: 'set' | 'add' | 'random'; value: number; from?: string; /** Set to one of these amounts instead. */ of?: Amount }
  | { t: 'giveItem'; item: string; qty: number; /** One of these instead, by chance. */ any?: string[] }
  /** Makes the Pokémon in front like the player more, or less. */
  | { t: 'befriend'; amount: number }
  /** The player chooses a Pokémon; checks about the one in front mean this one until the event ends. */
  | { t: 'pick'; text: string; then: Block[]; else: Block[] }
  /** The player hands something over: something they like, anything else, or nothing after all. */
  | { t: 'offer'; text: string; likes: string[]; /** Only shown, not given away. */ keep?: boolean; then: Block[]; other: Block[]; else: Block[] }
  | { t: 'ribbon'; name: string }
  | { t: 'ride'; on: boolean }
  /** Goes in the Pokédex as seen. */
  | { t: 'seen'; species: string }
  /** A race against time: starts counting, or stops and writes down the seconds and how often a bike hit something. */
  | { t: 'clock'; go: boolean; id: string; bumps?: string }
  /** Draws a five-digit number and writes down how many of its last digits match one of the player's Pokémon. */
  | { t: 'lottery'; ticket: string; id: string }
  | { t: 'takeItem'; item: string; qty: number }
  | { t: 'money'; amount: number }
  | { t: 'givePokemon'; species: string; level: number; nickname?: string; item?: string; shiny?: boolean; /** Still in its egg. */ egg?: boolean }
  /** `canLose`: the story goes on after a defeat. */
  | { t: 'trainerBattle'; trainer: string; canLose?: boolean; /** Another opponent at the same time. */ second?: string; /** A trainer who fights at your side. */ partner?: string }
  | { t: 'wildBattle'; species: string; level: number; shiny?: boolean; canLose?: boolean; /** Another one alongside it. */ second?: string; /** The player only watches someone catch it. */ demo?: { name: string; species: string; level: number } }
  /** Lends special balls and swaps battles for bait and rocks until balls or steps run out; then does `then`. No balls ends a visit early. */
  | { t: 'safari'; balls: number; steps: number; then: Block[] }
  /** A Pokémon that wanders the map, keeping its wounds, until it's caught or beaten. */
  | { t: 'roam'; species: string; level: number; on: boolean }
  /** One battle after another with borrowed strength: the real party is untouched. Level 0 keeps everyone's own. */
  | { t: 'series'; battles: number; team: number; level: number; trainers: string[]; then: Block[]; else: Block[]; /** Everyone borrows Pokémon instead of bringing their own. */ borrow?: boolean; /** Judged after three turns, or fought by the Pokémon's own choices. */ rule?: 'judged' | 'instinct'; /** A number that keeps count of the battles won. */ wins?: string;
      /** A knockout tournament of 2 to 4 rounds, rooms with three doors each, or floors of a dark maze; left out, simply in a row. */ shape?: 'bracket' | 'doors' | 'maze'; /** In a tournament: how many to enter with, to pick `team` from before each battle. */ bring?: number;
      /** Maps of one size that floors are put together from. */ pieces?: string[]; /** Two at a time. */ double?: boolean; /** Opponents are listed from weakest to strongest, and get harder as wins add up. */ climb?: boolean; /** Someone who waits at this number of wins. */ bosses?: { trainer: string; at: number }[] }
  /** Honours the party, and remembers it. */
  | { t: 'fame' }
  | { t: 'heal'; /** Leaves where the player wakes up after losing as it was. */ stay?: boolean }
  /** Where the player wakes up after losing, and goes on after the end of the story. */
  | { t: 'rest'; map: string; x: number; y: number; dir: Dir }
  | { t: 'shop'; items: string[]; /** Paid for with points kept in a number, at these prices. */ points?: { id: string; cost: Record<string, number> } }
  | { t: 'storage' }
  | { t: 'call'; name: string; text: string }
  | { t: 'tv' }
  /** Looks after Pokémon, and hands over eggs. */
  | { t: 'nursery' }
  /** Does `then`, and not again in this place until the hours have passed. */
  | { t: 'every'; hours: number; /** Starting with ~, it's one clock for the whole game. */ key: string; then: Block[]; else: Block[] }
  | { t: 'warp'; map: string; x: number; y: number; dir: Dir }
  /** `meanwhile`: the next step doesn't wait. `through`: nothing gets in the way. */
  | { t: 'move'; who: string; steps: MoveStep[]; meanwhile?: boolean; through?: boolean }
  /** Waits for everyone who is still walking. */
  | { t: 'settle' }
  | { t: 'face'; who: string; dir: Dir | 'player' }
  | { t: 'wait'; ms: number }
  | { t: 'sound'; id: string }
  | { t: 'music'; id: string }
  | { t: 'choose'; text: string; options: { label: string; then: Block[] }[] }
  | { t: 'random'; percent: number; then: Block[]; else: Block[] }
  /** Runs one of the project's shared events. */
  | { t: 'shared'; id: string }
  /** `quiet`: nothing is said or shown. */
  | { t: 'badge'; id: string; on: boolean; quiet?: boolean }
  /** Counts a trainer as beaten, or as not. */
  | { t: 'beat'; trainer: string; on: boolean }
  /** Lets the player type a word; '' renames the player. */
  | { t: 'typeText'; id: string; text: string; suggest: string; /** Room for a sentence. */ long?: boolean }
  /** Fills in a word without asking. */
  | { t: 'word'; id: string; text: string }
  | { t: 'teach'; move: string; then?: Block[]; else?: Block[] }
  /** Picks a Pokémon, then: a move it could know by now, a move to forget, or a new name. */
  | { t: 'moves'; how: 'remember' | 'forget' | 'rename'; /** Costs one of these each time. */ cost?: string }
  | { t: 'coins'; amount: number }
  /** A game played for coins. Higher luck pays out more often. */
  | { t: 'arcade'; game: 'slots' | 'roulette'; luck: 1 | 2 | 3 }
  /** A show judged on looks and moves; '' lets the player choose which kind. */
  | { t: 'contest'; kind: ContestKind | ''; rank: 1 | 2 | 3 | 4; then: Block[]; else: Block[] }
  /** Mixes berries into a treat that makes a Pokémon do better in contests. */
  | { t: 'blend' }
  /** Turns berries into powder, counted in a number of the story. */
  | { t: 'crush'; id: string }
  /** Shows the painting of a contest winner: the last of one kind, or the latest (1), the one before it (2) and so on. */
  | { t: 'painting'; of: ContestKind | number }
  /** How far the player can see in a dark place, from 0 (nothing) to 100 (everything). */
  | { t: 'light'; percent: number; /** At once, instead of slowly. */ now?: boolean }
  /** Lets the player put things from the bag around this room, and pick them up again. */
  | { t: 'decorate' }
  | { t: 'takePokemon'; species: string }
  /** Trading and battling with someone on another computer. */
  | { t: 'friends' }
  | { t: 'trade'; want: string; species: string; nickname: string; then: Block[]; else: Block[] }
  | { t: 'emote'; who: string; emote: Emote }
  /** Goes away, or comes back, for the rest of the game; `brief` only until the player leaves. */
  | { t: 'vanish'; who: string; gone: boolean; brief?: boolean }
  /** Gives this place another of its looks, until something changes it again; '' is its usual one. */
  | { t: 'form'; id: string }
  /** Changes one tile: a cell for each layer, then the mark that says whether it's walkable. Lasts until the player leaves unless kept. */
  | { t: 'tile'; x: number; y: number; cells: [number, number, number, number]; keep?: boolean }
  /** Tiles with two looks change from one to the other, or all to one of them. */
  | { t: 'swap'; cells: { x: number; y: number; a: Cells; b: Cells }[]; to?: 'a' | 'b'; keep?: boolean }
  /** Moving floor: everyone but the player standing on one of these tiles slides a step its way. `turn` makes them turn with the arrows. */
  | { t: 'shift'; tiles: { x: number; y: number; dir: Dir }[]; turn?: boolean }
  | { t: 'cry'; species: string }
  | { t: 'place'; who: string; x: number; y: number; dir: Dir }
  | { t: 'fade'; to: 'clear' | 'black' | 'white'; ms: number }
  | { t: 'shake'; ms: number }
  | { t: 'flash' }
  /** Slides the view this many tiles away from the player. */
  | { t: 'camera'; dx: number; dy: number; ms: number }
  /** Shows a Pokémon, or puts the picture away when empty. */
  | { t: 'picture'; species: string }
  | { t: 'look'; sprite: string }
  /** Until the player leaves the map; '' is clear skies. */
  | { t: 'weather'; kind: Weather | '' }
  /** Rolls the credits, then returns to the title screen. */
  | { t: 'credits' }
  | { t: 'end' }
/** 'look' turns, 'wait' stays put for a moment, and 'hop' jumps on the spot. */
export type MoveStep = Dir | `${'fast' | 'slow' | 'look' | 'jump'} ${Dir}` | 'hop' | 'wait' | 'hide' | 'show'
/** Plays whatever the map itself does. */
export const MAP_MUSIC = '@map'
export type BlockType = Block['t']
export const EMOTES = ['!', '?', '…', '♥', '♪', 'Zz'] as const
export type Emote = (typeof EMOTES)[number]
/** A piece of story used from more than one place. */
export interface SharedEvent {
  id: string; name: string; script: Block[]
  /** Someone the player can call once this holds. Some also call the player now and then. */
  phone?: { about?: string; when: Condition | null; rings?: boolean; /** Not in the list: calls once, this many steps after it comes true. */ soon?: number }
  /** A television show, on whenever this holds. */
  tv?: { when: Condition | null }
}
export interface Badge { id: string; name: string; icon: string }

/* ------------------------------------------------------------- database */

export type StatId = 'hp' | 'atk' | 'def' | 'spa' | 'spd' | 'spe'
export const STATS: StatId[] = ['hp', 'atk', 'def', 'spa', 'spd', 'spe']
export type Stats = Record<StatId, number>

export type Growth = 'mediumFast' | 'mediumSlow' | 'fast' | 'slow' | 'erratic' | 'fluctuating'

/** Something that must also be true for an evolution to happen. */
export type EvolutionNeed =
  | { k: 'time'; is: 'morning' | 'day' | 'evening' | 'night'; not?: boolean }
  | { k: 'friendship' }
  /** Holding this; it is used up. */
  | { k: 'hold'; item: string }
  | { k: 'move'; move: string }
  | { k: 'moveType'; type: string }
  | { k: 'gender'; is: 'M' | 'F' }
  /** Which of Attack and Defence is higher. */
  | { k: 'stats'; is: 'attack' | 'equal' | 'defence' }
  | { k: 'member'; species: string }
  | { k: 'memberType'; type: string }
  /** `hint` says where it was in the source game, until the maker picks a map. */
  | { k: 'map'; map: string; hint?: string }
  | { k: 'nature'; is: 'lively' | 'calm' }
  /** Share of individuals, as a range out of 100. */
  | { k: 'chance'; from: number; to: number }
  /** In the bag; they are used up. */
  | { k: 'bag'; item: string; qty: number }
  /** Steps walked at the front of the party. */
  | { k: 'steps'; steps: number }

export interface Evolution {
  /** 'extra' joins the party when this Pokémon evolves; 'other' never happens by itself. */
  method: 'level' | 'item' | 'friendship' | 'extra' | 'other'
  needs?: EvolutionNeed[]
  /** 1 means any level-up. */
  level?: number
  item?: string
  /** For 'other': a note on what the source game required. */
  note?: string
  to: string
}

export interface Species {
  id: string
  name: string
  /** Tells apart Pokémon that share a name, e.g. "Mega X". */
  form?: string
  /** National-dex style number, only used for ordering and display. */
  num: number
  types: string[]
  stats: Stats
  /** Ability ids: first, second, hidden ('' when absent). */
  abilities: [string, string, string]
  catchRate: number
  expYield: number
  growth: Growth
  /** Chance of being female in percent, or null for genderless. */
  female: number | null
  height: number
  weight: number
  category: string
  dex: string
  /** Sound file; without one, a cry is made up from its name and size. */
  cry?: string
  learnset: { level: number; move: string }[]
  /** Moves items can teach it; left out, any. */
  teach?: string[]
  /** Stronger forms it can take on during a battle, by holding an item or knowing a move. */
  mega?: { to: string; item?: string; move?: string }[]
  /** Other forms it takes during a battle. */
  forms?: BattleForm[]
  evolutions: Evolution[]
  sprites: { front: string; back: string; shinyFront?: string; shinyBack?: string; icon?: string; overworld?: string }
  /** Who it can have eggs with; left out, as in the games it comes from. */
  eggGroups?: string[]
  /** Character shown when it walks around; left out, the one that came with it. */
  walk?: string
}

export type MoveCategory = 'Physical' | 'Special' | 'Status'
/** A creator-made move. Its effect is borrowed from a built-in one. */
export interface CustomMove {
  id: string
  name: string
  type: string
  category: MoveCategory
  power: number
  /** 0 = never misses. */
  accuracy: number
  pp: number
  desc: string
  basedOn: string
}

/**
 * Becoming another Pokémon entry for a while. `start`: on coming in; `move`: as it
 * uses that move; `after`: once it has; `attack`: as it uses any move that does
 * damage; `out`: after being called back; `win`: after knocking out a foe.
 */
export interface BattleForm {
  to: string
  when: 'start' | 'weather' | 'hpBelow' | 'hpAbove' | 'attack' | 'move' | 'after' | 'turn' | 'hit' | 'out' | 'win' | 'tera' | 'dynamax'
  percent?: number
  weather?: 'rain' | 'sun' | 'sand' | 'snow'
  move?: string
  /** For `tera`, only with this type. */
  type?: string
  /** For `hit`, only by this kind of move; `blocks`: the hit does nothing. */
  hit?: 'physical' | 'special'
  blocks?: boolean
  /** Only with this item held, this ability, or from this level. */
  item?: string
  ability?: string
  level?: number
  /** Lasts until the battle ends instead of until it's called back. */
  keep?: boolean
}
/** One thing an ability does. A `type` of '' means every type. */
export type AbilityPart =
  | { do: 'power'; type: string; times: number; when: 'always' | 'low' | 'full' | 'contact' }
  | { do: 'shield'; type: string; times: number }
  | { do: 'stat'; stat: BattleStat; times: number }
  | { do: 'enter'; who: 'self' | 'foes'; stat: BattleStat; by: number }
  | { do: 'weather'; kind: 'raindance' | 'sunnyday' | 'sandstorm' | 'hail' }
  | { do: 'touch'; status: 'par' | 'brn' | 'psn' | 'slp'; chance: number }
  | { do: 'safe'; status: 'all' | 'par' | 'brn' | 'psn' | 'slp' | 'frz' }
  | { do: 'turn'; percent: number }
  | { do: 'rise'; on: 'turn' | 'win'; stat: BattleStat; by: number }
export type BattleStat = 'atk' | 'def' | 'spa' | 'spd' | 'spe'
export interface CustomAbility {
  id: string
  name: string
  desc: string
  /** Also does what this built-in ability does; '' for nothing. */
  basedOn: string
  parts: AbilityPart[]
}

export type ItemEffect =
  | { kind: 'none' }
  | { kind: 'ball'; bonus: number }
  | { kind: 'heal'; hp: number; cure?: boolean }
  | { kind: 'cure'; status: 'all' | 'psn' | 'par' | 'slp' | 'brn' | 'frz' }
  | { kind: 'revive'; percent: number }
  /** `as`: also works like this built-in item when held. */
  | { kind: 'evolve'; as?: string }
  | { kind: 'teach'; move: string }
  | { kind: 'level' }
  /** Held, lets the right Pokémon Mega Evolve. */
  | { kind: 'mega' }
  /** Restores PP, to one move or all of them. */
  | { kind: 'pp'; amount: number; all: boolean }
  | { kind: 'ppUp'; times: number }
  | { kind: 'train'; stat: keyof Stats }
  /** Changes the type a Pokémon Terastallizes to. */
  | { kind: 'tera'; type: string }
  /** For the rest of the battle. */
  | { kind: 'boost'; stat: 'atk' | 'def' | 'spa' | 'spd' | 'spe' | 'accuracy' | 'crit'; stages: number }
  /** Always gets you out of a wild battle. */
  | { kind: 'flee' }
  | { kind: 'repel'; steps: number }
  | { kind: 'escape' }
  /** Points towards hidden items nearby. */
  | { kind: 'finder' }
  /** Gets around faster outdoors and in caves. */
  | { kind: 'bike' }
  | { kind: 'rod'; rod: Rod }
  /** Lets you use a field move without a Pokémon that knows it. */
  | { kind: 'tool'; move: FieldMove }
  /** Held in battle; behaves like this built-in item. */
  | { kind: 'held'; as: string }
  /** Furniture for rooms that can be decorated. */
  /** `on`: things stand on the floor unless they lie flat on it or hang on a wall. Bigger things take up more squares, counted from the one at the bottom in the middle. */
  | { kind: 'decor'; sprite: string; on?: 'flat' | 'wall'; wide?: number; deep?: number }

export interface Item {
  id: string
  name: string
  desc: string
  pocket: 'items' | 'balls' | 'key'
  price: number
  icon: string
  effect: ItemEffect
  /** Can be planted; ripe after this many hours. */
  grows?: { hours: number; crop: number; sprite?: string }
  /** What it does for each kind of contest when blended. */
  flavour?: Partial<Record<ContestKind, number>>
}
export type ContestKind = 'cool' | 'beauty' | 'cute' | 'smart' | 'tough'
export const CONTESTS: { id: ContestKind; name: string; color: string }[] = [{ id: 'cool', name: 'Cool', color: '#e06848' }, { id: 'beauty', name: 'Beauty', color: '#5888e8' }, { id: 'cute', name: 'Cute', color: '#e878b0' }, { id: 'smart', name: 'Smart', color: '#48a858' }, { id: 'tough', name: 'Tough', color: '#c89830' }]

export interface TrainerMon {
  species: string
  level: number
  moves: string[]
  item: string
  /** Left out, these are up to chance. */
  ability?: string
  nature?: string
  ivs?: Stats
  evs?: Stats
  shiny?: boolean
  /** The type it Terastallizes to; left out, it doesn't. */
  tera?: string
  /** Dynamaxes when it's sent out. */
  huge?: boolean
}
export interface Trainer {
  id: string
  name: string
  title: string
  sprite: string
  party: TrainerMon[]
  money: number
  before: string
  defeat: string
  after: string
  skill: 'easy' | 'normal' | 'smart'
  /** Sends out two at a time, if you can too. */
  double?: boolean
  /** The character they walk around as, in places that are made up as you go. */
  walk?: string
  /** Can be challenged again after losing. */
  rematch?: boolean
  /** Medicine they use when a Pokémon is in trouble, once each. */
  items?: string[]
  music: string
}

/* -------------------------------------------------------------- project */

/**
 * How frames are arranged in a character's picture:
 * - walk9: one row, Gen 3 order (down, up, left, then two steps of each; right is mirrored)
 * - pairs6: one row, two frames each of down, up, left (overworld Pokémon)
 * - grid4: four rows (down, left, right, up) of four frames, the common RPG Maker layout
 * - stand3: one row, standing only (down, up, left)
 * - still: one picture for every direction
 */
export type SheetLayout = 'walk9' | 'pairs6' | 'grid4' | 'stand3' | 'still'
export interface CharacterSprite {
  id: string
  name: string
  image: string
  frameW: number
  frameH: number
  layout: SheetLayout
  /** For things that stand still: which picture on the sheet to show. */
  still?: number
  /** Heading it is listed under. */
  group?: string
}

export interface Rules {
  /** Which generation's battle mechanics to use. */
  mechanics: 3 | 4 | 5 | 6 | 7 | 8 | 9
  /** Whole party earns EXP, as in later games. */
  sharedExp: boolean
  /** Once per battle a Pokémon can Terastallize or Dynamax. `item`: only while the player owns it. */
  tera?: { item?: string }
  dynamax?: { item?: string }
  shinyOdds: number
  running: boolean
  /** Chance in percent that two wild Pokémon appear at once. */
  doubleWild?: number
  /** The first Pokémon in the party walks behind the player. */
  follow?: boolean
  /** Lights the world by the time of day: the player's own clock, or a day of 24 minutes. */
  daylight?: 'real' | 'fast'
  /** Story switch that must be on first; left out, from the start. */
  dexAfter?: string
  runAfter?: string
  /** Leaves the Pokédex out altogether. */
  noDex?: boolean
  /** Leaves out trading and battling with other people from the menu. */
  noFriends?: boolean
  /** Badge needed before a move works outside battle. */
  fieldBadges?: Partial<Record<FieldMove, string>>
  /** Offers to name Pokémon you catch or are given; on unless turned off. */
  nicknames?: boolean
  /** Money lost on a blackout, percent. */
  blackoutLoss: number
}

/** Which outside assets a game uses, so they can be updated only when asked. */
export interface PackUse {
  name: string
  version: string
  hash: string
  /** Its maps come with the original story. */
  story?: boolean
  /** Short fingerprint of each entry as it was added, keyed `kind/id`, to tell apart the ones changed since. */
  added: Record<string, string>
}
export interface Credit {
  /** Asset pack this belongs to; kept while anything from the pack is in the game. */
  from?: string
  /** What it covers, e.g. "Pokémon sprites". */
  what: string
  who: string
}

/** Times the game picks music by itself. */
export const MOMENTS = { title: 'chip:town', wild: 'chip:battle', trainer: 'chip:trainer', caught: '', victory: 'chip:victory' } as const
export type Moment = keyof typeof MOMENTS
export const musicFor = (p: Project, m: Moment) => p.music?.[m] ?? MOMENTS[m]

export interface Project {
  format: number
  id: string
  title: string
  author: string
  view: keyof typeof VIEWS
  start: { map: string; x: number; y: number; dir: Dir; sprite: string; name: string; money: number
    /** Characters to choose from in a new game; fewer than two skips the question. */
    looks?: string[]
    /** Story switches that are on in a new game. */
    switches?: string[]
    /** Shared event that opens a new game, before the first map is seen. */
    intro?: string }
  startItems: { item: string; qty: number }[]
  rules: Rules
  maps: Record<string, GameMap>
  mapOrder: string[]
  tilesets: Record<string, Tileset>
  characters: Record<string, CharacterSprite>
  species: Record<string, Species>
  moves: Record<string, CustomMove>
  abilities?: Record<string, CustomAbility>
  items: Record<string, Item>
  trainers: Record<string, Trainer>
  /** Names for story switches and variables, keyed by id. */
  switches: Record<string, string>
  variables: Record<string, string>
  /** Words the player types in, by name. */
  texts?: Record<string, string>
  events?: Record<string, SharedEvent>
  /** In the order they are earned. */
  badges?: Badge[]
  /** Music and sound ids → asset path or `chip:` built-in. */
  audio: Record<string, { name: string; src: string; kind: 'music' | 'sound'; /** Recordings a `.song` plays, in its order. */ samples?: string[] }>
  /** What plays when nothing else is chosen; left out means the built-in tune, '' means none. */
  music?: Partial<Record<Moment, string>>
  /** Types this game adds. The id is what Pokémon and moves refer to. */
  types?: { id: string; name: string; color: string }[]
  /** Changed match-ups: attacking type, then defending type, to 0, 0.5, 1 or 2. */
  matchups?: Record<string, Record<string, number>>
  look?: Look
  art?: Record<string, Art>
  opening?: Opening
  /** Changed move animations, by move or by `Type/Category`. */
  anims?: Record<string, MoveAnim>
  /** Recorded animations, by the move they were made for. */
  clips?: Record<string, Clip>
  /** Moves nobody has changed use the studio's own animations, even where there's a recording. */
  plainAnims?: boolean
  credits: Credit[]
  packs?: Record<string, PackUse>
}

export type AnimShape = 'dot' | 'flame' | 'drop' | 'bolt' | 'leaf' | 'rock' | 'ice' | 'star' | 'bubble' | 'feather' | 'wisp' | 'heart' | 'note' | 'fist' | 'picture'
export interface AnimStep {
  do: 'lunge' | 'throw' | 'beam' | 'burst' | 'fall' | 'rise' | 'swirl' | 'slash' | 'rings' | 'glow' | 'shake' | 'flash' | 'wait' | 'move'
  on?: 'user' | 'target'
  shape?: AnimShape
  /** Artwork, for the shape `picture`. */
  image?: string
  color?: string
  light?: string
  count?: number
  size?: number
  frames?: number
  sound?: string
  /** From the target to the user. */
  back?: boolean
  /** The next one starts with this one, instead of after it. */
  together?: boolean
  /** For `move`: whose animation, which frames of it, and what's different about it. */
  move?: string
  from?: number
  to?: number
  /** New colours for single pictures in it, by name. */
  tones?: Record<string, string>
  hide?: string[]
  quiet?: boolean
  /** Leaves the Pokémon where they are. */
  still?: boolean
}
/** A move animation recorded from another game: what each picture does, frame by frame. */
export interface Clip {
  id: string
  name: string
  /** The recording itself, squeezed. */
  file: string
  frames: number
  /** Each a column of cells, one above the other. */
  pics: { file: string; name: string; w: number; h: number }[]
  backs: string[]
  sounds: string[]
}
export interface MoveAnim { steps: AnimStep[] }
/** Where a picture is: its middle in hundredths of the screen, then size and how solid it is, in percent. */
export interface OpeningPose { x: number; y: number; size: number; show: number }
export interface OpeningLayer {
  id: string
  /** Artwork, or a Pokémon. */
  image?: string
  species?: string
  back?: boolean
  from: OpeningPose
  to: OpeningPose
  /** Seconds before it starts moving, and how long that takes; without, until the shot ends. */
  wait?: number
  takes?: number
  smooth?: boolean
  flip?: boolean
  /** Side by side across the screen, for clouds or grass going by. */
  repeat?: boolean
  /** 100% covers the screen. */
  fill?: boolean
}
export interface OpeningShot {
  id: string
  seconds: number
  color: string
  layers: OpeningLayer[]
  text?: string
  textAt?: 'top' | 'middle' | 'bottom'
  big?: boolean
  start: 'cut' | 'black' | 'white'
  end: 'cut' | 'black' | 'white'
  sound?: string
}
export interface Opening {
  music: string
  /** Beats a minute, to line shots up with. */
  bpm?: number
  shots: OpeningShot[]
}
/** Artwork for the game's own screens. */
export interface Art {
  id: string
  name: string
  use: 'frame' | 'scene' | 'font' | 'picture'
  file: string
  group?: string
  /** Backgrounds: has places to stand drawn on it, where the GBA games put them. */
  pads?: boolean
  /** Letter sheets: size of one square, and where each letter is with its width. */
  cell?: [number, number]
  letters?: Record<string, [number, number]>
  /** Letter sheets: the colour of the writing itself. Others are shadow. */
  ink?: string
  /** Font files: how large to draw them. */
  size?: number
}
/** How the game's own screens look. */
export interface Look {
  /** Shapes and touches of a later time: Generation 4 or 5. Without one, Generation 3's. */
  style?: 'gen4' | 'gen5'
  /** Fills the title screen in place of the drawn one. */
  title?: string
  /** The title picture already has the name on it. */
  titleHasName?: boolean
  /** Text boxes and menus: inside, frame and writing. */
  paper?: string
  frame?: string
  ink?: string
  /** Artwork ids. */
  box?: string
  font?: string
  /** Pictures behind battles, by kind of place: artwork ids, or files. */
  scenes?: Partial<Record<SceneKind, string>>
}
export type SceneKind = 'field' | 'water' | 'cave' | 'indoor'

/** Binary files by project-relative path, e.g. `pokemon/leafling/front.png`. */
export type Assets = Map<string, Uint8Array>

export const VIEWS = { classic: { w: 240, h: 160 }, wide: { w: 320, h: 180 }, ds: { w: 256, h: 192 } } as const

export const TYPES = [
  'Normal', 'Fire', 'Water', 'Grass', 'Electric', 'Ice', 'Fighting', 'Poison', 'Ground',
  'Flying', 'Psychic', 'Bug', 'Rock', 'Ghost', 'Dragon', 'Dark', 'Steel', 'Fairy',
] as const
/** Every type in this game, its own ones last. */
export const typesOf = (p: Project): { id: string; name: string }[] => [...TYPES.map((t) => ({ id: t as string, name: t as string })), ...(p.types ?? [])]
/** An id the battle rules can work with: one capital, then small letters. */
export function typeId(p: Project, name: string): string {
  const s = slug(name).replace(/\d+/g, ''), root = s && s !== 'item' ? s : 'own', cap = (x: string) => x[0].toUpperCase() + x.slice(1)
  const taken = new Set([...typesOf(p).map((t) => t.id), 'Stellar'])
  for (let n = 0; ; n++) { const id = cap(root + 'x'.repeat(n)); if (!taken.has(id)) return id }
}

export function slug(name: string): string {
  return (
    name
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '') || 'item'
  )
}

/** First of `base`, `base2`, `base3`… that is not taken. */
export function freshId(taken: Record<string, unknown> | Set<string>, base: string): string {
  const has = (k: string) => (taken instanceof Set ? taken.has(k) : Object.prototype.hasOwnProperty.call(taken, k))
  const root = slug(base)
  if (!has(root)) return root
  let n = 2
  while (has(root + n)) n++
  return root + n
}

export function emptyMap(id: string, name: string, w: number, h: number, tileset: string, fill = 0): GameMap {
  const n = w * h
  return {
    id, name, w, h,
    tilesets: [tileset],
    layers: { ground: Array(n).fill(fill), detail: Array(n).fill(0), over: Array(n).fill(0) },
    solid: Array(n).fill(0),
    border: fill,
    objects: [],
    connections: {},
    encounters: { rate: 10, list: [] },
    music: '',
    backdrop: 'field',
    indoor: false,
  }
}

export const isWater = (k: TileKind) => k === 'water' || k === 'waterfall' || k === 'deep' || k.startsWith('current-')

/** Every list of wild Pokémon a map has. */
export const wildLists = (m: GameMap): Encounter[][] => [m.encounters.list, m.night?.list ?? [], m.water?.list ?? [], m.fishing ?? []]

/** Where the side of a cell is kept: the cell and the bit. */
export const sideOf = (m: GameMap, x: number, y: number, d: Dir): [number, number] => [(d === 'up' ? y - 1 : y) * m.w + (d === 'left' ? x - 1 : x), d === 'left' || d === 'right' ? 1 : 2]
/** Is there something between this cell and the next one that way? */
export function walled(m: GameMap, x: number, y: number, d: Dir): boolean {
  if (!m.edges || x + DELTA[d][0] < 0 || y + DELTA[d][1] < 0) return false
  const [i, bit] = sideOf(m, x, y, d)
  return !!((m.edges[i] ?? 0) & bit)
}
/** Which way a bridge on this cell is walked, if there is one. */
export const bridgeAt = (m: GameMap, x: number, y: number): 'across' | 'along' | null => {
  const v = x < 0 || y < 0 || x >= m.w || y >= m.h ? 0 : m.solid[y * m.w + x]
  return v === 3 ? 'across' : v === 4 ? 'along' : null
}
/** Do you get onto a bridge like this going this way, rather than under it? */
export const onto = (b: 'across' | 'along', d: Dir) => (b === 'across') === (d === 'left' || d === 'right')

/** Behaviour of a cell: the topmost tile with an opinion wins; `solid` overrides. `high` is up on a bridge. */
export function kindAt(p: Project, m: GameMap, x: number, y: number, high = false): TileKind {
  if (x < 0 || y < 0 || x >= m.w || y >= m.h) return 'wall'
  const i = y * m.w + x
  if (high && m.solid[i] >= 3) return 'floor'
  if (m.solid[i] === 1) return 'wall'
  let kind: TileKind = 'floor'
  for (const layer of ['ground', 'detail'] as const) {
    const v = m.layers[layer][i]
    if (!v) continue
    const k = p.tilesets[m.tilesets[cellSlot(v)]]?.kinds[cellTile(v)]
    // Detail tiles only speak up when they do something, so a flower on
    // water leaves it water - but a bridge must be marked walkable.
    if (k) kind = k
    else if (layer === 'ground') kind = 'floor'
  }
  if (m.solid[i] === 2 && (kind === 'wall' || isWater(kind) || kind === 'counter')) return 'floor'
  return kind
}

/** The step lists inside a step. */
export function nested(b: Block): Block[][] {
  switch (b.t) {
    case 'ask': return [b.yes, b.no]
    case 'if': case 'random': case 'trade': case 'every': case 'series': return [b.then, b.else]
    case 'contest': case 'pick': return [b.then, b.else]
    case 'offer': return [b.then, b.other, b.else]
    case 'teach': return [...(b.then ? [b.then] : []), ...(b.else ? [b.else] : [])]
    case 'safari': return [b.then]
    case 'choose': return b.options.map((o) => o.then)
    default: return []
  }
}
/** The same step with its inner lists changed. */
export function mapNested(b: Block, f: (l: Block[]) => Block[]): Block {
  switch (b.t) {
    case 'ask': return { ...b, yes: f(b.yes), no: f(b.no) }
    case 'if': case 'random': case 'trade': case 'every': case 'series': return { ...b, then: f(b.then), else: f(b.else) }
    case 'contest': case 'pick': return { ...b, then: f(b.then), else: f(b.else) }
    case 'offer': return { ...b, then: f(b.then), other: f(b.other), else: f(b.else) }
    case 'teach': return { ...b, ...(b.then ? { then: f(b.then) } : {}), ...(b.else ? { else: f(b.else) } : {}) }
    case 'safari': return { ...b, then: f(b.then) }
    case 'choose': return { ...b, options: b.options.map((o) => ({ ...o, then: f(o.then) })) }
    default: return b
  }
}
/** Every step of a script, including those inside others. */
export function* walkBlocks(list: Block[]): Generator<Block> {
  for (const b of list) { yield b; for (const l of nested(b)) yield* walkBlocks(l) }
}
export interface ScriptPlace { name: string; script: Block[]; map?: string; object?: string }
/** Every script in the game and where it lives. */
export function* allScripts(p: Project): Generator<ScriptPlace> {
  for (const m of Object.values(p.maps)) for (const o of m.objects) if ('script' in o) yield { name: `${o.name} in ${m.name}`, script: o.script, map: m.id, object: o.id }
  for (const e of Object.values(p.events ?? {})) yield { name: `the shared event ${e.name}`, script: e.script }
}
/** A condition and everything it asks for as well. */
export const conditions = (c: Condition | null | undefined): Condition[] => (c ? [c, ...(c.and ?? []).flatMap(conditions)] : [])

export interface Problem {
  severity: 'error' | 'warning'
  text: string
  map?: string
  object?: string
}

/**
 * Things that would break or confuse a player. Shown in the editor before
 * playing or exporting, each linking to where it can be fixed.
 */
export function checkProject(p: Project, assets?: Assets): Problem[] {
  const out: Problem[] = []
  const start = p.maps[p.start.map]
  if (!start) out.push({ severity: 'error', text: 'The game has no starting place. Choose one in Settings.' })
  else if (kindAt(p, start, p.start.x, p.start.y) === 'wall')
    out.push({ severity: 'error', text: `The player starts inside something solid in ${start.name}.`, map: start.id })
  for (const m of Object.values(p.maps)) {
    const at = (o: MapObject) => ({ map: m.id, object: o.id })
    for (const { edge, map } of joins(m))
      if (!p.maps[map]) out.push({ severity: 'error', text: `${m.name} joins a map to the ${edge} that no longer exists.`, map: m.id })
    for (const e of m.encounters.list)
      if (!p.species[e.species]) out.push({ severity: 'error', text: `${m.name} has a wild Pokémon that no longer exists.`, map: m.id })
    for (const o of m.objects) {
      if (o.x < 0 || o.y < 0 || o.x >= m.w || o.y >= m.h)
        out.push({ severity: 'warning', text: `${o.name} is outside ${m.name}.`, ...at(o) })
      if (o.kind === 'door') {
        const dest = o.to && p.maps[o.to.map]
        if (!o.to) out.push({ severity: 'warning', text: `${o.name} in ${m.name} doesn't lead anywhere yet.`, ...at(o) })
        else if (!dest) out.push({ severity: 'error', text: `${o.name} in ${m.name} leads to a map that no longer exists.`, ...at(o) })
        else if (o.to.x < 0 || o.to.y < 0 || o.to.x >= dest.w || o.to.y >= dest.h)
          out.push({ severity: 'error', text: `${o.name} in ${m.name} leads outside ${dest.name}.`, ...at(o) })
        // Arriving in a doorway is fine: you step out of it.
        else if (kindAt(p, dest, o.to.x, o.to.y) === 'wall' && !dest.objects.some((d) => (d.kind === 'door' || d.kind === 'sign') && d.x === o.to!.x && d.y === o.to!.y && kindAt(p, dest, d.x + DELTA[o.to!.dir][0], d.y + DELTA[o.to!.dir][1]) !== 'wall'))
          out.push({ severity: 'warning', text: `${o.name} in ${m.name} leads into something solid.`, ...at(o) })
      }
      if (o.kind === 'character') {
        if (!p.characters[o.sprite]) out.push({ severity: 'warning', text: `${o.name} in ${m.name} has no sprite.`, ...at(o) })
        if (o.trainer) {
          const t = p.trainers[o.trainer.id]
          if (!t) out.push({ severity: 'error', text: `${o.name} in ${m.name} uses a trainer that no longer exists.`, ...at(o) })
          else if (!t.party.length) out.push({ severity: 'error', text: `Trainer ${t.name} has no Pokémon.`, ...at(o) })
        }
      }
      if (o.kind === 'item' && !p.items[o.item])
        out.push({ severity: 'error', text: `${o.name} in ${m.name} holds an item that no longer exists.`, ...at(o) })
      if (o.kind === 'character' && o.patch?.item && !p.items[o.patch.item]?.grows) out.push({ severity: 'warning', text: `${o.name} in ${m.name} starts with something that can't be planted.`, ...at(o) })
    }
  }
  const lacks = (b: Block): string | false => {
    switch (b.t) {
      case 'giveItem': return (b.any?.length ? b.any.some((x) => !p.items[x]) : !p.items[b.item]) && 'an item'
      case 'takeItem': return !p.items[b.item] && 'an item'
      case 'wildBattle': return (!p.species[b.species] || (!!b.second && !p.species[b.second]) || (!!b.demo && !p.species[b.demo.species])) && 'a Pokémon'
      case 'givePokemon': case 'takePokemon': return !p.species[b.species] && 'a Pokémon'
      case 'offer': return b.likes.some((x) => !p.items[x]) && 'an item'
      case 'cry': case 'seen': return !p.species[b.species] && 'a Pokémon'
      case 'beat': return !p.trainers[b.trainer] && 'a trainer'
      case 'picture': return !!b.species && !p.species[b.species] && 'a Pokémon'
      case 'trade': return !(p.species[b.species] && p.species[b.want]) && 'a Pokémon'
      case 'roam': return !p.species[b.species] && 'a Pokémon'
      case 'series': return (!b.trainers.length || b.trainers.some((x) => !p.trainers[x]?.party.length) || !!b.bosses?.some((x) => !p.trainers[x.trainer]?.party.length)) ? 'a trainer' : b.shape === 'maze' && !b.pieces?.some((x) => p.maps[x]) && 'a map to build floors from'
      case 'trainerBattle': return [b.trainer, b.second, b.partner].some((x, i) => (x || !i) && !p.trainers[x!]?.party.length) && 'a trainer'
      case 'shared': return !p.events?.[b.id] && 'a shared event'
      case 'moves': return !!b.cost && !p.items[b.cost] && 'an item'
      case 'form': return !!b.id && !Object.values(p.maps).some((m) => m.forms?.some((f) => f.id === b.id)) && 'a look for a place'
      case 'badge': return !p.badges?.some((x) => x.id === b.id) && 'a badge'
      case 'look': return !p.characters[b.sprite] && 'a character'
      default: return false
    }
  }
  for (const at of allScripts(p))
    for (const b of walkBlocks(at.script)) {
      const bad = lacks(b)
      if (bad) out.push({ severity: 'error', text: `The event on ${at.name} uses ${bad} that isn't in the game.`.replace('on the shared', 'in the shared'), map: at.map, object: at.object })
    }
  for (const s of Object.values(p.species)) if (s.abilities.some((a) => a.startsWith('custom') && !p.abilities?.[a])) out.push({ severity: 'warning', text: `${s.name} has an ability that no longer exists.` })
  for (const [what, id] of [['frame', p.look?.box], ['font', p.look?.font]]) if (id && !p.art?.[id]) out.push({ severity: 'warning', text: `The ${what} for text boxes no longer exists. Choose another in Settings.` })
  for (const [i, s] of (p.opening?.shots ?? []).entries()) if (s.layers.some((l) => (l.species ? !p.species[l.species] : !l.image || (!p.art?.[l.image] && !l.image.includes('/'))))) out.push({ severity: 'warning', text: `Shot ${i + 1} of the opening is missing a picture.` })
  if (p.start.intro && !p.events?.[p.start.intro]) out.push({ severity: 'warning', text: 'The opening event no longer exists. Choose another in Settings.' })
  for (const t of Object.values(p.trainers))
    for (const mon of t.party)
      if (!p.species[mon.species]) out.push({ severity: 'error', text: `Trainer ${t.name} uses a Pokémon that no longer exists.` })
  for (const s of Object.values(p.species)) {
    if (!s.learnset.length) out.push({ severity: 'warning', text: `${s.name} doesn't know any moves.` })
    if (assets && !assets.has(s.sprites.front)) out.push({ severity: 'warning', text: `${s.name} has no front sprite.` })
    for (const f of s.forms ?? [])
      if (!p.species[f.to] || (f.item !== undefined && !p.items[f.item]) || ((f.when === 'move' || f.when === 'after') && !f.move)) out.push({ severity: 'warning', text: `A battle form of ${s.name} is missing something it needs.` })
    for (const m of s.mega ?? [])
      if (!p.species[m.to] || (m.move === undefined && p.items[m.item ?? '']?.effect.kind !== 'mega')) out.push({ severity: 'warning', text: `A Mega Evolution of ${s.name} is missing its form or its item.` })
    for (const e of s.evolutions)
      if (!p.species[e.to]) out.push({ severity: 'warning', text: `${s.name} evolves into a Pokémon that isn't in the game.` })
      else for (const n of e.needs ?? [])
        if (((n.k === 'hold' || n.k === 'bag') && !p.items[n.item]) || (n.k === 'member' && !p.species[n.species]) || (n.k === 'map' && n.map && !p.maps[n.map]))
          out.push({ severity: 'warning', text: `How ${s.name} evolves uses something that isn't in the game.` })
  }
  return out
}

/** What a Pokémon looks like out in the world, if there is a picture. */
export const walkerOf = (p: Project, species: string): CharacterSprite | undefined => p.characters[p.species[species]?.walk ?? ''] ?? p.characters[`mon-${species}`]
