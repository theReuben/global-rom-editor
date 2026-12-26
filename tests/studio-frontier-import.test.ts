import { describe, expect, it } from 'vitest'
import { emptyMap, walkBlocks, type CharacterObject, type Trainer } from '../src/engine/project'
import { ORIGIN, readFrontier, sentence } from '../src/import/frontier'

const person = (id: string, script: string): CharacterObject => { const o: CharacterObject = { kind: 'character', id, name: 'X', x: 1, y: 1, sprite: 'a', dir: 'down', movement: 'still', script: [], trainer: null, showIf: null }; ORIGIN.set(o, script); return o }
const KIND = ['ONE', 'TWO', 'THREE', 'FOUR', 'FIVE', 'SIX', 'SEVEN']
const files: Record<string, string> = {
  'src/data/battle_frontier/battle_frontier_trainers.h': `const struct T a[] = {\n${Array.from({ length: 12 }, (_, i) => `[FRONTIER_TRAINER_N${i}] = {\n .facilityClass = FACILITY_CLASS_COOK,\n .trainerName = _("N${i}"),\n .speechBefore = {EC_WORD_I_AM, EC_WORD_READY, EC_WORD_EXCL, EC_EMPTY_WORD},\n .speechLose = {EC_WORD_OH},\n .monSet = (const u16[]){${i < 6 ? 'FRONTIER_MONS_EASY' : 'FRONTIER_MONS_ALL'}}\n},`).join('\n')}\n};`,
  'src/data/battle_frontier/battle_frontier_trainer_mons.h': `#define FRONTIER_MONS_EASY \\\n FRONTIER_MON_ONE, \\\n FRONTIER_MON_TWO, \\\n FRONTIER_MON_THREE\n\n#define FRONTIER_MONS_ALL \\\n FRONTIER_MONS_EASY, \\\n FRONTIER_MON_FOUR, \\\n FRONTIER_MON_FIVE, \\\n FRONTIER_MON_SIX, \\\n FRONTIER_MON_SEVEN, \\\n -1\n`,
  'src/data/battle_frontier/battle_frontier_mons.h': `const struct M b[] = {\n${KIND.map((k) => `[FRONTIER_MON_${k}] = {\n .species = SPECIES_${k},\n .moves = {MOVE_A, MOVE_NONE},\n .heldItem = ITEM_${k},\n .ev = TRAINER_PARTY_EVS(1, 2, 3, 4, 5, 6),\n .nature = NATURE_BOLD,\n},`).join('\n')}\n};`,
  'src/data/pokemon/trainer_class_lookups.h': 'const u16 gFacilityClassToPicIndex[] =\n{\n [FACILITY_CLASS_COOK] = TRAINER_PIC_COOK,\n};\nconst u8 gFacilityClassToTrainerClass[] =\n{\n [FACILITY_CLASS_COOK] = TRAINER_CLASS_COOK,\n};',
  'src/battle_tower.c': 'x = { {FACILITY_CLASS_COOK, OBJ_EVENT_GFX_COOK}, };',
  'src/frontier_util.c': `const struct F gFrontierBrainInfo[N] =\n{\n [FRONTIER_FACILITY_TOWER] =\n {\n .trainerId = TRAINER_CHIEF,\n .objEventGfx = OBJ_EVENT_GFX_COOK,\n .lostTexts = {\n COMPOUND_STRING("Well\\n"\n "done!"),\n COMPOUND_STRING("Again!")\n },\n .wonTexts = { COMPOUND_STRING("Ha!") },\n .streakAppearances = {35, 70, 35, 1},\n .goldSymbolFlag = FLAG_GOLD,\n .silverSymbolFlag = FLAG_SILVER,\n },\n};\nstatic const struct B sFrontierBrainsMons[][2][3] =\n{\n [FRONTIER_FACILITY_TOWER] =\n {\n${[0, 1].map((n) => `{\n${KIND.slice(n, n + 3).map((k) => `{\n .species = SPECIES_${k},\n .heldItem = ITEM_NONE,\n .fixedIV = ${n ? 'MAX' : 20},\n .nature = NATURE_BOLD,\n .evs = {1, 2, 3, 4, 5, 6},\n .moves = {MOVE_A},\n },`).join('\n')}\n},`).join('\n')}\n },\n};\nstatic const u8 sBattlePointAwards[N][M][30] =\n{\n [FRONTIER_FACILITY_TOWER] =\n {\n [FRONTIER_MODE_SINGLES] = { 1, 2, 3, 4, 5, 6, 7, 8, 9, 10 },\n [FRONTIER_MODE_DOUBLES] = { 2, 3, 4, 5, 6, 7, 8, 9, 10, 11 },\n },\n};`,
  'data/maps/BattleFrontier_ExchangeServiceCorner/scripts.inc': 'X_EventScript_ChooseDecor1::\n\tsetitemandprice DECOR_LAMP, 16\nX_EventScript_ChooseVitamin::\n\tsetitemandprice ITEM_TONIC, 2\n\tsetitemandprice DECOR_WALL, 9\n',
}

describe('bringing in the Battle Frontier', () => {
  it('turns lists of words into sentences', () => {
    expect(sentence('EC_WORD_I_AM, EC_WORD_GOING, EC_WORD_TO, EC_WORD_WIN, EC_WORD_EXCL')).toBe("I'm going to win!")
    expect(sentence('EC_WORD_YOU_CAN_T_WIN, EC_WORD_ELLIPSIS, EC_WORD_OK_QUES')).toBe("You can't win… ok?")
    expect(sentence('EC_WORD_THAT_S, EC_WORD_WHAT, EC_WORD_I_AM')).toBe("That's what I am.")
    expect(sentence('EC_WORD_MY, EC_POKEMON(MR_MIME), EC_EMPTY_WORD')).toBe('My Mr Mime.')
  })
  it('sets up opponents, leaders, attendants and prizes', async () => {
    const chief: Trainer = { id: 'ex-chief', name: 'Chief', title: '', sprite: 's', party: [], money: 9, before: '', defeat: '', after: '', skill: 'easy', music: 'm' }
    const trainers: Record<string, Trainer> = { 'ex-chief': chief }, tower = 'ex-battlefrontierbattletowerlobby', corner = 'ex-battlefrontierexchangeservicecorner'
    const maps = { [tower]: { ...emptyMap(tower, 'T', 5, 5, 't'), objects: [person('character1', 'X_EventScript_SinglesAttendant'), person('character2', 'X_EventScript_Boy'), person('character3', 'X_EventScript_DoublesAttendant')] }, [corner]: { ...emptyMap(corner, 'C', 5, 5, 't'), objects: [person('character1', 'X_EventScript_DecorClerk1'), person('character7', 'X_EventScript_VitaminClerk')] } }
    const variables: Record<string, string> = {}, switches: Record<string, string> = {}, told = person('character1', '')
    await readFrontier({ read: async (p) => files[p] ?? '', species: (c) => c.replace('SPECIES_', '').toLowerCase(), move: (c) => c.toLowerCase(), item: (c) => c.toLowerCase(), prize: (c) => (c === 'DECOR_WALL' ? '' : c.toLowerCase()), portrait: (s) => `${s}.png`, character: () => 'cook', music: () => '', title: (s) => s, note() {}, trainers, maps, objects: { [corner]: [told] }, variables, switches })
    const one = trainers['ex-frontier-n7'], chars = maps[tower].objects as CharacterObject[]
    expect([one.party.length, new Set(one.party.map((m) => m.species)).size, one.walk, one.before, one.sprite]).toEqual([6, 6, 'cook', "I'm ready!", 'COOK.png'])
    expect(one.party[0]).toMatchObject({ level: 50, nature: 'bold', evs: { hp: 1, atk: 2, def: 3, spe: 4, spa: 5, spd: 6 }, moves: ['move_a'] })
    expect(trainers['ex-frontier-tower-silver']).toMatchObject({ name: 'Chief', defeat: 'Well done!', party: [{ species: 'one', item: '', ivs: { hp: 20 } }, {}, {}] })
    expect(trainers['ex-frontier-tower-gold'].party.map((m) => m.ivs?.hp)).toEqual([31, 31, 31])
    const series = (o: CharacterObject) => [...walkBlocks(o.script)].find((b) => b.t === 'series')
    expect(series(chars[0])).toMatchObject({ battles: 7, team: 3, wins: 'ex-tower-wins', bosses: [{ trainer: 'ex-frontier-tower-silver', at: 35 }, { trainer: 'ex-frontier-tower-gold', at: 70 }] })
    expect([chars[1].script, series(chars[2])]).toEqual([[], expect.objectContaining({ double: true, team: 4, wins: 'ex-tower-wins-double' })])
    expect([variables['ex-battle-points'], switches['ex-silver']]).toEqual(['Battle Points', 'Silver Ability Symbol'])
    const shop = (o: CharacterObject) => o.script.find((b) => b.t === 'shop')
    expect(shop(told)).toMatchObject({ items: ['decor_lamp'], points: { id: 'ex-battle-points', cost: { decor_lamp: 16 } } })
    expect(shop(maps[corner].objects[1] as CharacterObject)).toMatchObject({ items: ['item_tonic'] })
  })
})
