/** Runs the importer on a ZIP or folder and prints a summary: npm run import:expansion -- <path> */
import { readFileSync } from 'node:fs'
import { importExpansion } from '../src/import/expansion'
import { folderSource } from '../src/import/node-source'
import { zipSource } from '../src/import/zip-source'

const path = process.argv[2]
const src = path.endsWith('.zip') ? zipSource(new Uint8Array(readFileSync(path))) : folderSource(path)
const t = Date.now()
const { pack, files } = await importExpansion(src)
const n = (o: object) => Object.keys(o).length
console.log(JSON.stringify({ version: pack.version, hash: pack.hash, species: n(pack.species), characters: n(pack.characters), trainers: n(pack.trainers), items: n(pack.items), files: files.size, mb: +([...files.values()].reduce((a, b) => a + b.length, 0) / 1e6).toFixed(1), seconds: (Date.now() - t) / 1000 }, null, 1))
console.log(pack.notes.join('\n'))
