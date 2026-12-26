import { useEffect, useRef, useState } from 'react'
import { Game } from '../engine/game'
import { VIEWS } from '../engine/project'
import { fitCanvas } from '../player/fit'
import { studio } from './store'
import { stopPlaying, useTest } from './play'
import { Button, IconButton, toast } from './ui'

export function TestWindow() {
  const test = useTest()
  return test ? <Player key={test.nonce} from={test.from} /> : null
}
function Player({ from }: { from?: { map: string; x: number; y: number } }) {
  const box = useRef<HTMLDivElement>(null), canvas = useRef<HTMLCanvasElement>(null)
  const [run, setRun] = useState(0)
  const help = useRef({ ghost: false, calm: false }), [on, setOn] = useState(help.current)
  const flip = (k: 'ghost' | 'calm') => { help.current[k] = !help.current[k]; setOn({ ...help.current }); canvas.current?.focus() }
  useEffect(() => {
    const { project, assets } = studio()
    const back = document.activeElement as HTMLElement | null
    const key = `test:${project.id}`
    const undoFit = fitCanvas(canvas.current!, box.current!, VIEWS[project.view])
    const game = new Game(project, assets, canvas.current!, {
      from, testParty: !!from, testing: help.current, loud: true,
      save: { read: async () => JSON.parse(sessionStorage.getItem(key) ?? 'null') as unknown, write: async (s) => sessionStorage.setItem(key, JSON.stringify(s)) },
      onQuit: stopPlaying,
      onError: (e) => { stopPlaying(); toast(`The game stopped: ${e instanceof Error ? e.message : e}`, { tone: 'error' }) },
    })
    window.__game = game
    canvas.current!.focus()
    game.start()
    return () => { game.stop(); undoFit(); back?.focus?.() }
  }, [run])
  return <div className="test" role="dialog" aria-modal="true" aria-label="Test your game">
    <header><strong>Testing</strong><span className="keys"><kbd>Arrows</kbd> move <kbd>Z</kbd> talk or choose <kbd>X</kbd> back <kbd>Esc</kbd> menu <kbd>Shift</kbd> run</span><span className="spring" /><Button small aria-pressed={on.ghost} look={on.ghost ? 'primary' : 'plain'} title="Go through walls, water and people" onClick={() => flip('ghost')}>Walk anywhere</Button><Button small aria-pressed={on.calm} look={on.calm ? 'primary' : 'plain'} title="Trainers and wild Pokémon leave you alone" onClick={() => flip('calm')}>No battles</Button><Button small icon="undo" onClick={(e) => { e.currentTarget.blur(); setRun(run + 1) }}>Restart</Button><IconButton icon="x" label="Stop testing" onClick={stopPlaying} /></header>
    <div className="screen" ref={box}><canvas ref={canvas} tabIndex={0} aria-label="Game screen" /></div>
  </div>
}
