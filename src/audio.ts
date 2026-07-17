export type SoundName =
  | 'cardPick'
  | 'cardDrop'
  | 'cardLift'
  | 'cardLand'
  | 'action'
  | 'reaction'
  | 'score'
  | 'tick'
  | 'turn'
  | 'join'
  | 'victory'
  | 'defeat'
  | 'disconnect'
  | 'error'

const STORAGE_KEY = 'mosaic-sound-enabled'
const DEFAULT_SOUND_ENABLED = true
const MASTER_LEVEL = 0.32
const SILENCE = 0.0001

type AudioContextConstructor = new () => AudioContext

type AudioWindow = Window &
  typeof globalThis & {
    webkitAudioContext?: AudioContextConstructor
  }

type NavigatorWithUserActivation = Navigator & {
  userActivation?: {
    isActive: boolean
  }
}

type ToneOptions = {
  startTime: number
  duration: number
  frequency: number
  endFrequency?: number
  peakGain: number
  oscillatorType?: OscillatorType
  attack?: number
  detune?: number
  filterFrequency?: number
}

type NoiseOptions = {
  startTime: number
  duration: number
  startFrequency: number
  endFrequency?: number
  peakGain: number
  q?: number
  color?: number
}

type CuePlayer = (
  context: AudioContext,
  destination: AudioNode,
  startTime: number,
) => void

let soundEnabled = DEFAULT_SOUND_ENABLED
let preferenceLoaded = false
let audioContext: AudioContext | null = null
let masterGain: GainNode | null = null
let audioUnlocked = false
let unlockPromise: Promise<void> | null = null

function isBrowser(): boolean {
  return typeof window !== 'undefined'
}

function getAudioContextConstructor(): AudioContextConstructor | null {
  if (!isBrowser()) return null

  const audioWindow = window as AudioWindow
  return audioWindow.AudioContext ?? audioWindow.webkitAudioContext ?? null
}

function hasActiveUserGesture(): boolean {
  if (typeof navigator === 'undefined') return true

  const activation = (navigator as NavigatorWithUserActivation).userActivation
  return activation === undefined || activation.isActive
}

function updateMasterLevel(enabled: boolean): void {
  if (!audioContext || !masterGain || audioContext.state === 'closed') return

  const now = audioContext.currentTime
  const gain = masterGain.gain
  gain.cancelScheduledValues(now)
  gain.setValueAtTime(gain.value, now)
  gain.linearRampToValueAtTime(enabled ? MASTER_LEVEL : 0, now + 0.015)
}

function createAudioContext(): AudioContext | null {
  const AudioContextClass = getAudioContextConstructor()
  if (!AudioContextClass) return null

  try {
    const context = new AudioContextClass()
    const output = context.createGain()
    const compressor = context.createDynamicsCompressor()

    output.gain.value = getSoundEnabled() ? MASTER_LEVEL : 0
    compressor.threshold.value = -18
    compressor.knee.value = 12
    compressor.ratio.value = 4
    compressor.attack.value = 0.003
    compressor.release.value = 0.12

    output.connect(compressor)
    compressor.connect(context.destination)

    audioContext = context
    masterGain = output
    return context
  } catch {
    audioContext = null
    masterGain = null
    return null
  }
}

function getOrCreateAudioContext(): AudioContext | null {
  if (audioContext?.state === 'closed') {
    audioContext = null
    masterGain = null
    audioUnlocked = false
  }

  return audioContext ?? createAudioContext()
}

function primeAudioContext(context: AudioContext): void {
  const source = context.createBufferSource()
  const silentGain = context.createGain()

  source.buffer = context.createBuffer(1, 1, context.sampleRate)
  silentGain.gain.value = 0
  source.connect(silentGain)
  silentGain.connect(context.destination)
  source.addEventListener(
    'ended',
    () => {
      source.disconnect()
      silentGain.disconnect()
    },
    { once: true },
  )
  source.start()
}

async function performUnlock(): Promise<void> {
  const context = getOrCreateAudioContext()
  if (!context) return

  try {
    const resumePromise =
      context.state === 'suspended' ? context.resume() : Promise.resolve()

    // Starting a silent buffer in the gesture call stack also unlocks older iOS.
    primeAudioContext(context)
    await resumePromise

    audioUnlocked = context.state === 'running'
    if (audioUnlocked) updateMasterLevel(getSoundEnabled())
  } catch {
    audioUnlocked = false
  }
}

export function getSoundEnabled(): boolean {
  if (!preferenceLoaded && isBrowser()) {
    try {
      const storedValue = window.localStorage.getItem(STORAGE_KEY)
      soundEnabled =
        storedValue === 'false'
          ? false
          : storedValue === 'true'
            ? true
            : DEFAULT_SOUND_ENABLED
    } catch {
      soundEnabled = DEFAULT_SOUND_ENABLED
    }

    preferenceLoaded = true
  }

  return soundEnabled
}

export function setSoundEnabled(enabled: boolean): void {
  soundEnabled = enabled

  if (isBrowser()) {
    preferenceLoaded = true
    try {
      window.localStorage.setItem(STORAGE_KEY, String(enabled))
    } catch {
      // In-memory sound state still works when storage is unavailable.
    }
  }

  updateMasterLevel(enabled)
}

export function unlockAudio(): Promise<void> {
  if (!isBrowser()) return Promise.resolve()

  if (audioContext?.state === 'running') {
    audioUnlocked = true
    return Promise.resolve()
  }

  if (!hasActiveUserGesture()) return Promise.resolve()
  if (unlockPromise) return unlockPromise

  unlockPromise = performUnlock().finally(() => {
    unlockPromise = null
  })

  return unlockPromise
}

function scheduleTone(
  context: AudioContext,
  destination: AudioNode,
  options: ToneOptions,
): void {
  const oscillator = context.createOscillator()
  const filter = context.createBiquadFilter()
  const envelope = context.createGain()
  const endTime = options.startTime + options.duration
  const attack = Math.min(options.attack ?? 0.003, options.duration * 0.4)

  oscillator.type = options.oscillatorType ?? 'sine'
  oscillator.detune.value = options.detune ?? 0
  oscillator.frequency.setValueAtTime(options.frequency, options.startTime)
  if (options.endFrequency) {
    oscillator.frequency.exponentialRampToValueAtTime(
      options.endFrequency,
      endTime,
    )
  }

  filter.type = 'lowpass'
  filter.frequency.value = options.filterFrequency ?? 5200
  filter.Q.value = 0.7

  envelope.gain.setValueAtTime(SILENCE, options.startTime)
  envelope.gain.linearRampToValueAtTime(
    options.peakGain,
    options.startTime + attack,
  )
  envelope.gain.exponentialRampToValueAtTime(SILENCE, endTime)

  oscillator.connect(filter)
  filter.connect(envelope)
  envelope.connect(destination)
  oscillator.addEventListener(
    'ended',
    () => {
      oscillator.disconnect()
      filter.disconnect()
      envelope.disconnect()
    },
    { once: true },
  )
  oscillator.start(options.startTime)
  oscillator.stop(endTime + 0.01)
}

function scheduleNoise(
  context: AudioContext,
  destination: AudioNode,
  options: NoiseOptions,
): void {
  const frameCount = Math.max(
    1,
    Math.ceil(context.sampleRate * options.duration),
  )
  const buffer = context.createBuffer(1, frameCount, context.sampleRate)
  const samples = buffer.getChannelData(0)
  const color = options.color ?? 0.45
  let previousSample = 0

  for (let index = 0; index < samples.length; index += 1) {
    const whiteNoise = Math.random() * 2 - 1
    previousSample = previousSample * color + whiteNoise * (1 - color)
    samples[index] = previousSample
  }

  const source = context.createBufferSource()
  const filter = context.createBiquadFilter()
  const envelope = context.createGain()
  const endTime = options.startTime + options.duration

  source.buffer = buffer
  filter.type = 'bandpass'
  filter.Q.value = options.q ?? 0.8
  filter.frequency.setValueAtTime(options.startFrequency, options.startTime)
  if (options.endFrequency) {
    filter.frequency.exponentialRampToValueAtTime(
      options.endFrequency,
      endTime,
    )
  }

  envelope.gain.setValueAtTime(SILENCE, options.startTime)
  envelope.gain.linearRampToValueAtTime(
    options.peakGain,
    options.startTime + Math.min(0.002, options.duration * 0.25),
  )
  envelope.gain.exponentialRampToValueAtTime(SILENCE, endTime)

  source.connect(filter)
  filter.connect(envelope)
  envelope.connect(destination)
  source.addEventListener(
    'ended',
    () => {
      source.disconnect()
      filter.disconnect()
      envelope.disconnect()
    },
    { once: true },
  )
  source.start(options.startTime)
}

function scheduleWoodTap(
  context: AudioContext,
  destination: AudioNode,
  startTime: number,
  frequency: number,
  gain: number,
): void {
  scheduleTone(context, destination, {
    startTime,
    duration: 0.065,
    frequency,
    endFrequency: frequency * 0.58,
    peakGain: gain,
    oscillatorType: 'triangle',
    attack: 0.0015,
    filterFrequency: 1700,
  })
  scheduleNoise(context, destination, {
    startTime,
    duration: 0.026,
    startFrequency: 920,
    endFrequency: 480,
    peakGain: gain * 0.24,
    q: 0.65,
    color: 0.64,
  })
}

function scheduleCeramicTone(
  context: AudioContext,
  destination: AudioNode,
  startTime: number,
  frequency: number,
  gain: number,
  duration: number,
): void {
  scheduleTone(context, destination, {
    startTime,
    duration,
    frequency,
    endFrequency: frequency * 0.992,
    peakGain: gain,
    filterFrequency: 4300,
  })
  scheduleTone(context, destination, {
    startTime: startTime + 0.001,
    duration: duration * 0.7,
    frequency: frequency * 2.37,
    endFrequency: frequency * 2.31,
    peakGain: gain * 0.2,
    filterFrequency: 6200,
  })
  scheduleNoise(context, destination, {
    startTime,
    duration: 0.012,
    startFrequency: 2800,
    endFrequency: 1900,
    peakGain: gain * 0.08,
    q: 1.4,
    color: 0.3,
  })
}

function scheduleCardBrush(
  context: AudioContext,
  destination: AudioNode,
  startTime: number,
  startFrequency: number,
  endFrequency: number,
  gain: number,
): void {
  scheduleNoise(context, destination, {
    startTime,
    duration: 0.055,
    startFrequency,
    endFrequency,
    peakGain: gain,
    q: 0.55,
    color: 0.52,
  })
}

const cuePlayers = {
  cardPick: (context, destination, startTime) => {
    scheduleCardBrush(context, destination, startTime, 1350, 2550, 0.065)
    scheduleWoodTap(context, destination, startTime + 0.012, 255, 0.085)
  },
  cardDrop: (context, destination, startTime) => {
    scheduleCardBrush(context, destination, startTime, 2200, 1150, 0.07)
    scheduleWoodTap(context, destination, startTime + 0.028, 205, 0.12)
  },
  cardLift: (context, destination, startTime) => {
    scheduleCardBrush(context, destination, startTime, 920, 3100, 0.072)
    scheduleWoodTap(context, destination, startTime + 0.008, 286, 0.075)
    scheduleCeramicTone(
      context,
      destination,
      startTime + 0.018,
      724,
      0.045,
      0.11,
    )
  },
  cardLand: (context, destination, startTime) => {
    scheduleCardBrush(context, destination, startTime, 2850, 720, 0.078)
    scheduleWoodTap(context, destination, startTime + 0.025, 188, 0.14)
    scheduleWoodTap(context, destination, startTime + 0.052, 132, 0.065)
  },
  action: (context, destination, startTime) => {
    scheduleWoodTap(context, destination, startTime, 238, 0.09)
    scheduleCeramicTone(
      context,
      destination,
      startTime + 0.018,
      462,
      0.105,
      0.17,
    )
    scheduleCeramicTone(
      context,
      destination,
      startTime + 0.072,
      579,
      0.075,
      0.15,
    )
  },
  reaction: (context, destination, startTime) => {
    scheduleCeramicTone(context, destination, startTime, 672, 0.095, 0.14)
    scheduleWoodTap(context, destination, startTime + 0.058, 214, 0.1)
    scheduleCeramicTone(
      context,
      destination,
      startTime + 0.065,
      508,
      0.065,
      0.12,
    )
  },
  score: (context, destination, startTime) => {
    scheduleCeramicTone(context, destination, startTime, 436, 0.105, 0.31)
    scheduleCeramicTone(
      context,
      destination,
      startTime + 0.065,
      549,
      0.1,
      0.3,
    )
    scheduleCeramicTone(
      context,
      destination,
      startTime + 0.132,
      692,
      0.11,
      0.34,
    )
  },
  tick: (context, destination, startTime) => {
    scheduleWoodTap(context, destination, startTime, 308, 0.045)
    scheduleCeramicTone(
      context,
      destination,
      startTime + 0.004,
      812,
      0.035,
      0.075,
    )
  },
  turn: (context, destination, startTime) => {
    scheduleWoodTap(context, destination, startTime, 226, 0.065)
    scheduleCeramicTone(
      context,
      destination,
      startTime + 0.012,
      584,
      0.09,
      0.19,
    )
  },
  join: (context, destination, startTime) => {
    scheduleCeramicTone(context, destination, startTime, 374, 0.085, 0.2)
    scheduleCeramicTone(
      context,
      destination,
      startTime + 0.075,
      558,
      0.095,
      0.25,
    )
    scheduleWoodTap(context, destination, startTime + 0.08, 196, 0.055)
  },
  victory: (context, destination, startTime) => {
    ;[392, 494, 587, 740].forEach((frequency, index) => {
      scheduleCeramicTone(
        context,
        destination,
        startTime + index * 0.075,
        frequency,
        0.08 + index * 0.008,
        0.42 - index * 0.025,
      )
    })
    scheduleCardBrush(context, destination, startTime + 0.12, 900, 4300, 0.05)
  },
  defeat: (context, destination, startTime) => {
    ;[392, 330, 262, 196].forEach((frequency, index) => {
      scheduleCeramicTone(
        context,
        destination,
        startTime + index * 0.09,
        frequency,
        0.075 - index * 0.006,
        0.3,
      )
    })
    scheduleNoise(context, destination, {
      startTime: startTime + 0.08,
      duration: 0.34,
      startFrequency: 780,
      endFrequency: 180,
      peakGain: 0.045,
      q: 0.5,
      color: 0.7,
    })
  },
  disconnect: (context, destination, startTime) => {
    scheduleCeramicTone(context, destination, startTime, 420, 0.06, 0.16)
    scheduleCeramicTone(context, destination, startTime + 0.09, 278, 0.055, 0.2)
    scheduleWoodTap(context, destination, startTime + 0.17, 142, 0.08)
  },
  error: (context, destination, startTime) => {
    scheduleWoodTap(context, destination, startTime, 168, 0.13)
    scheduleWoodTap(context, destination, startTime + 0.078, 137, 0.115)
  },
} satisfies Record<SoundName, CuePlayer>

export function playSound(name: SoundName): void {
  if (!getSoundEnabled()) return
  if (!audioUnlocked || audioContext?.state !== 'running' || !masterGain) return

  try {
    const cue = cuePlayers[name]
    if (!cue) return
    cue(audioContext, masterGain, audioContext.currentTime + 0.004)
  } catch {
    // Audio failures never interrupt game input or state updates.
  }
}
