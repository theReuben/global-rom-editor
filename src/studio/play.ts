/** Opens and closes the test window from anywhere. */
import { useSyncExternalStore } from 'react'
export interface Test { from?: { map: string; x: number; y: number }; nonce: number }
let test: Test | null = null
const subs = new Set<() => void>()
const put = (t: Test | null) => { test = t; subs.forEach((f) => f()) }
export const playFrom = (from?: Test['from']) => put({ from, nonce: Date.now() })
export const stopPlaying = () => put(null)
export const useTest = () => useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f) } }, () => test)
