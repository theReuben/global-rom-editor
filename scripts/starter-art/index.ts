/** Regenerates every picture in the starter pack: `npm run art`. */
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { indoors, outdoors } from './tiles'
import { obstacles, people, trainers } from './people'
import { creatures } from './creatures'
import { icons } from './icons'
import type { Px } from './px'

const out = join(dirname(fileURLToPath(import.meta.url)), '../../src/starter')
const save = (path: string, img: Px) => {
  const file = join(out, 'assets', path)
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, img.png())
}
const sets = [outdoors(), indoors()]
for (const t of sets) save(t.json.image, t.sheet)
writeFileSync(join(out, 'tilesets.json'), JSON.stringify(Object.fromEntries(sets.map((t) => [t.json.id, t.json]))))
let n = sets.length
for (const group of [people(), obstacles(), trainers(), creatures(), icons()]) for (const [path, img] of Object.entries(group)) { save(path, img); n++ }
console.log(`${n} images written`)
