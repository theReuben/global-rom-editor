/** Overworld walkers (9 frames of 16×32) and 64×64 battle portraits. */
import { hex, mix, limb, oval, poly, Px, ramp, sculpt, type RGB, type Shape } from './px'

const HEAD = {
  down: ['....OOOOOOOO....', '...OHHHHHHHHO...', '..OHhhHHHHHHHO..', '..OHhHHHHHHHHO..', '.OHHHHHHHHHHHHO.', '.OHHHHHHHHHHHHO.', '.OHHSHHSSHHSHHO.', '.OHSSSSSSSSSSHO.', '.OSSESSSSSSESSO.', '..OSESSSSSSESO..', '..OSSSSSSSSSSO..', '...OSSSssSSSO...'],
  up: ['....OOOOOOOO....', '...OHHHHHHHHO...', '..OHhhHHHHHHHO..', '..OHhHHHHHHHHO..', '.OHHHHHHHHHHHHO.', '.OHHHHHHHHHHHHO.', '.OHHHHHHHHHHHHO.', '.OHHHHHHHHHHHHO.', '.OSHHHHHHHHHHSO.', '..OHHHHHHHHHHO..', '..OdHHHHHHHHdO..', '...OddHHHHddO...'],
  left: ['....OOOOOOOO....', '...OHHHHHHHHO...', '..OHhhHHHHHHHO..', '..OHhHHHHHHHHHO.', '.OHHHHHHHHHHHHO.', '.OHHHHHHHHHHHHO.', '.OHSSHHHHHHHHHO.', '.OSSSSSHHSHHHHO.', '.OSESSSSHSSHHHO.', '..OESSSSSsSHHO..', '..OSSSSSSSHHO...', '...OSSSSSSOO....'],
}
const BODY = {
  down: ['...OTTTTTTTTO...', '..OTTTTTTTTTTO..', '..OTuTTTTTTuTO..', '..OSOTTTTTTOSO..', '..OSOuuuuuuOSO..'],
  up: ['...OTTTTTTTTO...', '..OTTTTTTTTTTO..', '..OTuTTTTTTuTO..', '..OSOTTTTTTOSO..', '..OSOuuuuuuOSO..'],
  left: ['....OTTTTTTO....', '...OTTTTTTTTO...', '...OTTTuTTTTO...', '...OTTTSOTTTO...', '...OuuuSOuuuO...'],
}
const LEGS = {
  down: [
    ['...OPPPPPPPPO...', '....OPPPPPPO....', '....OPPOOPPO....', '....OBBOOBBO....', '.....OO..OO.....'],
    ['...OPPPPPPPPO...', '....OPPPPPPO....', '....OPPOOBBO....', '....OBBO.OO.....', '.....OO.........'],
  ],
  left: [
    ['....OPPPPPPO....', '....OPPPPPPO....', '....OPPPPPPO....', '....OBBBBBO.....', '.....OOOOO......'],
    ['....OPPPPPPO....', '...OPPPOPPPO....', '..OBBPO.OPBBO...', '..OBBO...OBBO...', '...OO.....OO....'],
    ['....OPPPPPPO....', '....OPPPPPPO....', '....OPPBBPO.....', '....OBBBBBO.....', '.....OOOOO......'],
  ],
}
const flip = (r: string[]) => r.map((s) => [...s].reverse().join(''))

interface Look {
  hair: string; skin?: string; top: string; legs: string; shoes?: string
  cap?: string; long?: boolean; bun?: boolean; bald?: boolean; dress?: boolean; coat?: string; cross?: string; beard?: boolean; bag?: string
}

type View = 'down' | 'up' | 'left'
function frame(l: Look, view: View, step: 0 | 1 | 2): Px {
  const p = new Px(16, 32)
  const hair = hex(l.hair), skin = hex(l.skin ?? '#f8d0a8'), top = hex(l.top), legs = hex(l.legs)
  const shade = (c: RGB) => mix(c, [56, 32, 88], 0.28)
  const lift = (c: RGB) => mix(c, [255, 250, 230], 0.4)
  const pal: Record<string, RGB | string> = {
    O: '#403448', H: hair, h: lift(hair), d: shade(hair), S: skin, s: shade(skin), E: '#302840',
    T: top, u: shade(top), P: legs, B: l.shoes ?? '#584048', C: l.cap ?? '#ffffff', c: l.cap ? shade(hex(l.cap)) : '#ffffff', i: l.cap ? lift(hex(l.cap)) : '#ffffff',
    W: l.coat ?? '#ffffff', w: l.coat ? shade(hex(l.coat)) : '#ffffff', X: l.cross ?? '#ffffff', G: l.bag ?? '#ffffff', g: l.bag ? shade(hex(l.bag)) : '#ffffff',
  }
  const y = 10 + (step ? 1 : 0)
  const legSet = view === 'left' ? LEGS.left[step] : step === 0 ? LEGS.down[0] : step === 1 ? LEGS.down[1] : flip(LEGS.down[1])
  p.art(legSet, pal, 0, 27)
  if (l.long && view !== 'up') p.art(['.OHO........OHO.', '.OHO........OHO.', '.OdO........OdO.', '..O..........O..'], pal, view === 'left' ? 1 : 0, y + 11)
  p.art(BODY[view], pal, 0, y + 12)
  if (l.dress) p.art(view === 'left' ? ['...OTTTTTTTTO...', '..OTTTTTTTTTTO..', '..OuuuuuuuuuuO..'] : ['...OTTTTTTTTO...', '..OTTTTTTTTTTO..', '..OuuuuuuuuuuO..'], pal, 0, 27 + (step ? 0 : 0))
  if (l.coat) {
    if (view === 'down') p.art(['...OWWuTTuWWO...', '..OWWWTTTTWWWO..', '..OWwWWTTWWwWO..', '..OSOWWTTWWOSO..', '..OSOWWTTWWOSO..', '...OWWWOOWWWO...', '...OwwwOOwwwO...'], pal, 0, y + 12)
    else p.art(view === 'up' ? ['...OWWWWWWWWO...', '..OWWWWWWWWWWO..', '..OWwWWWWWWwWO..', '..OSOWWWWWWOSO..', '..OSOWWWWWWOSO..', '...OWWWWWWWWO...', '...OwwwwwwwwO...'] : ['....OWWWWWWO....', '...OWWWWWWWWO...', '...OWWWwWWWWO...', '...OWWWSOWWWO...', '...OWWWSOWWWO...', '...OWWWWWWWWO...', '...OwwwwwwwwO...'], pal, 0, y + 12)
  }
  if (l.bag && view !== 'down') p.art(view === 'up' ? ['.OGGGGGGO.', '.OGgGGgGO.', '.OGGGGGGO.', '.OggggggO.', '..OOOOOO..'] : ['OOO', 'GGO', 'GGO', 'ggO', 'OO.'], pal, view === 'up' ? 3 : 10, y + 12)
  p.art(HEAD[view], pal, 0, y)
  if (l.long && view === 'up') p.art(['..OHHHHHHHHHHO..', '..OHHHHHHHHHHO..', '...OddddddddO...', '....OOOOOOOO....'], pal, 0, y + 11)
  if (l.bun) p.art(['.OOO.', 'OHhHO', 'OHHHO'], pal, view === 'left' ? 8 : 5.5, y - 2)
  if (l.bald) p.art(view === 'up' ? ['....OOOOOOOO....', '...OSSSSSSSSO...', '..OSSSSSSSSSSO..', '..OSSSSSSSSSSO..', '.OSSSSSSSSSSSSO.'] : ['....OOOOOOOO....', '...OSSSSSSSSO...', '..OSSSSSSSSSSO..', '..OSSSSSSSSSSO..', '.OSSSSSSSSSSSSO.', '.OHSSSSSSSSSSHO.', '.OHSSSSSSSSSSHO.'], pal, 0, y)
  if (l.beard && view !== 'up') p.art(view === 'down' ? ['..OHSSSSSSSSHO..', '..OHHHSSSSHHHO..', '...OHHHHHHHHO...', '....OHHHHHHO....'] : ['..OSSSSSSSHHO...', '..OHHHHSSHHO....', '...OHHHHHHO.....'], pal, 0, y + 9)
  if (l.cap) {
    if (view === 'down') p.art(['....OOOOOOOO....', '...OCCCCCCCCO...', '..OCiiCCCCCCCO..', '..OCiCCXXCCCCO..', '.OCCCCXXXXCCCCO.', '.OccccccccccccO.', '..OOOOOOOOOOOO..'], pal, 0, y)
    if (view === 'up') p.art(['....OOOOOOOO....', '...OCCCCCCCCO...', '..OCiiCCCCCCCO..', '..OCiCCCCCCCCO..', '.OCCCCCCCCCCCCO.', '.OccccccccccccO.'], pal, 0, y)
    if (view === 'left') p.art(['....OOOOOOOO....', '...OCCCCCCCCO...', '..OCiiCCCCCCCO..', '..OCiCCCCCCCCCO.', '.OCCCCCCCCCCCCO.', 'OcccccccCCCCCCO.', '.OOOOOOO........'], pal, 0, y)
  }
  if (l.cross && !l.cap && view === 'down') p.art(['.OOOOOO.', 'OWWXXWWO', 'OWXXXXWO', '.OOOOOO.'], { ...pal, W: '#ffffff' }, 4, y - 1)
  return p
}

export const LOOKS: Record<string, Look> = {
  hero: { hair: '#584038', top: '#f07060', legs: '#486090', cap: '#e85848', cross: '#ffffff', bag: '#f0c860' },
  heroine: { hair: '#a05838', top: '#58b0a8', legs: '#f4f0f8', long: true, cap: '#58b0a8', cross: '#ffffff', bag: '#f08888' },
  mom: { hair: '#805040', top: '#f0a0a8', legs: '#f0a0a8', dress: true, bun: true },
  professor: { hair: '#c8c0c8', top: '#709070', legs: '#786858', coat: '#f8f8fc', beard: true },
  boy: { hair: '#383858', top: '#f8d060', legs: '#5878b0' },
  girl: { hair: '#e8b858', top: '#e888b8', legs: '#e888b8', dress: true, long: true },
  youngster: { hair: '#785038', top: '#68a8e0', legs: '#c8a878', cap: '#f8d060', cross: '#e87048' },
  nurse: { hair: '#f090a8', top: '#f8f8fc', legs: '#f8f8fc', dress: true, bun: true, cross: '#f05068' },
  clerk: { hair: '#604838', top: '#4878c8', legs: '#404058', cap: '#4878c8', cross: '#f8e070' },
  elder: { hair: '#e0dce4', top: '#a88868', legs: '#686070', bald: true, beard: true },
  hiker: { hair: '#604030', top: '#b87848', legs: '#688058', beard: true, cap: '#88a060', cross: '#88a060', bag: '#a85848' },
  rival: { hair: '#d87838', top: '#7060b0', legs: '#383848' },
}

/** Things in the way, 16×16. */
export function obstacles(): Record<string, Px> {
  const rock = (c: string) => sculpt(16, 16, [oval(8, 9.5, 6.8, 5.6, ramp(c)), oval(6.5, 6.5, 4.4, 3.4, ramp(c))])
  return {
    'characters/sapling.png': sculpt(16, 16, [limb(8, 15, 1.6, 8, 9, 1.4, ramp('#98683c')), oval(5, 9, 4, 3.4, ramp('#58a858')), oval(11, 9, 4, 3.4, ramp('#58a858')), oval(8, 5, 4.8, 4, ramp('#70c060'))]),
    'characters/crackedrock.png': rock('#b89878').rect(7, 4, 1, 3, '#584038').rect(8, 7, 1, 3, '#584038').rect(6, 9, 2, 1, '#584038').rect(9, 10, 1, 3, '#584038').rect(10, 6, 2, 1, '#584038'),
    'characters/boulder.png': sculpt(16, 16, [oval(8, 8.2, 7, 6.8, ramp('#9098a0'))]),
  }
}

export function people(): Record<string, Px> {
  const out: Record<string, Px> = {}
  for (const [id, look] of Object.entries(LOOKS)) {
    const sheet = new Px(144, 32)
    const order: [View, 0 | 1 | 2][] = [['down', 0], ['up', 0], ['left', 0], ['down', 1], ['down', 2], ['up', 1], ['up', 2], ['left', 1], ['left', 2]]
    order.forEach(([v, s], i) => sheet.blit(frame(look, v, s), i * 16, 0))
    out[`characters/${id}.png`] = sheet
  }
  return out
}

/** Larger, shaded version of the same look for battle introductions. */
function portrait(l: Look, back = false): Px {
  const skin = ramp(l.skin ?? '#f8d0a8'), hair = ramp(l.hair), top = ramp(l.coat ?? l.top), under = ramp(l.top), legs = ramp(l.dress ? (l.skin ?? '#f8d0a8') : l.legs), shoe = ramp(l.shoes ?? '#685058')
  const s: Shape[] = []
  if (l.long) s.push(oval(32, 24, 11.5, 14, hair))
  if (l.bun) s.push(oval(32, 4.5, 5, 4.5, hair))
  s.push(limb(27, 44, 4, 25, 57, 3.2, legs), limb(37, 44, 4, 39, 57, 3.2, legs), oval(24, 60, 5, 2.8, shoe), oval(40, 60, 5, 2.8, shoe))
  s.push(limb(24, 30, 3.6, 17, 42, 2.8, top), oval(16.5, 44, 3, 3, skin))
  if (l.dress) s.push(poly(top, [26, 30], [38, 30], [45, 52], [19, 52]))
  s.push(poly(top, [24, 27], [40, 27], [41, 47], [23, 47]))
  if (l.coat) s.push(poly(under, [29, 28], [35, 28], [34, 46], [30, 46]))
  s.push(back ? limb(40, 30, 3.6, 49, 24, 2.8, top) : limb(40, 30, 3.6, 46, 41, 2.8, top), back ? oval(50, 22, 3, 3, skin) : oval(47, 43, 3, 3, skin))
  if (l.bag && back) s.push(oval(31, 37, 8, 8, ramp(l.bag)))
  if (!back) {
    s.push(oval(32, 18, 10, 10, skin))
    if (l.beard) s.push(oval(32, 25, 7, 5, hair))
    if (!l.bald) s.push(oval(32, 11.5, 11, 7.5, hair), poly(hair, [21, 11], [27, 13], [23, 21]), poly(hair, [43, 11], [37, 13], [41, 21]))
    else s.push(oval(22.5, 18, 2.5, 4, hair), oval(41.5, 18, 2.5, 4, hair))
  } else s.push(oval(32, 16, 11, 11, hair))
  if (l.cap) { s.push(oval(32, 9.5, 11.5, 7.5, ramp(l.cap))); if (!back) s.push(oval(32, 14, 11, 2.6, ramp(l.cap))) }
  const p = sculpt(64, 64, s)
  if (!back) {
    for (const x of [27, 36]) p.rect(x, 17, 2, 4, '#302840').set(x, 17, '#ffffff')
    if (!l.beard) p.rect(30, 24, 4, 1, '#b06858')
    if (l.cross && (l.cap || l.dress)) p.art(['.#.', '###', '.#.'], { '#': l.cross }, 31, l.cap ? 7 : 5)
  }
  return p
}
export function trainers(): Record<string, Px> {
  const out: Record<string, Px> = {}
  for (const [id, look] of Object.entries(LOOKS)) out[`trainers/${id}.png`] = portrait(look)
  out['trainers/hero-back.png'] = portrait(LOOKS.hero, true)
  out['trainers/heroine-back.png'] = portrait(LOOKS.heroine, true)
  return out
}
