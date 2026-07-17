'use client'

import {
  DndContext,
  DragOverlay,
  PointerSensor,
  TouchSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
} from '@dnd-kit/core'
import { CSS } from '@dnd-kit/utilities'
import {
  Check,
  Clock3,
  Copy,
  Cpu,
  Crown,
  DoorOpen,
  Eye,
  FastForward,
  Gem,
  Handshake,
  Link2,
  LogOut,
  Music,
  ZoomIn,
  Menu,
  Play,
  RefreshCw,
  Shield,
  ShieldX,
  Sparkles,
  Swords,
  Target,
  Trash2,
  Trophy,
  UserPlus,
  Users,
  Volume2,
  VolumeX,
  WifiOff,
  X,
} from 'lucide-react'
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from 'react'
import { createPortal } from 'react-dom'
import './App.css'
import {
  DEFAULT_AUDIO_PREFERENCES,
  ensureSoundLoaded,
  getAudioPreferences,
  musicStateForSnapshot,
  playSound,
  preloadAudio,
  setAudioPreferences,
  soundForSymbol,
  stopSound,
  syncMusic,
  unlockAudio,
  type AudioPreferences,
} from './audioDirector'
import { applyBotMove, planBotMove } from './bot'
import { TableAtmosphere } from './TableAtmosphere'
import { TitleScreen, type TitleStage } from './TitleScreen'
import {
  actionNeedsTarget,
  addBot,
  addPlayer,
  advanceStep,
  allianceForPlayer,
  autoAdvanceTurn,
  beginAction,
  canPlayActionCard,
  canScore,
  cancelTrade,
  consumePeekView,
  convertSymbols,
  createLobby,
  currentPlayer,
  eligibleReactionCards,
  getActionResolution,
  offerTrade,
  passReaction,
  playReaction,
  reclaimBotSeat,
  removeBot,
  replacePattern,
  replacePlayersWithBots,
  resolvePending,
  resolveSwapDecision,
  respondToSwap,
  respondToTrade,
  scorePattern,
  setRoundLimit,
  startGame,
  symbolClass,
  symbolGlyph,
  takeMarket,
  type ActionCard,
  type ActionOptions,
  type Card,
  type GameState,
  type PatternCard,
  type Player,
  type RoundLimit,
  type SymbolCard,
  type SymbolName,
} from './game'
import {
  createStoredRoom,
  isSupabaseConfigured,
  loadRoom,
  RoomConflictError,
  saveRoom,
  subscribeRoom,
  subscribeRoomPresence,
  type RoomSnapshot,
} from './supabase'

type Mutation = (state: GameState) => GameState
type DragCardData = { kind: 'market' | 'symbol' | 'action' | 'pattern'; card: Card }
type DropTargetId = 'hand-drop' | 'table-play-drop' | 'convert-drop'
type TablePlayMode = 'action' | 'reaction' | 'score' | 'inactive'
type DropBurstState = { id: number; kind: DragCardData['kind']; x: number; y: number }
type CinematicEvent =
  | { id: number; kind: 'action' | 'reaction'; card: ActionCard; playerName: string }
  | { id: number; kind: 'score'; pattern: PatternCard; playerName: string }
  | {
    id: number
    kind: 'cancelled'
    action: ActionCard
    counterCard: ActionCard
    actorName: string
    counterPlayerName: string
  }
type JoinSignalState = { id: number; playerName: string; isBot: boolean }
type TurnCinematicState = { id: number; playerId: string; playerName: string; round: number; step: GameState['step'] }
type DuelGuideMode = 'intro' | 'reference'
type InspectorAnchor = { left: number; right: number; top: number; bottom: number }
type InspectorState = { card: Card; pinned: boolean; anchor: InspectorAnchor }
type PeekRevealState = { id: string; targetId: string; endsAt: number }
type EntryStage = TitleStage | 'lobby'

const phaseCopy: Record<GameState['step'], string> = {
  action: 'Play 1 Standard Action or continue',
  convert: 'Convert 2 Symbols or continue',
  market: 'Take a Symbol from the Market',
  score: 'Score or replace 1 Pattern, or end your turn',
}

const phaseTimeline = [
  { step: 'action', label: 'Action', asset: '/assets/ui/phase-action.webp' },
  { step: 'convert', label: 'Convert', asset: '/assets/ui/phase-convert.webp' },
  { step: 'market', label: 'Market', asset: '/assets/ui/phase-market.webp' },
  { step: 'score', label: 'Score', asset: '/assets/ui/phase-score.webp' },
] as const satisfies ReadonlyArray<{ step: GameState['step']; label: string; asset: string }>

const phaseCinematicCopy: Record<GameState['step'], string> = {
  action: 'Choose an Action',
  convert: 'Convert Symbols',
  market: 'Choose from the Market',
  score: 'Complete the turn',
}

function App() {
  const [entryStage, setEntryStage] = useState<EntryStage>('checking')
  const [room, setRoom] = useState<RoomSnapshot | null>(null)
  const [playerId, setPlayerId] = useState('')
  const [name, setName] = useState('Player')
  const [joinCode, setJoinCode] = useState('')
  const [selectedSymbols, setSelectedSymbols] = useState<string[]>([])
  const [draftAction, setDraftAction] = useState<ActionCard | null>(null)
  const [pickedCard, setPickedCard] = useState<DragCardData | null>(null)
  const [activeDrag, setActiveDrag] = useState<DragCardData | null>(null)
  const [notice, setNotice] = useState('')
  const [saving, setSaving] = useState(false)
  const [audioPreferences, setAudioPreferencesState] = useState<AudioPreferences>(DEFAULT_AUDIO_PREFERENCES)
  const [now, setNow] = useState(Date.now())
  const [celebration, setCelebration] = useState(0)
  const [turnCinematic, setTurnCinematic] = useState<TurnCinematicState | null>(null)
  const [duelGuideMode, setDuelGuideMode] = useState<DuelGuideMode | null>(null)
  const [dropBurst, setDropBurst] = useState<DropBurstState | null>(null)
  const [cinematic, setCinematic] = useState<CinematicEvent | null>(null)
  const [joinSignal, setJoinSignal] = useState<JoinSignalState | null>(null)
  const [outcomeReady, setOutcomeReady] = useState(false)
  const [outcomeDelay, setOutcomeDelay] = useState(650)
  const [onlinePlayerIds, setOnlinePlayerIds] = useState<string[]>([])
  const [presenceSynced, setPresenceSynced] = useState(false)
  const [alonePromptKey, setAlonePromptKey] = useState('')
  const [dismissedAloneKey, setDismissedAloneKey] = useState('')
  const [botThinkingId, setBotThinkingId] = useState('')
  const [inspector, setInspector] = useState<InspectorState | null>(null)
  const [peekReveal, setPeekReveal] = useState<PeekRevealState | null>(null)
  const roomRef = useRef<RoomSnapshot | null>(null)
  const lastStateRef = useRef<GameState | null>(null)
  const lastCountdownRef = useRef(0)
  const turnCinematicTimeoutRef = useRef<number | null>(null)
  const resolvingRef = useRef(false)
  const titleRunRef = useRef(0)

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 7 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 160, tolerance: 7 } }),
  )

  const state = room?.state ?? null
  const me = useMemo(() => state?.players.find((player) => player.id === playerId), [playerId, state])
  const seatedPlayerId = me?.id
  const active = state ? currentPlayer(state) : null
  const isMyTurn = Boolean(state && active?.id === playerId && state.status === 'playing')
  const isHost = Boolean(state && state.hostId === playerId)
  const countdown = state?.pending ? Math.max(0, Math.ceil((state.pending.deadline - now) / 1000)) : 0
  const decisionCountdown = state?.pendingDecision
    ? Math.max(0, Math.ceil((state.pendingDecision.deadline - now) / 1000))
    : 0
  const activePeekView = state?.peekViews.find((view) => view.viewerId === playerId)
  const activePeekViewId = activePeekView?.id
  const activePeekTargetId = activePeekView?.targetId
  const peekTarget = state?.players.find((player) => player.id === peekReveal?.targetId)
  const peekCountdown = peekReveal ? Math.max(0, Math.ceil((peekReveal.endsAt - now) / 1000)) : 0
  const onlinePlayerSet = useMemo(() => new Set(onlinePlayerIds), [onlinePlayerIds])
  const disconnectedHumans = useMemo(
    () => state?.players.filter((player) => !player.isBot && player.id !== playerId && presenceSynced && !onlinePlayerSet.has(player.id)) ?? [],
    [onlinePlayerSet, playerId, presenceSynced, state?.players],
  )
  const onlineHumanPlayers = useMemo(
    () => state?.players.filter((player) => !player.isBot && onlinePlayerSet.has(player.id)) ?? [],
    [onlinePlayerSet, state?.players],
  )
  const aloneCandidateKey = state?.status === 'playing'
    && presenceSynced
    && state.players.filter((player) => !player.isBot).length > 1
    && onlineHumanPlayers.length === 1
    && onlineHumanPlayers[0]?.id === playerId
    ? `${state.roomCode}:${disconnectedHumans.map((player) => player.id).sort().join(',')}`
    : ''
  const botControllerId = state?.players.find((player) =>
    !player.isBot && (onlinePlayerSet.has(player.id) || !presenceSynced),
  )?.id ?? state?.players.find((player) => !player.isBot)?.id
  const controlsBots = Boolean(state && botControllerId === playerId)

  const showTurnCinematic = useCallback((snapshot: GameState) => {
    if (snapshot.status !== 'playing') return
    const player = currentPlayer(snapshot)
    if (!player) return
    playSound('turn')
    setTurnCinematic({
      id: Date.now(),
      playerId: player.id,
      playerName: player.name,
      round: snapshot.round,
      step: snapshot.step,
    })
  }, [])

  const scheduleTurnCinematic = useCallback((snapshot: GameState, delay = 0) => {
    if (turnCinematicTimeoutRef.current !== null) {
      window.clearTimeout(turnCinematicTimeoutRef.current)
    }
    if (delay <= 0) {
      showTurnCinematic(snapshot)
      return
    }
    turnCinematicTimeoutRef.current = window.setTimeout(() => {
      turnCinematicTimeoutRef.current = null
      showTurnCinematic(snapshot)
    }, delay)
  }, [showTurnCinematic])

  useEffect(() => {
    roomRef.current = room
  }, [room])

  useEffect(() => () => {
    if (turnCinematicTimeoutRef.current !== null) {
      window.clearTimeout(turnCinematicTimeoutRef.current)
    }
  }, [])

  useEffect(() => {
    setAudioPreferencesState(getAudioPreferences())
    if (typeof window === 'undefined') return
    const savedName = localStorage.getItem('mosaic-player-name')
    if (savedName) setName(savedName)
    const code = new URLSearchParams(window.location.search).get('room')?.trim().toUpperCase() ?? ''
    if (!code) {
      setEntryStage('title')
      return
    }
    setEntryStage('lobby')
    setJoinCode(code)
    const savedPlayerId = localStorage.getItem(identityKey(code))
    if (!savedPlayerId) return
    void loadRoom(code).then((snapshot) => {
      const player = snapshot?.state.players.find((candidate) => candidate.id === savedPlayerId)
      if (!snapshot || !player) return
      setPlayerId(savedPlayerId)
      setName(player.name)
      setRoom(snapshot)
    }).catch((error: unknown) => setNotice(errorMessage(error)))
  }, [])

  useEffect(() => {
    preloadAudio()
    const activateAudio = () => {
      void unlockAudio()
    }
    window.addEventListener('pointerdown', activateAudio, { once: true })
    window.addEventListener('keydown', activateAudio, { once: true })
    return () => {
      window.removeEventListener('pointerdown', activateAudio)
      window.removeEventListener('keydown', activateAudio)
    }
  }, [])

  useEffect(() => {
    if (!state?.roomCode && (entryStage === 'checking' || entryStage === 'title')) {
      syncMusic({ scene: 'off', tension: false, endgame: false })
      return
    }
    syncMusic(musicStateForSnapshot({
      status: state?.status ?? 'lobby',
      scores: state?.players.map((player) => player.score) ?? [],
      round: state?.round ?? 1,
      roundLimit: state?.roundLimit ?? null,
      endTriggered: state?.endTriggered ?? false,
      hasPending: Boolean(state?.pending || state?.pendingDecision),
    }))
  }, [entryStage, state?.endTriggered, state?.pending, state?.pendingDecision, state?.players, state?.roomCode, state?.round, state?.roundLimit, state?.status])

  useEffect(() => {
    if (entryStage !== 'awakening') return undefined
    const timeout = window.setTimeout(() => setEntryStage('lobby'), 1650)
    return () => window.clearTimeout(timeout)
  }, [entryStage])

  useEffect(() => {
    if (!state?.roomCode) return undefined
    return subscribeRoom(state.roomCode, (snapshot) => {
      const current = roomRef.current
      if (!current || snapshot.revision >= current.revision) {
        roomRef.current = snapshot
        setRoom(snapshot)
        setSaving(false)
      }
    })
  }, [state?.roomCode])

  useEffect(() => {
    if (!state?.roomCode || !playerId || !seatedPlayerId) return undefined
    setOnlinePlayerIds([playerId])
    setPresenceSynced(false)
    return subscribeRoomPresence(state.roomCode, playerId, (snapshot) => {
      setOnlinePlayerIds(snapshot.onlinePlayerIds)
      setPresenceSynced(snapshot.synced)
    })
  }, [playerId, seatedPlayerId, state?.roomCode])

  useEffect(() => {
    if (!notice) return undefined
    const timeout = window.setTimeout(() => setNotice(''), 3600)
    return () => window.clearTimeout(timeout)
  }, [notice])

  useEffect(() => {
    if (!state) return
    const previous = lastStateRef.current
    if (previous && previous.roomCode === state.roomCode) {
      const joinedPlayer = state.players.find((player) => !previous.players.some((candidate) => candidate.id === player.id))
      if (joinedPlayer) {
        playSound('join')
        setJoinSignal({ id: Date.now(), playerName: joinedPlayer.name, isBot: Boolean(joinedPlayer.isBot) })
      }

      const scoredPlayer = state.players.map((player) => {
        const oldPlayer = previous.players.find((candidate) => candidate.id === player.id)
        const oldCompleted = new Set(oldPlayer?.completed.map((pattern) => pattern.id) ?? [])
        const pattern = player.completed.find((candidate) => !oldCompleted.has(candidate.id))
        return pattern ? { player, pattern } : null
      }).find((event) => event !== null)

      const stackedReaction = (state.pending?.reactions.length ?? 0) > (previous.pending?.reactions.length ?? 0)
        ? state.pending?.reactions.at(-1)
        : undefined
      const removedReaction = previous.pending
        ? previous.players.map((oldPlayer) => {
          const newPlayer = state.players.find((candidate) => candidate.id === oldPlayer.id)
          const card = oldPlayer.actions.find((candidate) =>
            candidate.kind === 'Reaction' && !newPlayer?.actions.some((nextCard) => nextCard.id === candidate.id),
          )
          return card ? { playerId: oldPlayer.id, card } : null
        }).find((event) => event !== null)
        : undefined
      const reactionEvent = stackedReaction
        ? { playerId: stackedReaction.playerId, card: stackedReaction.card }
        : removedReaction

      const gameStarted = previous.status === 'lobby' && state.status === 'playing'
      const roundChanged = state.round > previous.round
      const turnChanged = state.status === 'playing' && (gameStarted || state.turnSerial > previous.turnSerial)
      const previousMarketIds = new Set(previous.market.map((card) => card.id))
      const replacedMarketCards = state.market.filter((card) => !previousMarketIds.has(card.id)).length
      const acquiredSymbol = state.players.map((player) => {
        const oldPlayer = previous.players.find((candidate) => candidate.id === player.id)
        const oldIds = new Set(oldPlayer?.symbols.map((card) => card.id) ?? [])
        return player.symbols.find((card) => !oldIds.has(card.id))
      }).find((card) => card !== undefined)
      const oldMe = previous.players.find((player) => player.id === playerId)
      const nextMe = state.players.find((player) => player.id === playerId)
      const newlyReadyPattern = oldMe && nextMe
        ? nextMe.patterns.find((pattern) => canScore(nextMe, pattern) && !canScore(oldMe, pattern))
        : undefined
      const resolvedPending = previous.pending && !state.pending ? previous.pending : null
      const actionResolution = resolvedPending?.kind === 'action'
        ? getActionResolution(resolvedPending)
        : null
      const resolvedCounter = actionResolution
        && (actionResolution.kind === 'cancelled' || actionResolution.kind === 'blocked')
        && resolvedPending?.action
        && actionResolution.reaction
        ? {
          action: resolvedPending.action,
          actorName: previous.players.find((player) => player.id === resolvedPending.actorId)?.name ?? 'The acting player',
          counterCard: actionResolution.reaction.card,
          counterPlayerName: previous.players.find((player) => player.id === actionResolution.reaction?.playerId)?.name ?? 'A rival',
        }
        : null
      const previousActor = previous.players[previous.currentPlayer]
      const nextActor = state.players.find((player) => player.id === previousActor?.id)
      const playedAction = previous.status === 'playing' && previous.step === 'action'
        ? previousActor?.actions.find((card) =>
          card.kind === 'Standard'
          && card.title !== 'WILD SYMBOL'
          && !nextActor?.actions.some((candidate) => candidate.id === card.id),
        )
        : undefined

      if (gameStarted) playSound('gameStart')
      if (gameStarted && state.rulesMode === 'duel') setDuelGuideMode('intro')
      if (roundChanged) playSound('roundTransition')
      if (!gameStarted && replacedMarketCards >= 3) playSound('marketRefill')
      if (acquiredSymbol) {
        window.setTimeout(() => playSound(soundForSymbol(acquiredSymbol.title)), 120)
      }
      if (newlyReadyPattern && !scoredPlayer) {
        window.setTimeout(() => playSound('patternReady'), 280)
      }
      if (resolvedPending) {
        const resolutionSound = actionResolution?.kind === 'cancelled' || actionResolution?.kind === 'blocked'
          ? 'resolveCancelled'
          : actionResolution?.kind === 'reversed'
            ? 'resolveReversed'
            : 'resolveSuccess'
        const resolutionDelay = actionResolution?.kind === 'cancelled' || actionResolution?.kind === 'blocked'
          ? 700
          : 220
        window.setTimeout(() => playSound(resolutionSound), resolutionDelay)
      }

      if (resolvedCounter) {
        setCinematic({
          id: Date.now(),
          kind: 'cancelled',
          ...resolvedCounter,
        })
      } else if (state.status === 'finished' && previous.status !== 'finished') {
        setOutcomeReady(false)
        setOutcomeDelay(scoredPlayer ? 1800 : 650)
        if (scoredPlayer) {
          playSound('score')
          const allianceScored = state.players.some((player) => {
            const oldPlayer = previous.players.find((candidate) => candidate.id === player.id)
            return player.id !== scoredPlayer.player.id && player.score > (oldPlayer?.score ?? 0)
          })
          if (allianceScored) window.setTimeout(() => playSound('allianceBonus'), 620)
          setCelebration((value) => value + 1)
          setCinematic({
            id: Date.now(),
            kind: 'score',
            pattern: scoredPlayer.pattern,
            playerName: scoredPlayer.player.name,
          })
        }
      } else if (scoredPlayer) {
        playSound('score')
        const allianceScored = state.players.some((player) => {
          const oldPlayer = previous.players.find((candidate) => candidate.id === player.id)
          return player.id !== scoredPlayer.player.id && player.score > (oldPlayer?.score ?? 0)
        })
        if (allianceScored) window.setTimeout(() => playSound('allianceBonus'), 620)
        setCelebration((value) => value + 1)
        setCinematic({
          id: Date.now(),
          kind: 'score',
          pattern: scoredPlayer.pattern,
          playerName: scoredPlayer.player.name,
        })
      } else if (reactionEvent) {
        const responder = state.players.find((player) => player.id === reactionEvent.playerId)
        playSound('reaction')
        setCinematic({
          id: Date.now(),
          kind: 'reaction',
          card: reactionEvent.card,
          playerName: responder?.name ?? 'A player',
        })
      } else if (playedAction) {
        playSound('action')
        setCinematic({
          id: Date.now(),
          kind: 'action',
          card: playedAction,
          playerName: previousActor.name,
        })
      }

      if (turnChanged && !(gameStarted && state.rulesMode === 'duel')) {
        const delay = scoredPlayer ? 1850 : resolvedCounter ? 3450 : reactionEvent || playedAction ? 1500 : 0
        scheduleTurnCinematic(state, delay)
      }
    }
    lastStateRef.current = state
  }, [playerId, scheduleTurnCinematic, state])

  useEffect(() => {
    if (state?.status !== 'finished') {
      setOutcomeReady(false)
      return undefined
    }
    if (outcomeReady) return undefined
    const timeout = window.setTimeout(() => {
      const won = state.winnerIds.includes(playerId)
      playSound(won ? 'victory' : 'defeat')
      if (won) setCelebration((value) => value + 1)
      setOutcomeReady(true)
    }, outcomeDelay)
    return () => window.clearTimeout(timeout)
  }, [outcomeDelay, outcomeReady, playerId, state?.status, state?.winnerIds])

  useEffect(() => {
    if (!cinematic) return undefined
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    const duration = cinematic.kind === 'cancelled'
      ? reducedMotion ? 1000 : 3400
      : cinematic.kind === 'score' ? 1800 : 1450
    const timeout = window.setTimeout(() => setCinematic(null), duration)
    return () => window.clearTimeout(timeout)
  }, [cinematic])

  useEffect(() => {
    if (!turnCinematic) return undefined
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    const timeout = window.setTimeout(() => setTurnCinematic(null), reducedMotion ? 1100 : 1750)
    return () => window.clearTimeout(timeout)
  }, [turnCinematic])

  useEffect(() => {
    if (!joinSignal) return undefined
    const timeout = window.setTimeout(() => setJoinSignal(null), 2200)
    return () => window.clearTimeout(timeout)
  }, [joinSignal])

  useEffect(() => {
    if (!inspector?.pinned) return undefined
    const close = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setInspector(null)
    }
    window.addEventListener('keydown', close)
    return () => window.removeEventListener('keydown', close)
  }, [inspector?.pinned])

  useEffect(() => {
    if (!aloneCandidateKey || aloneCandidateKey === dismissedAloneKey) {
      setAlonePromptKey('')
      return undefined
    }
    const timeout = window.setTimeout(() => {
      setAlonePromptKey(aloneCandidateKey)
      playSound('disconnect')
    }, 7000)
    return () => window.clearTimeout(timeout)
  }, [aloneCandidateKey, dismissedAloneKey])

  useEffect(() => {
    if (!state?.pending) {
      lastCountdownRef.current = 0
      return
    }
    if (countdown > 0 && countdown <= 3 && countdown !== lastCountdownRef.current) {
      playSound('tick')
    }
    lastCountdownRef.current = countdown
  }, [countdown, state?.pending])

  const commit = useCallback((mutation: Mutation) => {
    const current = roomRef.current
    if (!current || saving) return
    const nextState = mutation(current.state)
    if (nextState === current.state) return
    const optimistic = { state: nextState, revision: current.revision }
    roomRef.current = optimistic
    setRoom(optimistic)
    setSaving(true)
    void saveRoom(nextState, current.revision)
      .then((saved) => {
        const latest = roomRef.current
        if (!latest || saved.revision >= latest.revision) {
          roomRef.current = saved
          setRoom(saved)
        }
      })
      .catch(async (error: unknown) => {
        if (error instanceof RoomConflictError) {
          const refreshed = await loadRoom(nextState.roomCode)
          if (refreshed) {
            roomRef.current = refreshed
            setRoom(refreshed)
          }
        }
        playSound('error')
        setNotice(errorMessage(error))
      })
      .finally(() => setSaving(false))
  }, [saving])

  useEffect(() => {
    if (!activePeekViewId || !activePeekTargetId) {
      setPeekReveal(null)
      return
    }
    setPeekReveal((current) => current?.id === activePeekViewId
      ? current
      : { id: activePeekViewId, targetId: activePeekTargetId, endsAt: Date.now() + 7000 })
    setNow(Date.now())
  }, [activePeekTargetId, activePeekViewId])

  useEffect(() => {
    if (!peekReveal) return undefined
    const interval = window.setInterval(() => setNow(Date.now()), 100)
    const remaining = Math.max(0, peekReveal.endsAt - Date.now())
    const timeout = saving ? undefined : window.setTimeout(() => {
      commit((current) => consumePeekView(current, playerId, peekReveal.id))
      setPeekReveal(null)
    }, remaining)
    return () => {
      window.clearInterval(interval)
      if (timeout !== undefined) window.clearTimeout(timeout)
    }
  }, [commit, peekReveal, playerId, saving])

  const pendingId = state?.pending?.id
  const pendingDecisionId = state?.pendingDecision?.id

  useEffect(() => {
    if (!pendingId && !pendingDecisionId) return undefined
    const interval = window.setInterval(() => {
      const time = Date.now()
      setNow(time)
      const latest = roomRef.current
      const deadline = latest?.state.pending?.deadline ?? latest?.state.pendingDecision?.deadline
      if (!latest || !deadline || resolvingRef.current || saving || time < deadline) return
      resolvingRef.current = true
      commit((current) => current.pending
        ? resolvePending(current, time)
        : resolveSwapDecision(current, time))
      window.setTimeout(() => {
        resolvingRef.current = false
      }, 700)
    }, 160)
    return () => window.clearInterval(interval)
  }, [commit, pendingDecisionId, pendingId, saving])

  useEffect(() => {
    setSelectedSymbols([])
    setDraftAction(null)
    setPickedCard(null)
  }, [state?.turnSerial])

  useEffect(() => {
    setPickedCard(null)
    if (state?.step !== 'convert') setSelectedSymbols([])
  }, [state?.pending?.id, state?.step])

  useEffect(() => {
    if (!state || !me?.isBot || !me.botOriginalName || !presenceSynced || saving) return
    commit((current) => reclaimBotSeat(current, playerId))
  }, [commit, me?.botOriginalName, me?.isBot, playerId, presenceSynced, saving, state])

  useEffect(() => {
    if (!state || !isMyTurn || state.pending || state.pendingDecision || saving) return
    const next = autoAdvanceTurn(state)
    if (next === state) return
    commit(autoAdvanceTurn)
  }, [commit, isMyTurn, saving, state])

  useEffect(() => {
    if (!state || state.status !== 'playing' || !controlsBots || saving) return undefined
    const move = planBotMove(state)
    if (!move) return undefined
    setBotThinkingId(move.playerId)
    const delay = move.kind === 'normalize' ? 260 : move.kind === 'reaction' ? 650 : 900
    const timeout = window.setTimeout(() => {
      commit((current) => {
        const freshMove = planBotMove(current)
        return freshMove ? applyBotMove(current, freshMove) : current
      })
      setBotThinkingId('')
    }, delay)
    return () => {
      window.clearTimeout(timeout)
      setBotThinkingId('')
    }
  }, [commit, controlsBots, saving, state])

  async function createRoom() {
    void unlockAudio()
    setNotice('')
    setSaving(true)
    try {
      const created = createLobby(name)
      const snapshot = await createStoredRoom(created.state)
      saveIdentity(snapshot.state.roomCode, created.playerId, name)
      setPlayerId(created.playerId)
      roomRef.current = snapshot
      setRoom(snapshot)
      updateRoomUrl(snapshot.state.roomCode)
      playSound('join')
    } catch (error) {
      setNotice(errorMessage(error))
      playSound('error')
    } finally {
      setSaving(false)
    }
  }

  async function joinRoom() {
    void unlockAudio()
    const code = joinCode.trim().toUpperCase()
    if (!code) return
    setSaving(true)
    setNotice('')
    try {
      for (let attempt = 0; attempt < 2; attempt += 1) {
        const loaded = await loadRoom(code)
        if (!loaded) throw new Error('Room not found. Check the code and try again.')
        const savedId = localStorage.getItem(identityKey(code))
        const existing = savedId ? loaded.state.players.find((player) => player.id === savedId) : null
        if (existing) {
          setPlayerId(existing.id)
          setName(existing.name)
          roomRef.current = loaded
          setRoom(loaded)
          updateRoomUrl(code)
          return
        }
        const joined = addPlayer(loaded.state, name)
        if (!joined.playerId) throw new Error('That room is full or the game has already started.')
        try {
          const saved = await saveRoom(joined.state, loaded.revision)
          saveIdentity(code, joined.playerId, name)
          setPlayerId(joined.playerId)
          roomRef.current = saved
          setRoom(saved)
          updateRoomUrl(code)
          playSound('join')
          return
        } catch (error) {
          if (!(error instanceof RoomConflictError) || attempt === 1) throw error
        }
      }
    } catch (error) {
      setNotice(errorMessage(error))
      playSound('error')
    } finally {
      setSaving(false)
    }
  }

  function leaveTable() {
    setRoom(null)
    roomRef.current = null
    setPlayerId('')
    setJoinCode('')
    setPickedCard(null)
    setOnlinePlayerIds([])
    setPresenceSynced(false)
    setAlonePromptKey('')
    setInspector(null)
    updateRoomUrl('')
  }

  function updateAudioPreferences(next: AudioPreferences) {
    void unlockAudio()
    setAudioPreferencesState(next)
    setAudioPreferences(next)
    if (next.sfxEnabled) playSound('cardPick')
  }

  async function copyInvite() {
    if (!state) return
    const url = new URL(window.location.href)
    url.searchParams.set('room', state.roomCode)
    await navigator.clipboard.writeText(url.toString())
    setNotice('Invite link copied.')
    playSound('cardPick')
  }

  function toggleConvertCard(cardId: string, withSound = true) {
    if (!isMyTurn || state?.step !== 'convert') return
    if (withSound) playSound('cardPick')
    setSelectedSymbols((current) => {
      if (current.includes(cardId)) return current.filter((id) => id !== cardId)
      return current.length < 2 ? [...current, cardId] : current
    })
  }

  function handleAction(action: ActionCard) {
    if (!state || !me || !isMyTurn || state.step !== 'action' || action.kind !== 'Standard') return
    if (action.title === 'WILD SYMBOL') {
      setNotice('WILD stays in your hand and is used automatically when you score.')
      return
    }
    if (actionNeedsTarget(state, action)) {
      setDraftAction(action)
      playSound('cardPick')
      return
    }
    commit((current) => beginAction(current, playerId, action.id))
  }

  function pickCard(data: DragCardData) {
    if (saving) return
    setPickedCard((current) => current?.card.id === data.card.id ? null : data)
    playSound('cardPick')
  }

  function inspectCard(card: Card, rect: DOMRect, pinned = false) {
    const anchor = { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom }
    setInspector((current) => !pinned && current?.pinned ? current : { card, pinned, anchor })
  }

  function stopInspecting() {
    setInspector((current) => current?.pinned ? current : null)
  }

  function flashTapDrop(dropId: string, kind: DragCardData['kind']) {
    const rect = document.querySelector<HTMLElement>(`[data-drop-id="${dropId}"]`)?.getBoundingClientRect()
    if (!rect) return
    const burst = {
      id: Date.now(),
      kind,
      x: rect.left + rect.width / 2,
      y: rect.top + rect.height / 2,
    }
    setDropBurst(burst)
    window.setTimeout(() => {
      setDropBurst((current) => current?.id === burst.id ? null : current)
    }, 900)
  }

  function canPlaceCard(data: DragCardData, dropId: DropTargetId): boolean {
    if (!state || !me || saving) return false
    if (dropId === 'hand-drop') {
      return data.kind === 'market'
        && data.card.deck === 'Symbol'
        && isMyTurn
        && state.step === 'market'
        && !state.pending
        && !state.pendingDecision
    }
    if (dropId === 'convert-drop') {
      return data.kind === 'symbol'
        && data.card.deck === 'Symbol'
        && isMyTurn
        && state.step === 'convert'
        && !state.pendingDecision
        && (selectedSymbols.includes(data.card.id) || selectedSymbols.length < 2)
    }
    if (data.kind === 'pattern' && data.card.deck === 'Pattern') {
      return isMyTurn
        && state.step === 'score'
        && !state.pending
        && !state.pendingDecision
        && canScore(me, data.card)
    }
    if (data.kind !== 'action' || data.card.deck !== 'Action') return false
    if (data.card.kind === 'Reaction') {
      return eligibleReactionCards(state, playerId).some((card) => card.id === data.card.id)
    }
    return isMyTurn
      && state.step === 'action'
      && !state.pending
      && !state.pendingDecision
      && canPlayActionCard(state, me, data.card)
  }

  function placeCard(data: DragCardData, dropId: DropTargetId): boolean {
    if (!canPlaceCard(data, dropId)) return false
    if (dropId === 'hand-drop' && data.card.deck === 'Symbol') {
      commit((current) => takeMarket(current, playerId, data.card.id))
      return true
    }
    if (dropId === 'convert-drop' && data.card.deck === 'Symbol') {
      if (!selectedSymbols.includes(data.card.id)) toggleConvertCard(data.card.id, false)
      return true
    }
    if (dropId === 'table-play-drop' && data.card.deck === 'Pattern') {
      commit((current) => scorePattern(current, playerId, data.card.id))
      return true
    }
    if (dropId === 'table-play-drop' && data.card.deck === 'Action') {
      if (data.card.kind === 'Reaction') {
        commit((current) => playReaction(current, playerId, data.card.id))
      } else {
        handleAction(data.card)
      }
      return true
    }
    return false
  }

  function rejectPlacement() {
    setNotice('That card cannot be placed on the table during this phase.')
    playSound('invalid')
  }

  function placePickedCard(dropId: DropTargetId) {
    if (!pickedCard || !state || saving) return
    const picked = pickedCard
    if (!placeCard(picked, dropId)) {
      rejectPlacement()
      return
    }
    setPickedCard(null)
    flashTapDrop(dropId, picked.kind)
    playSound('cardLand')
  }

  function handleDragStart(event: DragStartEvent) {
    const data = event.active.data.current as DragCardData | undefined
    if (!data) return
    setPickedCard(null)
    setActiveDrag(data)
    playSound('cardLift')
  }

  function flashDrop(event: DragEndEvent, kind: DragCardData['kind']) {
    const rect = event.over?.rect
    if (!rect) return
    const burst = {
      id: Date.now(),
      kind,
      x: rect.left + rect.width / 2,
      y: rect.top + rect.height / 2,
    }
    setDropBurst(burst)
    window.setTimeout(() => {
      setDropBurst((current) => current?.id === burst.id ? null : current)
    }, 900)
  }

  function handleDragEnd(event: DragEndEvent) {
    const data = event.active.data.current as DragCardData | undefined
    const dropId = String(event.over?.id ?? '') as DropTargetId
    setActiveDrag(null)
    setPickedCard(null)
    if (!data || !state || saving) return
    if (!placeCard(data, dropId)) {
      rejectPlacement()
      return
    }
    flashDrop(event, data.kind)
    playSound('cardLand')
  }

  function beginTitle() {
    if (entryStage !== 'title') return
    const runId = titleRunRef.current + 1
    titleRunRef.current = runId
    setEntryStage('awakening')
    void Promise.all([
      unlockAudio(),
      ensureSoundLoaded('titleAwakening', 1600),
    ]).then(([, titleReady]) => {
      if (titleRunRef.current !== runId) return
      playSound(titleReady ? 'titleAwakening' : 'gameStart')
    })
  }

  function skipTitle() {
    if (entryStage !== 'awakening') return
    titleRunRef.current += 1
    stopSound('titleAwakening', 180)
    stopSound('gameStart', 180)
    setEntryStage('lobby')
  }

  if (!state) {
    return (
      <div className={`entry-shell entry-${entryStage}`}>
        <div
          className="entry-lobby-layer"
          aria-hidden={entryStage !== 'lobby'}
          inert={entryStage !== 'lobby' ? true : undefined}
        >
          <LobbyGate
            name={name}
            joinCode={joinCode}
            notice={notice}
            saving={saving}
            online={isSupabaseConfigured}
            audioPreferences={audioPreferences}
            onNameChange={setName}
            onCodeChange={setJoinCode}
            onCreate={() => void createRoom()}
            onJoin={() => void joinRoom()}
            onAudioPreferences={updateAudioPreferences}
          />
        </div>
        {entryStage !== 'lobby' && (
          <TitleScreen
            stage={entryStage}
            onBegin={beginTitle}
            onSkip={skipTitle}
          />
        )}
      </div>
    )
  }

  if (!me) {
    return (
      <LobbyGate
        name={name}
        joinCode={state.roomCode}
        notice="This browser is not seated in that room. Join with your player name."
        saving={saving}
        online={isSupabaseConfigured}
        audioPreferences={audioPreferences}
        onNameChange={setName}
        onCodeChange={setJoinCode}
        onCreate={() => void createRoom()}
        onJoin={() => void joinRoom()}
        onAudioPreferences={updateAudioPreferences}
      />
    )
  }

  const reactionCards = eligibleReactionCards(state, playerId)
  const activePlayer = active ?? currentPlayer(state)
  const responsePlayerIds = new Set(state.players
    .filter((player) => eligibleReactionCards(state, player.id).length > 0)
    .map((player) => player.id))

  return (
    <DndContext sensors={sensors} onDragStart={handleDragStart} onDragCancel={() => setActiveDrag(null)} onDragEnd={handleDragEnd}>
      <main className={`mosaic-app phase-${state.step} ${activeDrag ? `drag-active drag-${activeDrag.kind}` : ''} ${pickedCard ? `tap-picking tap-${pickedCard.kind}` : ''} ${cinematic?.kind === 'cancelled' ? 'counter-impact-active' : ''}`}>
        <div className="desktop-width-notice" role="status">
          <img src="/assets/mosaic-logo.webp" alt="MOSAIC" />
          <strong>A wider table is required</strong>
          <span>MOSAIC is designed for desktop play. Widen this window to at least 900 pixels.</span>
        </div>
        <TopBar
          state={state}
          active={activePlayer}
          isMyTurn={isMyTurn}
          responseNeeded={reactionCards.length > 0}
          online={isSupabaseConfigured}
          audioPreferences={audioPreferences}
          onCopy={() => void copyInvite()}
          onLeave={leaveTable}
          onOpenDuelRules={() => setDuelGuideMode('reference')}
          onAudioPreferences={updateAudioPreferences}
        />

        {state.status === 'lobby' ? (
          <WaitingRoom
            state={state}
            me={me}
            isHost={isHost}
            saving={saving}
            onlinePlayerIds={onlinePlayerSet}
            presenceSynced={presenceSynced}
            onCopy={() => void copyInvite()}
            onAddBot={() => commit(addBot)}
            onRemoveBot={(botId) => commit((current) => removeBot(current, botId))}
            onRoundLimit={(limit) => commit((current) => setRoundLimit(current, playerId, limit))}
            onStart={() => commit(startGame)}
          />
        ) : (
          <>
            <section className="table-layout">
              <PlayerRail
                state={state}
                me={me}
                active={activePlayer}
                onlinePlayerIds={onlinePlayerSet}
                presenceSynced={presenceSynced}
                botThinkingId={botThinkingId}
                responsePlayerIds={responsePlayerIds}
              />
              <div className="play-surface">
                <Board
                  state={state}
                  me={me}
                  active={activePlayer}
                  isMyTurn={isMyTurn}
                  saving={saving}
                  activeDrag={activeDrag}
                  pickedCard={pickedCard}
                  reactionCards={reactionCards}
                  selectedSymbols={selectedSymbols}
                  onPickCard={pickCard}
                  onPlacePicked={placePickedCard}
                  onToggleSymbol={toggleConvertCard}
                  onConvert={() => {
                    commit((current) => convertSymbols(current, playerId, selectedSymbols))
                    setSelectedSymbols([])
                    playSound('convert')
                  }}
                  onInspect={(card, rect) => inspectCard(card, rect)}
                  onInspectEnd={stopInspecting}
                  onPin={(card, rect) => inspectCard(card, rect, true)}
                  onAdvance={() => {
                    commit((current) => advanceStep(current, playerId))
                    playSound('cardDrop')
                  }}
                />
                <div className="player-zone">
                  <PatternRack
                    state={state}
                    me={me}
                    isMyTurn={isMyTurn}
                    saving={saving}
                    pickedCard={pickedCard}
                    onPickCard={pickCard}
                    onInspect={(card, rect) => inspectCard(card, rect)}
                    onInspectEnd={stopInspecting}
                    onPin={(card, rect) => inspectCard(card, rect, true)}
                    onReplace={(patternId) => {
                      commit((current) => replacePattern(current, playerId, patternId))
                      setPickedCard(null)
                      playSound('cardDrop')
                    }}
                  />
                  <HandRail
                    state={state}
                    me={me}
                    isMyTurn={isMyTurn}
                    saving={saving}
                    selectedSymbols={selectedSymbols}
                    pickedCard={pickedCard}
                    onToggleSymbol={toggleConvertCard}
                    onPickCard={pickCard}
                    onPlacePicked={placePickedCard}
                    onInspect={(card, rect) => inspectCard(card, rect)}
                    onInspectEnd={stopInspecting}
                    onPin={(card, rect) => inspectCard(card, rect, true)}
                    onTrade={(cardId) => {
                      commit((current) => offerTrade(current, playerId, cardId))
                      playSound('action')
                    }}
                    onTradeCancel={() => commit((current) => cancelTrade(current, playerId))}
                    onTradeResponse={(cardId) => {
                      commit((current) => respondToTrade(current, playerId, cardId))
                      playSound(cardId ? 'cardDrop' : 'error')
                    }}
                  />
                </div>
              </div>
            </section>
            <GameLog state={state} />
          </>
        )}

        {state.pending ? (
          <ReactionBanner
            state={state}
            me={me}
            cards={reactionCards}
            countdown={countdown}
            saving={saving}
            onPlay={(cardId) => {
              commit((current) => playReaction(current, playerId, cardId))
              playSound('cardLand')
            }}
            onPass={() => commit((current) => passReaction(current, playerId))}
          />
        ) : null}

        {state.pendingDecision ? (
          <SwapDecisionTray
            state={state}
            me={me}
            countdown={decisionCountdown}
            saving={saving}
            onChoose={(cardId) => {
              commit((current) => respondToSwap(current, playerId, cardId))
              playSound('cardLand')
            }}
          />
        ) : null}

        {draftAction ? (
          <ActionDialog
            action={draftAction}
            state={state}
            me={me}
            onClose={() => setDraftAction(null)}
            onConfirm={(options) => {
              commit((current) => beginAction(current, playerId, draftAction.id, options))
              setDraftAction(null)
              playSound('cardLand')
            }}
          />
        ) : null}

        {state.status === 'finished' && outcomeReady ? <WinnerDialog state={state} me={me} onLeave={leaveTable} /> : null}
        {cinematic
          ? <CardCinematic event={cinematic} />
          : turnCinematic
            ? <TurnCinematic key={turnCinematic.id} cue={turnCinematic} isMine={turnCinematic.playerId === playerId} playerIndex={state.players.findIndex((player) => player.id === turnCinematic.playerId)} />
            : null}
        {duelGuideMode ? (
          <DuelRulesGuide
            intro={duelGuideMode === 'intro'}
            onClose={() => {
              const intro = duelGuideMode === 'intro'
              setDuelGuideMode(null)
              if (intro) scheduleTurnCinematic(state)
            }}
          />
        ) : null}
        {peekReveal && peekTarget ? <PeekReveal player={peekTarget} countdown={peekCountdown} /> : null}
        {joinSignal && state.status === 'lobby' ? <JoinSignal signal={joinSignal} /> : null}
        {alonePromptKey && alonePromptKey === aloneCandidateKey ? (
          <AbandonedGamePanel
            players={disconnectedHumans}
            onContinue={() => {
              commit((current) => replacePlayersWithBots(current, disconnectedHumans.map((player) => player.id)))
              setAlonePromptKey('')
            }}
            onWait={() => {
              setDismissedAloneKey(aloneCandidateKey)
              setAlonePromptKey('')
            }}
            onLeave={leaveTable}
          />
        ) : null}
        {celebration ? <ScoreBurst key={`score-${celebration}`} /> : null}
        {dropBurst ? <DropBurst key={`drop-${dropBurst.id}`} burst={dropBurst} /> : null}
        {inspector && typeof document !== 'undefined'
          ? createPortal(<CardInspector inspector={inspector} onClose={() => setInspector(null)} />, document.body)
          : null}
        {notice ? <div className="toast" role="status">{notice}</div> : null}
        {saving ? <div className="sync-light" aria-label="Saving game" /> : null}
      </main>

      <DragOverlay dropAnimation={{ duration: 180, easing: 'ease-out' }}>
        {activeDrag ? (
          <div className={`drag-preview-shell drag-preview-${activeDrag.kind}`}>
            <span className="drag-preview-aura" />
            <DragPreview data={activeDrag} />
          </div>
        ) : null}
      </DragOverlay>
    </DndContext>
  )
}

function LobbyGate(props: {
  name: string
  joinCode: string
  notice: string
  saving: boolean
  online: boolean
  audioPreferences: AudioPreferences
  onNameChange: (name: string) => void
  onCodeChange: (code: string) => void
  onCreate: () => void
  onJoin: () => void
  onAudioPreferences: (preferences: AudioPreferences) => void
}) {
  return (
    <main className="lobby-gate">
      <TableAtmosphere variant="lobby" />
      <AudioControl className="lobby-sound" preferences={props.audioPreferences} onChange={props.onAudioPreferences} />
      <section className="lobby-art" aria-hidden="true">
        <div className="card-back card-back-one" />
        <div className="card-back card-back-two" />
      </section>
      <section className="lobby-panel">
        <h1 className="wordmark">
          <img src="/assets/mosaic-logo.webp" alt="" draggable={false} />
          <span className="brand-text">MOSAIC</span>
        </h1>
        <p className="lobby-subtitle">Gather the symbols. Complete the pattern. Change the table.</p>
        <label className="field-label">
          Player name
          <input value={props.name} maxLength={20} autoComplete="nickname" onChange={(event) => props.onNameChange(event.target.value)} />
        </label>
        <button className="button primary-button create-button" disabled={props.saving} onClick={props.onCreate}>
          <Play /> Create online room
        </button>
        <div className="join-divider"><span>or join a table</span></div>
        <div className="join-fields">
          <input
            aria-label="Room code"
            value={props.joinCode}
            maxLength={8}
            placeholder="ROOM CODE"
            onChange={(event) => props.onCodeChange(event.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))}
            onKeyDown={(event) => {
              if (event.key === 'Enter') props.onJoin()
            }}
          />
          <button className="button" disabled={props.saving || !props.joinCode} onClick={props.onJoin}><DoorOpen /> Join</button>
        </div>
        <div className={`connection-state ${props.online ? 'connected' : ''}`}>
          <span /> {props.online ? 'Online multiplayer ready' : 'Local table mode'}
        </div>
        {props.notice ? <p className="gate-notice" role="alert">{props.notice}</p> : null}
      </section>
    </main>
  )
}

function TopBar(props: {
  state: GameState
  active: Player
  isMyTurn: boolean
  responseNeeded: boolean
  online: boolean
  audioPreferences: AudioPreferences
  onCopy: () => void
  onLeave: () => void
  onOpenDuelRules: () => void
  onAudioPreferences: (preferences: AudioPreferences) => void
}) {
  const turnTitle = props.state.status !== 'playing'
    ? 'Waiting room'
    : props.responseNeeded
      ? 'Your reaction'
      : props.isMyTurn
        ? 'Your turn'
        : `${props.active?.name ?? 'Waiting'}'s turn`
  const turnDetail = props.responseNeeded
    ? 'Play a Reaction or pass'
    : props.state.status === 'playing'
      ? phaseCopy[props.state.step]
      : 'Waiting for players'
  return (
    <header className="topbar">
      <div className="compact-wordmark">
        <img src="/assets/mosaic-logo.webp" alt="" draggable={false} />
        <span className="brand-text">MOSAIC</span>
      </div>
      <button className="room-code" onClick={props.onCopy} title="Copy invite link">
        <span>Room</span><strong>{props.state.roomCode}</strong><Copy />
      </button>
      <div className="top-stat"><span>Round</span><strong>{props.state.round}{props.state.roundLimit ? ` / ${props.state.roundLimit}` : ''}</strong></div>
      <div className={`turn-status ${props.isMyTurn ? 'mine' : ''} ${props.responseNeeded ? 'response' : ''}`} aria-live="polite">
        <span>{turnTitle}</span>
        <strong>{turnDetail}</strong>
      </div>
      <div className="top-actions">
        {props.state.status === 'playing' && props.state.rulesMode === 'duel' ? (
          <button className="duel-rules-button" onClick={props.onOpenDuelRules}><Swords /> Duel Rules</button>
        ) : null}
        <span className={`online-dot ${props.online ? 'connected' : ''}`} title={props.online ? 'Online' : 'Local'} />
        <AudioControl preferences={props.audioPreferences} onChange={props.onAudioPreferences} />
        <button className="icon-button" onClick={props.onLeave} title="Leave table"><LogOut /></button>
      </div>
    </header>
  )
}

function AudioControl(props: {
  preferences: AudioPreferences
  onChange: (preferences: AudioPreferences) => void
  className?: string
}) {
  const audible = props.preferences.sfxEnabled || props.preferences.musicEnabled
  const update = (next: Partial<AudioPreferences>) => props.onChange({ ...props.preferences, ...next })
  return (
    <details className={`audio-control ${props.className ?? ''}`}>
      <summary className="icon-button" title="Audio settings" aria-label="Audio settings">
        {audible ? <Volume2 /> : <VolumeX />}
      </summary>
      <div className="audio-popover" role="group" aria-label="Audio mixer">
        <strong>Audio mixer</strong>
        <label className="audio-toggle-row">
          <span><Volume2 /> Effects</span>
          <input
            type="checkbox"
            checked={props.preferences.sfxEnabled}
            onChange={(event) => update({ sfxEnabled: event.target.checked })}
          />
          <i aria-hidden="true" />
        </label>
        <label className="audio-slider-row">
          <span>{Math.round(props.preferences.sfxVolume * 100)}%</span>
          <input
            type="range"
            min="0"
            max="100"
            value={Math.round(props.preferences.sfxVolume * 100)}
            disabled={!props.preferences.sfxEnabled}
            onChange={(event) => update({ sfxVolume: Number(event.target.value) / 100 })}
            aria-label="Effects volume"
          />
        </label>
        <label className="audio-toggle-row">
          <span><Music /> Music</span>
          <input
            type="checkbox"
            checked={props.preferences.musicEnabled}
            onChange={(event) => update({ musicEnabled: event.target.checked })}
          />
          <i aria-hidden="true" />
        </label>
        <label className="audio-slider-row">
          <span>{Math.round(props.preferences.musicVolume * 100)}%</span>
          <input
            type="range"
            min="0"
            max="100"
            value={Math.round(props.preferences.musicVolume * 100)}
            disabled={!props.preferences.musicEnabled}
            onChange={(event) => update({ musicVolume: Number(event.target.value) / 100 })}
            aria-label="Music volume"
          />
        </label>
      </div>
    </details>
  )
}

function WaitingRoom(props: {
  state: GameState
  me: Player
  isHost: boolean
  saving: boolean
  onlinePlayerIds: Set<string>
  presenceSynced: boolean
  onCopy: () => void
  onAddBot: () => void
  onRemoveBot: (botId: string) => void
  onRoundLimit: (limit: RoundLimit) => void
  onStart: () => void
}) {
  return (
    <section className="waiting-room">
      <TableAtmosphere variant="lobby" />
      <div className="waiting-board">
        <div className="waiting-crest"><Users /></div>
        <h2>{props.state.players.length}/4 players at the table</h2>
        {props.state.players.length === 2 ? (
          <div className="duel-lobby-banner"><Swords /><span><strong>2 Players — Duel Rules</strong>Fixed turns and Duel card text will be used.</span></div>
        ) : null}
        <div className="seated-players">
          {props.state.players.map((player, index) => {
            const online = player.isBot || !props.presenceSynced || props.onlinePlayerIds.has(player.id)
            return (
              <div className={`seat ${player.isBot ? 'bot' : ''} ${online ? 'online' : 'offline'}`} key={player.id}>
                <span>{index + 1}</span>
                <strong>{player.name}</strong>
                <small>{player.isBot ? 'Test bot' : online ? 'Connected' : 'Reconnecting'}</small>
                {player.isBot ? <Cpu /> : !online ? <WifiOff /> : player.id === props.state.hostId ? <Crown /> : <Check />}
                {props.isHost && player.isBot ? (
                  <button className="seat-remove" onClick={() => props.onRemoveBot(player.id)} title={`Remove ${player.name}`}>
                    <Trash2 />
                  </button>
                ) : null}
              </div>
            )
          })}
          {Array.from({ length: 4 - props.state.players.length }, (_, index) => <div className="seat open" key={index}><span>+</span><em>Open seat</em></div>)}
        </div>
        <div className="round-limit-control">
          <span>Match length</span>
          <div className="segmented-control" aria-label="Round limit">
            {([null, 6, 8, 10] as RoundLimit[]).map((limit) => (
              <button
                className={props.state.roundLimit === limit ? 'selected' : ''}
                disabled={!props.isHost || props.saving}
                key={limit ?? 'open'}
                onClick={() => props.onRoundLimit(limit)}
              >
                {limit ?? 'Open'}
              </button>
            ))}
          </div>
        </div>
        <div className="waiting-actions">
          <button className="button" onClick={props.onCopy}><Link2 /> Copy invite</button>
          {props.isHost ? (
            <>
              <button className="button" disabled={props.saving || props.state.players.length >= 4} onClick={props.onAddBot}>
                <Cpu /> Add test bot
              </button>
              <button className="button primary-button" disabled={props.saving || props.state.players.length < 2} onClick={props.onStart}>
                <Play /> Start game
              </button>
            </>
          ) : <p>Waiting for the host to begin.</p>}
        </div>
      </div>
    </section>
  )
}

function PlayerRail(props: {
  state: GameState
  me: Player
  active: Player
  onlinePlayerIds: Set<string>
  presenceSynced: boolean
  botThinkingId: string
  responsePlayerIds: Set<string>
}) {
  return (
    <aside className="player-rail">
      <h2>Players</h2>
      <div className="player-list">
        {props.state.players.map((player, index) => {
          const alliance = allianceForPlayer(props.state, player.id)
          const online = player.isBot || !props.presenceSynced || props.onlinePlayerIds.has(player.id)
          const thinking = props.botThinkingId === player.id
          const active = props.active.id === player.id
          const responseNeeded = props.responsePlayerIds.has(player.id)
          return (
            <div
              className={`player-tile ${active ? 'active' : ''} ${responseNeeded ? 'response-needed' : ''} ${props.me.id === player.id ? 'self' : ''} ${player.isBot ? 'bot' : ''} ${online ? 'online' : 'offline'} ${thinking ? 'thinking' : ''}`}
              key={player.id}
            >
              <div className="player-emblem" style={{ backgroundPosition: `${index * 23}% ${index * 17}%` }} />
              <div className="player-info">
                <strong>{player.name}</strong>
                <span>{player.symbols.length} symbols · {player.actions.length} actions</span>
                <small className="player-presence">
                  {thinking ? 'Choosing a move' : player.isBot ? 'AI controlled' : online ? 'Online' : 'Disconnected'}
                </small>
                {active ? <small className="turn-marker active-marker">Active turn</small> : null}
                {responseNeeded ? <small className="turn-marker response-marker">Response needed</small> : null}
                <div className="progress-pips" aria-label={`${player.completed.length} completed patterns`}>
                  {Array.from({ length: 5 }, (_, pip) => <i className={pip < player.completed.length ? 'filled' : ''} key={pip} />)}
                </div>
              </div>
              <div className="player-score">{player.isBot ? <Cpu /> : props.state.rulesMode === 'classic' && index === props.state.firstMove ? <Crown /> : alliance ? <Handshake /> : !online ? <WifiOff /> : null}<strong>{player.score}</strong></div>
            </div>
          )
        })}
      </div>
      <div className="deck-counts">
        <div><span className="mini-card-back" /><p><strong>{props.state.symbolDeck.length}</strong> Symbols</p></div>
        <div><span className="mini-card-back action-back" /><p><strong>{props.state.actionDeck.length}</strong> Actions</p></div>
      </div>
      {props.state.endTriggered ? <div className="final-round"><Clock3 /> Final round in progress</div> : null}
    </aside>
  )
}

function Board(props: {
  state: GameState
  me: Player
  active: Player
  isMyTurn: boolean
  saving: boolean
  activeDrag: DragCardData | null
  pickedCard: DragCardData | null
  reactionCards: ActionCard[]
  selectedSymbols: string[]
  onPickCard: (data: DragCardData) => void
  onPlacePicked: (dropId: DropTargetId) => void
  onToggleSymbol: (cardId: string) => void
  onConvert: () => void
  onAdvance: () => void
  onInspect: (card: Card, rect: DOMRect) => void
  onInspectEnd: () => void
  onPin: (card: Card, rect: DOMRect) => void
}) {
  const blocked = Boolean(props.state.pending || props.state.pendingDecision)
  const canTake = props.isMyTurn && props.state.step === 'market' && !blocked && !props.saving
  const canAct = props.isMyTurn && props.state.step === 'action' && !blocked && !props.saving
  const canConvert = props.isMyTurn && props.state.step === 'convert' && !props.state.pendingDecision && !props.saving
  const canFinish = props.isMyTurn && props.state.step === 'score' && !blocked && !props.saving
  const playMode: TablePlayMode = props.state.pending
    ? 'reaction'
    : canAct ? 'action' : canFinish ? 'score' : 'inactive'
  const candidate = props.activeDrag ?? props.pickedCard
  const reactionIds = new Set(props.reactionCards.map((card) => card.id))
  const validPlayCandidate = Boolean(candidate && (
    playMode === 'action'
      ? candidate.kind === 'action' && candidate.card.deck === 'Action' && canPlayActionCard(props.state, props.me, candidate.card)
      : playMode === 'reaction'
        ? candidate.kind === 'action' && candidate.card.deck === 'Action' && reactionIds.has(candidate.card.id)
        : playMode === 'score'
          ? candidate.kind === 'pattern' && candidate.card.deck === 'Pattern' && canScore(props.me, candidate.card)
          : false
  ))
  const conversionCards = props.selectedSymbols.flatMap((id) => {
    const card = props.me.symbols.find((candidateCard) => candidateCard.id === id)
    return card ? [card] : []
  })
  const validConversionCandidate = Boolean(candidate
    && canConvert
    && candidate.kind === 'symbol'
    && candidate.card.deck === 'Symbol'
    && (props.selectedSymbols.includes(candidate.card.id) || props.selectedSymbols.length < 2))
  const pendingMarketCard = props.state.pending?.kind === 'market'
    ? props.state.market.find((card) => card.id === props.state.pending?.marketCardId)
    : undefined
  const tapLabel = candidate && validPlayCandidate
    ? candidate.card.deck === 'Pattern' ? `Score ${candidate.card.title}` : `Play ${candidate.card.title}`
    : undefined
  const activePhaseIndex = phaseTimeline.findIndex((phase) => phase.step === props.state.step)
  const phaseProgress = activePhaseIndex / (phaseTimeline.length - 1) * 100
  return (
    <section className="board">
      <TableAtmosphere />
      <div className={`phase-ribbon ${props.isMyTurn ? 'phase-local' : 'phase-observing'}`}>
        <ol
          className="phase-steps"
          aria-label="Turn phases"
          style={{ '--phase-progress': `${phaseProgress}%` } as CSSProperties}
        >
          {phaseTimeline.map((phase, index) => {
            const status = index < activePhaseIndex ? 'completed' : index === activePhaseIndex ? 'active' : 'upcoming'
            return (
              <li className={`phase-step ${status}`} aria-current={status === 'active' ? 'step' : undefined} key={phase.step}>
                <span className="phase-medallion" aria-hidden="true">
                  <img src={phase.asset} alt="" />
                  <span>{index + 1}</span>
                </span>
                <span className="phase-step-copy">
                  <small>Phase {index + 1}</small>
                  <strong>{phase.label}</strong>
                </span>
              </li>
            )
          })}
        </ol>
        <strong>{props.isMyTurn ? phaseCopy[props.state.step] : `${props.active.name}'s turn`}</strong>
        {props.isMyTurn && props.state.step !== 'market' ? (
          <button className="button phase-button" disabled={props.saving} onClick={props.onAdvance}>
            {canFinish ? <RefreshCw /> : <FastForward />} {canFinish ? 'End turn' : 'Continue'}
          </button>
        ) : <span className="phase-spacer" />}
      </div>

      <DropZone
        id="table-play-drop"
        className={`table-field table-drop-surface mode-${playMode} ${validPlayCandidate ? 'available' : ''}`}
        tapReady={Boolean(props.pickedCard && validPlayCandidate)}
        tapLabel={tapLabel}
        onTap={() => props.onPlacePicked('table-play-drop')}
      >
        <div className={`market-board-row ${canConvert ? 'with-conversion' : ''}`}>
          <div className="market-zone">
            <SectionLabel title="Market" detail={props.state.picksRemaining > 1 ? `${props.state.picksRemaining} picks` : undefined} />
            <div className="market-cards">
              {props.state.market.map((card) => (
                <DraggableCard
                  key={card.id}
                  id={`market-${card.id}`}
                  data={{ kind: 'market', card }}
                  disabled={!canTake}
                  selected={props.pickedCard?.card.id === card.id}
                  onInspect={props.onInspect}
                  onInspectEnd={props.onInspectEnd}
                  onPin={props.onPin}
                >
                  <SymbolCardView
                    card={card}
                    variant="market"
                    selected={props.pickedCard?.card.id === card.id}
                    disabled={!canTake}
                    onClick={() => props.onPickCard({ kind: 'market', card })}
                  />
                </DraggableCard>
              ))}
              {Array.from({ length: Math.max(0, 5 - props.state.market.length) }, (_, index) => <div className="empty-market-slot" key={index} />)}
            </div>
          </div>

          {canConvert ? (
            <DropZone
              id="convert-drop"
              className={`table-conversion-tray ${validConversionCandidate ? 'available' : ''}`}
              tapReady={Boolean(props.pickedCard && validConversionCandidate)}
              tapLabel={props.pickedCard && validConversionCandidate ? `Place ${props.pickedCard.card.title}` : undefined}
              onTap={() => props.onPlacePicked('convert-drop')}
            >
              <div className="conversion-engraving"><Gem /><strong>Conversion</strong></div>
              <div className="conversion-sockets">
                {[0, 1].map((index) => {
                  const card = conversionCards[index]
                  return card
                    ? <div className="conversion-card" key={card.id}><SymbolCardView card={card} variant="hand" selected onClick={() => props.onToggleSymbol(card.id)} /></div>
                    : <div className="conversion-socket" aria-hidden="true" key={index}><Gem /></div>
                })}
              </div>
              <div className="conversion-result"><span className="mini-card-back action-back" /><Sparkles /></div>
              <button className="button compact-button conversion-command" disabled={conversionCards.length !== 2} onClick={props.onConvert}>
                Convert
              </button>
            </DropZone>
          ) : null}
        </div>

        {props.state.pending ? (
          <div className="table-card-stack">
            {props.state.pending.action ? (
              <div className="table-stack-card stack-origin"><ActionCardView card={props.state.pending.action} playable={false} /></div>
            ) : pendingMarketCard ? (
              <div className="table-stack-card stack-origin"><SymbolCardView card={pendingMarketCard} variant="market" disabled /></div>
            ) : null}
            {props.state.pending.reactions.map((play, index) => (
              <div className="table-stack-card stack-reaction" style={{ '--stack-index': index } as CSSProperties} key={play.card.id}>
                <ActionCardView card={play.card} playable={false} />
              </div>
            ))}
          </div>
        ) : null}
      </DropZone>
    </section>
  )
}

function PatternRack(props: {
  state: GameState
  me: Player
  isMyTurn: boolean
  saving: boolean
  pickedCard: DragCardData | null
  onPickCard: (data: DragCardData) => void
  onInspect: (card: Card, rect: DOMRect) => void
  onInspectEnd: () => void
  onPin: (card: Card, rect: DOMRect) => void
  onReplace: (patternId: string) => void
}) {
  const canFinish = props.isMyTurn && props.state.step === 'score' && !props.state.pending && !props.state.pendingDecision && !props.saving
  const canReplace = canFinish && props.state.patternDeck.length > 0
  const readyPatterns = props.me.patterns.filter((pattern) => canScore(props.me, pattern)).length
  return (
    <section className={`pattern-rack ${canFinish ? 'available' : ''}`}>
      <SectionLabel title="Patterns" detail={readyPatterns ? `${readyPatterns} ready` : 'Objectives'} />
      <div className="pattern-cards">
        {props.me.patterns.map((pattern) => {
          const ready = canScore(props.me, pattern)
          return (
            <div className="pattern-slot" key={pattern.id}>
              <DraggableCard
                id={`pattern-${pattern.id}`}
                data={{ kind: 'pattern', card: pattern }}
                disabled={!canFinish || !ready}
                selected={props.pickedCard?.card.id === pattern.id}
                onInspect={props.onInspect}
                onInspectEnd={props.onInspectEnd}
                onPin={props.onPin}
              >
                <PatternCardView
                  card={pattern}
                  ready={ready}
                  disabled={!canFinish || !ready}
                  onClick={() => props.onPickCard({ kind: 'pattern', card: pattern })}
                />
              </DraggableCard>
              {canReplace ? (
                <button className="replace-pattern-button" onClick={() => props.onReplace(pattern.id)}>
                  <RefreshCw /> Replace · ends turn
                </button>
              ) : null}
            </div>
          )
        })}
      </div>
    </section>
  )
}

function HandRail(props: {
  state: GameState
  me: Player
  isMyTurn: boolean
  saving: boolean
  selectedSymbols: string[]
  pickedCard: DragCardData | null
  onToggleSymbol: (cardId: string) => void
  onPickCard: (data: DragCardData) => void
  onPlacePicked: (dropId: DropTargetId) => void
  onTrade: (cardId: string) => void
  onTradeCancel: () => void
  onTradeResponse: (cardId?: string) => void
  onInspect: (card: Card, rect: DOMRect) => void
  onInspectEnd: () => void
  onPin: (card: Card, rect: DOMRect) => void
}) {
  const canConvert = props.isMyTurn && props.state.step === 'convert' && !props.state.pendingDecision
  const canAct = props.isMyTurn && props.state.step === 'action' && !props.state.pending && !props.state.pendingDecision
  const legalReactionIds = new Set(eligibleReactionCards(props.state, props.me.id).map((card) => card.id))
  const handCards: Array<{ kind: 'symbol'; card: SymbolCard } | { kind: 'action'; card: ActionCard }> = [
    ...props.me.symbols.map((card) => ({ kind: 'symbol' as const, card })),
    ...props.me.actions.map((card) => ({ kind: 'action' as const, card })),
  ]
  return (
    <aside className="hand-rail">
      <div className="hand-toolbar">
        <div className="hand-heading">
          <Gem />
          <h2>Your hand</h2>
          <span>{handCards.length}</span>
          <small>{props.me.symbols.length} Symbols · {props.me.actions.length} Actions</small>
        </div>
      </div>

      <DropZone
        id="hand-drop"
        className="player-hand-drop"
        tapReady={props.pickedCard?.kind === 'market'}
        tapLabel={props.pickedCard?.kind === 'market' ? `Take ${props.pickedCard.card.title}` : undefined}
        onTap={() => props.onPlacePicked('hand-drop')}
      >
        <div className="player-hand-cards">
          {handCards.map((entry, index) => {
            const fanOffset = index - (handCards.length - 1) / 2
            const fan = {
              angle: fanOffset * 1.75,
              rise: Math.abs(fanOffset) * 3.2,
              order: index,
            }
            if (entry.kind === 'symbol') {
              const card = entry.card
              return (
                <DraggableCard
                  key={card.id}
                  id={`symbol-${card.id}`}
                data={{ kind: 'symbol', card }}
                disabled={!canConvert}
                fan={fan}
                selected={props.selectedSymbols.includes(card.id)}
                onInspect={props.onInspect}
                onInspectEnd={props.onInspectEnd}
                onPin={props.onPin}
              >
                  <SymbolCardView
                    card={card}
                    variant="hand"
                    selected={props.selectedSymbols.includes(card.id)}
                    disabled={!canConvert}
                    onClick={() => props.onToggleSymbol(card.id)}
                  />
                </DraggableCard>
              )
            }
            const card = entry.card
            const standardPlayable = canAct && canPlayActionCard(props.state, props.me, card)
            const reactionPlayable = card.kind === 'Reaction' && legalReactionIds.has(card.id)
            const playable = standardPlayable || reactionPlayable
            return (
              <DraggableCard
                key={card.id}
                id={`action-${card.id}`}
                data={{ kind: 'action', card }}
                disabled={!playable}
                fan={fan}
                selected={props.pickedCard?.card.id === card.id}
                onInspect={props.onInspect}
                onInspectEnd={props.onInspectEnd}
                onPin={props.onPin}
              >
                <ActionCardView
                  card={card}
                  playable={playable}
                  onClick={playable ? () => props.onPickCard({ kind: 'action', card }) : undefined}
                />
              </DraggableCard>
            )
          })}
          {handCards.length === 0 ? <p className="empty-hand">Your hand is empty</p> : null}
        </div>
      </DropZone>

      <div className="hand-utility-row">
        {props.me.proofs.length ? (
          <div className="proof-row"><Sparkles /><span>Proof</span>{props.me.proofs.map((card) => <strong key={card.id}>{card.title}</strong>)}</div>
        ) : null}
        <AlliancePanel {...props} />
      </div>
    </aside>
  )
}

function AlliancePanel(props: Pick<Parameters<typeof HandRail>[0], 'state' | 'me' | 'onTrade' | 'onTradeCancel' | 'onTradeResponse'>) {
  const alliance = allianceForPlayer(props.state, props.me.id)
  const [giveCard, setGiveCard] = useState('')
  const [responseCard, setResponseCard] = useState('')
  if (!alliance) return null
  const partnerId = alliance.ownerId === props.me.id ? alliance.partnerId : alliance.ownerId
  const partner = props.state.players.find((player) => player.id === partnerId)
  const proposal = alliance.proposal
  return (
    <section className="alliance-panel">
      <div className="alliance-title"><Handshake /><strong>Allied with {partner?.name}</strong></div>
      {alliance.tradeUsed ? <p>Trade completed. Score a Collection during this Alliance to unlock Friendly Trade.</p> : proposal?.recipientId === props.me.id ? (
        <>
          <div className="alliance-offer-card">
            <span className={symbolClass[proposal.offeredCard.title]}>{symbolGlyph[proposal.offeredCard.title]}</span>
            <p><strong>{partner?.name} offers {proposal.offeredCard.title}</strong><small>Choose any one of your Symbols to return.</small></p>
          </div>
          <select value={responseCard} onChange={(event) => setResponseCard(event.target.value)}>
            <option value="">Choose your Symbol</option>
            {props.me.symbols.map((card) => <option value={card.id} key={card.id}>{card.title}</option>)}
          </select>
          <div className="alliance-actions">
            <button className="button compact-button" disabled={!responseCard} onClick={() => props.onTradeResponse(responseCard)}><Check /> Accept</button>
            <button className="icon-button" onClick={() => props.onTradeResponse()} title="Decline trade"><X /></button>
          </div>
        </>
      ) : proposal ? (
        <div className="alliance-waiting">
          <p>Your {proposal.offeredCard.title} is reserved. Waiting for {partner?.name}.</p>
          <button className="button ghost-button compact-button" onClick={props.onTradeCancel}><X /> Cancel offer</button>
        </div>
      ) : (
        <>
          <div className="trade-selects">
            <select value={giveCard} onChange={(event) => setGiveCard(event.target.value)}>
              <option value="">Offer a Symbol</option>
              {props.me.symbols.map((card) => <option value={card.id} key={card.id}>{card.title}</option>)}
            </select>
          </div>
          <button className="button compact-button" disabled={!giveCard} onClick={() => props.onTrade(giveCard)}><Handshake /> Offer trade</button>
        </>
      )}
    </section>
  )
}

function ReactionBanner(props: {
  state: GameState
  me: Player
  cards: ActionCard[]
  countdown: number
  saving: boolean
  onPlay: (cardId: string) => void
  onPass: () => void
}) {
  const pending = props.state.pending!
  const actor = props.state.players.find((player) => player.id === pending.actorId)
  const eventName = pending.kind === 'market'
    ? `${actor?.name} chose a Market Symbol`
    : `${actor?.name} played ${pending.action?.title}`
  const timerStyle = {
    '--reaction-progress': `${Math.max(0, Math.min(1, props.countdown / 7)) * 360}deg`,
  } as CSSProperties
  return (
    <section
      className={`reaction-banner ${props.cards.length ? 'your-reaction' : ''}`}
      role="dialog"
      aria-label="Reaction window"
      style={timerStyle}
    >
      <div className="reaction-sparks" aria-hidden="true">
        {Array.from({ length: 12 }, (_, index) => <i style={{ '--i': index } as CSSProperties} key={index} />)}
      </div>
      <div className="reaction-timer"><Shield /><strong>{props.countdown}</strong></div>
      <div className="reaction-copy"><span>Reaction window</span><strong>{eventName}</strong></div>
      {pending.reactions.map((play) => <div className="reaction-stack-card" key={play.card.id}>{play.card.title}</div>)}
      {props.cards.length ? (
        <div className="reaction-options">
          {props.cards.map((card) => <button className="button reaction-button" disabled={props.saving} key={card.id} onClick={() => props.onPlay(card.id)}>{card.title}</button>)}
          <button className="button ghost-button" disabled={props.saving} onClick={props.onPass}>Pass</button>
        </div>
      ) : <p>Waiting for eligible reactions…</p>}
    </section>
  )
}

function SwapDecisionTray(props: {
  state: GameState
  me: Player
  countdown: number
  saving: boolean
  onChoose: (cardId: string) => void
}) {
  const decision = props.state.pendingDecision!
  const actor = props.state.players.find((player) => player.id === decision.actorId)
  const target = props.state.players.find((player) => player.id === decision.targetId)
  const choosing = props.me.id === decision.targetId && !props.me.isBot
  return (
    <section className={`swap-decision-tray ${choosing ? 'choosing' : ''}`} aria-live="assertive">
      <div className="swap-decision-heading">
        <RefreshCw />
        <p><small>SWAP decision</small><strong>{choosing ? 'Choose the Symbol you will return' : `${target?.name} is choosing a return Symbol`}</strong></p>
        <span><Clock3 /> {props.countdown}s</span>
      </div>
      <div className="swap-offer-summary">
        <span className={symbolClass[decision.offeredCard.title]}>{symbolGlyph[decision.offeredCard.title]}</span>
        <p><strong>{actor?.name} offers {decision.offeredCard.title}</strong><small>The exchange completes after the recipient chooses.</small></p>
      </div>
      {choosing ? (
        <div className="swap-return-options">
          {props.me.symbols.map((card) => (
            <SymbolCardView
              card={card}
              variant="hand"
              disabled={props.saving}
              key={card.id}
              onClick={() => props.onChoose(card.id)}
            />
          ))}
        </div>
      ) : <div className="decision-pulse"><i /><span>{target?.isBot ? 'AI is evaluating the trade' : 'Waiting for player'}</span></div>}
    </section>
  )
}

function CardInspector({ inspector, onClose }: { inspector: InspectorState; onClose: () => void }) {
  const containerRef = useRef<HTMLElement | null>(null)
  const [position, setPosition] = useState({ left: inspector.anchor.right + 14, top: inspector.anchor.top - 48 })
  const card = inspector.card
  const preview = card.deck === 'Symbol'
    ? <SymbolCardView card={card} variant="market" disabled />
    : card.deck === 'Pattern'
      ? <PatternCardView card={card} ready={false} disabled />
      : <ActionCardView card={card} playable={false} />

  useLayoutEffect(() => {
    if (inspector.pinned) return undefined
    const element = containerRef.current
    if (!element) return undefined
    const updatePosition = () => {
      const bounds = element.getBoundingClientRect()
      const margin = 12
      const gap = 14
      const roomOnRight = window.innerWidth - inspector.anchor.right - gap
      const preferredLeft = roomOnRight >= bounds.width
        ? inspector.anchor.right + gap
        : inspector.anchor.left - bounds.width - gap
      setPosition({
        left: Math.max(margin, Math.min(window.innerWidth - bounds.width - margin, preferredLeft)),
        top: Math.max(margin, Math.min(window.innerHeight - bounds.height - margin, inspector.anchor.top - 48)),
      })
    }
    updatePosition()
    const frame = window.requestAnimationFrame(updatePosition)
    const settleTimers = [80, 260, 520].map((delay) => window.setTimeout(updatePosition, delay))
    const resizeObserver = new ResizeObserver(updatePosition)
    resizeObserver.observe(element)
    window.addEventListener('resize', updatePosition)
    window.addEventListener('scroll', updatePosition, true)
    return () => {
      window.cancelAnimationFrame(frame)
      settleTimers.forEach((timer) => window.clearTimeout(timer))
      resizeObserver.disconnect()
      window.removeEventListener('resize', updatePosition)
      window.removeEventListener('scroll', updatePosition, true)
    }
  }, [inspector.anchor.left, inspector.anchor.right, inspector.anchor.top, inspector.card.id, inspector.pinned])

  return (
    <div className={`card-inspector-layer ${inspector.pinned ? 'pinned' : 'transient'}`} onMouseDown={(event) => {
      if (inspector.pinned && event.target === event.currentTarget) onClose()
    }}>
      <section
        ref={containerRef}
        className="card-inspector"
        role={inspector.pinned ? 'dialog' : 'tooltip'}
        aria-modal={inspector.pinned || undefined}
        style={inspector.pinned ? undefined : position}
      >
        {inspector.pinned ? <button className="icon-button inspector-close" title="Close card preview" onClick={onClose}><X /></button> : null}
        <div className="inspector-card-preview">{preview}</div>
        <div className="inspector-copy">
          <small>{card.deck}{card.deck !== 'Symbol' ? ` · ${card.kind}` : ''}</small>
          <strong>{card.title}</strong>
          {'requirement' in card ? <p>{card.requirement}</p> : 'text' in card ? <p>{card.text}</p> : <p>{card.title} Symbol</p>}
        </div>
      </section>
    </div>
  )
}

function PeekReveal({ player, countdown }: { player: Player; countdown: number }) {
  return (
    <div className="modal-scrim peek-reveal-scrim" role="dialog" aria-modal="true" aria-label={`${player.name}'s revealed hand`}>
      <section className="peek-reveal">
        <div className="peek-reveal-heading">
          <span><Eye /></span>
          <p><small>PEEK</small><strong>{player.name}&apos;s hand</strong></p>
          <div className="peek-countdown"><Clock3 /><strong>{countdown}</strong></div>
        </div>
        <div className="peek-timer-track"><i /></div>
        <div className="peek-card-groups">
          <section>
            <div className="peek-group-title"><Gem /><strong>Symbols</strong><span>{player.symbols.length}</span></div>
            <div className="peek-card-row">
              {player.symbols.length
                ? player.symbols.map((card) => <SymbolCardView card={card} variant="hand" disabled key={card.id} />)
                : <p className="peek-empty">No Symbols</p>}
            </div>
          </section>
          <section>
            <div className="peek-group-title"><Swords /><strong>Actions</strong><span>{player.actions.length}</span></div>
            <div className="peek-card-row">
              {player.actions.length
                ? player.actions.map((card) => <ActionCardView card={card} playable={false} key={card.id} />)
                : <p className="peek-empty">No Actions</p>}
            </div>
          </section>
        </div>
      </section>
    </div>
  )
}

function ActionDialog(props: { action: ActionCard; state: GameState; me: Player; onClose: () => void; onConfirm: (options: ActionOptions) => void }) {
  const [targetId, setTargetId] = useState('')
  const [actorSymbolId, setActorSymbolId] = useState('')
  const [targetSymbolId, setTargetSymbolId] = useState('')
  const targets = props.state.players.filter((player) => {
    if (player.id === props.me.id) return false
    if (props.action.title === 'STEAL') return player.symbols.length > 0
    if (props.action.title === 'SWAP') return player.symbols.length > 0
    if (props.action.title === 'ALLIANCE') return !allianceForPlayer(props.state, player.id) && !allianceForPlayer(props.state, props.me.id)
    return true
  })
  const automaticTarget = props.state.players.length === 2 && targets.length === 1 ? targets[0] : undefined
  const effectiveTargetId = automaticTarget?.id ?? targetId
  const target = targets.find((player) => player.id === effectiveTargetId)
  const automaticTargetSymbol = props.action.title === 'SWAP' && target?.symbols.length === 1 ? target.symbols[0] : undefined
  const effectiveTargetSymbolId = automaticTargetSymbol?.id ?? targetSymbolId
  const valid = Boolean(effectiveTargetId) && (props.action.title !== 'SWAP' || (
    Boolean(actorSymbolId) && Boolean(effectiveTargetSymbolId) && target?.symbols.some((card) => card.id === effectiveTargetSymbolId)
  ))
  return (
    <div className="modal-scrim" onMouseDown={(event) => {
      if (event.target === event.currentTarget) props.onClose()
    }}>
      <section className="action-dialog" role="dialog" aria-modal="true" aria-label={`Play ${props.action.title}`}>
        <button className="icon-button close-button" onClick={props.onClose} title="Close"><X /></button>
        <ActionCardView card={props.action} playable={false} />
        <div className="action-dialog-body">
          <span>Play action</span>
          <h2>{props.action.title}</h2>
          <p>{props.action.text}</p>
          {!automaticTarget ? (
            <label className="field-label">Target player
              <select value={targetId} onChange={(event) => {
                setTargetId(event.target.value)
                setTargetSymbolId('')
              }}>
                <option value="">Choose a player</option>
                {targets.map((player) => <option value={player.id} key={player.id}>{player.name}</option>)}
              </select>
            </label>
          ) : null}
          {props.action.title === 'SWAP' ? (
            <div className="swap-picker">
              <div><strong>Your offer</strong>{props.me.symbols.map((card) => <button className={`tiny-symbol ${actorSymbolId === card.id ? 'selected' : ''}`} key={card.id} onClick={() => setActorSymbolId(card.id)}><span className={symbolClass[card.title]}>{symbolGlyph[card.title]}</span>{card.title}</button>)}</div>
              <RefreshCw />
              <div className="swap-hidden-picker">
                <strong>{target ? `Choose from ${target.name}` : 'Choose a target first'}</strong>
                <div className="swap-hidden-cards" aria-label={target ? `${target.name}'s face-down Symbols` : 'No target selected'}>
                  {target?.symbols.map((card, index) => (
                    <button
                      type="button"
                      className={`swap-hidden-card ${effectiveTargetSymbolId === card.id ? 'selected' : ''}`}
                      aria-label={`Face-down Symbol ${index + 1}`}
                      aria-pressed={effectiveTargetSymbolId === card.id}
                      key={card.id}
                      onClick={() => setTargetSymbolId(card.id)}
                    >
                      <span>{index + 1}</span>
                    </button>
                  ))}
                </div>
                <p>Symbol identities stay hidden.</p>
              </div>
            </div>
          ) : null}
          <button className="button primary-button" disabled={!valid} onClick={() => props.onConfirm({
            targetId: effectiveTargetId,
            actorSymbolId,
            targetSymbolId: effectiveTargetSymbolId,
          })}>
            <Swords /> Play {props.action.title}
          </button>
        </div>
      </section>
    </div>
  )
}

function WinnerDialog({ state, me, onLeave }: { state: GameState; me: Player; onLeave: () => void }) {
  const winners = state.players.filter((player) => state.winnerIds.includes(player.id))
  const won = state.winnerIds.includes(me.id)
  const sharedVictory = won && winners.length > 1
  return (
    <div className={`modal-scrim winner-scrim outcome-${won ? 'victory' : 'defeat'}`}>
      <section className={`winner-dialog ${won ? 'victory' : 'defeat'}`}>
        <div className="outcome-rings" aria-hidden="true"><i /><i /><i /></div>
        {won ? <Trophy /> : <Shield />}
        <span>{won ? sharedVictory ? 'Shared victory' : 'Victory' : 'Defeat'}</span>
        <h2>
          {won
            ? sharedVictory ? 'Your mosaics stand together' : 'You completed the winning mosaic'
            : `${winners.map((player) => player.name).join(' & ')} claimed the table`}
        </h2>
        <p className="outcome-copy">
          {won
            ? `${me.score} points and ${me.completed.length} completed Patterns sealed the match.`
            : `Your final mosaic reached ${me.score} points. The next table is already waiting.`}
        </p>
        <div className="final-scores">
          {[...state.players].sort((a, b) => b.score - a.score).map((player) => (
            <div className={`${player.id === me.id ? 'self' : ''} ${state.winnerIds.includes(player.id) ? 'winner' : ''}`} key={player.id}>
              <strong>{player.name}</strong>
              <span>{player.score} pts</span>
              <small>{player.completed.length} patterns</small>
            </div>
          ))}
        </div>
        <button className="button primary-button" onClick={onLeave}><DoorOpen /> Return to lobby</button>
      </section>
    </div>
  )
}

function CardCinematic({ event }: { event: CinematicEvent }) {
  if (event.kind === 'cancelled') {
    return (
      <section className="card-cinematic cinematic-cancelled" role="status" aria-live="assertive">
        <div className="counter-vignette" />
        <div className="counter-impact-flash" aria-hidden="true" />
        <div className="counter-stage">
          <div className="countered-action-card">
            <ActionCardView card={event.action} playable={false} />
          </div>
          <div className="countering-reaction-card">
            <ActionCardView card={event.counterCard} playable={false} />
          </div>
          <div className="counter-impact-seal" aria-hidden="true"><ShieldX /></div>
          <div className="counter-cracks" aria-hidden="true">
            {Array.from({ length: 8 }, (_, index) => <i style={{ '--i': index } as CSSProperties} key={index} />)}
          </div>
          <div className="counter-shards" aria-hidden="true">
            {Array.from({ length: 18 }, (_, index) => <i style={{ '--i': index } as CSSProperties} key={index} />)}
          </div>
        </div>
        <div className="counter-cancel-copy">
          <small>Countered</small>
          <strong>Action cancelled</strong>
          <span>{event.counterPlayerName} stopped {event.actorName}&apos;s {event.action.title} with {event.counterCard.title}.</span>
        </div>
      </section>
    )
  }

  const score = event.kind === 'score'
  return (
    <section className={`card-cinematic cinematic-${event.kind}`} aria-live="assertive">
      <div className="cinematic-vignette" />
      <div className="cinematic-rays" aria-hidden="true" />
      <div className="cinematic-particles" aria-hidden="true">
        {Array.from({ length: 24 }, (_, index) => <i style={{ '--i': index } as CSSProperties} key={index} />)}
      </div>
      <div className="cinematic-card">
        {score
          ? <PatternCardView card={event.pattern} ready={false} disabled />
          : <ActionCardView card={event.card} playable={false} />}
      </div>
      <div className="cinematic-copy">
        <small>{score ? 'Pattern completed' : event.kind === 'reaction' ? 'Reaction!' : 'Action played'}</small>
        <strong>{score ? event.pattern.title : event.card.title}</strong>
        <span>{event.playerName}{score ? ` scores +${event.pattern.points}` : ''}</span>
      </div>
    </section>
  )
}

function DuelRulesGuide({ intro, onClose }: { intro: boolean; onClose: () => void }) {
  return (
    <div className="modal-scrim duel-guide-scrim">
      <section className="duel-guide" role="dialog" aria-modal="true" aria-labelledby="duel-guide-title">
        <div className="duel-guide-seal"><Swords /></div>
        <span>Two-player game</span>
        <h2 id="duel-guide-title">Duel Rules</h2>
        <p>Both players use the same cards and artwork, with these Duel-specific rules.</p>
        <div className="duel-guide-rules">
          <article><strong>Fixed turns</strong><span>The starting player opens every round. Turns always alternate one at a time.</span></article>
          <article><strong>Alliance — Ceasefire</strong><span>Draw 1 Action. Neither player may play Steal, Swap, or Peek through the end of your next turn. Wait! or Protected can cancel it.</span></article>
          <article><strong>Friendly Trade — 7 points</strong><span>During your Alliance Ceasefire, convert 2 Symbols into 1 Action. The Alliance proof is spent when this Pattern scores.</span></article>
          <article><strong>Pattern replacement</strong><span>During Score, replace either Pattern to draw another. Replacing immediately ends your turn.</span></article>
        </div>
        <button className="button primary-button" onClick={onClose}><Play /> {intro ? 'Begin duel' : 'Back to table'}</button>
      </section>
    </div>
  )
}

function JoinSignal({ signal }: { signal: JoinSignalState }) {
  return (
    <div className={`join-signal ${signal.isBot ? 'bot' : ''}`} role="status">
      <span className="join-signal-rings" aria-hidden="true"><i /><i /><i /></span>
      <div>{signal.isBot ? <Cpu /> : <UserPlus />}</div>
      <p><small>{signal.isBot ? 'Test challenger ready' : 'A new player arrived'}</small><strong>{signal.playerName}</strong></p>
    </div>
  )
}

function AbandonedGamePanel(props: {
  players: Player[]
  onContinue: () => void
  onWait: () => void
  onLeave: () => void
}) {
  return (
    <div className="modal-scrim abandoned-scrim">
      <section className="abandoned-panel" role="dialog" aria-modal="true" aria-label="Other players disconnected">
        <div className="abandoned-icon"><WifiOff /></div>
        <span>Table interrupted</span>
        <h2>You are the only player still connected</h2>
        <p>
          {props.players.map((player) => player.name).join(', ')} {props.players.length === 1 ? 'has' : 'have'} left the table.
          Their exact hands, Patterns, score, and turn positions are preserved.
        </p>
        <div className="abandoned-seats">
          {props.players.map((player) => <div key={player.id}><WifiOff /><strong>{player.name}</strong><small>Seat preserved</small></div>)}
        </div>
        <button className="button primary-button ai-takeover" onClick={props.onContinue}><Cpu /> Continue with AI takeover</button>
        <div className="abandoned-actions">
          <button className="button ghost-button" onClick={props.onWait}><Clock3 /> Keep waiting</button>
          <button className="button ghost-button" onClick={props.onLeave}><DoorOpen /> Leave match</button>
        </div>
      </section>
    </div>
  )
}

function GameLog({ state }: { state: GameState }) {
  return (
    <details className="game-log">
      <summary><Menu /><strong>Game log</strong><span>{state.log[0]}</span></summary>
      <div>{state.log.map((line, index) => <p key={`${line}-${index}`}>{line}</p>)}</div>
    </details>
  )
}

function SymbolCardView(props: { card: SymbolCard; variant: 'market' | 'hand'; selected?: boolean; disabled?: boolean; onClick?: () => void }) {
  const slug = props.card.title.toLowerCase()
  return (
    <button
      className={`symbol-card ${props.variant} ${symbolClass[props.card.title]} ${props.selected ? 'selected' : ''}`}
      disabled={props.disabled}
      onClick={(event) => {
        event.stopPropagation()
        props.onClick?.()
      }}
      aria-label={`${props.card.title} Symbol`}
      style={cardArtStyle(`/assets/cards/symbol-${slug}.webp`)}
    >
      <span className="symbol-card-halo" aria-hidden="true" />
      <img
        className="symbol-illustration"
        src={`/assets/cards/symbol-art-${slug}.webp`}
        alt=""
        draggable={false}
      />
    </button>
  )
}

function PatternCardView(props: { card: PatternCard; ready: boolean; disabled: boolean; onClick?: () => void }) {
  const compactTitle = props.card.title.length >= 9
  const duelVariant = props.card.id === 'P12' && props.card.requirement.includes('Ceasefire')
  return (
    <button
      className={`pattern-card pattern-${props.card.kind.toLowerCase()} ${compactTitle ? 'compact-title' : ''} ${props.ready ? 'ready' : ''} ${duelVariant ? 'duel-variant' : ''}`}
      disabled={props.disabled}
      onClick={(event) => {
        event.stopPropagation()
        props.onClick?.()
      }}
      aria-label={`${props.card.title}, ${props.card.points} points. ${props.card.requirement}`}
      style={cardArtStyle('/assets/cards/pattern-base.webp')}
    >
      <span className="pattern-id">{props.card.id}</span>
      {duelVariant ? <span className="duel-card-ribbon">Duel</span> : null}
      <div className="pattern-title">
        <small>{patternKindLabel[props.card.kind]}</small>
        <h3>{props.card.title}</h3>
      </div>
      <PatternMotif card={props.card} />
      <p className="pattern-requirement">{props.card.requirement}</p>
      <div className="pattern-score-plaque">
        <strong>+{props.card.points}</strong>
        <small>points</small>
      </div>
      {props.ready ? <span className="pattern-ready-badge"><Sparkles /> Ready</span> : null}
    </button>
  )
}

function ActionCardView({ card, playable, onClick }: { card: ActionCard; playable: boolean; onClick?: () => void }) {
  const reaction = card.kind === 'Reaction'
  const specificArt = actionArt[card.title]
  const reactionSpecific = reaction && card.title === 'WAIT!'
  const generatedIllustration = actionIllustration[card.title]
  const genericFrame = reaction
    ? '/assets/cards/reaction-generic.webp'
    : '/assets/cards/action-generic.webp'
  const art = reactionSpecific
    ? '/assets/cards/reaction-wait.webp'
    : specificArt ?? genericFrame
  const showGeneratedArtwork = Boolean(generatedIllustration) && !specificArt && !reactionSpecific
  const duelVariant = card.title === 'ALLIANCE' && card.text.includes('Ceasefire')
  return (
    <button
      className={`action-card ${reaction ? 'reaction' : ''} ${playable ? 'playable' : ''} ${specificArt || reactionSpecific ? 'specific-art' : 'generated-art'} ${duelVariant ? 'duel-variant' : ''}`}
      onClick={(event) => {
        event.stopPropagation()
        onClick?.()
      }}
      aria-label={`${card.title}. ${card.text}`}
      style={cardArtStyle(art)}
    >
      {duelVariant ? <span className="duel-card-ribbon">Duel</span> : null}
      {showGeneratedArtwork ? (
        <div className="action-live-art" aria-hidden="true">
          <small>{reaction ? 'Reaction' : 'Action'}</small>
          <strong>{card.title}</strong>
          <img src={generatedIllustration} alt="" draggable={false} />
        </div>
      ) : null}
      <p className="action-rules">{card.text}</p>
    </button>
  )
}

const patternKindLabel: Record<PatternCard['kind'], string> = {
  Collection: 'Symbol Pattern',
  Action: 'Action Pattern',
  Reaction: 'Reaction Pattern',
  Hybrid: 'Hybrid Pattern',
}

const actionArt: Partial<Record<ActionCard['title'], string>> = {
  STEAL: '/assets/cards/action-steal.webp',
  SWAP: '/assets/cards/action-swap.webp',
  PEEK: '/assets/cards/action-peek.webp',
  'MARKET REFRESH': '/assets/cards/action-market-refresh.webp',
  ALLIANCE: '/assets/cards/action-alliance.webp',
}

const actionIllustration: Partial<Record<ActionCard['title'], string>> = {
  'WILD SYMBOL': '/assets/cards/action-wild-symbol-art.webp',
  'DOUBLE PICK': '/assets/cards/action-double-pick-art.webp',
  'MINE!': '/assets/cards/reaction-mine-art.webp',
  PROTECTED: '/assets/cards/reaction-protected-art.webp',
  REVERSE: '/assets/cards/reaction-reverse-art.webp',
}

const patternSymbolMotifs: Partial<Record<string, SymbolName[]>> = {
  P01: ['Wave', 'Wave', 'Wave'],
  P02: ['Wave', 'Leaf', 'Moon'],
  P03: ['Wave', 'Leaf', 'Moon', 'Flame', 'Sun'],
  P04: ['Sun', 'Sun', 'Sun', 'Sun'],
  P05: ['Leaf', 'Leaf', 'Wave', 'Moon', 'Flame'],
}

const patternIllustration: Partial<Record<string, string>> = {
  P06: '/assets/cards/pattern-p06-saboteur.webp',
  P07: '/assets/cards/pattern-p07-tactician.webp',
  P08: '/assets/cards/pattern-p08-market-master.webp',
  P09: '/assets/cards/pattern-p09-not-today.webp',
  P10: '/assets/cards/pattern-p10-interruption.webp',
  P11: '/assets/cards/pattern-p11-opportunist.webp',
  P12: '/assets/cards/pattern-p12-friendly-trade.webp',
}

function PatternMotif({ card }: { card: PatternCard }) {
  const motif = patternSymbolMotifs[card.id]
  if (motif) {
    return (
      <div className={`pattern-motif symbol-pattern motif-${motif.length}`} aria-hidden="true">
        {motif.map((symbol, index) => (
          <img
            src={`/assets/cards/symbol-art-${symbol.toLowerCase()}.webp`}
            alt=""
            draggable={false}
            key={`${symbol}-${index}`}
          />
        ))}
      </div>
    )
  }

  const illustration = patternIllustration[card.id]
  return (
    <div className="pattern-motif illustrated-pattern" aria-hidden="true">
      {illustration ? <img src={illustration} alt="" draggable={false} /> : null}
    </div>
  )
}

function cardArtStyle(path: string) {
  return { '--card-art': `url("${path}")` } as CSSProperties
}

function SectionLabel({ title, detail }: { title: string; detail?: string }) {
  return <div className="section-label"><i /><strong>{title}</strong>{detail ? <span>{detail}</span> : null}<i /></div>
}

function DraggableCard(props: {
  id: string
  data: DragCardData
  disabled: boolean
  children: ReactNode
  fan?: { angle: number; rise: number; order: number }
  selected?: boolean
  onInspect: (card: Card, rect: DOMRect) => void
  onInspectEnd: () => void
  onPin: (card: Card, rect: DOMRect) => void
}) {
  const draggable = useDraggable({ id: props.id, data: props.data, disabled: props.disabled })
  const inspectTimer = useRef<number | null>(null)
  const style = {
    transform: CSS.Translate.toString(draggable.transform),
    '--fan-angle': `${props.fan?.angle ?? 0}deg`,
    '--fan-rise': `${props.fan?.rise ?? 0}px`,
    zIndex: props.fan ? props.fan.order + 1 : undefined,
  } as CSSProperties

  function handlePointerMove(event: ReactPointerEvent<HTMLDivElement>) {
    if (props.disabled || event.pointerType === 'touch') return
    const rect = event.currentTarget.getBoundingClientRect()
    const x = (event.clientX - rect.left) / rect.width
    const y = (event.clientY - rect.top) / rect.height
    event.currentTarget.style.setProperty('--card-rx', `${(0.5 - y) * 10}deg`)
    event.currentTarget.style.setProperty('--card-ry', `${(x - 0.5) * 12}deg`)
    event.currentTarget.style.setProperty('--glare-x', `${x * 100}%`)
    event.currentTarget.style.setProperty('--glare-y', `${y * 100}%`)
  }

  function resetTilt(event: ReactPointerEvent<HTMLDivElement>) {
    event.currentTarget.style.setProperty('--card-rx', '0deg')
    event.currentTarget.style.setProperty('--card-ry', '0deg')
    event.currentTarget.style.setProperty('--glare-x', '50%')
    event.currentTarget.style.setProperty('--glare-y', '50%')
    if (inspectTimer.current !== null) window.clearTimeout(inspectTimer.current)
    inspectTimer.current = null
    props.onInspectEnd()
  }

  function scheduleInspect(element: HTMLDivElement) {
    if (inspectTimer.current !== null) window.clearTimeout(inspectTimer.current)
    inspectTimer.current = window.setTimeout(() => {
      props.onInspect(props.data.card, element.getBoundingClientRect())
      inspectTimer.current = null
    }, 280)
  }

  return (
    <div
      ref={draggable.setNodeRef}
      style={style}
      className={`draggable-card ${props.fan ? 'hand-card' : ''} ${props.selected ? 'picked-card' : ''} ${draggable.isDragging ? 'dragging' : ''} ${props.disabled ? 'drag-disabled' : ''}`}
      onPointerMove={handlePointerMove}
      onPointerEnter={(event) => scheduleInspect(event.currentTarget)}
      onPointerLeave={resetTilt}
      onFocus={(event) => {
        if ((event.target as HTMLElement).closest('.card-inspect-button')) return
        scheduleInspect(event.currentTarget)
      }}
      onBlur={() => {
        if (inspectTimer.current !== null) window.clearTimeout(inspectTimer.current)
        inspectTimer.current = null
        props.onInspectEnd()
      }}
      {...draggable.listeners}
      {...draggable.attributes}
      role="group"
      aria-disabled={undefined}
    >
      <div className="card-tilt">
        {props.children}
        <span className="card-glare" aria-hidden="true" />
      </div>
      <button
        className="card-inspect-button"
        title={`Inspect ${props.data.card.title}`}
        aria-label={`Inspect ${props.data.card.title}`}
        onPointerDown={(event) => {
          event.stopPropagation()
          if (inspectTimer.current !== null) window.clearTimeout(inspectTimer.current)
          inspectTimer.current = null
        }}
        onClick={(event) => {
          event.stopPropagation()
          props.onPin(props.data.card, event.currentTarget.parentElement!.getBoundingClientRect())
        }}
      >
        <ZoomIn />
      </button>
    </div>
  )
}

function DropZone(props: {
  id: string
  className: string
  children: ReactNode
  tapReady?: boolean
  tapLabel?: string
  onTap?: () => void
}) {
  const droppable = useDroppable({ id: props.id })
  return (
    <div
      ref={droppable.setNodeRef}
      data-drop-id={props.id}
      className={`${props.className} ${droppable.isOver ? 'drag-over' : ''} ${props.tapReady ? 'tap-ready' : ''}`}
      onClick={(event) => {
        if (!props.tapReady || !props.onTap) return
        const target = event.target as HTMLElement
        if (target.closest('button') && !target.closest('.tap-drop-callout')) return
        props.onTap()
      }}
    >
      {props.children}
      {props.tapReady && props.tapLabel ? (
        <button
          className="tap-drop-callout"
          onClick={(event) => {
            event.stopPropagation()
            props.onTap?.()
          }}
        >
          <Target /> {props.tapLabel}
        </button>
      ) : null}
    </div>
  )
}

function DragPreview({ data }: { data: DragCardData }) {
  if (data.card.deck === 'Symbol') return <SymbolCardView card={data.card} variant={data.kind === 'market' ? 'market' : 'hand'} />
  if (data.card.deck === 'Action') return <ActionCardView card={data.card} playable={false} />
  return <PatternCardView card={data.card} ready disabled />
}

function ScoreBurst() {
  return (
    <div className="score-burst" aria-hidden="true">
      <span />
      {Array.from({ length: 30 }, (_, index) => <i style={{ '--i': index } as CSSProperties} key={index} />)}
    </div>
  )
}

function TurnCinematic({ cue, isMine, playerIndex }: { cue: TurnCinematicState; isMine: boolean; playerIndex: number }) {
  return (
    <section className={`turn-cinematic ${isMine ? 'mine' : ''}`} role="status" aria-live="assertive">
      <div className="turn-cinematic-vignette" />
      <div className="turn-cinematic-rays" aria-hidden="true" />
      <div className="turn-cinematic-particles" aria-hidden="true">
        {Array.from({ length: 18 }, (_, index) => <i style={{ '--i': index } as CSSProperties} key={index} />)}
      </div>
      <div className="turn-cinematic-emblem" style={{ backgroundPosition: `${Math.max(0, playerIndex) * 23}% ${Math.max(0, playerIndex) * 17}%` }}>
        <span>{Math.max(0, playerIndex) + 1}</span>
      </div>
      <div className="turn-cinematic-copy">
        <small>Round {cue.round}</small>
        <strong>{isMine ? 'Your turn' : `${cue.playerName}'s turn`}</strong>
        <span>{phaseCinematicCopy[cue.step]}</span>
      </div>
    </section>
  )
}

function DropBurst({ burst }: { burst: DropBurstState }) {
  const style = { left: burst.x, top: burst.y } as CSSProperties
  return (
    <div className={`drop-burst drop-${burst.kind}`} style={style} aria-hidden="true">
      <span />
      {Array.from({ length: 14 }, (_, index) => <i style={{ '--i': index } as CSSProperties} key={index} />)}
    </div>
  )
}

function identityKey(code: string) {
  return `mosaic-player-${code.toUpperCase()}`
}

function saveIdentity(code: string, playerId: string, playerName: string) {
  localStorage.setItem(identityKey(code), playerId)
  localStorage.setItem('mosaic-player-name', playerName.trim() || 'Player')
}

function updateRoomUrl(code: string) {
  const url = new URL(window.location.href)
  if (code) url.searchParams.set('room', code)
  else url.searchParams.delete('room')
  window.history.replaceState({}, '', url)
}

function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : 'The table could not update. Please try again.'
}

export default App
