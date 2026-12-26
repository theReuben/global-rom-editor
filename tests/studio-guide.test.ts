import { describe, expect, it } from 'vitest'
import { addBuilding, brush, rectCells } from '../src/engine/build'
import { blankProject, starterProject } from '../src/starter'
import { readFileSync } from 'node:fs'
import { downloadUrl, systemOf } from '../src/studio/Downloads'
import { GUIDE, nextStep, painted, type GuideFlags } from '../src/studio/guide-steps'

const none: GuideFlags = { skipped: [] }, now = (p: Parameters<typeof nextStep>[0], f = none) => nextStep(p, f)?.id

describe('the first-game guide', () => {
  it('starts with nothing done, and moves on as each thing is made', () => {
    const p = blankProject('Test'), m = p.maps.firsttown
    expect(GUIDE.filter((s) => s.done(p, none))).toEqual([])
    expect(now(p)).toBe('path')
    brush(p, m, 'outdoors', 'path', rectCells(5, 8, 5, 1))
    expect(painted(p, 'path')).toBe(5)
    expect(now(p)).toBe('house')
    const s = p.tilesets.outdoors.stamps.find((x) => x.id === 'redhouse')!
    addBuilding(p, m, 0, s, 8, 3, s.interior ?? null)
    expect(now(p)).toBe('person')
    const who = { kind: 'character' as const, id: 'a', name: 'A', x: 6, y: 9, sprite: 'girl', dir: 'down' as const, movement: 'still' as const, script: [{ t: 'say' as const, text: 'Hello!' }] as any[], trainer: null, showIf: null }
    m.objects.push(who)
    expect(now(p)).toBe('person')
    who.script[0].text = 'Take this!'
    expect(now(p)).toBe('gift')
    who.script.push({ t: 'givePokemon', species: Object.keys(p.species)[0], level: 5 })
    expect(now(p)).toBe('grass')
    brush(p, m, 'outdoors', 'tallgrass', rectCells(4, 11, 3, 2))
    expect(now(p)).toBe('wild')
    m.encounters.list.push({ species: Object.keys(p.species)[0], min: 3, max: 5, weight: 30 })
    expect(now(p)).toBe('play')
    expect(now(p, { skipped: [], played: true })).toBe('share')
    expect(now(p, { skipped: [], played: true, shared: true })).toBeUndefined()
  })
  it('lets any step be skipped', () => {
    expect(now(blankProject('Test'), { skipped: ['path', 'house'] })).toBe('person')
  })
  it('points at things the starter art has', () => {
    const p = starterProject('Test')
    expect(p.tilesets.outdoors.terrains.map((t) => t.id)).toEqual(expect.arrayContaining(['path', 'tallgrass']))
    expect(p.tilesets.outdoors.stamps.some((s) => s.id === 'redhouse' && s.door)).toBe(true)
    expect(Object.keys(p.characters).some((c) => c !== p.start.sprite)).toBe(true)
  })
})

describe('download links', () => {
  it('use the names the installers are built with', () => {
    const yml = readFileSync('electron-builder.yml', 'utf8'), notes = readFileSync('.github/release-notes.md', 'utf8')
    for (const n of ['Game-Studio-Windows', 'Game-Studio-Mac-', 'Game-Studio-Linux']) { expect(yml).toContain(n); expect(notes).toContain(n) }
    expect(downloadUrl('a.exe', '1.2.3')).toBe('https://github.com/theReuben/global-rom-editor/releases/download/v1.2.3/a.exe')
  })
  it('pick out the visitor\'s system', () => {
    expect(systemOf('Mozilla/5.0 (Windows NT 10.0; Win64; x64)')).toBe('win')
    expect(systemOf('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)')).toBe('mac')
    expect(systemOf('Mozilla/5.0 (X11; Linux x86_64)')).toBe('linux')
    expect(systemOf('Mozilla/5.0 (Linux; Android 14; Pixel 8) Mobile')).toBeNull()
    expect(systemOf('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)')).toBeNull()
  })
})
