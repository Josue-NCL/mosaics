export type SymbolName = 'Wave' | 'Leaf' | 'Moon' | 'Flame' | 'Sun'
export type ActionName =
  | 'STEAL'
  | 'SWAP'
  | 'PEEK'
  | 'MARKET REFRESH'
  | 'WILD SYMBOL'
  | 'ALLIANCE'
  | 'DOUBLE PICK'
  | 'WAIT!'
  | 'MINE!'
  | 'PROTECTED'
  | 'REVERSE'

export type SymbolCard = { id: string; deck: 'Symbol'; title: SymbolName }
export type PatternCard = {
  id: string
  deck: 'Pattern'
  title: string
  kind: 'Collection' | 'Action' | 'Reaction' | 'Hybrid'
  requirement: string
  points: number
}
export type ActionCard = {
  id: string
  deck: 'Action'
  title: ActionName
  kind: 'Standard' | 'Reaction'
  text: string
}
export type Card = SymbolCard | PatternCard | ActionCard

export type Player = {
  id: string
  name: string
  score: number
  symbols: SymbolCard[]
  actions: ActionCard[]
  patterns: PatternCard[]
  completed: PatternCard[]
  proofs: ActionCard[]
  milestones: Array<'FRIENDLY_TRADE'>
}

export type ActionOptions = {
  targetId?: string
  actorSymbolId?: string
  targetSymbolId?: string
}

export type ReactionPlay = {
  playerId: string
  card: ActionCard
}

export type PendingEvent = {
  id: string
  kind: 'action' | 'market'
  actorId: string
  action?: ActionCard
  marketCardId?: string
  options: ActionOptions
  reactions: ReactionPlay[]
  passedPlayerIds: string[]
  deadline: number
}

export type TradeProposal = {
  id: string
  proposerId: string
  recipientId: string
  giveCardId: string
  requestedSymbol: SymbolName
}

export type Alliance = {
  id: string
  ownerId: string
  partnerId: string
  tradeUsed: boolean
  proposal?: TradeProposal
}

export type PeekView = {
  viewerId: string
  targetId: string
}

export type GameState = {
  roomCode: string
  status: 'lobby' | 'playing' | 'finished'
  hostId: string
  players: Player[]
  symbolDeck: SymbolCard[]
  patternDeck: PatternCard[]
  actionDeck: ActionCard[]
  actionDiscard: ActionCard[]
  symbolDiscard: SymbolCard[]
  market: SymbolCard[]
  currentPlayer: number
  firstMove: number
  round: number
  turnSerial: number
  step: 'action' | 'convert' | 'market' | 'score'
  picksRemaining: number
  pending: PendingEvent | null
  alliances: Alliance[]
  peekViews: PeekView[]
  endTriggered: boolean
  endReason?: string
  winnerIds: string[]
  log: string[]
}

export const REACTION_WINDOW_MS = 6500
export const symbols: SymbolName[] = ['Wave', 'Leaf', 'Moon', 'Flame', 'Sun']

export const symbolGlyph: Record<SymbolName, string> = {
  Wave: '≈',
  Leaf: '◆',
  Moon: '☾',
  Flame: '▲',
  Sun: '✦',
}

export const symbolClass: Record<SymbolName, string> = {
  Wave: 'wave',
  Leaf: 'leaf',
  Moon: 'moon',
  Flame: 'flame',
  Sun: 'sun',
}

const actionSpecs: Array<[ActionName, number, 'Standard' | 'Reaction', string]> = [
  ['STEAL', 3, 'Standard', 'Take 1 random Symbol Card from another player.'],
  ['SWAP', 2, 'Standard', 'Choose both Symbols to exchange with another player.'],
  ['PEEK', 1, 'Standard', "Look at another player's Symbol and Action cards."],
  ['MARKET REFRESH', 2, 'Standard', 'Discard the Market and reveal 5 new Symbols.'],
  ['WILD SYMBOL', 2, 'Standard', 'Hold this card. It counts as any Symbol when scoring.'],
  ['ALLIANCE', 2, 'Standard', 'Become Allied with another player until your next turn.'],
  ['DOUBLE PICK', 1, 'Standard', 'Take 2 Symbols from the Market instead of 1.'],
  ['WAIT!', 2, 'Reaction', 'Cancel an Action Card, including another Reaction.'],
  ['MINE!', 1, 'Reaction', 'Take the Market Symbol another player selected.'],
  ['PROTECTED', 1, 'Reaction', "Prevent another player's Action from affecting you."],
  ['REVERSE', 1, 'Reaction', 'Send an Action that affects you back to its player.'],
]

export const patternCards: PatternCard[] = [
  { id: 'P01', deck: 'Pattern', title: 'Three of a Kind', kind: 'Collection', requirement: 'Collect 3 matching Symbols.', points: 3 },
  { id: 'P02', deck: 'Pattern', title: 'Symbol Trio', kind: 'Collection', requirement: 'Collect 3 different Symbols.', points: 3 },
  { id: 'P03', deck: 'Pattern', title: 'Full Mosaic', kind: 'Collection', requirement: 'Collect all 5 different Symbols.', points: 5 },
  { id: 'P04', deck: 'Pattern', title: 'Four of a Kind', kind: 'Collection', requirement: 'Collect 4 matching Symbols.', points: 6 },
  { id: 'P05', deck: 'Pattern', title: 'Balanced Set', kind: 'Collection', requirement: 'Use exactly 5 cards: one pair plus 3 other different Symbols.', points: 7 },
  { id: 'P06', deck: 'Pattern', title: 'Saboteur', kind: 'Action', requirement: 'Successfully play STEAL once.', points: 5 },
  { id: 'P07', deck: 'Pattern', title: 'Tactician', kind: 'Action', requirement: 'Successfully play 2 Standard Actions.', points: 5 },
  { id: 'P08', deck: 'Pattern', title: 'Market Master', kind: 'Action', requirement: 'Resolve MARKET REFRESH or DOUBLE PICK.', points: 5 },
  { id: 'P09', deck: 'Pattern', title: 'Not Today', kind: 'Reaction', requirement: 'Successfully resolve 1 Reaction.', points: 5 },
  { id: 'P10', deck: 'Pattern', title: 'Interruption', kind: 'Reaction', requirement: 'Cancel, block, reverse, or steal using a Reaction.', points: 6 },
  { id: 'P11', deck: 'Pattern', title: 'Opportunist', kind: 'Hybrid', requirement: 'Collect 3 matching Symbols and resolve 1 Action.', points: 7 },
  { id: 'P12', deck: 'Pattern', title: 'Friendly Trade', kind: 'Hybrid', requirement: 'Score a Collection Pattern while Allied.', points: 7 },
]

export function buildDecks() {
  const symbolDeck = symbols.flatMap((title) =>
    Array.from({ length: 8 }, (_, index) => ({ id: `${title[0]}${index + 1}`, deck: 'Symbol' as const, title })),
  )
  const actionDeck = actionSpecs.flatMap(([title, count, kind, text]) =>
    Array.from({ length: count }, (_, index) => ({
      id: `${title.replace(/\W/g, '')}-${index + 1}`,
      deck: 'Action' as const,
      title,
      kind,
      text,
    })),
  )
  return { symbolDeck, patternDeck: [...patternCards], actionDeck }
}

export function shuffle<T>(input: T[]) {
  const cards = [...input]
  for (let index = cards.length - 1; index > 0; index -= 1) {
    const swapIndex = Math.floor(Math.random() * (index + 1))
    ;[cards[index], cards[swapIndex]] = [cards[swapIndex], cards[index]]
  }
  return cards
}

export function createLobby(playerName: string): { state: GameState; playerId: string } {
  const playerId = crypto.randomUUID()
  const roomCode = Math.random().toString(36).slice(2, 8).toUpperCase()
  return {
    playerId,
    state: {
      roomCode,
      status: 'lobby',
      hostId: playerId,
      players: [newPlayer(playerId, cleanName(playerName))],
      symbolDeck: [],
      patternDeck: [],
      actionDeck: [],
      actionDiscard: [],
      symbolDiscard: [],
      market: [],
      currentPlayer: 0,
      firstMove: 0,
      round: 1,
      turnSerial: 1,
      step: 'action',
      picksRemaining: 1,
      pending: null,
      alliances: [],
      peekViews: [],
      endTriggered: false,
      winnerIds: [],
      log: [`${cleanName(playerName)} opened room ${roomCode}.`],
    },
  }
}

export function addPlayer(state: GameState, name: string): { state: GameState; playerId: string } {
  if (state.players.length >= 4 || state.status !== 'lobby') return { state, playerId: '' }
  const playerId = crypto.randomUUID()
  const playerName = cleanName(name)
  return {
    playerId,
    state: {
      ...state,
      players: [...state.players, newPlayer(playerId, playerName)],
      log: addLog(state, `${playerName} joined the table.`),
    },
  }
}

export function startGame(state: GameState): GameState {
  if (state.status !== 'lobby' || state.players.length < 2 || state.players.length > 4) return state
  const decks = buildDecks()
  const symbolDeck = shuffle(decks.symbolDeck)
  const patternDeck = shuffle(decks.patternDeck)
  const actionDeck = shuffle(decks.actionDeck)
  const players = state.players.map((player) => ({
    ...player,
    patterns: patternDeck.splice(0, 2),
    actions: actionDeck.splice(0, 1),
  }))
  const market = symbolDeck.splice(0, 5)
  return {
    ...state,
    status: 'playing',
    players,
    symbolDeck,
    patternDeck,
    actionDeck,
    market,
    currentPlayer: 0,
    firstMove: 0,
    round: 1,
    turnSerial: 1,
    step: 'action',
    picksRemaining: 1,
    pending: null,
    alliances: [],
    peekViews: [],
    endTriggered: false,
    endReason: undefined,
    winnerIds: [],
    log: addLog(state, `${players[0].name} takes the First Move Token. The game begins.`),
  }
}

export function currentPlayer(state: GameState) {
  return state.players[state.currentPlayer]
}

export function actionNeedsTarget(action: ActionCard) {
  return ['STEAL', 'SWAP', 'PEEK', 'ALLIANCE'].includes(action.title)
}

export function beginAction(
  state: GameState,
  playerId: string,
  actionId: string,
  options: ActionOptions = {},
  now = Date.now(),
): GameState {
  const player = currentPlayer(state)
  const action = player?.actions.find((card) => card.id === actionId)
  if (
    state.status !== 'playing' ||
    state.pending ||
    state.step !== 'action' ||
    player?.id !== playerId ||
    !action ||
    action.kind !== 'Standard' ||
    action.title === 'WILD SYMBOL' ||
    !validActionOptions(state, player, action, options)
  ) {
    return state
  }

  const pending: PendingEvent = {
    id: crypto.randomUUID(),
    kind: 'action',
    actorId: playerId,
    action,
    options,
    reactions: [],
    passedPlayerIds: [],
    deadline: now + REACTION_WINDOW_MS,
  }
  const next = {
    ...state,
    players: updatePlayer(state, playerId, { actions: player.actions.filter((card) => card.id !== actionId) }),
    pending,
    log: addLog(state, `${player.name} played ${action.title}.`),
  }
  return settleIfUncontested(next, now)
}

export function advanceStep(state: GameState, playerId?: string): GameState {
  if (state.pending || state.status !== 'playing') return state
  const player = currentPlayer(state)
  if (playerId && player.id !== playerId) return state
  if (state.step === 'action') return { ...state, step: 'convert' }
  if (state.step === 'convert') return { ...state, step: 'market' }
  if (state.step === 'market' && state.market.length === 0) return { ...state, step: 'score', picksRemaining: 0 }
  if (state.step === 'score') return endTurn(state)
  return state
}

export function convertSymbols(state: GameState, playerId: string, cardIds: string[]): GameState {
  const player = currentPlayer(state)
  if (state.pending || state.step !== 'convert' || player?.id !== playerId || new Set(cardIds).size !== 2) return state
  const chosen = player.symbols.filter((card) => cardIds.includes(card.id))
  if (chosen.length !== 2) return state
  const drawn = drawActions(state, 1)
  if (drawn.cards.length === 0) return state
  return {
    ...state,
    players: updatePlayer(state, playerId, {
      symbols: player.symbols.filter((card) => !cardIds.includes(card.id)),
      actions: [...player.actions, ...drawn.cards],
    }),
    actionDeck: drawn.actionDeck,
    actionDiscard: drawn.actionDiscard,
    symbolDiscard: [...state.symbolDiscard, ...chosen],
    step: 'market',
    log: addLog(state, `${player.name} converted 2 Symbols into an Action.`),
  }
}

export function takeMarket(state: GameState, playerId: string, cardId: string, now = Date.now()): GameState {
  const player = currentPlayer(state)
  if (
    state.status !== 'playing' ||
    state.pending ||
    state.step !== 'market' ||
    player?.id !== playerId ||
    !state.market.some((card) => card.id === cardId)
  ) {
    return state
  }
  const pending: PendingEvent = {
    id: crypto.randomUUID(),
    kind: 'market',
    actorId: playerId,
    marketCardId: cardId,
    options: {},
    reactions: [],
    passedPlayerIds: [],
    deadline: now + REACTION_WINDOW_MS,
  }
  return settleIfUncontested({ ...state, pending }, now)
}

export function eligibleReactionCards(state: GameState, playerId: string): ActionCard[] {
  const pending = state.pending
  const player = state.players.find((candidate) => candidate.id === playerId)
  if (!pending || !player || pending.passedPlayerIds.includes(playerId)) return []

  const lastReaction = pending.reactions.at(-1)
  if (lastReaction) {
    if (lastReaction.playerId === playerId) return []
    return player.actions.filter((card) => card.title === 'WAIT!')
  }

  if (pending.actorId === playerId) return []
  if (pending.kind === 'market') return player.actions.filter((card) => card.title === 'MINE!')

  const cards = player.actions.filter((card) => card.title === 'WAIT!')
  const targetId = pending.options.targetId
  const targetable = pending.action && ['STEAL', 'SWAP', 'PEEK'].includes(pending.action.title)
  if (targetId === playerId && targetable) {
    cards.push(...player.actions.filter((card) => card.title === 'PROTECTED' || card.title === 'REVERSE'))
  }
  return cards
}

export function playReaction(state: GameState, playerId: string, cardId: string, now = Date.now()): GameState {
  const player = state.players.find((candidate) => candidate.id === playerId)
  const card = eligibleReactionCards(state, playerId).find((candidate) => candidate.id === cardId)
  if (!state.pending || !player || !card) return state
  const pending = {
    ...state.pending,
    reactions: [...state.pending.reactions, { playerId, card }],
    passedPlayerIds: [],
    deadline: now + REACTION_WINDOW_MS,
  }
  const next = {
    ...state,
    players: updatePlayer(state, playerId, { actions: player.actions.filter((candidate) => candidate.id !== cardId) }),
    pending,
    log: addLog(state, `${player.name} answered with ${card.title}.`),
  }
  return settleIfUncontested(next, now)
}

export function passReaction(state: GameState, playerId: string, now = Date.now()): GameState {
  if (!state.pending || eligibleReactionCards(state, playerId).length === 0) return state
  const pending = { ...state.pending, passedPlayerIds: [...state.pending.passedPlayerIds, playerId] }
  const next = { ...state, pending }
  return eligibleResponderIds(next).length === 0 ? resolvePending(next, now, true) : next
}

export function resolvePending(state: GameState, now = Date.now(), force = false): GameState {
  const pending = state.pending
  if (!pending || (!force && now < pending.deadline && eligibleResponderIds(state).length > 0)) return state
  return pending.kind === 'market' ? resolveMarketEvent(state, pending) : resolveActionEvent(state, pending)
}

export function canScore(player: Player, pattern: Card) {
  return pattern.deck === 'Pattern' && Boolean(patternPayment(player, pattern))
}

export function scorePattern(state: GameState, playerId: string, patternId: string): GameState {
  const player = currentPlayer(state)
  const pattern = player?.patterns.find((card) => card.id === patternId)
  if (state.pending || state.step !== 'score' || player?.id !== playerId || !pattern) return state
  const payment = patternPayment(player, pattern)
  if (!payment) return state

  const replacement = state.patternDeck[0]
  const patternDeck = replacement ? state.patternDeck.slice(1) : state.patternDeck
  const nextPatterns = player.patterns.filter((card) => card.id !== patternId)
  if (replacement) nextPatterns.push(replacement)

  const usedProofs = player.proofs.filter((card) => payment.proofIds.includes(card.id))
  const usedWilds = player.actions.filter((card) => payment.wildIds.includes(card.id))
  const scoredPlayer: Player = {
    ...player,
    score: player.score + pattern.points,
    symbols: player.symbols.filter((card) => !payment.symbolIds.includes(card.id)),
    actions: player.actions.filter((card) => !payment.wildIds.includes(card.id)),
    proofs: player.proofs.filter((card) => !payment.proofIds.includes(card.id)),
    patterns: nextPatterns,
    completed: [...player.completed, pattern],
    milestones: pattern.id === 'P12' ? player.milestones.filter((item) => item !== 'FRIENDLY_TRADE') : player.milestones,
  }

  let players = updatePlayer(state, playerId, scoredPlayer)
  let logLine = `${player.name} scored ${pattern.title} for ${pattern.points} points.`
  const alliance = state.alliances.find((item) => allianceHasPlayer(item, playerId))
  if (alliance) {
    const partnerId = alliance.ownerId === playerId ? alliance.partnerId : alliance.ownerId
    players = players.map((candidate) => {
      if (candidate.id === playerId) {
        const milestones = pattern.kind === 'Collection' && !candidate.milestones.includes('FRIENDLY_TRADE')
          ? [...candidate.milestones, 'FRIENDLY_TRADE' as const]
          : candidate.milestones
        return { ...candidate, score: candidate.score + 1, milestones }
      }
      return candidate.id === partnerId ? { ...candidate, score: candidate.score + 1 } : candidate
    })
    logLine += ' Their Alliance gained +1 point each.'
  }

  let next: GameState = {
    ...state,
    players,
    patternDeck,
    symbolDiscard: [...state.symbolDiscard, ...player.symbols.filter((card) => payment.symbolIds.includes(card.id))],
    actionDiscard: [...state.actionDiscard, ...usedProofs, ...usedWilds],
    log: addLog(state, logLine),
  }
  next = markEndCondition(next)
  return endTurn(next)
}

export function offerTrade(
  state: GameState,
  playerId: string,
  giveCardId: string,
  requestedSymbol: SymbolName,
): GameState {
  if (state.status !== 'playing' || state.pending) return state
  const alliance = state.alliances.find((item) => allianceHasPlayer(item, playerId))
  const player = state.players.find((candidate) => candidate.id === playerId)
  if (!alliance || alliance.tradeUsed || alliance.proposal || !player?.symbols.some((card) => card.id === giveCardId)) return state
  const recipientId = alliance.ownerId === playerId ? alliance.partnerId : alliance.ownerId
  const proposal: TradeProposal = {
    id: crypto.randomUUID(),
    proposerId: playerId,
    recipientId,
    giveCardId,
    requestedSymbol,
  }
  return {
    ...state,
    alliances: state.alliances.map((item) => (item.id === alliance.id ? { ...item, proposal } : item)),
    log: addLog(state, `${player.name} proposed an Alliance trade.`),
  }
}

export function respondToTrade(state: GameState, playerId: string, responseCardId?: string): GameState {
  const alliance = state.alliances.find((item) => item.proposal?.recipientId === playerId)
  const proposal = alliance?.proposal
  if (!alliance || !proposal) return state
  const proposer = state.players.find((player) => player.id === proposal.proposerId)
  const recipient = state.players.find((player) => player.id === playerId)
  if (!proposer || !recipient) return state

  if (!responseCardId) {
    return {
      ...state,
      alliances: state.alliances.map((item) => (item.id === alliance.id ? { ...item, proposal: undefined } : item)),
      log: addLog(state, `${recipient.name} declined the Alliance trade.`),
    }
  }

  const offered = proposer.symbols.find((card) => card.id === proposal.giveCardId)
  const response = recipient.symbols.find((card) => card.id === responseCardId)
  if (!offered || !response) return state
  const players = state.players.map((player) => {
    if (player.id === proposer.id) {
      return { ...player, symbols: [...player.symbols.filter((card) => card.id !== offered.id), response] }
    }
    if (player.id === recipient.id) {
      return { ...player, symbols: [...player.symbols.filter((card) => card.id !== response.id), offered] }
    }
    return player
  })
  return {
    ...state,
    players,
    alliances: state.alliances.map((item) =>
      item.id === alliance.id ? { ...item, proposal: undefined, tradeUsed: true } : item,
    ),
    log: addLog(state, `${proposer.name} and ${recipient.name} completed their Alliance trade.`),
  }
}

export function allianceForPlayer(state: GameState, playerId: string) {
  return state.alliances.find((alliance) => allianceHasPlayer(alliance, playerId))
}

export function endTurn(state: GameState): GameState {
  if (state.pending || state.status !== 'playing') return state
  const endingPlayer = currentPlayer(state)
  const nextIndex = (state.currentPlayer + 1) % state.players.length
  const roundEnded = nextIndex === state.firstMove
  const nextFirstMove = roundEnded ? (state.firstMove + 1) % state.players.length : state.firstMove
  const actualNextIndex = roundEnded ? nextFirstMove : nextIndex
  const nextPlayer = state.players[actualNextIndex]
  const alliances = state.alliances.filter((alliance) => alliance.ownerId !== nextPlayer.id)
  const peekViews = state.peekViews.filter((view) => view.viewerId !== endingPlayer.id)

  if (roundEnded && state.endTriggered) {
    const winnerIds = calculateWinners(state.players)
    const winnerNames = state.players.filter((player) => winnerIds.includes(player.id)).map((player) => player.name).join(' and ')
    return {
      ...state,
      status: 'finished',
      alliances,
      peekViews,
      winnerIds,
      log: addLog(state, `${state.endReason ?? 'An end condition was reached'} ${winnerNames} won the game.`),
    }
  }

  let next: GameState = {
    ...state,
    currentPlayer: actualNextIndex,
    turnSerial: state.turnSerial + 1,
    step: 'action',
    picksRemaining: 1,
    alliances,
    peekViews,
  }

  if (roundEnded) {
    let drawState = { actionDeck: next.actionDeck, actionDiscard: next.actionDiscard }
    const players = next.players.map((player) => {
      const draw = drawActions({ ...next, ...drawState }, 1)
      drawState = { actionDeck: draw.actionDeck, actionDiscard: draw.actionDiscard }
      return draw.cards[0] ? { ...player, actions: [...player.actions, draw.cards[0]] } : player
    })
    next = {
      ...next,
      players,
      actionDeck: drawState.actionDeck,
      actionDiscard: drawState.actionDiscard,
      firstMove: nextFirstMove,
      currentPlayer: nextFirstMove,
      round: state.round + 1,
      log: addLog(state, `Round ${state.round} ended. The First Move Token passed and everyone drew 1 Action.`),
    }
  }
  return next
}

export function calculateWinners(players: Player[]) {
  const ranked = [...players].sort((a, b) =>
    b.score - a.score ||
    b.completed.length - a.completed.length ||
    b.symbols.length - a.symbols.length ||
    b.actions.length - a.actions.length,
  )
  const leader = ranked[0]
  return ranked
    .filter((player) =>
      player.score === leader.score &&
      player.completed.length === leader.completed.length &&
      player.symbols.length === leader.symbols.length &&
      player.actions.length === leader.actions.length,
    )
    .map((player) => player.id)
}

function resolveActionEvent(state: GameState, pending: PendingEvent): GameState {
  const action = pending.action
  if (!action) return { ...state, pending: null, step: 'convert' }
  const active = resolveStack(pending)
  const originalActive = active[0]
  const effectiveReactions = pending.reactions.filter((_, index) => active[index + 1])
  const protectedPlay = effectiveReactions.find((play) => play.card.title === 'PROTECTED')
  const reversed = effectiveReactions.some((play) => play.card.title === 'REVERSE')
  const blocked = !originalActive || Boolean(protectedPlay)

  let next = awardReactionProofs(state, pending, active)
  let succeeded = false
  let effectLog = blocked ? `${action.title} was cancelled.` : ''
  if (!blocked) {
    const resolved = applyActionEffect(next, pending, reversed)
    next = resolved.state
    succeeded = resolved.succeeded
    effectLog = resolved.log
  }

  const actor = next.players.find((player) => player.id === pending.actorId)
  if (succeeded && actor) {
    next = { ...next, players: updatePlayer(next, actor.id, { proofs: [...actor.proofs, action] }) }
  } else {
    next = { ...next, actionDiscard: [...next.actionDiscard, action] }
  }
  return {
    ...next,
    pending: null,
    step: 'convert',
    log: addLog(next, effectLog || `${action.title} had no effect.`),
  }
}

function resolveMarketEvent(state: GameState, pending: PendingEvent): GameState {
  const selected = state.market.find((card) => card.id === pending.marketCardId)
  if (!selected) return { ...state, pending: null, step: state.picksRemaining > 1 ? 'market' : 'score' }
  const active = resolveStack(pending)
  const effectiveMine = pending.reactions.find((play, index) => active[index + 1] && play.card.title === 'MINE!')
  const recipientId = effectiveMine?.playerId ?? pending.actorId
  const recipient = state.players.find((player) => player.id === recipientId)
  let next = awardReactionProofs(state, pending, active)
  if (!recipient) return { ...next, pending: null }

  const market = next.market.filter((card) => card.id !== selected.id)
  next = {
    ...next,
    players: updatePlayer(next, recipient.id, { symbols: [...recipient.symbols, selected] }),
    market,
  }
  next = refillMarket(next)
  const picksRemaining = Math.max(0, next.picksRemaining - 1)
  next = {
    ...next,
    pending: null,
    picksRemaining,
    step: picksRemaining > 0 ? 'market' : 'score',
    log: addLog(next, `${recipient.name} took ${selected.title} from the Market.`),
  }
  return markEndCondition(next)
}

function applyActionEffect(state: GameState, pending: PendingEvent, reversed: boolean) {
  const action = pending.action!
  const actor = state.players.find((player) => player.id === pending.actorId)!
  const target = state.players.find((player) => player.id === pending.options.targetId)

  if (action.title === 'MARKET REFRESH') {
    const refreshed = refillMarket({ ...state, symbolDiscard: [...state.symbolDiscard, ...state.market], market: [] })
    return { state: refreshed, succeeded: true, log: `${actor.name} refreshed the Market.` }
  }
  if (action.title === 'DOUBLE PICK') {
    return { state: { ...state, picksRemaining: 2 }, succeeded: true, log: `${actor.name} may take 2 Market Symbols.` }
  }
  if (!target) return { state, succeeded: false, log: `${action.title} had no valid target.` }

  if (action.title === 'STEAL') {
    const from = reversed ? actor : target
    const to = reversed ? target : actor
    const stolen = from.symbols[Math.floor(Math.random() * from.symbols.length)]
    if (!stolen) return { state, succeeded: false, log: `${from.name} had no Symbol to steal.` }
    const players = state.players.map((player) => {
      if (player.id === from.id) return { ...player, symbols: player.symbols.filter((card) => card.id !== stolen.id) }
      if (player.id === to.id) return { ...player, symbols: [...player.symbols, stolen] }
      return player
    })
    return { state: { ...state, players }, succeeded: true, log: `${to.name} stole a random Symbol from ${from.name}.` }
  }

  if (action.title === 'SWAP') {
    const actorCard = actor.symbols.find((card) => card.id === pending.options.actorSymbolId)
    const targetCard = target.symbols.find((card) => card.id === pending.options.targetSymbolId)
    if (!actorCard || !targetCard) return { state, succeeded: false, log: 'The selected SWAP cards were no longer available.' }
    const players = state.players.map((player) => {
      if (player.id === actor.id) return { ...player, symbols: [...player.symbols.filter((card) => card.id !== actorCard.id), targetCard] }
      if (player.id === target.id) return { ...player, symbols: [...player.symbols.filter((card) => card.id !== targetCard.id), actorCard] }
      return player
    })
    return { state: { ...state, players }, succeeded: true, log: `${actor.name} and ${target.name} swapped Symbols.` }
  }

  if (action.title === 'PEEK') {
    const viewerId = reversed ? target.id : actor.id
    const targetId = reversed ? actor.id : target.id
    return {
      state: { ...state, peekViews: [...state.peekViews.filter((view) => view.viewerId !== viewerId), { viewerId, targetId }] },
      succeeded: true,
      log: `${state.players.find((player) => player.id === viewerId)?.name} peeked at a hand.`,
    }
  }

  if (action.title === 'ALLIANCE') {
    if (state.alliances.some((alliance) => allianceHasPlayer(alliance, actor.id) || allianceHasPlayer(alliance, target.id))) {
      return { state, succeeded: false, log: 'The Alliance could not form because one player is already Allied.' }
    }
    const alliance: Alliance = { id: crypto.randomUUID(), ownerId: actor.id, partnerId: target.id, tradeUsed: false }
    return {
      state: { ...state, alliances: [...state.alliances, alliance] },
      succeeded: true,
      log: `${actor.name} and ${target.name} formed an Alliance until ${actor.name}'s next turn.`,
    }
  }

  return { state, succeeded: false, log: `${action.title} had no effect.` }
}

function awardReactionProofs(state: GameState, pending: PendingEvent, active: boolean[]) {
  let next = state
  pending.reactions.forEach((play, index) => {
    const player = next.players.find((candidate) => candidate.id === play.playerId)
    if (!player) return
    if (active[index + 1]) {
      next = { ...next, players: updatePlayer(next, player.id, { proofs: [...player.proofs, play.card] }) }
    } else {
      next = { ...next, actionDiscard: [...next.actionDiscard, play.card] }
    }
  })
  return next
}

function resolveStack(pending: PendingEvent) {
  const active = Array.from({ length: pending.reactions.length + 1 }, () => true)
  for (let index = pending.reactions.length; index >= 1; index -= 1) {
    const play = pending.reactions[index - 1]
    if (active[index] && play.card.title === 'WAIT!') active[index - 1] = false
  }
  return active
}

function settleIfUncontested(state: GameState, now: number) {
  return eligibleResponderIds(state).length === 0 ? resolvePending(state, now, true) : state
}

function eligibleResponderIds(state: GameState) {
  return state.players.filter((player) => eligibleReactionCards(state, player.id).length > 0).map((player) => player.id)
}

function validActionOptions(state: GameState, actor: Player, action: ActionCard, options: ActionOptions) {
  if (!actionNeedsTarget(action)) return true
  const target = state.players.find((player) => player.id === options.targetId && player.id !== actor.id)
  if (!target) return false
  if (action.title === 'STEAL') return target.symbols.length > 0
  if (action.title === 'SWAP') {
    return actor.symbols.some((card) => card.id === options.actorSymbolId) && target.symbols.some((card) => card.id === options.targetSymbolId)
  }
  if (action.title === 'ALLIANCE') {
    return !state.alliances.some((alliance) => allianceHasPlayer(alliance, actor.id) || allianceHasPlayer(alliance, target.id))
  }
  return true
}

type PatternPayment = { symbolIds: string[]; wildIds: string[]; proofIds: string[] }

function patternPayment(player: Player, pattern: PatternCard): PatternPayment | null {
  const noSymbols = { symbolIds: [], wildIds: [], proofIds: [] }
  const titleProof = (title: ActionName) => player.proofs.find((card) => card.title === title)
  if (pattern.id === 'P01') return symbolPayment(player, symbols.map((symbol) => targetCounts([[symbol, 3]])).filter(Boolean))
  if (pattern.id === 'P02') {
    return symbolPayment(player, combinations(symbols, 3).map((set) => targetCounts(set.map((symbol) => [symbol, 1]))))
  }
  if (pattern.id === 'P03') return symbolPayment(player, [targetCounts(symbols.map((symbol) => [symbol, 1]))])
  if (pattern.id === 'P04') return symbolPayment(player, symbols.map((symbol) => targetCounts([[symbol, 4]])))
  if (pattern.id === 'P05') {
    const targets = symbols.flatMap((pair) =>
      symbols
        .filter((omitted) => omitted !== pair)
        .map((omitted) => targetCounts(symbols.filter((symbol) => symbol !== omitted).map((symbol) => [symbol, symbol === pair ? 2 : 1]))),
    )
    return symbolPayment(player, targets)
  }
  if (pattern.id === 'P06') {
    const proof = titleProof('STEAL')
    return proof ? { ...noSymbols, proofIds: [proof.id] } : null
  }
  if (pattern.id === 'P07') {
    const proofs = player.proofs.filter((card) => card.kind === 'Standard').slice(0, 2)
    return proofs.length === 2 ? { ...noSymbols, proofIds: proofs.map((card) => card.id) } : null
  }
  if (pattern.id === 'P08') {
    const proof = player.proofs.find((card) => card.title === 'MARKET REFRESH' || card.title === 'DOUBLE PICK')
    return proof ? { ...noSymbols, proofIds: [proof.id] } : null
  }
  if (pattern.id === 'P09' || pattern.id === 'P10') {
    const proof = player.proofs.find((card) => card.kind === 'Reaction')
    return proof ? { ...noSymbols, proofIds: [proof.id] } : null
  }
  if (pattern.id === 'P11') {
    const symbolPart = symbolPayment(player, symbols.map((symbol) => targetCounts([[symbol, 3]])))
    const proof = player.proofs[0]
    return symbolPart && proof ? { ...symbolPart, proofIds: [proof.id] } : null
  }
  if (pattern.id === 'P12') return player.milestones.includes('FRIENDLY_TRADE') ? noSymbols : null
  return null
}

function symbolPayment(player: Player, targets: Array<Record<SymbolName, number>>): PatternPayment | null {
  const wilds = player.actions.filter((card) => card.title === 'WILD SYMBOL')
  for (const target of targets) {
    const symbolIds: string[] = []
    let missing = 0
    for (const symbol of symbols) {
      const required = target[symbol]
      const available = player.symbols.filter((card) => card.title === symbol).slice(0, required)
      symbolIds.push(...available.map((card) => card.id))
      missing += required - available.length
    }
    if (missing <= wilds.length) return { symbolIds, wildIds: wilds.slice(0, missing).map((card) => card.id), proofIds: [] }
  }
  return null
}

function targetCounts(entries: Array<[SymbolName, number]>) {
  const counts = Object.fromEntries(symbols.map((symbol) => [symbol, 0])) as Record<SymbolName, number>
  entries.forEach(([symbol, count]) => {
    counts[symbol] = count
  })
  return counts
}

function combinations<T>(items: T[], size: number): T[][] {
  if (size === 0) return [[]]
  return items.flatMap((item, index) => combinations(items.slice(index + 1), size - 1).map((rest) => [item, ...rest]))
}

function drawActions(state: Pick<GameState, 'actionDeck' | 'actionDiscard'>, count: number) {
  let actionDeck = [...state.actionDeck]
  let actionDiscard = [...state.actionDiscard]
  const cards: ActionCard[] = []
  while (cards.length < count) {
    if (actionDeck.length === 0 && actionDiscard.length > 0) {
      actionDeck = shuffle(actionDiscard)
      actionDiscard = []
    }
    const card = actionDeck.shift()
    if (!card) break
    cards.push(card)
  }
  return { cards, actionDeck, actionDiscard }
}

function refillMarket(state: GameState): GameState {
  const market = [...state.market]
  const symbolDeck = [...state.symbolDeck]
  while (market.length < 5 && symbolDeck.length > 0) {
    const card = symbolDeck.shift()
    if (card) market.push(card)
  }
  return { ...state, market, symbolDeck }
}

function markEndCondition(state: GameState): GameState {
  if (state.endTriggered) return state
  if (state.players.some((player) => player.score >= 20)) {
    return { ...state, endTriggered: true, endReason: 'A player reached 20 points.' }
  }
  if (state.patternDeck.length === 0) {
    return { ...state, endTriggered: true, endReason: 'The Pattern Deck is empty.' }
  }
  if (state.symbolDeck.length === 0 && state.market.length < 5) {
    return { ...state, endTriggered: true, endReason: 'The Symbol Market can no longer be refilled.' }
  }
  return state
}

function allianceHasPlayer(alliance: Alliance, playerId: string) {
  return alliance.ownerId === playerId || alliance.partnerId === playerId
}

function newPlayer(id: string, name: string): Player {
  return { id, name, score: 0, symbols: [], actions: [], patterns: [], completed: [], proofs: [], milestones: [] }
}

function cleanName(name: string) {
  return (name.trim() || 'Player').slice(0, 20)
}

function updatePlayer(state: Pick<GameState, 'players'>, playerId: string, patch: Partial<Player>) {
  return state.players.map((player) => (player.id === playerId ? { ...player, ...patch } : player))
}

function addLog(state: Pick<GameState, 'log'>, line: string) {
  return [line, ...state.log].slice(0, 80)
}
