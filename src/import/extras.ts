/** The original's small side scenes, which its own code runs: reporters, the fan club, size records, phrases and the like. */
import type { Block, Condition } from '../engine/project'
import type { StoryPlace, Val } from './story'

export interface Scene {
  t: StoryPlace
  raw(v: string): string
  num(v: string): number | null
  get(v: string): Val | undefined
  set(v: string, val: Val): void
  push(...b: Block[]): void
  flag(f: string): string
  number(v: string): string
  setFlag(f: string, on: boolean): Block[]
}
const POINTS = 'ex-battle-points'
const say = (text: string): Block[] => (text ? [{ t: 'say', text }] : [])
const vars = (id: string, op: 'set' | 'add' | 'random', value: number): Block => ({ t: 'var', id, op, value })
const when = (cond: Condition, then: Block[], other: Block[] = []): Block => ({ t: 'if', cond, then, else: other })
const count = (id: string, op: '=' | '<=' | '>=', value: number): Condition => ({ kind: 'var', id, op, value })
/** One of several ways, by a number that counts from 0. */
const byNumber = (id: string, ways: Block[][]): Block[] => ways.reduceRight<Block[]>((rest, w, k) => (w.length || rest.length ? [when(count(id, '=', k), w, rest)] : []), [])
const said = (n: number | string) => `ex-said-${n}`

/** Shows people can be seen in, told in our own words. */
const SHOWS: Record<string, [name: string, lines: string[]]> = {
  TVSHOW_FAN_CLUB_LETTER: ['TV: Letters to the Fan Club', ['“Letters to the Fan Club!” This week we asked {player} about a certain Pokémon.', 'Their answer was: “{text:ex-said-interview}” Thank you for writing in!']],
  TVSHOW_RECENT_HAPPENINGS: ['TV: What have you been up to?', ['“What Have You Been Up To?” Our reporter met {player} at the museum.', '“{text:ex-said-interview}”, they told us. Every Trainer has a story!']],
  TVSHOW_PKMN_FAN_CLUB_OPINIONS: ['TV: My Pokémon and me', ['“My Pokémon and Me!” Today, {player} talks about {text:ex-seen-with}.', 'In their words: “{text:ex-said-club}”', 'And what do Pokémon mean to them? “{text:ex-said-club-2}” How lovely!']],
  TVSHOW_BRAVO_TRAINER_POKEMON_PROFILE: ['TV: Bravo, contest Trainer!', ['“Bravo, Trainer!” {player} and {text:ex-seen-with} have just been on the contest stage.', '“{text:ex-said-contest}”, they said about it. And of contests: “{text:ex-said-contest-2}”']],
  TVSHOW_BRAVO_TRAINER_BATTLE_TOWER_PROFILE: ['TV: Bravo, Battle Tower Trainer!', ['“Bravo, Trainer!” {player} took on the Battle Tower with {text:ex-seen-with}.', 'How was it? “{text:ex-said-tower}” Bravo!']],
  TVSHOW_FAN_CLUB_SPECIAL: ['TV: Trainer Fan Club special', ['“Trainer Fan Club Special!” We asked {player} what they think of a famous Trainer.', '“{text:ex-said-fan}” Strong words!']],
  GABBY: ['TV: In Search of Trainers', ['“In Search of Trainers!” Gabby and Ty found {player} and battled them on the road.', 'Asked how the battle felt, {player} said: “{text:ex-said-gabby}” What a Trainer!']],
  LADY: ['TV: The contest lady', ['“Contest Hopefuls!” A lady in Lilycove City says her Pokémon is ready for the stage.', 'She thanks {player} for a very special Pokéblock.']],
}
const PHRASES: [type: string, id: string, ask: string][] = [
  ['EASY_CHAT_TYPE_PROFILE', 'profile', 'Your profile'], ['EASY_CHAT_TYPE_INTERVIEW', 'interview', 'What will you say?'], ['EASY_CHAT_TYPE_BARD_SONG', 'song', 'The words of the song'], ['EASY_CHAT_TYPE_FAN_CLUB', 'club', 'What will you say?'],
  ['EASY_CHAT_TYPE_TRENDY_PHRASE', 'new-phrase', 'What is new?'], ['EASY_CHAT_TYPE_GABBY_AND_TY', 'gabby', 'How do you feel?'], ['EASY_CHAT_TYPE_CONTEST_INTERVIEW', 'contest', 'What will you say?'], ['EASY_CHAT_TYPE_BATTLE_TOWER_INTERVIEW', 'tower', 'What will you say?'],
  ['EASY_CHAT_TYPE_GOOD_SAYING', 'saying', 'A good saying'], ['EASY_CHAT_TYPE_FAN_QUESTION', 'fan', 'What do you think?'], ['EASY_CHAT_TYPE_QUESTIONNAIRE', 'questionnaire', 'Your answer'], ['EASY_CHAT_TYPE_BATTLE_START', 'battle-start', 'Before a battle'],
  ['EASY_CHAT_TYPE_BATTLE_WON', 'battle-won', 'After winning'], ['EASY_CHAT_TYPE_BATTLE_LOST', 'battle-lost', 'After losing'],
]
/** What people have said before they have said anything. */
export const FIRST_WORDS: Record<string, string> = {
  'ex-trendy-phrase': 'cool Pokémon', 'ex-said-song': 'Shake it, do the diet dance', 'ex-seen-with': 'a Pokémon', 'ex-wish': 'Pidgey', 'ex-wished': 'Pidgey', 'ex-taste': 'Pokéblocks', 'ex-old-song': 'Shake it, do the diet dance',
  ...Object.fromEntries(PHRASES.filter(([, id]) => id !== 'song').flatMap(([, id]) => [[said(id), 'No comment'], [`${said(id)}-2`, 'No comment']])), ...Object.fromEntries(['seedot', 'lotad', 'heracross', 'magikarp'].map((x) => [`ex-big-${x}`, x === 'magikarp' ? 'nobody' : 'a passing hiker'])),
}
const GOOD: [string, string][] = [['PHRASE_GREAT_BATTLE', 'great battle'], ['PHRASE_CHALLENGE_CONTEST', 'challenge contest'], ['PHRASE_OVERWHELMING_LATIAS', 'overwhelming Latias'], ['PHRASE_COOL_LATIOS', 'cool Latios'], ['PHRASE_SUPER_HUSTLE', 'super hustle']]
/** Which way each nature leans: what they like to eat, by the stat it raises. */
const TASTES: [string, string[]][] = [
  ['Red Pokéblock', ['lonely', 'adamant', 'naughty', 'brave']], ['Yellow Pokéblock', ['bold', 'impish', 'lax', 'relaxed']], ['Blue Pokéblock', ['modest', 'mild', 'rash', 'quiet']], ['Green Pokéblock', ['calm', 'gentle', 'careful', 'sassy']], ['Pink Pokéblock', ['timid', 'hasty', 'jolly', 'naive']],
]
/** Everything the fan club does. */
function club(s: Scene) {
  const many = s.number('VAR_FANS'), member = (n: number) => s.flag(`FLAG_FAN_CLUB_MEMBER_${n}`), is = (n: number, value = true): Condition => ({ kind: 'switch', id: member(n), value })
  const join = (n: number, on: boolean): Block[] => [{ t: 'switch', id: member(n), on }, vars(many, 'add', on ? 1 : -1)]
  /** Goes down the list, tossing a coin for each; the last one possible is sure. */
  const someone = (on: boolean): Block[] => {
    const go = (l: number[]): Block[] => (l.length ? [when(is(l[0], !on), [{ t: 'random', percent: 50, then: join(l[0], on), else: go(l.slice(1)) }], go(l.slice(1)))] : [])
    const sure = (l: number[]): Block[] => (l.length ? [when(is(l[0], !on), join(l[0], on), sure(l.slice(1)))] : []), before = s.number('VAR_FANS_BEFORE')
    const id = on ? 'ex-new-fan' : 'ex-lost-fan'
    s.t.events[id] ??= { id, name: on ? 'Win a new fan' : 'Lose a fan', script: [{ t: 'var', id: before, op: 'set', value: 0, from: many }, ...go([1, 3, 5, 7, 2, 4, 6, 8]), when({ kind: 'var', id: many, op: '=', than: before }, sure([8, 6, 4, 2, 7, 5, 3, 1]))] }
    return [{ t: 'shared', id }]
  }
  return { many, is, join, someone }
}
/** The first three people who cheer for the player, once they're champion. */
export function firstFans(s: Scene, kanto = false): Block[] {
  const c = club(s), state = s.number(kanto ? 'VAR_MAP_SCENE_SAFFRON_CITY_POKEMON_TRAINER_FAN_CLUB' : 'VAR_LILYCOVE_FAN_CLUB_STATE')
  s.t.events['ex-tv-fans'] ??= { id: 'ex-tv-fans', name: 'TV: The Trainer Fan Club', tv: { when: count(c.many, '>=', 5) }, script: [{ t: 'say', text: 'The Trainer Fan Club is talking about just one name today: {player}! {var:ex-fans} of its members cheer for them.' }] }
  return [when(count(state, '=', 0), [...[6, 1, 3].flatMap((n) => c.join(n, true)), ...(kanto ? [] : ['FLAG_HIDE_FANCLUB_OLD_LADY', 'FLAG_HIDE_FANCLUB_BOY', 'FLAG_HIDE_FANCLUB_LITTLE_BOY', 'FLAG_HIDE_FANCLUB_LADY'].flatMap((f) => s.setFlag(f, false))), vars(state, 'set', 1)])]
}
/** On television from now on, until someone has seen it. */
function air(s: Scene, show: string): Block[] {
  const [name, lines] = SHOWS[show] ?? ['TV: An interview', ['Our reporter met a Trainer named {player} today. “{text:ex-said-interview}”, they said.']], f = s.flag(`FLAG_ON_AIR_${show.replace(/^TVSHOW_/, '')}`), id = `ex-tv-${f.replace('ex-on-air-', '')}`
  s.t.events[id] ??= { id, name, tv: { when: { kind: 'switch', id: f, value: true } }, script: [...lines.flatMap(say), { t: 'switch', id: f, on: false }] }
  return [{ t: 'word', id: 'ex-seen-with', text: '{lead}' }, { t: 'switch', id: f, on: true }]
}
const LADY_PRIZES = 8
/** Shows by the number the games give them. */
const AIR: Record<number, string> = { 1: 'TVSHOW_FAN_CLUB_LETTER', 2: 'TVSHOW_RECENT_HAPPENINGS', 3: 'TVSHOW_PKMN_FAN_CLUB_OPINIONS', 6: 'TVSHOW_BRAVO_TRAINER_POKEMON_PROFILE', 7: 'TVSHOW_BRAVO_TRAINER_BATTLE_TOWER_PROFILE', 11: 'TVSHOW_FAN_CLUB_SPECIAL' }
/** What a ROM's scripts give as numbers. */
export const NUMBERS: [string, number][] = [...['PROFILE', 'BATTLE_START', 'BATTLE_WON', 'BATTLE_LOST', 'MAIL', 'INTERVIEW', 'BARD_SONG', 'FAN_CLUB', 'DUMMY_SHOW', 'TRENDY_PHRASE', 'GABBY_AND_TY', 'CONTEST_INTERVIEW', 'BATTLE_TOWER_INTERVIEW', 'GOOD_SAYING', 'FAN_QUESTION'].map((k, i): [string, number] => [`EASY_CHAT_TYPE_${k}`, i]), ['EASY_CHAT_TYPE_QUESTIONNAIRE', 20]]

/** What one of these routines does, or false when it isn't one of them. */
export function extras(name: string, into: string, s: Scene): boolean {
  const { t, push, set, get } = s, yes = (cond: Condition | null) => { set(into, cond ? { yes: 1, no: 0, when: cond } : { c: '0' }); return true }, amount = (id: string) => { set(into, { amount: { kind: 'var', id } }); return true }
  const frlg = /^Script_/.test(name) || /Frlg$/.test(name), n4 = s.num('VAR_0x8004'), show = () => { const v = s.raw('VAR_0x8005'); return AIR[Number(v)] ?? v }
  const fan = () => { const n = n4 ?? Number(/MEMBER(\d)/.exec(s.raw('VAR_0x8004'))?.[1] ?? 1); return /MEMBER/.test(s.raw('VAR_0x8004')) ? Number(/MEMBER(\d)/.exec(s.raw('VAR_0x8004'))![1]) : n >= 8 ? n - 7 : n + 1 }
  switch (name.replace(/^Script_/, '')) {
    /* Phrases */
    case 'ShowEasyChatScreen': {
      const kind = s.raw('VAR_0x8004'), [, id, ask] = PHRASES.find(([k]) => k === kind || (n4 !== null && t.number(k) === n4)) ?? ['', 'interview', 'What will you say?'], key = said(id) + (s.num('VAR_0x8006') === 1 && (id === 'club' || id === 'contest') ? '-2' : '')
      push({ t: 'word', id: key, text: '' }, { t: 'typeText', id: key, text: ask, suggest: '', long: true })
      const none: Condition = { kind: 'text', id: key, word: '', value: true }
      if (id === 'new-phrase') {
        // Half of all new ideas catch on.
        const took = s.number('VAR_NEW_TREND')
        push(vars(took, 'set', 0), when(none, [], [{ t: 'random', percent: 50, then: [vars(took, 'set', 1), { t: 'word', id: 'ex-trendy-phrase', text: `{text:${key}}` }], else: [] }]))
        set('VAR_0x8004', { yes: 1, no: 0, when: count(took, '=', 1) }); set('STR_VAR_1', { c: `{text:${key}}` }); set('STR_VAR_2', { c: '{text:ex-trendy-phrase}' })
      }
      if (id === 'saying') {
        const v = s.number('VAR_SAYING')
        push(vars(v, 'set', 0), ...GOOD.map(([c, word], k) => when({ kind: 'text', id: key, word, value: true }, [vars(v, 'set', t.number(c) ?? k + 1)])))
        set('VAR_0x8004', { amount: count(v, '=', 0) })
      }
      set(into, { yes: 0, no: 1, when: none }); return true
    }
    case 'BufferTrendyPhraseString': set('STR_VAR_1', { c: '{text:ex-trendy-phrase}' }); return true
    case 'BufferDeepLinkPhrase': set('STR_VAR_2', { c: '{text:ex-said-profile}' }); return true
    case 'IsTrendyPhraseBoring': { const v = s.number('VAR_TREND_AGE'); push({ t: 'every', hours: 72, key: '~trend', then: [vars(v, 'random', 2)], else: [] }); return yes(count(v, '=', 1)) }
    case 'GetDewfordHallPaintingNameIndex': { const v = s.number('VAR_PAINTING'); push(vars(v, 'random', 8)); return amount(v) }
    case 'ShowEasyChatProfile': case 'ShowEasyChatMessage': push({ t: 'say', text: '“{text:ex-said-profile}”' }); return true
    /* Reporters */
    case 'InterviewBefore': set('STR_VAR_1', { c: '{lead}' }); set('STR_VAR_2', { c: '{lead}' }); return yes({ kind: 'switch', id: s.flag(`FLAG_ON_AIR_${show().replace(/^TVSHOW_/, '')}`), value: true })
    case 'InterviewAfter': push(...air(s, show())); return true
    case 'PutFanClubSpecialOnTheAir': push(...air(s, 'TVSHOW_FAN_CLUB_SPECIAL')); return true
    case 'PutLilycoveContestLadyShowOnTheAir': push(...air(s, 'LADY')); return true
    case 'SetContestCategoryStringVarForInterview': set('STR_VAR_2', { c: 'contest' }); set('STR_VAR_1', { c: 'contest' }); return true
    case 'IsLeadMonNicknamedOrNotEnglish': return yes({ kind: 'named', id: '', value: true })
    /* The two who battle for television */
    case 'GabbyAndTyGetBattleNum': return amount(s.number('VAR_GABBY_AND_TY_BATTLES'))
    case 'GetGabbyAndTyLocalIds': set('VAR_0x8004', { c: 'VAR_LAST_TALKED' }); set('VAR_0x8005', { c: '' }); return true
    case 'GabbyAndTyBeforeInterview': {
      const n = s.number('VAR_GABBY_AND_TY_BATTLES'), now = s.number('VAR_GABBY_AND_TY_NOW'), was = (id: string): Condition => ({ kind: 'result', id, value: true })
      push(vars(n, 'add', 1), when(count(n, '>=', 9), [vars(n, 'set', 6)]), vars(now, 'set', 0), when(was('quick'), [vars(now, 'set', 1)], [when(was('ball'), [vars(now, 'set', 2)], [when(was('item'), [vars(now, 'set', 3)], [when(was('fallen'), [vars(now, 'set', 4)])])])])); return true
    }
    case 'GabbyAndTyAfterInterview': push({ t: 'var', id: s.number('VAR_GABBY_AND_TY_LAST'), op: 'set', value: 0, from: s.number('VAR_GABBY_AND_TY_NOW') }, ...s.setFlag('FLAG_QUOTED_BY_GABBY', true), ...air(s, 'GABBY')); return true
    case 'GabbyAndTyGetLastBattleTrivia': return amount(s.number('VAR_GABBY_AND_TY_LAST'))
    case 'GabbyAndTyGetLastQuote': set('STR_VAR_1', { c: '{text:ex-said-gabby}' }); return yes({ kind: 'switch', id: s.flag('FLAG_QUOTED_BY_GABBY'), value: true })
    /* The fan club */
    case 'IsFanClubMemberFanOfPlayer': return yes(club(s).is(fan()))
    case 'GetNumFansOfPlayerInTrainerFanClub': return amount(club(s).many)
    case 'UpdateTrainerFanClubGameClear': push(...firstFans(s, frlg)); return true
    case 'TryLoseFansFromPlayTime': { const c = club(s); push({ t: 'every', hours: 12, key: '~fans', then: [when(count(c.many, '>=', 5), c.someone(false))], else: [] }); return true }
    case 'TryGainNewFanFromCounter': case 'TryGainNewFanFromCounterFrlg': {
      const c = club(s), v = s.number('VAR_FAN_COUNTER'), state = s.number(frlg ? 'VAR_MAP_SCENE_SAFFRON_CITY_POKEMON_TRAINER_FAN_CLUB' : 'VAR_LILYCOVE_FAN_CLUB_STATE')
      push(when(count(state, '>=', 2), [vars(v, 'add', n4 === 1 || n4 === 3 ? 1 : 2), when(count(v, '>=', 20), [when(count(c.many, '<=', 2), [...c.someone(true), vars(v, 'set', 0)], [vars(v, 'set', 20)])])])); set(into, null); return true
    }
    case 'TryPutTrainerFanClubOnAir': return true
    case 'ShouldHideFanClubInterviewer': {
      const v = s.number('VAR_NO_INTERVIEW'), state = s.number('VAR_LILYCOVE_FAN_CLUB_STATE')
      push(vars(v, 'set', 1), when({ ...count(state, '>=', 2), and: [{ kind: 'switch', id: s.flag('FLAG_ON_AIR_FAN_CLUB_SPECIAL'), value: false }] }, [vars(v, 'set', 0)])); return yes(count(v, '=', 1))
    }
    case 'BufferFanClubTrainerName': set('STR_VAR_1', { c: (frlg ? { 5: 'Lt. Surge', 7: 'Koga' }[fan()] ?? '{text:ex-rival}' : { 3: 'Winona', 4: 'Steven', 6: 'Phoebe', 7: 'Glacia' }[fan()]) ?? 'Wallace' }); return true
    /* The biggest of its kind */
    case 'GetSeedotSizeRecordInfo': case 'GetLotadSizeRecordInfo': case 'GetHeracrossSizeRecordInfo': case 'GetMagikarpSizeRecordInfo': case 'GetBarboachSizeRecordInfo': case 'GetShroomishSizeRecordInfo': case 'CompareBarboachSize': case 'CompareShroomishSize': case 'CompareSeedotSize': case 'CompareLotadSize': case 'CompareHeracrossSize': case 'CompareMagikarpSize': {
      const kind = /(Seedot|Lotad|Heracross|Magikarp|Barboach|Shroomish)/.exec(name)![1], v = s.number(`VAR_${kind.toUpperCase()}_RECORD`), usual = { Seedot: 500, Lotad: 500, Barboach: 1000, Shroomish: 400, Heracross: 1500 }[kind] ?? 0, holder = `ex-big-${kind.toLowerCase()}`, compare = name[0] === 'C'
      if (usual) push(when(count(v, '=', 0), [vars(v, 'set', usual)]))
      if (compare) {
        const sp = t.species(`SPECIES_${kind.toUpperCase()}`), r = s.number('VAR_MEASURED')
        push(vars(r, 'set', 1), when({ kind: 'first', id: sp, value: true }, [vars(r, 'set', 2), when({ kind: 'size', id: '', op: '<=', than: v }, [], [{ t: 'word', id: holder, text: '{player}' }, vars(r, 'set', 3)])]))
        set('STR_VAR_2', { c: '{size}' }); set('STR_VAR_3', { c: `{size:${v}}` }); set(into, { amount: count(r, '=', 0) })
        // The record itself changes once it has been compared.
        push(when(count(r, '=', 3), [{ t: 'var', id: v, op: 'set', value: 0, of: 'size' }]))
      } else { set('STR_VAR_2', { c: `{text:${holder}}` }); set('STR_VAR_3', { c: `{size:${v}}` }) }
      set('STR_VAR_1', { c: kind }); return true
    }
    /* What people make of a Pokémon */
    case 'ScriptGetPartyMonSpecies': set(into, { c: '1' }); return true
    case 'BufferVarsForIVRater': set('VAR_0x8005', { amount: { kind: 'talent', id: '' } }); set('VAR_0x8006', null); set('VAR_0x8007', null); return true
    case 'BufferMonNickname': set('STR_VAR_1', { c: '{lead}' }); return true
    case 'IsMonOTIDNotPlayers': case 'MonOTNameNotPlayer': set(into, { c: '0' }); return true
    case 'ShowNatureGirlMessage': {
      const list = Object.entries(t.natures ?? {}).map(([n, l]) => [n, t.text(l)] as const).filter(([, x]) => x)
      if (!list.length) list.push(...TASTES.flatMap(([, l], k) => l.map((n) => [n, ['It says it wants to charge right in!', 'It says it will take any hit for you!', 'It says it likes to think before it acts!', 'It says it stays calm, whatever happens!', 'It says nobody is faster!'][k]] as const)), ...['hardy', 'docile', 'serious', 'bashful', 'quirky'].map((n) => [n, 'It says it is happy just being with you!'] as const))
      push(...list.reduceRight<Block[]>((rest, [id, text]) => [when({ kind: 'nature', id, value: true }, say(text), rest)], [])); return true
    }
    case 'GetPokeblockNameByMonNature': {
      const v = s.number('VAR_TASTE')
      push(vars(v, 'set', 0), ...TASTES.flatMap(([what, list], k) => list.map((id) => when({ kind: 'nature', id, value: true }, [vars(v, 'set', k + 1), { t: 'word', id: 'ex-taste', text: what }]))))
      set('STR_VAR_1', { c: '{text:ex-taste}' }); return yes(count(v, '>=', 1))
    }
    case 'LeadMonHasEffortRibbon': return yes({ kind: 'ribbon', id: 'Effort Ribbon', value: true })
    case 'GiveLeadMonEffortRibbon': push({ t: 'ribbon', name: 'Effort Ribbon' }); return true
    case 'GiveMonArtistRibbon': push({ t: 'ribbon', name: 'Artist Ribbon' }); set(into, { c: '1' }); return true
    case 'CountPlayerMuseumPaintings': return amount(s.number('VAR_MUSEUM_PAINTINGS'))
    case 'IsStarterInParty': case 'GetStarterPokemon': {
      const firsts = (t.events['ex-choose-starter']?.script[0] as Extract<Block, { t: 'choose' }> | undefined)?.options.map((o) => o.then.find((b) => b.t === 'givePokemon')) ?? []
      if (name[0] === 'G') { set(into, { c: 'YOUR_FIRST' }); return true }
      if (!firsts.length) return false
      const v = s.number('VAR_STILL_WITH_YOU')
      push(vars(v, 'set', 0), ...firsts.flatMap((b, k) => (b?.t === 'givePokemon' ? [when({ ...count('ex-starter-mon', '=', k), and: [{ kind: 'species', id: b.species, value: true }] }, [vars(v, 'set', 1)])] : []))); return yes(count(v, '=', 1))
    }
    /* Wishes of someone who has everything */
    case 'SampleResortGorgeousMonAndReward': {
      const v = s.number('VAR_RESORT_GORGEOUS_REQUESTED_MON'), list = WISHES.filter((x) => t.species(`SPECIES_${x}`))
      const id = 'ex-new-wish', rewards = ['ITEM_LUXURY_BALL', 'ITEM_LUXURY_BALL', 'ITEM_BIG_PEARL', 'ITEM_PEARL', 'ITEM_STARDUST', 'ITEM_STAR_PIECE', 'ITEM_NUGGET', 'ITEM_RARE_CANDY'].map((x) => t.item(x)).filter(Boolean)
      t.events[id] ??= { id, name: 'A new wish', script: [vars(v, 'random', list.length), ...byNumber(v, list.map((x) => [{ t: 'word', id: 'ex-wish', text: x[0] + x.slice(1).toLowerCase() } as Block])), vars(v, 'add', 1)] }
      if (into === RESULT && get('VAR_0x8004') === undefined) push({ t: 'shared', id }); else push({ t: 'word', id: 'ex-wished', text: '{text:ex-wish}' })
      set('STR_VAR_1', { c: '{text:ex-wish}' }); set('VAR_RESORT_GORGEOUS_REWARD', { any: rewards }); return true
    }
    case 'DoesPlayerPartyContainSpecies': {
      const held = get('VAR_0x8004')
      if (!held || !('amount' in held) || !/resort-gorgeous/.test(held.amount.id)) return false
      const v = s.number('VAR_WISH_GRANTED')
      push(vars(v, 'set', 0), ...WISHES.filter((x) => t.species(`SPECIES_${x}`)).map((x, k) => when({ ...count(held.amount.id, '=', k + 1), and: [{ kind: 'species', id: t.species(`SPECIES_${x}`), value: true }] }, [vars(v, 'set', 1)]))); return yes(count(v, '=', 1))
    }
    /* The Battle Frontier's lounges */
    case 'GetFrontierBattlePoints': t.numbers[POINTS] ??= 'Battle Points'; return amount(POINTS)
    case 'GiveFrontierBattlePoints': case 'TakeFrontierBattlePoints': if (n4) { t.numbers[POINTS] ??= 'Battle Points'; push(vars(POINTS, 'add', name[0] === 'G' ? n4 : -n4)) } return true
    case 'ShowFrontierManiacMessage': {
      const of = (x: string, ...l: string[]) => l.map((k) => t.text(`BattleFrontier_Lounge2_Text_${x}${k}`)), brain = (x: string) => of(x, 'IsThere', 'SilverMons', 'GoldMons')
      const v = s.number('VAR_FRONTIER_MANIAC_FACILITY'), ways = [brain('SalonMaiden'), of('DoubleBattleAdvice', '1', '2', '3'), of('MultiBattleAdvice', ''), of('LinkMultiBattleAdvice', ''), ...['DomeAce', 'FactoryHead', 'PalaceMaven', 'ArenaTycoon', 'PikeQueen', 'PyramidKing'].map(brain)].map((l) => l.filter(Boolean))
      if (!ways.some((l) => l.length)) ways.forEach((l, i) => { l.push(i && i < 4 ? 'Two against two is all about which Pokémon go together. Think about pairs!' : `I hear the ${['Battle Tower', '', '', '', 'Battle Dome', 'Battle Factory', 'Battle Palace', 'Battle Arena', 'Battle Pike', 'Battle Pyramid'][i]} is the talk of the day. Whoever runs it only comes out for a long winning streak!`) })
      const any = (l: string[]): Block[] => (l.length > 1 ? [{ t: 'random', percent: Math.round(100 / l.length), then: say(l[0]), else: any(l.slice(1)) }] : say(l[0] ?? ''))
      push(...byNumber(v, ways.map(any)), vars(v, 'random', ways.length)); return true
    }
    case 'ShowFrontierGamblerLookingMessage': case 'ShowFrontierGamblerGoMessage': {
      const looking = name.includes('Looking'), v = s.number('VAR_FRONTIER_GAMBLER_CHALLENGE'), ways = GAMBLES.map((g) => say(t.text(`BattleFrontier_Lounge3_Text_${looking ? 'Challenge' : 'GetTo'}Battle${g}`) || ((where) => (looking ? `This time it's about the Battle ${where}.` : `Off you go to the Battle ${where}, then!`))(g.replace(/([a-z])([A-Z])/, '$1, $2').replace('Single', 'one against one').replace(/Double|Multi/, 'two against two'))))
      push(...(looking ? [vars(v, 'random', ways.length)] : []), ...byNumber(v, ways)); return true
    }
    /* Here and there */
    case 'StartPlayerDescendMirageTower': push({ t: 'shake', ms: 900 }); return true
    case 'StartMirageTowerFossilFallAndSink': push({ t: 'shake', ms: 500 }, { t: 'wait', ms: 400 }); return true
    case 'ForcePlayerOntoBike': push({ t: 'ride', on: true }); return true
    case 'SetSeenMon': { const sp = t.species(s.raw('VAR_0x8004')); if (sp) push({ t: 'seen', species: sp }); return true }
    case 'StorePlayerCoordsInVars': set('VAR_0x8004', { amount: { kind: 'x', id: '' } }); set('VAR_0x8005', { amount: { kind: 'y', id: '' } }); return true
    case 'IsPlayerLeftOfVermilionSailor': return yes({ kind: 'x', id: '', op: '<=', value: 23 })
    case 'PlayerHasBerries': set(into, { c: '1' }); return true
    case 'DoBerryBlending': push({ t: 'blend' }); return true
    case 'SetRoute119Weather': case 'SetRoute123Weather': push(name.includes('119') ? { t: 'random', percent: 25, then: [], else: [{ t: 'random', percent: 33, then: [{ t: 'weather', kind: 'storm' }], else: [{ t: 'weather', kind: 'rain' }] }] } : { t: 'random', percent: 25, then: [{ t: 'weather', kind: 'rain' }], else: [] }); return true
  }
  return false
}
const RESULT = 'VAR_RESULT'
const WISHES = ['PIDGEY', 'ODDISH', 'PSYDUCK', 'GROWLITHE', 'PONYTA', 'SLOWPOKE', 'MAGNEMITE', 'CUBONE', 'TANGELA', 'STARYU', 'TOGEPI', 'MARILL']
export const GAMBLES = ['TowerSingle', 'TowerDouble', 'TowerMulti', 'DomeSingle', 'DomeDouble', 'FactorySingle', 'FactoryDouble', 'PalaceSingle', 'PalaceDouble', 'Arena', 'Pike', 'Pyramid']

/* ------------------------------------------------- people with a day of their own */

export interface Lady { favors: { word: string; likes: string[]; prize: string }[]; quizzes: { ask: string; options: string[]; answer: string; prize: string }[] }
/** Who stands in for people whose looks the original only decides in play. */
export const STAND_INS: [RegExp, string][] = [[/_MauvilleOldMan$/, 'OBJ_EVENT_GFX_BARD'], [/_LilycoveLady$/, 'OBJ_EVENT_GFX_WOMAN_2'], [/_ContestLadyMon$/, 'OBJ_EVENT_GFX_ZIGZAGOON_1']]

/** Our own words, for when the original's can't be told apart. */
const OWN: Record<string, string> = {
  UltimateMoveThatMon: 'I spent my life on one perfect move, and nobody to pass it on to… Wait. That {lead}!', JustMistaken: 'No… My old eyes fooled me. Bring me a fully grown first partner who trusts you with all its heart.', AllowMeToTeachMonUltimateMove: 'It is the one! May I teach your {lead} the ultimate move, %?', LetMeConferUltimateMove: 'Then watch closely!', TaughtMove: 'My life’s work lives on. Use it well!', YouRejectIt: 'You turn it down? What a waste…', FeelRejuvenated: 'All my moves have found a home. I feel young again!',
  WouldYouLikeToHearMySong: 'I sing for anyone who will listen. Would you like to hear my song?', WouldYouLikeToWriteSomeLyrics: 'The tune is good, but the words! Would you write me some new ones?', LetMeSingItForYou: 'Let me try that…', IllSingThisSongForAWhile: 'Lovely! I will sing that from now on.', WishICouldPlaySongForOthers: 'I wish the whole world could hear it!', BardFeelingTheBlues1: 'Oh… Maybe next time.', BardFeelingTheBlues2: 'Oh… The old words will have to do.',
  TeachWhatsHipAndHappening: 'Hey! I know everything that is cool right now.', HaveYouHeardOfWord: 'Have you heard about “{text:ex-trendy-phrase}”? Everyone says it!', IAlreadyTaughtYou: 'I told you all I know. Come back tomorrow!',
  WantToTradeDecor: 'I collect things for the home. Would you like to swap something?', WeveAlreadyTraded: 'We have already made our swap. Thank you!', YouDontWantAnything: 'Nothing you like? A pity.', YouDontWantToTrade: 'No swap? A pity.', TraderFeelingTheBlues: 'Oh… Nobody wants to swap.', PickTheDecorToTrade: 'What will you give me for it?',
  WillYouHearMyTale: 'I tell tales of great Trainers. Will you hear one?', NotWorthyOfLegend: 'Hm. That is not yet the stuff of legends.', StorytellerFeelingTheBlues: 'Oh… The tale will wait.', HearMyStory: 'I had the strangest thought! Do you want to hear it?', GiddyFeelingTheBlues: 'Oh… I will think it by myself, then.',
  ImTheQuizLady: 'I love quizzes!', TakeQuizChallenge: 'Will you try one?', HowBoringBye: 'How dull. Bye!', WaitForAnswer: 'Let me see…', YouGotItRight: 'Correct! Here is your prize.', IGetToKeepPrize: 'So the prize stays with me!', MaybeNextTime: 'I am still thinking of a new quiz. Come back tomorrow!',
  ImTheFavorLady: 'I have such a wish…', ObsessedWithThing: 'Lately I can only think of % things.', WillYouShareThing: 'Would you give me something %?', WhatWillYouGiveMe: 'Oh, what will you give me?', IsThatSoGoodbye: 'I see… Goodbye.', IllTryToCherishIt: 'Is that really %? Well… thank you anyway.', IWillCherishThis: 'How % it is! I will take good care of it.', IWillTreasureThis: 'I have never seen anything so %! I will treasure it.', IllGiveYouThisInReturn: 'Please take this in return.', ThankYouForLastTime: 'Thank you for last time! Come back tomorrow.',
  ImTheContestLady: 'I adore contests!', MyFriendDisplaysQuality: 'This is my friend %. A star in the making!', AskingForOnePokeblock: 'May I have a berry for it?', WhatACheapskate: 'Not even one?', IllUseYourPokeblock: 'Thank you! Eat up, my dear.', ReallyImprovedThanks: '% loved it!', NoChangeThanks: 'Hm, no change. Thank you all the same.', ReadyToEnterContests: 'Now we are ready for the stage!', ThankForPokeblock: 'Thank you for the berry! Come back tomorrow.',
  Greeting: 'I dive for treasure at the bottom of the sea.', HaveYouSeenAnyShards: 'Have you seen any coloured shards?', ThatsAShardIllTradeYou: 'You have one! I will swap it for a stone.', WhatDoYouWantToTrade: 'Which one will you give me?', YoullTradeShardForStone: 'A % for a %. Is that all right?', ItsADeal: 'Thank you! It is a deal.', ComeBackIfYouChangeMind: 'Come back if you change your mind.', YouHaventGotAnyShards: 'You have none of those. Bring me one if you find it!',
}
/** What she asks when her own lists aren't known. */
export const ownLady = (has: (id: string) => boolean): Lady => {
  const f = (word: string, likes: string[], prize: string) => ({ word, likes: likes.filter(has), prize }), q = (ask: string, options: string[], prize: string) => ({ ask, options, answer: options[0], prize })
  return {
    favors: [f('round', ['pokeball', 'greatball', 'ultraball', 'pearl', 'bigpearl', 'oranberry'], 'nugget'), f('shiny', ['nugget', 'stardust', 'starpiece', 'sunstone'], 'luxuryball'), f('sweet', ['pechaberry', 'honey', 'sodapop', 'lemonade', 'moomoomilk'], 'ppup')].filter((x) => x.likes.length && has(x.prize)),
    quizzes: [q('Which type is strong against Water?', ['Grass', 'Fire', 'Rock'], 'maxether'), q('Which of these heals burns?', ['Rawst Berry', 'Oran Berry', 'Pecha Berry'], 'rarecandy'), q('How many Pokémon fit in a party?', ['Six', 'Five', 'Ten'], 'bigpearl')].filter((x) => has(x.prize)),
  }
}

/** People who are someone else in every game. */
export function people(label: string, t: StoryPlace, lady: Lady | null): Block[] | null {
  const n = (id: string, name: string) => { t.numbers[id] ??= name; return id }, sw = (id: string, name: string) => { t.switches[id] ??= name; return id }
  if (/CapeBrink\w*_StarterTutor$|^S_\w*_StarterTutor$/.test(label)) {
    const line = (k: string, move = '') => say(t.text(`Text_${k}`, (q) => (q === 'STR_VAR_2' ? move : '{lead}')) || (OWN[k] ?? '').replace('%', move))
    const taught = [['VENUSAUR', 'FRENZY_PLANT', 'Frenzy Plant'], ['CHARIZARD', 'BLAST_BURN', 'Blast Burn'], ['BLASTOISE', 'HYDRO_CANNON', 'Hydro Cannon']].flatMap(([sp, mv, called]) => {
      const species = t.species(`SPECIES_${sp}`), move = t.move(`MOVE_${mv}`) || t.spelled?.(called) || ''
      return species && move ? [{ species, move, called, done: sw(`ex-taught-${mv.toLowerCase().replace('_', '-')}`, `Taught ${called}`) }] : []
    })
    if (!taught.length) return null
    const each = (k: number): Block[] => {
      const x = taught[k]
      if (!x) return line('JustMistaken')
      return [when({ kind: 'first', id: x.species, value: true, and: [{ kind: 'friendship', id: '', op: '>=', value: 255 }, { kind: 'switch', id: x.done, value: false }] },
        [{ t: 'ask', text: t.text('Text_AllowMeToTeachMonUltimateMove', (q) => (q === 'STR_VAR_2' ? x.called : '{lead}')) || OWN.AllowMeToTeachMonUltimateMove.replace('%', x.called), yes: [...line('LetMeConferUltimateMove'), { t: 'teach', move: x.move, then: [{ t: 'switch', id: x.done, on: true }, ...line('TaughtMove')] }], no: line('YouRejectIt') }], each(k + 1))]
    }
    const all: Condition = { kind: 'switch', id: taught[0].done, value: true, and: taught.slice(1).map((x) => ({ kind: 'switch', id: x.done, value: true })) }
    return [when(all, line('FeelRejuvenated'), [...line('UltimateMoveThatMon'), ...each(0)])]
  }
  if (/_MauvilleOldMan$/.test(label)) {
    const line = (k: string) => t.text(`MauvilleCity_PokemonCenter_1F_Text_${k}`) || OWN[k] || '', x = (k: string) => say(line(k)), ask = (k: string, yes: Block[], no: Block[]): Block[] => [{ t: 'ask', text: line(k) || 'Yes or no?', yes, no }]
    const who = n('ex-mauville-man', 'Who sits in the Mauville Pokémon Center'), wrote = sw('ex-song-changed', 'Wrote the bard’s song')
    const sing: Block[] = [{ t: 'say', text: '♪ {text:ex-said-song} ♪' }], word: Condition = { kind: 'text', id: said('song'), word: '', value: true }
    const bard = ask('WouldYouLikeToHearMySong', [...sing, when({ kind: 'switch', id: wrote, value: true }, x('WishICouldPlaySongForOthers'), ask('WouldYouLikeToWriteSomeLyrics', [{ t: 'word', id: 'ex-old-song', text: '{text:ex-said-song}' }, { t: 'word', id: said('song'), text: '' }, { t: 'typeText', id: said('song'), text: 'The words of the song', suggest: '', long: true },
      when(word, [{ t: 'word', id: said('song'), text: '{text:ex-old-song}' }, ...x('BardFeelingTheBlues2')], [...x('LetMeSingItForYou'), ...sing, { t: 'switch', id: wrote, on: true }, ...x('IllSingThisSongForAWhile')])], x('BardFeelingTheBlues2')))], x('BardFeelingTheBlues1'))
    const hip = [...x('TeachWhatsHipAndHappening'), { t: 'every', hours: 24, key: '~hip', then: say(t.text('MauvilleCity_PokemonCenter_1F_Text_HaveYouHeardOfWord', () => '{text:ex-trendy-phrase}') || OWN.HaveYouHeardOfWord), else: x('IAlreadyTaughtYou') } as Block]
    const furniture = ['DECOR_BALL_POSTER', 'DECOR_BALL_CUSHION', 'DECOR_PIKACHU_DOLL', 'DECOR_RED_PLANT', 'DECOR_TV'].map((d) => ({ id: t.item(d), name: d.replace('DECOR_', '').split('_').map((w) => w[0] + w.slice(1).toLowerCase()).join(' ') })).filter((d) => d.id)
    const trader = ask('WantToTradeDecor', [when({ kind: 'switch', id: sw('ex-traded-furniture', 'Swapped with the trader'), value: true }, x('WeveAlreadyTraded'), furniture.length ? [{ t: 'choose', text: t.text('MauvilleCity_PokemonCenter_1F_Text_PickADecorItem') || 'Which one?', options: [...furniture.map((d) => ({ label: d.name, then: [{ t: 'offer', text: t.text('MauvilleCity_PokemonCenter_1F_Text_PickTheDecorToTrade'), likes: furniture.filter((o) => o.id !== d.id).map((o) => o.id), then: [{ t: 'giveItem', item: d.id, qty: 1 }, { t: 'switch', id: 'ex-traded-furniture', on: true }], other: [{ t: 'giveItem', item: d.id, qty: 1 }, { t: 'switch', id: 'ex-traded-furniture', on: true }], else: x('YouDontWantToTrade') } as Block] })), { label: 'None', then: x('YouDontWantAnything') }] }] : x('YouDontWantAnything'))], x('TraderFeelingTheBlues'))
    const tale = (label: string, k: string, num: string, need: Condition) => ({ label, then: [when(need, say(t.text(`MauvilleCity_PokemonCenter_1F_Text_${k}Story`, (q) => (q === 'STR_VAR_1' ? num : q === 'STR_VAR_3' ? '{player}' : k.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase())) || `This is the tale of {player}, a Trainer known for ${label.toLowerCase()}: ${num}!`), x('NotWorthyOfLegend'))] })
    const teller = ask('WillYouHearMyTale', [{ t: 'choose', text: t.text('MauvilleCity_PokemonCenter_1F_Text_WhichTaleToTell') || 'Which tale?', options: [tale('Pokémon caught', 'PokemonCaught', '{caught}', { kind: 'owned', id: '', op: '>=', value: 5 }), tale('Interviews given', 'Interviews', 'a few', { kind: 'text', id: said('interview'), word: '', value: false }), { label: 'None', then: x('StorytellerFeelingTheBlues') }] }], x('StorytellerFeelingTheBlues'))
    const lines = ['ISoWantToGoOnAVacation', 'IBoughtCrayonsWith120Colors', 'WouldntItBeNiceIfWeCouldFloat', 'WhenYouWriteOnASandyBeach', 'WhatsTheBottomOfTheSeaLike', 'WhenYouSeeTheSettingSunDoesIt', 'LyingBackInTheGreenGrass', 'SecretBasesAreSoWonderful'].map((l, k) => t.text(`GiddyText_${l}`) || ['Do clouds ever get tired of floating?', 'If I counted all the grains of sand, would you check?', 'What if the sea is just a very big puddle?'][k] || '').filter(Boolean), chat = n('ex-giddy-line', 'What Giddy is on about')
    const giddy = ask('HearMyStory', lines.length ? [vars(chat, 'random', lines.length), ...byNumber(chat, lines.map((l) => [{ t: 'ask', text: l, yes: [], no: [] } as Block])), ...x('GiddyFeelingTheBlues')] : [], x('GiddyFeelingTheBlues'))
    // Whoever it is stays for the whole game.
    return [when(count(who, '=', 0), [vars(who, 'random', 5), vars(who, 'add', 1)]), ...byNumber(who, [[], bard, hip, trader, teller, giddy])]
  }
  if (/_LilycoveLady$/.test(label) && lady) {
    const text = (k: string, a = '', b = '') => t.text(`LilycoveCity_PokemonCenter_1F_Text_${k}`, (q) => (q === 'STR_VAR_1' ? a : q === 'STR_VAR_3' ? '{player}' : b)) || (OWN[k] ?? '').replace('%', a), x = (k: string, a = '', b = '') => say(text(k, a, b))
    const who = n('ex-lilycove-lady', 'Who the lady in Lilycove is'), at = n('ex-lady-wish', 'What the lady is after'), gifts = n('ex-lady-gifts', 'Gifts the lady liked')
    // She's after something new when a day has passed.
    const fresh = (size: number, then: Block[], other: Block[]): Block => ({ t: 'every', hours: 24, key: '~lady', then: [vars(at, 'random', size), ...then], else: other })
    const favor = byNumber(at, lady.favors.map((f) => [...x('ObsessedWithThing', f.word, f.word), { t: 'ask', text: text('WillYouShareThing', f.word, f.word), no: x('IsThatSoGoodbye'), yes: [{ t: 'offer', text: text('WhatWillYouGiveMe'), likes: f.likes, else: x('IsThatSoGoodbye'), other: x('IllTryToCherishIt', f.word, 'gift'),
      then: [vars(gifts, 'add', 1), when(count(gifts, '>=', 5), [...x('IWillTreasureThis', f.word, 'gift'), ...x('IllGiveYouThisInReturn'), { t: 'giveItem', item: f.prize, qty: 1 }, vars(gifts, 'set', 0)], x('IWillCherishThis', f.word, 'gift'))] }] } as Block]))
    const quiz = byNumber(at, lady.quizzes.map((q) => [...x('WaitingForChallenger', 'lady'), { t: 'ask', text: text('TakeQuizChallenge') || 'Take the quiz?', no: x('HowBoringBye'), yes: [{ t: 'choose', text: q.ask, options: q.options.map((o) => ({ label: o, then: [...x('WaitForAnswer'), ...(o === q.answer ? [...x('YouGotItRight'), { t: 'giveItem', item: q.prize, qty: 1 } as Block] : [...say(t.text('LilycoveCity_PokemonCenter_1F_Text_WrongTheCorrectAnswerIs', () => q.answer) || `Wrong! The answer is “${q.answer}”.`), ...x('IGetToKeepPrize', 'for myself')])] })) }] } as Block]))
    const contest: Block[] = [...x('MyFriendDisplaysQuality', 'Handsome', 'coolness'), { t: 'ask', text: text('AskingForOnePokeblock') || 'May I have a berry?', no: x('WhatACheapskate'), yes: [{ t: 'offer', text: 'Which berry shall we use?', likes: ['CHERI', 'FIGY', 'RAZZ', 'SPELON', 'TAMATO', 'LEPPA', 'PERSIM', 'POMEG'].map((b) => t.item(`ITEM_${b}_BERRY`)).filter(Boolean), else: x('WhatACheapskate'), other: [...x('IllUseYourPokeblock'), ...x('NoChangeThanks')],
      then: [...x('IllUseYourPokeblock'), ...x('ReallyImprovedThanks', 'Handsome', 'coolness'), vars(gifts, 'add', 1), when(count(gifts, '>=', 5), [...x('ReadyToEnterContests'), vars(gifts, 'set', 0)])] }] }]
    return [when(count(who, '=', 0), [vars(who, 'random', 3), vars(who, 'add', 1)]), ...byNumber(who, [[],
      [...x('ImTheQuizLady'), fresh(Math.max(1, lady.quizzes.length), quiz, x('MaybeNextTime'))],
      [...x('ImTheFavorLady'), fresh(Math.max(1, Math.min(LADY_PRIZES, lady.favors.length)), favor, x('ThankYouForLastTime'))],
      [...x('ImTheContestLady'), fresh(1, contest, x('ThankForPokeblock'))]])]
  }
  if (/_TreasureHunter$/.test(label)) {
    const x = (k: string, a = '', b = '') => t.text(`Route124_DivingTreasureHuntersHouse_Text_${k}`, (q) => (q === 'STR_VAR_1' ? a : b)) || (OWN[k] ?? '').replace('%', a).replace('%', b), swaps = [['Red Shard', 'Fire Stone'], ['Yellow Shard', 'Thunder Stone'], ['Blue Shard', 'Water Stone'], ['Green Shard', 'Leaf Stone']].map(([a, b]) => ({ a, b, give: t.item(`ITEM_${a.toUpperCase().replace(' ', '_')}`), get: t.item(`ITEM_${b.toUpperCase().replace(' ', '_')}`) })).filter((w) => w.give && w.get)
    if (!swaps.length) return null
    const has = (id: string): Condition => ({ kind: 'item', id, value: true }), met = sw('ex-met-diving-treasure-hunter', 'Met the treasure hunter')
    const menu: Block = { t: 'choose', text: x('WhatDoYouWantToTrade') || 'What would you like to swap?', options: [...swaps.map((w) => ({ label: w.a, then: [when(has(w.give), [{ t: 'ask', text: x('YoullTradeShardForStone', w.a, w.b) || 'Swap it?', yes: [{ t: 'takeItem', item: w.give, qty: 1 }, { t: 'giveItem', item: w.get, qty: 1 }, ...say(x('ItsADeal'))], no: say(x('ComeBackIfYouChangeMind')) }], say(x('YouHaventGotAnyShards')))] })), { label: 'None', then: say(x('ComeBackIfYouChangeMind')) }] }
    return [when({ kind: 'switch', id: met, value: false }, [...say(x('Greeting')), { t: 'switch', id: met, on: true }]), ...say(x('HaveYouSeenAnyShards')), ...swaps.reduceRight<Block[]>((rest, w) => [when(has(w.give), [...say(x('ThatsAShardIllTradeYou')), menu], rest)], say(x('YouHaventGotAnyShards')))]
  }
  if (/_ContestLadyMon$/.test(label)) return [{ t: 'cry', species: t.species('SPECIES_ZIGZAGOON') }, ...say(t.text('LilycoveCity_PokemonCenter_1F_Text_Zigzagoon', () => 'Handsome') || 'It looks proud of its fur.')]
  if (/CapeBrink_House_EventScript_StarterTutor$/.test(label)) {
    const teach = ([sp, mv]: string[]): [Condition, Block[]] | null => { const a = t.species(`SPECIES_${sp}`), m = t.move(`MOVE_${mv}`); return a && m ? [{ kind: 'first', id: a, value: true }, [{ t: 'ask', text: t.text('Text_AllowMeToTeachMonUltimateMove', () => '{lead}') || 'Shall I teach it?', yes: [{ t: 'teach', move: m, then: say(t.text('Text_MakeBestUseOfMove')) } as Block], no: [] }]] : null }
    const ways = [['VENUSAUR', 'FRENZY_PLANT'], ['CHARIZARD', 'BLAST_BURN'], ['BLASTOISE', 'HYDRO_CANNON']].map(teach).filter((w): w is [Condition, Block[]] => !!w)
    return [...say(t.text('Text_UltimateMoveThatMon', () => '{lead}')), ...ways.reduceRight<Block[]>((rest, [c, b]) => [when(c, b, rest)], say('But your first Pokémon is not the one I have been waiting for.'))]
  }
  return null
}
