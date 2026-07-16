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
  Crown,
  DoorOpen,
  Eye,
  FastForward,
  Gem,
  Handshake,
  Link2,
  LogOut,
  Menu,
  Play,
  RefreshCw,
  Shield,
  Sparkles,
  Swords,
  Users,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react'
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from 'react'
import './App.css'
import { getSoundEnabled, playSound, setSoundEnabled, unlockAudio } from './audio'
import { TableAtmosphere } from './TableAtmosphere'
import {
  actionNeedsTarget,
  addPlayer,
  advanceStep,
  allianceForPlayer,
  beginAction,
  canScore,
  convertSymbols,
  createLobby,
  currentPlayer,
  eligibleReactionCards,
  offerTrade,
  passReaction,
  playReaction,
  resolvePending,
  respondToTrade,
  scorePattern,
  startGame,
  symbolClass,
  symbolGlyph,
  symbols,
  takeMarket,
  type ActionCard,
  type ActionOptions,
  type Card,
  type GameState,
  type PatternCard,
  type Player,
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
  type RoomSnapshot,
} from './supabase'

type Mutation = (state: GameState) => GameState
type DragCardData = { kind: 'market' | 'symbol' | 'action' | 'pattern'; card: Card }
type DropBurstState = { id: number; kind: DragCardData['kind']; x: number; y: number }

const phaseCopy: Record<GameState['step'], string> = {
  action: 'Play 1 Standard Action or continue',
  convert: 'Convert 2 Symbols or continue',
  market: 'Take a Symbol from the Market',
  score: 'Score 1 Pattern or end your turn',
}

function App() {
  const [room, setRoom] = useState<RoomSnapshot | null>(null)
  const [playerId, setPlayerId] = useState('')
  const [name, setName] = useState('Player')
  const [joinCode, setJoinCode] = useState('')
  const [selectedSymbols, setSelectedSymbols] = useState<string[]>([])
  const [draftAction, setDraftAction] = useState<ActionCard | null>(null)
  const [activeDrag, setActiveDrag] = useState<DragCardData | null>(null)
  const [notice, setNotice] = useState('')
  const [saving, setSaving] = useState(false)
  const [soundOn, setSoundOn] = useState(true)
  const [now, setNow] = useState(Date.now())
  const [celebration, setCelebration] = useState(0)
  const [turnSweep, setTurnSweep] = useState(0)
  const [dropBurst, setDropBurst] = useState<DropBurstState | null>(null)
  const roomRef = useRef<RoomSnapshot | null>(null)
  const lastStateRef = useRef<GameState | null>(null)
  const lastCountdownRef = useRef(0)
  const resolvingRef = useRef(false)

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 7 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 160, tolerance: 7 } }),
  )

  const state = room?.state ?? null
  const me = useMemo(() => state?.players.find((player) => player.id === playerId), [playerId, state])
  const active = state ? currentPlayer(state) : null
  const isMyTurn = Boolean(state && active?.id === playerId && state.status === 'playing')
  const isHost = Boolean(state && state.hostId === playerId)
  const countdown = state?.pending ? Math.max(0, Math.ceil((state.pending.deadline - now) / 1000)) : 0

  useEffect(() => {
    roomRef.current = room
  }, [room])

  useEffect(() => {
    setSoundOn(getSoundEnabled())
    if (typeof window === 'undefined') return
    const savedName = localStorage.getItem('mosaic-player-name')
    if (savedName) setName(savedName)
    const code = new URLSearchParams(window.location.search).get('room')?.trim().toUpperCase() ?? ''
    if (!code) return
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
    if (!notice) return undefined
    const timeout = window.setTimeout(() => setNotice(''), 3600)
    return () => window.clearTimeout(timeout)
  }, [notice])

  useEffect(() => {
    if (!state) return
    const previous = lastStateRef.current
    if (previous && previous.roomCode === state.roomCode) {
      const oldScore = previous.players.reduce((total, player) => total + player.score, 0)
      const newScore = state.players.reduce((total, player) => total + player.score, 0)
      if (state.status === 'finished' && previous.status !== 'finished') {
        playSound('victory')
        setCelebration((value) => value + 1)
      } else if (newScore > oldScore) {
        playSound('score')
        setCelebration((value) => value + 1)
      } else if ((state.pending?.reactions.length ?? 0) > (previous.pending?.reactions.length ?? 0)) {
        playSound('reaction')
      } else if (state.turnSerial > previous.turnSerial) {
        playSound('turn')
        setTurnSweep((value) => value + 1)
      } else if (state.players.length > previous.players.length) {
        playSound('join')
      }
    }
    lastStateRef.current = state
  }, [state])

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

  const pendingId = state?.pending?.id

  useEffect(() => {
    if (!pendingId) return undefined
    const interval = window.setInterval(() => {
      const time = Date.now()
      setNow(time)
      const latest = roomRef.current
      if (!latest?.state.pending || resolvingRef.current || saving || time < latest.state.pending.deadline) return
      resolvingRef.current = true
      commit((current) => resolvePending(current, time))
      window.setTimeout(() => {
        resolvingRef.current = false
      }, 700)
    }, 160)
    return () => window.clearInterval(interval)
  }, [commit, pendingId, saving])

  useEffect(() => {
    setSelectedSymbols([])
    setDraftAction(null)
  }, [state?.turnSerial])

  async function createRoom() {
    await unlockAudio()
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
    await unlockAudio()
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
    updateRoomUrl('')
  }

  function toggleSound() {
    void unlockAudio()
    const next = !soundOn
    setSoundOn(next)
    setSoundEnabled(next)
    if (next) playSound('cardPick')
  }

  async function copyInvite() {
    if (!state) return
    const url = new URL(window.location.href)
    url.searchParams.set('room', state.roomCode)
    await navigator.clipboard.writeText(url.toString())
    setNotice('Invite link copied.')
    playSound('cardPick')
  }

  function toggleConvertCard(cardId: string) {
    if (!isMyTurn || state?.step !== 'convert') return
    playSound('cardPick')
    setSelectedSymbols((current) =>
      current.includes(cardId) ? current.filter((id) => id !== cardId) : [...current, cardId].slice(-2),
    )
  }

  function handleAction(action: ActionCard) {
    if (!state || !me || !isMyTurn || state.step !== 'action' || action.kind !== 'Standard') return
    if (action.title === 'WILD SYMBOL') {
      setNotice('WILD stays in your hand and is used automatically when you score.')
      return
    }
    if (actionNeedsTarget(action)) {
      setDraftAction(action)
      playSound('cardPick')
      return
    }
    commit((current) => beginAction(current, playerId, action.id))
    playSound('action')
  }

  function handleDragStart(event: DragStartEvent) {
    const data = event.active.data.current as DragCardData | undefined
    if (!data) return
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
    const dropId = String(event.over?.id ?? '')
    setActiveDrag(null)
    if (!data || !state || saving) return
    if (data.kind === 'market' && dropId === 'hand-drop' && data.card.deck === 'Symbol') {
      commit((current) => takeMarket(current, playerId, data.card.id))
      flashDrop(event, data.kind)
      playSound('cardLand')
    }
    if (data.kind === 'symbol' && dropId === 'convert-drop' && data.card.deck === 'Symbol') {
      toggleConvertCard(data.card.id)
      flashDrop(event, data.kind)
      playSound('cardLand')
    }
    if (data.kind === 'action' && dropId === 'action-drop' && data.card.deck === 'Action') {
      flashDrop(event, data.kind)
      playSound('cardLand')
      handleAction(data.card)
    }
    if (data.kind === 'pattern' && dropId === 'score-drop' && data.card.deck === 'Pattern' && me && canScore(me, data.card)) {
      commit((current) => scorePattern(current, playerId, data.card.id))
      flashDrop(event, data.kind)
      playSound('cardLand')
    }
  }

  if (!state) {
    return (
      <LobbyGate
        name={name}
        joinCode={joinCode}
        notice={notice}
        saving={saving}
        online={isSupabaseConfigured}
        soundOn={soundOn}
        onNameChange={setName}
        onCodeChange={setJoinCode}
        onCreate={() => void createRoom()}
        onJoin={() => void joinRoom()}
        onToggleSound={toggleSound}
      />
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
        soundOn={soundOn}
        onNameChange={setName}
        onCodeChange={setJoinCode}
        onCreate={() => void createRoom()}
        onJoin={() => void joinRoom()}
        onToggleSound={toggleSound}
      />
    )
  }

  const reactionCards = eligibleReactionCards(state, playerId)
  const activePlayer = active ?? currentPlayer(state)

  return (
    <DndContext sensors={sensors} onDragStart={handleDragStart} onDragCancel={() => setActiveDrag(null)} onDragEnd={handleDragEnd}>
      <main className={`mosaic-app phase-${state.step} ${activeDrag ? `drag-active drag-${activeDrag.kind}` : ''}`}>
        <TopBar
          state={state}
          active={activePlayer}
          online={isSupabaseConfigured}
          soundOn={soundOn}
          onCopy={() => void copyInvite()}
          onLeave={leaveTable}
          onToggleSound={toggleSound}
        />

        {state.status === 'lobby' ? (
          <WaitingRoom
            state={state}
            me={me}
            isHost={isHost}
            saving={saving}
            onCopy={() => void copyInvite()}
            onStart={() => {
              commit(startGame)
              playSound('action')
            }}
          />
        ) : (
          <>
            <section className="table-layout">
              <PlayerRail state={state} me={me} active={activePlayer} />
              <Board
                state={state}
                me={me}
                active={activePlayer}
                isMyTurn={isMyTurn}
                saving={saving}
                onAdvance={() => {
                  commit((current) => advanceStep(current, playerId))
                  playSound('cardDrop')
                }}
                onMarketCard={(card) => {
                  commit((current) => takeMarket(current, playerId, card.id))
                  playSound('cardLand')
                }}
                onScore={(pattern) => {
                  commit((current) => scorePattern(current, playerId, pattern.id))
                  playSound('score')
                }}
              />
              <HandRail
                state={state}
                me={me}
                isMyTurn={isMyTurn}
                saving={saving}
                selectedSymbols={selectedSymbols}
                onToggleSymbol={toggleConvertCard}
                onConvert={() => {
                  commit((current) => convertSymbols(current, playerId, selectedSymbols))
                  setSelectedSymbols([])
                  playSound('action')
                }}
                onAction={handleAction}
                onTrade={(cardId, requested) => {
                  commit((current) => offerTrade(current, playerId, cardId, requested))
                  playSound('action')
                }}
                onTradeResponse={(cardId) => {
                  commit((current) => respondToTrade(current, playerId, cardId))
                  playSound(cardId ? 'cardDrop' : 'error')
                }}
              />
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
              playSound('reaction')
            }}
            onPass={() => commit((current) => passReaction(current, playerId))}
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
              playSound('action')
            }}
          />
        ) : null}

        {state.status === 'finished' ? <WinnerDialog state={state} onLeave={leaveTable} /> : null}
        {celebration ? <ScoreBurst key={celebration} /> : null}
        {turnSweep ? <TurnSweep key={turnSweep} isMine={activePlayer.id === playerId} playerName={activePlayer.name} /> : null}
        {dropBurst ? <DropBurst key={dropBurst.id} burst={dropBurst} /> : null}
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
  soundOn: boolean
  onNameChange: (name: string) => void
  onCodeChange: (code: string) => void
  onCreate: () => void
  onJoin: () => void
  onToggleSound: () => void
}) {
  return (
    <main className="lobby-gate">
      <TableAtmosphere variant="lobby" />
      <button className="icon-button lobby-sound" onClick={props.onToggleSound} title={props.soundOn ? 'Mute sound' : 'Enable sound'}>
        {props.soundOn ? <Volume2 /> : <VolumeX />}
      </button>
      <section className="lobby-art" aria-hidden="true">
        <div className="card-back card-back-one" />
        <div className="card-back card-back-two" />
        <div className="lobby-crest">
          {symbols.map((symbol) => (
            <span key={symbol} className={`symbol-token ${symbolClass[symbol]}`}>{symbolGlyph[symbol]}</span>
          ))}
        </div>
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
  online: boolean
  soundOn: boolean
  onCopy: () => void
  onLeave: () => void
  onToggleSound: () => void
}) {
  return (
    <header className="topbar">
      <div className="compact-wordmark">
        <img src="/assets/mosaic-logo.webp" alt="" draggable={false} />
        <span className="brand-text">MOSAIC</span>
      </div>
      <button className="room-code" onClick={props.onCopy} title="Copy invite link">
        <span>Room</span><strong>{props.state.roomCode}</strong><Copy />
      </button>
      <div className="top-stat"><span>Round</span><strong>{props.state.round}</strong></div>
      <div className="top-stat active-player"><span>Active player</span><strong>{props.active?.name ?? 'Waiting'}</strong></div>
      <div className="top-stat turn-phase"><span>Turn phase</span><strong>{props.state.status === 'playing' ? phaseCopy[props.state.step] : 'Waiting for players'}</strong></div>
      <div className="top-actions">
        <span className={`online-dot ${props.online ? 'connected' : ''}`} title={props.online ? 'Online' : 'Local'} />
        <button className="icon-button" onClick={props.onToggleSound} title={props.soundOn ? 'Mute sound' : 'Enable sound'}>
          {props.soundOn ? <Volume2 /> : <VolumeX />}
        </button>
        <button className="icon-button" onClick={props.onLeave} title="Leave table"><LogOut /></button>
      </div>
    </header>
  )
}

function WaitingRoom(props: { state: GameState; me: Player; isHost: boolean; saving: boolean; onCopy: () => void; onStart: () => void }) {
  return (
    <section className="waiting-room">
      <TableAtmosphere variant="lobby" />
      <div className="waiting-board">
        <div className="waiting-crest"><Users /></div>
        <h2>{props.state.players.length}/4 players at the table</h2>
        <div className="seated-players">
          {props.state.players.map((player, index) => (
            <div className="seat" key={player.id}>
              <span>{index + 1}</span>
              <strong>{player.name}</strong>
              {player.id === props.state.hostId ? <Crown /> : <Check />}
            </div>
          ))}
          {Array.from({ length: 4 - props.state.players.length }, (_, index) => <div className="seat open" key={index}><span>+</span><em>Open seat</em></div>)}
        </div>
        <div className="waiting-actions">
          <button className="button" onClick={props.onCopy}><Link2 /> Copy invite</button>
          {props.isHost ? (
            <button className="button primary-button" disabled={props.saving || props.state.players.length < 2} onClick={props.onStart}>
              <Play /> Start game
            </button>
          ) : <p>Waiting for the host to begin.</p>}
        </div>
      </div>
    </section>
  )
}

function PlayerRail({ state, me, active }: { state: GameState; me: Player; active: Player }) {
  return (
    <aside className="player-rail">
      <h2>Players</h2>
      <div className="player-list">
        {state.players.map((player, index) => {
          const alliance = allianceForPlayer(state, player.id)
          return (
            <div className={`player-tile ${active.id === player.id ? 'active' : ''} ${me.id === player.id ? 'self' : ''}`} key={player.id}>
              <div className="player-emblem" style={{ backgroundPosition: `${index * 23}% ${index * 17}%` }} />
              <div className="player-info">
                <strong>{player.name}</strong>
                <span>{player.symbols.length} symbols · {player.actions.length} actions</span>
                <div className="progress-pips" aria-label={`${player.completed.length} completed patterns`}>
                  {Array.from({ length: 5 }, (_, pip) => <i className={pip < player.completed.length ? 'filled' : ''} key={pip} />)}
                </div>
              </div>
              <div className="player-score">{index === state.firstMove ? <Crown /> : alliance ? <Handshake /> : null}<strong>{player.score}</strong></div>
            </div>
          )
        })}
      </div>
      <div className="deck-counts">
        <div><span className="mini-card-back" /><p><strong>{state.symbolDeck.length}</strong> Symbols</p></div>
        <div><span className="mini-card-back action-back" /><p><strong>{state.actionDeck.length}</strong> Actions</p></div>
      </div>
      {state.endTriggered ? <div className="final-round"><Clock3 /> Final round in progress</div> : null}
    </aside>
  )
}

function Board(props: {
  state: GameState
  me: Player
  active: Player
  isMyTurn: boolean
  saving: boolean
  onAdvance: () => void
  onMarketCard: (card: SymbolCard) => void
  onScore: (card: PatternCard) => void
}) {
  const canTake = props.isMyTurn && props.state.step === 'market' && !props.state.pending && !props.saving
  const canAct = props.isMyTurn && props.state.step === 'action' && !props.state.pending
  const canFinish = props.isMyTurn && props.state.step === 'score' && !props.state.pending
  return (
    <section className="board">
      <TableAtmosphere />
      <div className="phase-ribbon">
        <div className="phase-steps">
          {(['action', 'convert', 'market', 'score'] as const).map((step, index) => (
            <span className={`${props.state.step === step ? 'active' : ''}`} key={step}>{index + 1}<em>{step}</em></span>
          ))}
        </div>
        <strong>{props.isMyTurn ? phaseCopy[props.state.step] : `${props.active.name}'s turn`}</strong>
        {props.isMyTurn && props.state.step !== 'market' ? (
          <button className="button phase-button" disabled={props.saving} onClick={props.onAdvance}>
            {canFinish ? <RefreshCw /> : <FastForward />} {canFinish ? 'End turn' : 'Continue'}
          </button>
        ) : <span className="phase-spacer" />}
      </div>

      <div className="market-zone">
        <SectionLabel title="Market" detail={props.state.picksRemaining > 1 ? `${props.state.picksRemaining} picks` : undefined} />
        <div className="market-cards">
          {props.state.market.map((card) => (
            <DraggableCard key={card.id} id={`market-${card.id}`} data={{ kind: 'market', card }} disabled={!canTake}>
              <SymbolCardView card={card} variant="market" disabled={!canTake} onClick={() => props.onMarketCard(card)} />
            </DraggableCard>
          ))}
          {Array.from({ length: Math.max(0, 5 - props.state.market.length) }, (_, index) => <div className="empty-market-slot" key={index} />)}
        </div>
      </div>

      <DropZone id="action-drop" className={`action-altar ${canAct ? 'available' : ''}`}>
        <Swords />
        <span>{canAct ? 'Drop an Action here' : 'Action altar'}</span>
      </DropZone>

      <DropZone id="score-drop" className={`pattern-zone ${canFinish ? 'available' : ''}`}>
        <SectionLabel title="Your active patterns" detail={canFinish ? 'Drag a completed pattern to score' : undefined} />
        <div className="pattern-cards">
          {props.me.patterns.map((pattern) => {
            const ready = canScore(props.me, pattern)
            return (
              <DraggableCard key={pattern.id} id={`pattern-${pattern.id}`} data={{ kind: 'pattern', card: pattern }} disabled={!canFinish || !ready}>
                <PatternCardView card={pattern} ready={ready} disabled={!canFinish || !ready} onClick={() => props.onScore(pattern)} />
              </DraggableCard>
            )
          })}
        </div>
      </DropZone>
    </section>
  )
}

function HandRail(props: {
  state: GameState
  me: Player
  isMyTurn: boolean
  saving: boolean
  selectedSymbols: string[]
  onToggleSymbol: (cardId: string) => void
  onConvert: () => void
  onAction: (card: ActionCard) => void
  onTrade: (cardId: string, requested: SymbolName) => void
  onTradeResponse: (cardId?: string) => void
}) {
  const canConvert = props.isMyTurn && props.state.step === 'convert'
  const canAct = props.isMyTurn && props.state.step === 'action' && !props.state.pending
  const peek = props.state.peekViews.find((view) => view.viewerId === props.me.id)
  const peekedPlayer = props.state.players.find((player) => player.id === peek?.targetId)
  return (
    <aside className="hand-rail">
      <div className="hand-heading"><Gem /><h2>Your hand</h2><span>{props.me.symbols.length + props.me.actions.length}</span></div>
      <DropZone id="hand-drop" className="hand-symbols-drop">
        <SectionLabel title={`Symbol cards (${props.me.symbols.length})`} />
        <div className="hand-symbols">
          {props.me.symbols.map((card) => (
            <DraggableCard key={card.id} id={`symbol-${card.id}`} data={{ kind: 'symbol', card }} disabled={!canConvert}>
              <SymbolCardView
                card={card}
                variant="hand"
                selected={props.selectedSymbols.includes(card.id)}
                disabled={!canConvert}
                onClick={() => props.onToggleSymbol(card.id)}
              />
            </DraggableCard>
          ))}
          {props.me.symbols.length === 0 ? <p className="empty-hand">No Symbols yet</p> : null}
        </div>
      </DropZone>

      <DropZone id="convert-drop" className={`convert-tray ${canConvert ? 'available' : ''}`}>
        <Gem />
        <span>{canConvert ? `${props.selectedSymbols.length}/2 Symbols selected` : 'Conversion tray'}</span>
        {canConvert && props.selectedSymbols.length === 2 ? (
          <button className="button compact-button" disabled={props.saving} onClick={props.onConvert}>Convert</button>
        ) : null}
      </DropZone>

      <SectionLabel title={`Action cards (${props.me.actions.length})`} />
      <div className="action-hand">
        {props.me.actions.map((card) => (
          <DraggableCard key={card.id} id={`action-${card.id}`} data={{ kind: 'action', card }} disabled={!canAct || card.kind === 'Reaction' || card.title === 'WILD SYMBOL'}>
            <ActionCardView card={card} playable={canAct && card.kind === 'Standard'} onClick={() => props.onAction(card)} />
          </DraggableCard>
        ))}
      </div>

      {props.me.proofs.length ? (
        <div className="proof-row"><Sparkles /><span>Proof</span>{props.me.proofs.map((card) => <strong key={card.id}>{card.title}</strong>)}</div>
      ) : null}
      <AlliancePanel {...props} />
      {peekedPlayer ? <PeekPanel player={peekedPlayer} /> : null}
    </aside>
  )
}

function AlliancePanel(props: Pick<Parameters<typeof HandRail>[0], 'state' | 'me' | 'onTrade' | 'onTradeResponse'>) {
  const alliance = allianceForPlayer(props.state, props.me.id)
  const [giveCard, setGiveCard] = useState('')
  const [requested, setRequested] = useState<SymbolName>('Wave')
  const [responseCard, setResponseCard] = useState('')
  if (!alliance) return null
  const partnerId = alliance.ownerId === props.me.id ? alliance.partnerId : alliance.ownerId
  const partner = props.state.players.find((player) => player.id === partnerId)
  const proposal = alliance.proposal
  return (
    <section className="alliance-panel">
      <div className="alliance-title"><Handshake /><strong>Allied with {partner?.name}</strong></div>
      {alliance.tradeUsed ? <p>Trade completed. Scoring gives both players +1.</p> : proposal?.recipientId === props.me.id ? (
        <>
          <p>{partner?.name} offers a Symbol and asks for {proposal.requestedSymbol}.</p>
          <select value={responseCard} onChange={(event) => setResponseCard(event.target.value)}>
            <option value="">Choose your Symbol</option>
            {props.me.symbols.map((card) => <option value={card.id} key={card.id}>{card.title}</option>)}
          </select>
          <div className="alliance-actions">
            <button className="button compact-button" disabled={!responseCard} onClick={() => props.onTradeResponse(responseCard)}><Check /> Accept</button>
            <button className="icon-button" onClick={() => props.onTradeResponse()} title="Decline trade"><X /></button>
          </div>
        </>
      ) : proposal ? <p>Trade offered. Waiting for {partner?.name}.</p> : (
        <>
          <div className="trade-selects">
            <select value={giveCard} onChange={(event) => setGiveCard(event.target.value)}>
              <option value="">Offer a Symbol</option>
              {props.me.symbols.map((card) => <option value={card.id} key={card.id}>{card.title}</option>)}
            </select>
            <select value={requested} onChange={(event) => setRequested(event.target.value as SymbolName)}>
              {symbols.map((symbol) => <option value={symbol} key={symbol}>Ask for {symbol}</option>)}
            </select>
          </div>
          <button className="button compact-button" disabled={!giveCard} onClick={() => props.onTrade(giveCard, requested)}><Handshake /> Offer trade</button>
        </>
      )}
    </section>
  )
}

function PeekPanel({ player }: { player: Player }) {
  return (
    <section className="peek-panel">
      <div><Eye /><strong>{player.name}'s hand</strong></div>
      <p>{player.symbols.map((card) => card.title).join(', ') || 'No Symbols'}</p>
      <p>{player.actions.map((card) => card.title).join(', ') || 'No Actions'}</p>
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

function ActionDialog(props: { action: ActionCard; state: GameState; me: Player; onClose: () => void; onConfirm: (options: ActionOptions) => void }) {
  const [targetId, setTargetId] = useState('')
  const [actorSymbolId, setActorSymbolId] = useState('')
  const [targetSymbolId, setTargetSymbolId] = useState('')
  const targets = props.state.players.filter((player) => {
    if (player.id === props.me.id) return false
    if (props.action.title === 'STEAL') return player.symbols.length > 0
    if (props.action.title === 'ALLIANCE') return !allianceForPlayer(props.state, player.id) && !allianceForPlayer(props.state, props.me.id)
    return true
  })
  const target = targets.find((player) => player.id === targetId)
  const valid = Boolean(targetId) && (props.action.title !== 'SWAP' || Boolean(actorSymbolId && targetSymbolId))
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
          <label className="field-label">Target player
            <select value={targetId} onChange={(event) => {
              setTargetId(event.target.value)
              setTargetSymbolId('')
            }}>
              <option value="">Choose a player</option>
              {targets.map((player) => <option value={player.id} key={player.id}>{player.name}</option>)}
            </select>
          </label>
          {props.action.title === 'SWAP' ? (
            <div className="swap-picker">
              <div><strong>Your Symbol</strong>{props.me.symbols.map((card) => <button className={`tiny-symbol ${actorSymbolId === card.id ? 'selected' : ''}`} key={card.id} onClick={() => setActorSymbolId(card.id)}><span className={symbolClass[card.title]}>{symbolGlyph[card.title]}</span>{card.title}</button>)}</div>
              <RefreshCw />
              <div><strong>{target?.name ?? 'Their'} Symbol</strong>{target?.symbols.map((card) => <button className={`tiny-symbol ${targetSymbolId === card.id ? 'selected' : ''}`} key={card.id} onClick={() => setTargetSymbolId(card.id)}><span className={symbolClass[card.title]}>{symbolGlyph[card.title]}</span>{card.title}</button>)}</div>
            </div>
          ) : null}
          <button className="button primary-button" disabled={!valid} onClick={() => props.onConfirm({ targetId, actorSymbolId, targetSymbolId })}>
            <Swords /> Play {props.action.title}
          </button>
        </div>
      </section>
    </div>
  )
}

function WinnerDialog({ state, onLeave }: { state: GameState; onLeave: () => void }) {
  const winners = state.players.filter((player) => state.winnerIds.includes(player.id))
  return (
    <div className="modal-scrim winner-scrim">
      <section className="winner-dialog">
        <Crown />
        <span>Final mosaic</span>
        <h2>{winners.map((player) => player.name).join(' & ')} {winners.length > 1 ? 'share victory' : 'wins'}</h2>
        <div className="final-scores">
          {[...state.players].sort((a, b) => b.score - a.score).map((player) => <div key={player.id}><strong>{player.name}</strong><span>{player.score} pts</span><small>{player.completed.length} patterns</small></div>)}
        </div>
        <button className="button primary-button" onClick={onLeave}><DoorOpen /> Return to lobby</button>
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
      onClick={props.onClick}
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
  return (
    <button
      className={`pattern-card pattern-${props.card.kind.toLowerCase()} ${compactTitle ? 'compact-title' : ''} ${props.ready ? 'ready' : ''}`}
      disabled={props.disabled}
      onClick={props.onClick}
      aria-label={`${props.card.title}, ${props.card.points} points. ${props.card.requirement}`}
      style={cardArtStyle('/assets/cards/pattern-base.webp')}
    >
      <span className="pattern-id">{props.card.id}</span>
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
  return (
    <button
      className={`action-card ${reaction ? 'reaction' : ''} ${playable ? 'playable' : ''} ${specificArt || reactionSpecific ? 'specific-art' : 'generated-art'}`}
      onClick={onClick}
      aria-label={`${card.title}. ${card.text}`}
      style={cardArtStyle(art)}
    >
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

function DraggableCard(props: { id: string; data: DragCardData; disabled: boolean; children: ReactNode }) {
  const draggable = useDraggable({ id: props.id, data: props.data, disabled: props.disabled })
  const style: CSSProperties = { transform: CSS.Translate.toString(draggable.transform) }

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
  }

  return (
    <div
      ref={draggable.setNodeRef}
      style={style}
      className={`draggable-card ${draggable.isDragging ? 'dragging' : ''} ${props.disabled ? 'drag-disabled' : ''}`}
      onPointerMove={handlePointerMove}
      onPointerLeave={resetTilt}
      {...draggable.listeners}
      {...draggable.attributes}
    >
      <div className="card-tilt">
        {props.children}
        <span className="card-glare" aria-hidden="true" />
      </div>
    </div>
  )
}

function DropZone({ id, className, children }: { id: string; className: string; children: ReactNode }) {
  const droppable = useDroppable({ id })
  return <div ref={droppable.setNodeRef} className={`${className} ${droppable.isOver ? 'drag-over' : ''}`}>{children}</div>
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

function TurnSweep({ isMine, playerName }: { isMine: boolean; playerName: string }) {
  return (
    <div className={`turn-sweep ${isMine ? 'mine' : ''}`} aria-live="polite">
      <span>{isMine ? 'Your turn' : `${playerName}'s turn`}</span>
    </div>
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
