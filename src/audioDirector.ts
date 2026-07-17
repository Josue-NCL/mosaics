import { Howl, Howler } from 'howler'
import {
  getSoundEnabled as getLegacySoundEnabled,
  playSound as playLegacySound,
  setSoundEnabled as setLegacySoundEnabled,
  unlockAudio as unlockLegacyAudio,
  type SoundName as LegacySoundName,
} from './audio'

export type AudioPreferences = {
  sfxEnabled: boolean
  musicEnabled: boolean
  sfxVolume: number
  musicVolume: number
}

export type AudioSymbol = 'Wave' | 'Leaf' | 'Moon' | 'Flame' | 'Sun'
export type SoundName =
  | LegacySoundName
  | 'titleAwakening'
  | 'invalid'
  | 'convert'
  | 'gameStart'
  | 'marketRefill'
  | 'patternReady'
  | 'allianceBonus'
  | 'roundTransition'
  | 'resolveSuccess'
  | 'resolveBlocked'
  | 'resolveCancelled'
  | 'resolveReversed'
  | 'symbolWave'
  | 'symbolLeaf'
  | 'symbolMoon'
  | 'symbolFlame'
  | 'symbolSun'

export type MusicState = {
  scene: 'off' | 'lobby' | 'gameplay'
  tension: boolean
  endgame: boolean
}

export type AudioGameSnapshot = {
  status: 'lobby' | 'playing' | 'finished'
  scores: number[]
  round: number
  roundLimit: number | null
  endTriggered: boolean
  hasPending: boolean
}

type CueConfig = {
  files: readonly string[]
  gain: number
  cooldownMs?: number
  playbackVariation?: number
  duck?: { level: number; durationMs: number }
}

type MusicTrackName = 'lobby' | 'gameplay' | 'tension' | 'endgame'
type MusicTrack = {
  howl: Howl
  soundId?: number
  desiredGain: number
  stopTimer?: ReturnType<typeof setTimeout>
}

const STORAGE_KEY = 'mosaic-audio-preferences-v2'
const LEGACY_STORAGE_KEY = 'mosaic-sound-enabled'
const UNLOCK_TIMEOUT_MS = 1200

export const DEFAULT_AUDIO_PREFERENCES: AudioPreferences = {
  sfxEnabled: true,
  musicEnabled: true,
  sfxVolume: 0.55,
  musicVolume: 0.2,
}

const SFX_ROOT = '/assets/audio/sfx'

export const audioAssetManifest: Record<SoundName, CueConfig> = {
  titleAwakening: {
    files: [`${SFX_ROOT}/title-awakening.mp3`],
    gain: 1.12,
    cooldownMs: 1800,
    duck: { level: 0.2, durationMs: 3400 },
  },
  cardPick: { files: [`${SFX_ROOT}/card-pick-a.mp3`, `${SFX_ROOT}/card-pick-b.mp3`], gain: 0.72, cooldownMs: 42, playbackVariation: 0.025 },
  cardDrop: { files: [`${SFX_ROOT}/card-drop.mp3`], gain: 0.78, cooldownMs: 50, playbackVariation: 0.018 },
  cardLift: { files: [`${SFX_ROOT}/card-lift.mp3`], gain: 0.78, cooldownMs: 60, playbackVariation: 0.018 },
  cardLand: { files: [`${SFX_ROOT}/card-land-a.mp3`, `${SFX_ROOT}/card-land-b.mp3`], gain: 0.9, cooldownMs: 60, playbackVariation: 0.015 },
  action: { files: [`${SFX_ROOT}/action.mp3`], gain: 1, cooldownMs: 220, duck: { level: 0.5, durationMs: 1150 } },
  reaction: { files: [`${SFX_ROOT}/reaction.mp3`], gain: 1.12, cooldownMs: 180, duck: { level: 0.42, durationMs: 1200 } },
  score: { files: [`${SFX_ROOT}/score.mp3`], gain: 1.15, cooldownMs: 500, duck: { level: 0.3, durationMs: 2600 } },
  tick: { files: [`${SFX_ROOT}/tick.mp3`], gain: 0.85, cooldownMs: 400 },
  turn: { files: [`${SFX_ROOT}/turn.mp3`], gain: 0.9, cooldownMs: 400 },
  join: { files: [`${SFX_ROOT}/join.mp3`], gain: 1.05, cooldownMs: 500 },
  victory: { files: [`${SFX_ROOT}/victory.mp3`], gain: 1.15, cooldownMs: 1000, duck: { level: 0.18, durationMs: 4800 } },
  defeat: { files: [`${SFX_ROOT}/defeat.mp3`], gain: 1.05, cooldownMs: 1000, duck: { level: 0.22, durationMs: 3600 } },
  disconnect: { files: [`${SFX_ROOT}/disconnect.mp3`], gain: 1.1, cooldownMs: 700 },
  error: { files: [`${SFX_ROOT}/error.mp3`], gain: 0.9, cooldownMs: 250 },
  invalid: { files: [`${SFX_ROOT}/card-invalid.mp3`], gain: 0.82, cooldownMs: 150 },
  convert: { files: [`${SFX_ROOT}/symbol-convert.mp3`], gain: 1.02, cooldownMs: 300, duck: { level: 0.66, durationMs: 900 } },
  gameStart: { files: [`${SFX_ROOT}/game-start.mp3`], gain: 1.08, cooldownMs: 1200, duck: { level: 0.35, durationMs: 2200 } },
  marketRefill: { files: [`${SFX_ROOT}/market-refill.mp3`], gain: 0.86, cooldownMs: 450 },
  patternReady: { files: [`${SFX_ROOT}/pattern-ready.mp3`], gain: 1.12, cooldownMs: 700 },
  allianceBonus: { files: [`${SFX_ROOT}/alliance-bonus.mp3`], gain: 1.1, cooldownMs: 800, duck: { level: 0.55, durationMs: 1700 } },
  roundTransition: { files: [`${SFX_ROOT}/round-transition.mp3`], gain: 1, cooldownMs: 700 },
  resolveSuccess: { files: [`${SFX_ROOT}/resolve-success.mp3`], gain: 1.08, cooldownMs: 250 },
  resolveBlocked: { files: [`${SFX_ROOT}/resolve-blocked.mp3`], gain: 1.02, cooldownMs: 250 },
  resolveCancelled: {
    files: [`${SFX_ROOT}/counterspell-cancelled.mp3`],
    gain: 1.12,
    cooldownMs: 350,
    duck: { level: 0.18, durationMs: 2800 },
  },
  resolveReversed: { files: [`${SFX_ROOT}/resolve-reversed.mp3`], gain: 1.16, cooldownMs: 250 },
  symbolWave: { files: [`${SFX_ROOT}/symbol-wave.mp3`], gain: 1.12, cooldownMs: 160 },
  symbolLeaf: { files: [`${SFX_ROOT}/symbol-leaf.mp3`], gain: 1.05, cooldownMs: 160 },
  symbolMoon: { files: [`${SFX_ROOT}/symbol-moon.mp3`], gain: 1.22, cooldownMs: 160 },
  symbolFlame: { files: [`${SFX_ROOT}/symbol-flame.mp3`], gain: 0.95, cooldownMs: 160 },
  symbolSun: { files: [`${SFX_ROOT}/symbol-sun.mp3`], gain: 1.02, cooldownMs: 160 },
}

const MUSIC_ASSETS: Record<MusicTrackName, string> = {
  lobby: '/assets/audio/music/lobby-loop.mp3',
  gameplay: '/assets/audio/music/gameplay-loop.mp3',
  tension: `${SFX_ROOT}/tension-loop.mp3`,
  endgame: `${SFX_ROOT}/endgame-loop.mp3`,
}

const LEGACY_FALLBACK: Record<SoundName, LegacySoundName> = {
  titleAwakening: 'turn',
  cardPick: 'cardPick', cardDrop: 'cardDrop', cardLift: 'cardLift', cardLand: 'cardLand',
  action: 'action', reaction: 'reaction', score: 'score', tick: 'tick', turn: 'turn', join: 'join',
  victory: 'victory', defeat: 'defeat', disconnect: 'disconnect', error: 'error', invalid: 'error',
  convert: 'action', gameStart: 'turn', marketRefill: 'cardDrop', patternReady: 'score', allianceBonus: 'score',
  roundTransition: 'turn', resolveSuccess: 'action', resolveBlocked: 'reaction', resolveCancelled: 'reaction',
  resolveReversed: 'reaction', symbolWave: 'cardLand', symbolLeaf: 'cardLand', symbolMoon: 'cardLand',
  symbolFlame: 'cardLand', symbolSun: 'cardLand',
}

let preferences = { ...DEFAULT_AUDIO_PREFERENCES }
let preferencesLoaded = false
let audioUnlocked = false
let unlockPromise: Promise<void> | null = null
let duckTimer: ReturnType<typeof setTimeout> | undefined
let musicDuckLevel = 1
let requestedMusic: MusicState = { scene: 'lobby', tension: false, endgame: false }
const lastPlayedAt = new Map<SoundName, number>()
const sfxPlayers = new Map<string, Howl>()
const musicTracks = new Map<MusicTrackName, MusicTrack>()

function isBrowser(): boolean {
  return typeof window !== 'undefined'
}

function clampVolume(value: number): number {
  return Math.max(0, Math.min(1, Number.isFinite(value) ? value : 0))
}

export function getAudioPreferences(): AudioPreferences {
  if (preferencesLoaded || !isBrowser()) return { ...preferences }
  preferencesLoaded = true
  try {
    const stored = window.localStorage.getItem(STORAGE_KEY)
    if (stored) {
      const parsed = JSON.parse(stored) as Partial<AudioPreferences>
      preferences = {
        sfxEnabled: parsed.sfxEnabled ?? true,
        musicEnabled: parsed.musicEnabled ?? true,
        sfxVolume: clampVolume(parsed.sfxVolume ?? DEFAULT_AUDIO_PREFERENCES.sfxVolume),
        musicVolume: clampVolume(parsed.musicVolume ?? DEFAULT_AUDIO_PREFERENCES.musicVolume),
      }
    } else if (!getLegacySoundEnabled() || window.localStorage.getItem(LEGACY_STORAGE_KEY) === 'false') {
      preferences = { ...preferences, sfxEnabled: false, musicEnabled: false }
    }
  } catch {
    preferences = { ...DEFAULT_AUDIO_PREFERENCES }
  }
  return { ...preferences }
}

export function setAudioPreferences(next: AudioPreferences): void {
  preferences = {
    sfxEnabled: Boolean(next.sfxEnabled),
    musicEnabled: Boolean(next.musicEnabled),
    sfxVolume: clampVolume(next.sfxVolume),
    musicVolume: clampVolume(next.musicVolume),
  }
  preferencesLoaded = true
  setLegacySoundEnabled(preferences.sfxEnabled)
  if (isBrowser()) {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(preferences))
    } catch {
      // In-memory settings still work when storage is unavailable.
    }
  }
  updateMix()
}

export function getSoundEnabled(): boolean {
  const current = getAudioPreferences()
  return current.sfxEnabled || current.musicEnabled
}

export function setSoundEnabled(enabled: boolean): void {
  const current = getAudioPreferences()
  setAudioPreferences({ ...current, sfxEnabled: enabled, musicEnabled: enabled })
}

function updateMix(): void {
  const current = getAudioPreferences()
  for (const player of sfxPlayers.values()) player.mute(!current.sfxEnabled)
  applyMusicState(220)
}

function prepareMusicTracks(): void {
  if (!isBrowser()) return
  for (const [name, path] of Object.entries(MUSIC_ASSETS) as Array<[MusicTrackName, string]>) {
    if (musicTracks.has(name)) continue
    const howl = new Howl({
      src: [path],
      html5: false,
      loop: true,
      preload: true,
      volume: 0,
      onfade: publishAudioDebugState,
      onload: publishAudioDebugState,
      onplay: publishAudioDebugState,
      onstop: publishAudioDebugState,
    })
    musicTracks.set(name, { howl, desiredGain: 0 })
  }
  publishAudioDebugState()
}

function getSfxPlayer(path: string): Howl | null {
  if (!isBrowser()) return null
  const existing = sfxPlayers.get(path)
  if (existing) return existing
  const player = new Howl({
    src: [path],
    preload: true,
    pool: 4,
    volume: 1,
    onload: publishAudioDebugState,
    onplay: publishAudioDebugState,
    onstop: publishAudioDebugState,
  })
  sfxPlayers.set(path, player)
  return player
}

function prepareSfx(): void {
  if (!isBrowser()) return
  const paths = [...new Set(Object.values(audioAssetManifest).flatMap((cue) => cue.files))]
  for (const path of paths) getSfxPlayer(path)
}

export function preloadAudio(): void {
  prepareMusicTracks()
  for (const path of audioAssetManifest.titleAwakening.files) getSfxPlayer(path)
  publishAudioDebugState()
}

export function ensureSoundLoaded(name: SoundName, timeoutMs = 1400): Promise<boolean> {
  if (!isBrowser()) return Promise.resolve(false)
  const path = audioAssetManifest[name].files[0]
  const player = getSfxPlayer(path)
  if (!player) return Promise.resolve(false)
  if (player.state() === 'loaded') return Promise.resolve(true)
  if (player.state() === 'unloaded') player.load()

  return new Promise((resolve) => {
    let settled = false
    const finish = (loaded: boolean) => {
      if (settled) return
      settled = true
      window.clearTimeout(timeout)
      player.off('load', onLoad)
      player.off('loaderror', onError)
      resolve(loaded)
    }
    const onLoad = () => finish(true)
    const onError = () => finish(false)
    const timeout = window.setTimeout(() => finish(player.state() === 'loaded'), timeoutMs)
    player.once('load', onLoad)
    player.once('loaderror', onError)
  })
}

export function unlockAudio(): Promise<void> {
  if (!isBrowser()) return Promise.resolve()
  if (unlockPromise) return unlockPromise
  unlockPromise = (async () => {
    prepareMusicTracks()
    prepareSfx()
    audioUnlocked = true
    const resumeAudio = Promise.all([
      Howler.ctx?.state === 'suspended' ? Howler.ctx.resume() : Promise.resolve(),
      unlockLegacyAudio(),
    ]).then(() => undefined).catch(() => undefined)
    await Promise.race([
      resumeAudio,
      new Promise<void>((resolve) => setTimeout(resolve, UNLOCK_TIMEOUT_MS)),
    ])
    applyMusicState(300)
  })().finally(() => {
    unlockPromise = null
  })
  return unlockPromise
}

function duckMusic(level: number, durationMs: number): void {
  musicDuckLevel = clampVolume(level)
  applyMusicVolumes(60)
  if (duckTimer) clearTimeout(duckTimer)
  duckTimer = setTimeout(() => {
    musicDuckLevel = 1
    applyMusicVolumes(600)
  }, durationMs)
}

export function playSound(name: SoundName): void {
  const current = getAudioPreferences()
  if (!current.sfxEnabled || !audioUnlocked) return
  const cue = audioAssetManifest[name]
  const nowMs = performance.now()
  if (cue.cooldownMs && nowMs - (lastPlayedAt.get(name) ?? 0) < cue.cooldownMs) return
  lastPlayedAt.set(name, nowMs)
  const file = cue.files[Math.floor(Math.random() * cue.files.length)]
  const player = getSfxPlayer(file)
  if (!player || player.state() !== 'loaded') {
    playLegacySound(LEGACY_FALLBACK[name])
    return
  }
  try {
    const soundId = player.play()
    const variation = cue.playbackVariation ?? 0
    player.volume(clampVolume(cue.gain * current.sfxVolume), soundId)
    player.rate(1 + (Math.random() * 2 - 1) * variation, soundId)
    if (cue.duck) duckMusic(cue.duck.level, cue.duck.durationMs)
  } catch {
    playLegacySound(LEGACY_FALLBACK[name])
  }
}

export function stopSound(name: SoundName, fadeMs = 160): void {
  const cue = audioAssetManifest[name]
  for (const file of cue.files) {
    const player = sfxPlayers.get(file)
    if (!player?.playing()) continue
    const from = clampVolume(player.volume())
    if (fadeMs <= 0) {
      player.stop()
      continue
    }
    player.fade(from, 0, fadeMs)
    window.setTimeout(() => player.stop(), fadeMs + 20)
  }
}

export function soundForSymbol(symbol: AudioSymbol): SoundName {
  return {
    Wave: 'symbolWave',
    Leaf: 'symbolLeaf',
    Moon: 'symbolMoon',
    Flame: 'symbolFlame',
    Sun: 'symbolSun',
  }[symbol] as SoundName
}

export function musicStateForSnapshot(snapshot: AudioGameSnapshot): MusicState {
  if (snapshot.status === 'lobby') return { scene: 'lobby', tension: false, endgame: false }
  if (snapshot.status === 'finished') return { scene: 'off', tension: false, endgame: false }
  const finalRound = snapshot.roundLimit !== null && snapshot.round >= snapshot.roundLimit
  const endgame = snapshot.endTriggered || finalRound || snapshot.scores.some((score) => score >= 15)
  return {
    scene: 'gameplay',
    tension: snapshot.hasPending && !endgame,
    endgame,
  }
}

export function syncMusic(state: MusicState): void {
  requestedMusic = state
  prepareMusicTracks()
  applyMusicState(1500)
}

function applyMusicState(fadeMs: number): void {
  if (!audioUnlocked) return
  prepareMusicTracks()
  const enabled = getAudioPreferences().musicEnabled
  const endgameActive = enabled && requestedMusic.scene === 'gameplay' && requestedMusic.endgame
  const targets: Record<MusicTrackName, number> = {
    lobby: enabled && requestedMusic.scene === 'lobby' ? 1 : 0,
    gameplay: enabled && requestedMusic.scene === 'gameplay' ? (endgameActive ? 0.9 : 1) : 0,
    tension: enabled && requestedMusic.scene === 'gameplay' && requestedMusic.tension && !endgameActive ? 0.18 : 0,
    endgame: endgameActive ? 0.18 : 0,
  }
  for (const [name, track] of musicTracks) {
    const target = targets[name]
    track.desiredGain = target
    if (track.stopTimer) clearTimeout(track.stopTimer)
    if (target > 0 && track.soundId === undefined) {
      track.soundId = track.howl.play()
    }
    const duration = name === 'tension' || name === 'endgame' ? Math.min(fadeMs, target > 0 ? 250 : 600) : fadeMs
    fadeMusicTrack(track, target * getAudioPreferences().musicVolume * musicDuckLevel, duration)
    if (target === 0 && track.soundId !== undefined) {
      track.stopTimer = setTimeout(() => {
        if (track.desiredGain !== 0) return
        if (track.soundId !== undefined) track.howl.stop(track.soundId)
        track.soundId = undefined
        track.howl.volume(0)
      }, duration + 80)
    }
  }
  publishAudioDebugState()
}

function applyMusicVolumes(fadeMs: number): void {
  const current = getAudioPreferences()
  for (const track of musicTracks.values()) {
    const target = current.musicEnabled ? track.desiredGain * current.musicVolume * musicDuckLevel : 0
    fadeMusicTrack(track, target, fadeMs)
  }
}

function fadeMusicTrack(track: MusicTrack, target: number, durationMs: number): void {
  const from = clampVolume(track.howl.volume())
  const to = clampVolume(target)
  if (durationMs <= 0 || Math.abs(from - to) < 0.001) {
    track.howl.volume(to)
    return
  }
  track.howl.fade(from, to, durationMs)
}

export function getAudioDebugSnapshot() {
  const titlePlayer = sfxPlayers.get(audioAssetManifest.titleAwakening.files[0])
  return {
    unlocked: audioUnlocked,
    duckLevel: musicDuckLevel,
    titleAwakening: {
      state: titlePlayer?.state() ?? 'unloaded',
      playing: titlePlayer?.playing() ?? false,
    },
    music: Object.fromEntries(
      ([...musicTracks.entries()] as Array<[MusicTrackName, MusicTrack]>).map(([name, track]) => [name, {
        state: track.howl.state(),
        playing: track.soundId !== undefined && track.howl.playing(track.soundId),
        soundId: track.soundId ?? null,
        desiredGain: track.desiredGain,
        volume: track.howl.volume(),
      }]),
    ),
  }
}

function publishAudioDebugState(): void {
  if (!isBrowser()) return
  document.documentElement.dataset.mosaicAudio = JSON.stringify(getAudioDebugSnapshot())
}

function disposeAudioDirector(): void {
  audioUnlocked = false
  if (duckTimer) clearTimeout(duckTimer)
  for (const track of musicTracks.values()) {
    if (track.stopTimer) clearTimeout(track.stopTimer)
    track.howl.unload()
  }
  for (const player of sfxPlayers.values()) player.unload()
  musicTracks.clear()
  sfxPlayers.clear()
  lastPlayedAt.clear()
  musicDuckLevel = 1
  unlockPromise = null
  if (isBrowser()) delete document.documentElement.dataset.mosaicAudio
}

if (import.meta.hot) {
  import.meta.hot.dispose(disposeAudioDirector)
}
