import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  audioAssetManifest,
  musicStateForSnapshot,
  soundForSymbol,
  type AudioGameSnapshot,
} from '../src/audioDirector'

describe('audio asset manifest', () => {
  it('points every cue at a deployed audio asset', () => {
    const files = Object.values(audioAssetManifest).flatMap((cue) => cue.files)
    expect(files.length).toBeGreaterThan(30)
    for (const file of files) {
      expect(file).toMatch(/^\/assets\/audio\/sfx\/.+\.mp3$/)
      expect(existsSync(join(process.cwd(), 'public', file))).toBe(true)
    }
  })

  it('maps every Symbol to its own signature', () => {
    expect(['Wave', 'Leaf', 'Moon', 'Flame', 'Sun'].map(soundForSymbol)).toEqual([
      'symbolWave',
      'symbolLeaf',
      'symbolMoon',
      'symbolFlame',
      'symbolSun',
    ])
  })
})

describe('adaptive music state', () => {
  const playing: AudioGameSnapshot = {
    status: 'playing',
    scores: [8, 11],
    round: 3,
    roundLimit: 8,
    endTriggered: false,
    hasPending: false,
  }

  it('uses lobby music before the match and silence after it', () => {
    expect(musicStateForSnapshot({ ...playing, status: 'lobby' })).toEqual({
      scene: 'lobby', tension: false, endgame: false,
    })
    expect(musicStateForSnapshot({ ...playing, status: 'finished' })).toEqual({
      scene: 'off', tension: false, endgame: false,
    })
  })

  it('adds tension and endgame overlays from gameplay state', () => {
    expect(musicStateForSnapshot({ ...playing, hasPending: true })).toEqual({
      scene: 'gameplay', tension: true, endgame: false,
    })
    expect(musicStateForSnapshot({ ...playing, scores: [15, 11] })).toEqual({
      scene: 'gameplay', tension: false, endgame: true,
    })
    expect(musicStateForSnapshot({ ...playing, round: 8 })).toEqual({
      scene: 'gameplay', tension: false, endgame: true,
    })
    expect(musicStateForSnapshot({ ...playing, round: 8, hasPending: true })).toEqual({
      scene: 'gameplay', tension: false, endgame: true,
    })
  })
})
