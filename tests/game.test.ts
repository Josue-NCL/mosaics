import { describe, expect, it, vi } from 'vitest'

import {
  REACTION_WINDOW_MS,
  SWAP_DECISION_MS,
  addBot,
  addPlayer,
  advanceStep,
  autoAdvanceTurn,
  beginAction,
  buildDecks,
  canScore,
  cancelTrade,
  createLobby,
  eligibleReactionCards,
  endTurn,
  getActionResolution,
  offerTrade,
  normalizeGameState,
  passReaction,
  patternCards,
  playReaction,
  reclaimBotSeat,
  removeBot,
  replacePattern,
  replacePlayersWithBots,
  respondToTrade,
  resolveSwapDecision,
  scorePattern,
  startGame,
  setRoundLimit,
  takeMarket,
  convertSymbols,
  consumePeekView,
} from '../src/game'
import { applyBotMove, planBotMove } from '../src/bot'
import type {
  ActionCard,
  ActionName,
  GameState,
  PatternCard,
  PendingEvent,
  Player,
  SymbolCard,
  SymbolName,
} from '../src/game'

const NOW = 1_000

function action(title: ActionName, copy = 0): ActionCard {
  const card = buildDecks().actionDeck.filter((candidate) => candidate.title === title)[copy]
  if (!card) throw new Error(`Missing ${title} copy ${copy}`)
  return { ...card }
}

function pendingAction(reactions: PendingEvent['reactions'] = []): PendingEvent {
  return {
    id: 'pending-action',
    kind: 'action',
    actorId: 'actor',
    action: action('STEAL'),
    options: { targetId: 'target' },
    reactions,
    passedPlayerIds: [],
    deadline: NOW + REACTION_WINDOW_MS,
  }
}

function pattern(id: string): PatternCard {
  const card = patternCards.find((candidate) => candidate.id === id)
  if (!card) throw new Error(`Missing Pattern ${id}`)
  return { ...card }
}

function symbolCards(titles: SymbolName[], prefix = 'symbol'): SymbolCard[] {
  return titles.map((title, index) => ({
    id: `${prefix}-${index + 1}-${title}`,
    deck: 'Symbol',
    title,
  }))
}

function playerWith(options: Partial<Player> = {}): Player {
  return {
    id: 'player',
    name: 'Player',
    score: 0,
    symbols: [],
    actions: [],
    patterns: [],
    completed: [],
    proofs: [],
    milestones: [],
    ...options,
  }
}

function startedGame(names: string[]) {
  const lobby = createLobby(names[0])
  let state = lobby.state
  const ids = [lobby.playerId]

  for (const name of names.slice(1)) {
    const joined = addPlayer(state, name)
    state = joined.state
    ids.push(joined.playerId)
  }

  return { state: startGame(state), ids }
}

function controlledGame(names = ['Ada', 'Ben']) {
  const started = startedGame(names)
  const state: GameState = {
    ...started.state,
    status: 'playing',
    players: started.state.players.map((player) => ({
      ...player,
      score: 0,
      symbols: [],
      actions: [],
      patterns: [],
      completed: [],
      proofs: [],
      milestones: [],
    })),
    symbolDeck: symbolCards(
      ['Sun', 'Moon', 'Leaf', 'Flame', 'Wave', 'Sun', 'Moon', 'Leaf', 'Flame', 'Wave'],
      'deck',
    ),
    patternDeck: [pattern('P03'), pattern('P04'), pattern('P11')],
    actionDeck: [],
    actionDiscard: [],
    symbolDiscard: [],
    market: symbolCards(['Wave', 'Leaf', 'Moon', 'Flame', 'Sun'], 'market'),
    currentPlayer: 0,
    firstMove: 0,
    round: 1,
    roundLimit: null,
    rulesMode: 'classic',
    turnSerial: 1,
    step: 'action',
    picksRemaining: 1,
    pending: null,
    pendingDecision: null,
    alliances: [],
    duelCeasefire: null,
    peekViews: [],
    endTriggered: false,
    endReason: undefined,
    winnerIds: [],
    log: [],
  }
  return { state, ids: started.ids }
}

function setPlayer(state: GameState, playerId: string, patch: Partial<Player>): GameState {
  return {
    ...state,
    players: state.players.map((player) => (player.id === playerId ? { ...player, ...patch } : player)),
  }
}

function getPlayer(state: GameState, playerId: string): Player {
  const player = state.players.find((candidate) => candidate.id === playerId)
  if (!player) throw new Error(`Missing player ${playerId}`)
  return player
}

function completeTurn(state: GameState, playerId: string, now = NOW): GameState {
  let next = state
  if (next.step === 'action') next = advanceStep(next, playerId)
  if (next.step === 'convert') next = advanceStep(next, playerId)
  if (next.step === 'market') {
    const marketCard = next.market[0]
    if (!marketCard) throw new Error('A test turn needs a Market card')
    next = takeMarket(next, playerId, marketCard.id, now)
    if (next.pending) throw new Error('A controlled test unexpectedly opened a reaction window')
  }
  if (next.step === 'score') next = advanceStep(next, playerId)
  return next
}

function cardTitles(cards: ActionCard[]) {
  return cards.map((card) => card.title).sort()
}

describe('decks and setup', () => {
  it('builds the exact Symbol, Pattern, and Action card inventories', () => {
    const { symbolDeck, patternDeck, actionDeck } = buildDecks()
    const symbolCounts = Object.fromEntries(
      ['Wave', 'Leaf', 'Moon', 'Flame', 'Sun'].map((title) => [
        title,
        symbolDeck.filter((card) => card.title === title).length,
      ]),
    )
    const actionCounts = Object.fromEntries(
      [...new Set(actionDeck.map((card) => card.title))].map((title) => [
        title,
        actionDeck.filter((card) => card.title === title).length,
      ]),
    )

    expect(symbolDeck).toHaveLength(40)
    expect(new Set(symbolDeck.map((card) => card.id))).toHaveLength(40)
    expect(symbolCounts).toEqual({ Wave: 8, Leaf: 8, Moon: 8, Flame: 8, Sun: 8 })

    expect(patternDeck).toHaveLength(12)
    expect(new Set(patternDeck.map((card) => card.id))).toHaveLength(12)
    expect(patternDeck.map((card) => card.id).sort()).toEqual(
      Array.from({ length: 12 }, (_, index) => `P${String(index + 1).padStart(2, '0')}`),
    )

    expect(actionDeck).toHaveLength(18)
    expect(new Set(actionDeck.map((card) => card.id))).toHaveLength(18)
    expect(actionDeck.filter((card) => card.kind === 'Standard')).toHaveLength(13)
    expect(actionDeck.filter((card) => card.kind === 'Reaction')).toHaveLength(5)
    expect(actionCounts).toEqual({
      STEAL: 3,
      SWAP: 2,
      PEEK: 1,
      'MARKET REFRESH': 2,
      'WILD SYMBOL': 2,
      ALLIANCE: 2,
      'DOUBLE PICK': 1,
      'WAIT!': 2,
      'MINE!': 1,
      PROTECTED: 1,
      REVERSE: 1,
    })
  })

  it('deals the four-player setup without losing or duplicating cards', () => {
    const { state } = startedGame(['Ada', 'Ben', 'Cy', 'Dee'])
    const dealtPatterns = state.players.flatMap((player) => player.patterns)
    const dealtActions = state.players.flatMap((player) => player.actions)

    expect(state.status).toBe('playing')
    expect(state.market).toHaveLength(5)
    expect(state.symbolDeck).toHaveLength(35)
    expect(state.patternDeck).toHaveLength(4)
    expect(state.actionDeck).toHaveLength(14)
    expect(state.players.every((player) => player.patterns.length === 2)).toBe(true)
    expect(state.players.every((player) => player.actions.length === 1)).toBe(true)
    expect(new Set([...state.patternDeck, ...dealtPatterns].map((card) => card.id))).toHaveLength(12)
    expect(new Set([...state.actionDeck, ...dealtActions].map((card) => card.id))).toHaveLength(18)
    expect(state).toMatchObject({
      currentPlayer: 0,
      firstMove: 0,
      round: 1,
      step: 'action',
      picksRemaining: 1,
      pending: null,
      endTriggered: false,
    })
  })

  it('starts exactly two players in Duel mode with Duel-specific live card copy', () => {
    const { state } = startedGame(['Ada', 'Ben'])
    const actions = [...state.actionDeck, ...state.players.flatMap((player) => player.actions)]
    const patterns = [...state.patternDeck, ...state.players.flatMap((player) => player.patterns)]

    expect(state.rulesMode).toBe('duel')
    expect(actions.find((card) => card.title === 'ALLIANCE')?.text).toContain('Ceasefire')
    expect(patterns.find((card) => card.id === 'P12')?.requirement).toContain('Alliance Ceasefire')
    expect(state.log[0]).toContain('opens the Duel')
  })

  it('keeps three and four player games on unchanged Classic card rules', () => {
    const { state } = startedGame(['Ada', 'Ben', 'Cy'])
    const actions = [...state.actionDeck, ...state.players.flatMap((player) => player.actions)]
    const patterns = [...state.patternDeck, ...state.players.flatMap((player) => player.patterns)]

    expect(state.rulesMode).toBe('classic')
    expect(actions.find((card) => card.title === 'ALLIANCE')?.text).toBe('Become Allied with another player until your next turn.')
    expect(patterns.find((card) => card.id === 'P12')?.requirement).toContain('Complete an Alliance trade')
  })

  it('does not start outside the supported 2-4 player range', () => {
    const { state } = createLobby('Solo')
    expect(startGame(state)).toBe(state)
  })

  it('adds and removes lobby bots without changing human seats', () => {
    const lobby = createLobby('Ada')
    const withBot = addBot(lobby.state, 'Atlas')
    const bot = withBot.players.find((player) => player.isBot)

    expect(withBot.players).toHaveLength(2)
    expect(bot).toMatchObject({ name: 'Atlas', isBot: true })
    expect(removeBot(withBot, bot!.id).players).toEqual(lobby.state.players)
  })
})

describe('Balanced Set', () => {
  const cases: Array<[string, SymbolName[], boolean]> = [
    ['one pair plus three other different Symbols', ['Wave', 'Wave', 'Leaf', 'Moon', 'Flame'], true],
    ['five different Symbols without a pair', ['Wave', 'Leaf', 'Moon', 'Flame', 'Sun'], false],
    ['two pairs plus a singleton', ['Wave', 'Wave', 'Leaf', 'Leaf', 'Moon'], false],
    ['a triple plus two singletons', ['Wave', 'Wave', 'Wave', 'Leaf', 'Moon'], false],
    ['a valid five-card subset in a larger hand', ['Wave', 'Wave', 'Wave', 'Leaf', 'Moon', 'Flame'], true],
  ]

  it.each(cases)('%s', (_label, titles, expected) => {
    const player = playerWith({ symbols: symbolCards(titles, 'balanced') })
    expect(canScore(player, pattern('P05'))).toBe(expected)
  })

  it('pays exactly five cards and leaves unrelated or extra Symbols in hand', () => {
    const game = controlledGame()
    const [actorId] = game.ids
    const hand = symbolCards(['Wave', 'Wave', 'Wave', 'Leaf', 'Moon', 'Flame'], 'balanced-score')
    let state = setPlayer(
      { ...game.state, step: 'score' },
      actorId,
      { patterns: [pattern('P05')], symbols: hand },
    )

    state = scorePattern(state, actorId, 'P05')

    const actor = getPlayer(state, actorId)
    expect(actor.score).toBe(7)
    expect(actor.completed.map((card) => card.id)).toEqual(['P05'])
    expect(actor.symbols).toHaveLength(1)
    expect(actor.symbols[0]).toMatchObject({ title: 'Wave' })
    expect(state.symbolDiscard).toHaveLength(5)
  })
})

describe('WILD SYMBOL and scoring proofs', () => {
  it('cannot be played as a Standard Action and remains held in hand', () => {
    const game = controlledGame()
    const [actorId] = game.ids
    const wild = action('WILD SYMBOL')
    const state = setPlayer(game.state, actorId, { actions: [wild] })

    const next = beginAction(state, actorId, wild.id, {}, NOW)

    expect(next).toBe(state)
    expect(getPlayer(next, actorId).actions).toEqual([wild])
    expect(getPlayer(next, actorId).proofs).toEqual([])
    expect(next.actionDiscard).toEqual([])
  })

  it('substitutes only while scoring, then moves the used WILD to the Action discard', () => {
    const game = controlledGame()
    const [actorId] = game.ids
    const wild = action('WILD SYMBOL')
    const unusedAction = action('PEEK')
    const waves = symbolCards(['Wave', 'Wave'], 'wild-score')
    let state = setPlayer(
      { ...game.state, step: 'score' },
      actorId,
      { patterns: [pattern('P01')], symbols: waves, actions: [wild, unusedAction] },
    )

    expect(canScore(getPlayer(state, actorId), pattern('P01'))).toBe(true)
    state = scorePattern(state, actorId, 'P01')

    const actor = getPlayer(state, actorId)
    expect(actor.score).toBe(3)
    expect(actor.symbols).toEqual([])
    expect(actor.actions).toEqual([unusedAction])
    expect(actor.proofs).toEqual([])
    expect(state.symbolDiscard.map((card) => card.id)).toEqual(waves.map((card) => card.id))
    expect(state.actionDiscard.map((card) => card.id)).toContain(wild.id)
  })

  it('allows a WILD to supply the pair in an otherwise all-different Balanced Set', () => {
    const player = playerWith({
      symbols: symbolCards(['Wave', 'Leaf', 'Moon', 'Flame'], 'wild-balanced'),
      actions: [action('WILD SYMBOL')],
    })

    expect(canScore(player, pattern('P05'))).toBe(true)
  })

  it('consumes only the Standard proofs required by Tactician', () => {
    const game = controlledGame()
    const [actorId] = game.ids
    const steal = action('STEAL')
    const wait = action('WAIT!')
    const peek = action('PEEK')
    let state = setPlayer(
      { ...game.state, step: 'score' },
      actorId,
      { patterns: [pattern('P07')], proofs: [steal, wait, peek] },
    )

    expect(canScore(getPlayer(state, actorId), pattern('P07'))).toBe(true)
    state = scorePattern(state, actorId, 'P07')

    const actor = getPlayer(state, actorId)
    expect(actor.score).toBe(5)
    expect(actor.proofs).toEqual([wait])
    expect(state.actionDiscard.map((card) => card.id)).toEqual(expect.arrayContaining([steal.id, peek.id]))
    expect(state.actionDiscard.map((card) => card.id)).not.toContain(wait.id)
  })

  it('requires and consumes two successful Reaction proofs for Interruption', () => {
    const first = action('WAIT!')
    const second = action('PROTECTED')
    const oneProof = playerWith({ proofs: [first] })
    const twoProofs = playerWith({ proofs: [first, second] })
    expect(canScore(oneProof, pattern('P10'))).toBe(false)
    expect(canScore(twoProofs, pattern('P10'))).toBe(true)
  })

  it('accepts either a Standard or Reaction Action proof for Opportunist', () => {
    const matching = symbolCards(['Leaf', 'Leaf', 'Leaf'], 'opportunist')
    expect(canScore(playerWith({ symbols: matching, proofs: [action('PEEK')] }), pattern('P11'))).toBe(true)
    expect(canScore(playerWith({ symbols: matching, proofs: [action('MINE!')] }), pattern('P11'))).toBe(true)
  })
})

describe('DOUBLE PICK and Action recycling', () => {
  it('takes exactly two Market cards and retains DOUBLE PICK as proof until Market Master scores', () => {
    const game = controlledGame()
    const [actorId] = game.ids
    const doublePick = action('DOUBLE PICK')
    let state = setPlayer(game.state, actorId, {
      actions: [doublePick],
      patterns: [pattern('P08')],
    })
    const firstPickId = state.market[1].id
    const secondPickId = state.market[3].id

    state = beginAction(state, actorId, doublePick.id, {}, NOW)
    expect(state).toMatchObject({ pending: null, step: 'convert', picksRemaining: 2 })
    expect(getPlayer(state, actorId).actions).toEqual([])
    expect(getPlayer(state, actorId).proofs).toEqual([doublePick])

    state = advanceStep(state, actorId)
    state = takeMarket(state, actorId, firstPickId, NOW)
    expect(state).toMatchObject({ pending: null, step: 'market', picksRemaining: 1 })
    expect(state.market).toHaveLength(5)

    state = takeMarket(state, actorId, secondPickId, NOW)
    expect(state).toMatchObject({ pending: null, step: 'score', picksRemaining: 0 })
    expect(getPlayer(state, actorId).symbols.map((card) => card.id)).toEqual([firstPickId, secondPickId])
    expect(state.market).toHaveLength(5)

    state = scorePattern(state, actorId, 'P08')
    expect(getPlayer(state, actorId).score).toBe(5)
    expect(getPlayer(state, actorId).proofs).toEqual([])
    expect(state.actionDiscard.map((card) => card.id)).toContain(doublePick.id)
  })

  it('reshuffles the Action discard through the public Symbol-conversion flow', () => {
    const game = controlledGame()
    const [actorId] = game.ids
    const payment = symbolCards(['Wave', 'Leaf'], 'convert')
    const discarded = [action('PEEK'), action('DOUBLE PICK'), action('WAIT!')]
    let state = setPlayer(
      {
        ...game.state,
        step: 'convert',
        actionDeck: [],
        actionDiscard: discarded,
      },
      actorId,
      { symbols: payment },
    )

    state = convertSymbols(state, actorId, payment.map((card) => card.id))

    const actor = getPlayer(state, actorId)
    expect(state.step).toBe('market')
    expect(actor.symbols).toEqual([])
    expect(actor.actions).toHaveLength(1)
    expect(state.symbolDiscard.map((card) => card.id)).toEqual(payment.map((card) => card.id))
    expect(state.actionDiscard).toEqual([])
    expect([...actor.actions, ...state.actionDeck].map((card) => card.id).sort()).toEqual(
      discarded.map((card) => card.id).sort(),
    )
  })

  it('does not spend Symbols when both Action piles are empty', () => {
    const game = controlledGame()
    const [actorId] = game.ids
    const payment = symbolCards(['Wave', 'Leaf'], 'empty-convert')
    const state = setPlayer(
      { ...game.state, step: 'convert', actionDeck: [], actionDiscard: [] },
      actorId,
      { symbols: payment },
    )

    expect(convertSymbols(state, actorId, payment.map((card) => card.id))).toBe(state)
  })
})

describe('automatic phase progression', () => {
  it('skips Action and conversion when the active player has no legal option', () => {
    const game = controlledGame()

    const state = autoAdvanceTurn(game.state)

    expect(state).toMatchObject({
      currentPlayer: 0,
      step: 'market',
      turnSerial: 1,
    })
  })

  it('does not pause on Reaction or WILD cards that cannot be played as Actions', () => {
    const game = controlledGame()
    const [actorId] = game.ids
    const state = setPlayer(game.state, actorId, {
      actions: [action('WAIT!'), action('WILD SYMBOL')],
    })

    expect(autoAdvanceTurn(state).step).toBe('market')
  })

  it('keeps a phase open when the player has a legal Action or conversion', () => {
    const game = controlledGame()
    const [actorId] = game.ids
    const doublePick = setPlayer(game.state, actorId, {
      actions: [action('DOUBLE PICK')],
    })
    const payment = symbolCards(['Wave', 'Leaf'], 'auto-convert')
    const conversion = setPlayer({
      ...game.state,
      actionDiscard: [action('PEEK')],
    }, actorId, {
      symbols: payment,
    })

    expect(autoAdvanceTurn(doublePick).step).toBe('action')
    expect(autoAdvanceTurn(conversion).step).toBe('convert')
  })

  it('keeps Score open for a human Pattern replacement while bots retain automatic ending', () => {
    const game = controlledGame()
    const [actorId, nextId] = game.ids
    const noScore = { ...game.state, step: 'score' as const }
    const waves = symbolCards(['Wave', 'Wave', 'Wave'], 'auto-score')
    const readyToScore = setPlayer(noScore, actorId, {
      patterns: [pattern('P01')],
      symbols: waves,
    })

    const human = autoAdvanceTurn(noScore)
    const botState = setPlayer(noScore, actorId, { isBot: true })
    const ended = autoAdvanceTurn(botState)

    expect(human).toBe(noScore)
    expect(ended.players[ended.currentPlayer].id).toBe(nextId)
    expect(ended.turnSerial).toBe(2)
    expect(autoAdvanceTurn(readyToScore)).toBe(readyToScore)
  })
})

describe('Pattern replacement', () => {
  it.each(['classic', 'duel'] as const)('replaces any active Pattern in %s mode and immediately ends the turn', (rulesMode) => {
    const game = controlledGame()
    const [actorId, nextId] = game.ids
    const activePatterns = [pattern('P01'), pattern('P02')]
    const deck = [pattern('P03'), pattern('P04')]
    const readySymbols = symbolCards(['Wave', 'Wave', 'Wave'], `replace-${rulesMode}`)
    let state: GameState = {
      ...game.state,
      rulesMode,
      step: 'score',
      patternDeck: deck,
    }
    state = setPlayer(state, actorId, { patterns: activePatterns, symbols: readySymbols })

    const replaced = replacePattern(state, actorId, 'P01')

    expect(getPlayer(replaced, actorId).patterns.map((card) => card.id)).toEqual(['P03', 'P02'])
    expect(replaced.patternDeck.map((card) => card.id)).toEqual(['P04', 'P01'])
    expect(replaced.players[replaced.currentPlayer].id).toBe(nextId)
    expect(replaced.step).toBe('action')
    expect(replaced.turnSerial).toBe(2)
    expect(scorePattern(replaced, actorId, 'P03')).toBe(replaced)
  })

  it('does nothing when the Pattern deck has no replacement', () => {
    const game = controlledGame()
    const [actorId] = game.ids
    const state = setPlayer({ ...game.state, step: 'score', patternDeck: [] }, actorId, {
      patterns: [pattern('P01')],
    })

    expect(replacePattern(state, actorId, 'P01')).toBe(state)
  })
})

describe('test bots and abandoned-seat recovery', () => {
  it('uses the same Standard Action and proof flow as a human player', () => {
    const game = controlledGame()
    const [botId] = game.ids
    const doublePick = action('DOUBLE PICK')
    const state = setPlayer(game.state, botId, { isBot: true, actions: [doublePick] })

    const move = planBotMove(state)
    const next = move ? applyBotMove(state, move, NOW) : state

    expect(move).toMatchObject({ kind: 'action', playerId: botId })
    expect(next).toMatchObject({ pending: null, step: 'convert', picksRemaining: 2 })
    expect(getPlayer(next, botId).proofs).toEqual([doublePick])
  })

  it('answers a human Action with a legal bot Reaction', () => {
    const game = controlledGame()
    const [actorId, botId] = game.ids
    const peek = action('PEEK')
    const wait = action('WAIT!')
    let state = setPlayer(game.state, actorId, { actions: [peek] })
    state = setPlayer(state, botId, { isBot: true, actions: [wait] })
    state = beginAction(state, actorId, peek.id, { targetId: botId }, NOW)

    const move = planBotMove(state)
    state = move ? applyBotMove(state, move, NOW + 1) : state

    expect(move).toMatchObject({ kind: 'reaction', playerId: botId })
    expect(state.pending).toBeNull()
    expect(getPlayer(state, botId).proofs).toEqual([wait])
    expect(getPlayer(state, actorId).proofs).toEqual([])
  })

  it('chooses a Market card and scores the highest-value ready Pattern', () => {
    const game = controlledGame()
    const [botId] = game.ids
    const heldWaves = symbolCards(['Wave', 'Wave'], 'bot-held')
    let state = setPlayer({ ...game.state, step: 'market' }, botId, {
      isBot: true,
      symbols: heldWaves,
      patterns: [pattern('P01'), pattern('P02')],
    })
    const wave = state.market.find((card) => card.title === 'Wave')!

    const marketMove = planBotMove(state)
    state = marketMove ? applyBotMove(state, marketMove, NOW) : state

    expect(marketMove).toMatchObject({ kind: 'market', card: { id: wave.id } })
    expect(getPlayer(state, botId).symbols.map((card) => card.title)).toEqual(['Wave', 'Wave', 'Wave'])

    const scoreMove = planBotMove(state)
    state = scoreMove ? applyBotMove(state, scoreMove, NOW + 1) : state

    expect(scoreMove).toMatchObject({ kind: 'score', pattern: { id: 'P01' } })
    expect(getPlayer(state, botId).score).toBe(3)
  })

  it('preserves a disconnected seat and lets the returning human reclaim it', () => {
    const game = controlledGame()
    const [, disconnectedId] = game.ids
    const cards = symbolCards(['Moon', 'Leaf'], 'preserved')
    const original = setPlayer(game.state, disconnectedId, {
      score: 8,
      symbols: cards,
      patterns: [pattern('P04')],
    })

    const withTakeover = replacePlayersWithBots(original, [disconnectedId])
    const bot = getPlayer(withTakeover, disconnectedId)
    const reclaimed = reclaimBotSeat(withTakeover, disconnectedId)

    expect(bot).toMatchObject({ isBot: true, botOriginalName: 'Ben', score: 8, symbols: cards })
    expect(getPlayer(reclaimed, disconnectedId)).toMatchObject({
      isBot: false,
      botOriginalName: undefined,
      name: 'Ben',
      score: 8,
      symbols: cards,
    })
  })
})

describe('Action resolution feedback', () => {
  it('reports only effective counter cards', () => {
    const wait = action('WAIT!')
    const secondWait = action('WAIT!', 1)
    const protectedCard = action('PROTECTED')
    const reverse = action('REVERSE')

    expect(getActionResolution(pendingAction())).toEqual({ kind: 'success' })
    expect(getActionResolution(pendingAction([{ playerId: 'target', card: wait }]))).toEqual({
      kind: 'cancelled',
      reaction: { playerId: 'target', card: wait },
    })
    expect(getActionResolution(pendingAction([
      { playerId: 'target', card: wait },
      { playerId: 'observer', card: secondWait },
    ]))).toEqual({ kind: 'success' })
    expect(getActionResolution(pendingAction([{ playerId: 'target', card: protectedCard }]))).toEqual({
      kind: 'blocked',
      reaction: { playerId: 'target', card: protectedCard },
    })
    expect(getActionResolution(pendingAction([
      { playerId: 'target', card: protectedCard },
      { playerId: 'observer', card: wait },
    ]))).toEqual({ kind: 'success' })
    expect(getActionResolution(pendingAction([{ playerId: 'target', card: reverse }]))).toEqual({
      kind: 'reversed',
      reaction: { playerId: 'target', card: reverse },
    })
  })
})

describe('Reaction windows and WAIT chains', () => {
  it('uses the first reaction click, then permits only WAIT responses to that reaction', () => {
    const game = controlledGame(['Ada', 'Ben', 'Cy'])
    const [actorId, targetId, observerId] = game.ids
    const peek = action('PEEK')
    const protectedCard = action('PROTECTED')
    const reverse = action('REVERSE')
    const targetWait = action('WAIT!')
    const observerWait = action('WAIT!', 1)
    let state = setPlayer(game.state, actorId, { actions: [peek] })
    state = setPlayer(state, targetId, { actions: [protectedCard, reverse, targetWait] })
    state = setPlayer(state, observerId, { actions: [observerWait] })

    state = beginAction(state, actorId, peek.id, { targetId }, NOW)
    expect(cardTitles(eligibleReactionCards(state, targetId))).toEqual(
      ['PROTECTED', 'REVERSE', 'WAIT!'].sort(),
    )

    state = playReaction(state, targetId, protectedCard.id, NOW + 1)

    expect(state.pending?.reactions).toHaveLength(1)
    expect(eligibleReactionCards(state, targetId)).toEqual([])
    expect(cardTitles(eligibleReactionCards(state, observerId))).toEqual(['WAIT!'])
    expect(getPlayer(state, targetId).actions.map((card) => card.id)).toEqual(
      expect.arrayContaining([reverse.id, targetWait.id]),
    )
  })

  it('resolves the original Action when every eligible responder passes', () => {
    const game = controlledGame(['Ada', 'Ben', 'Cy'])
    const [actorId, targetId, observerId] = game.ids
    const peek = action('PEEK')
    const targetWait = action('WAIT!')
    const observerWait = action('WAIT!', 1)
    let state = setPlayer(game.state, actorId, { actions: [peek] })
    state = setPlayer(state, targetId, { actions: [targetWait] })
    state = setPlayer(state, observerId, { actions: [observerWait] })

    state = beginAction(state, actorId, peek.id, { targetId }, NOW)
    state = passReaction(state, targetId, NOW + 1)
    expect(state.pending?.passedPlayerIds).toEqual([targetId])
    state = passReaction(state, observerId, NOW + 2)

    expect(state.pending).toBeNull()
    expect(state.peekViews).toHaveLength(1)
    expect(state.peekViews[0]).toMatchObject({ viewerId: actorId, targetId })
    expect(state.peekViews[0].id).toBeTruthy()
    expect(getPlayer(state, actorId).proofs).toEqual([peek])
    expect(getPlayer(state, targetId).actions).toEqual([targetWait])
    expect(getPlayer(state, observerId).actions).toEqual([observerWait])
  })

  it('lets only the PEEK viewer consume their private reveal', () => {
    const game = controlledGame()
    const [actorId, targetId] = game.ids
    const peek = action('PEEK')
    let state = setPlayer(game.state, actorId, { actions: [peek] })
    state = beginAction(state, actorId, peek.id, { targetId }, NOW)

    const view = state.peekViews[0]
    expect(view).toMatchObject({ viewerId: actorId, targetId })
    expect(consumePeekView(state, targetId, view.id)).toBe(state)
    expect(consumePeekView(state, actorId, view.id).peekViews).toEqual([])
  })

  it('does not reveal a hand when PEEK is cancelled', () => {
    const game = controlledGame()
    const [actorId, targetId] = game.ids
    const peek = action('PEEK')
    const wait = action('WAIT!')
    let state = setPlayer(game.state, actorId, { actions: [peek] })
    state = setPlayer(state, targetId, { actions: [wait] })

    state = beginAction(state, actorId, peek.id, { targetId }, NOW)
    state = playReaction(state, targetId, wait.id, NOW + 1)

    expect(state.peekViews).toEqual([])
  })

  it('reveals the original actor to the player who reverses PEEK', () => {
    const game = controlledGame()
    const [actorId, targetId] = game.ids
    const peek = action('PEEK')
    const reverse = action('REVERSE')
    let state = setPlayer(game.state, actorId, { actions: [peek] })
    state = setPlayer(state, targetId, { actions: [reverse] })

    state = beginAction(state, actorId, peek.id, { targetId }, NOW)
    state = playReaction(state, targetId, reverse.id, NOW + 1)

    expect(state.peekViews).toHaveLength(1)
    expect(state.peekViews[0]).toMatchObject({ viewerId: targetId, targetId: actorId })
  })

  it('makes Saboteur ready only when STEAL resolves for its actor', () => {
    const game = controlledGame()
    const [actorId, targetId] = game.ids
    const steal = action('STEAL')
    const targetSymbol = symbolCards(['Moon'], 'saboteur-target')[0]
    let state = setPlayer(game.state, actorId, { actions: [steal], patterns: [pattern('P06')] })
    state = setPlayer(state, targetId, { symbols: [targetSymbol] })

    state = beginAction(state, actorId, steal.id, { targetId }, NOW)

    expect(getPlayer(state, actorId).proofs).toEqual([steal])
    expect(canScore(getPlayer(state, actorId), pattern('P06'))).toBe(true)
  })

  it('lets one WAIT cancel the original Action and records only the WAIT as proof', () => {
    const game = controlledGame()
    const [actorId, targetId] = game.ids
    const steal = action('STEAL')
    const wait = action('WAIT!')
    const targetSymbol = symbolCards(['Moon'], 'wait-target')[0]
    let state = setPlayer(game.state, actorId, { actions: [steal], patterns: [pattern('P06')] })
    state = setPlayer(state, targetId, { actions: [wait], symbols: [targetSymbol] })

    state = beginAction(state, actorId, steal.id, { targetId }, NOW)
    state = playReaction(state, targetId, wait.id, NOW + 1)

    expect(state.pending).toBeNull()
    expect(getPlayer(state, actorId).symbols).toEqual([])
    expect(getPlayer(state, actorId).proofs).toEqual([])
    expect(canScore(getPlayer(state, actorId), pattern('P06'))).toBe(false)
    expect(getPlayer(state, targetId).symbols).toEqual([targetSymbol])
    expect(getPlayer(state, targetId).proofs).toEqual([wait])
    expect(state.actionDiscard.map((card) => card.id)).toContain(steal.id)
    expect(state.actionDiscard.map((card) => card.id)).not.toContain(wait.id)
  })

  it('lets a second WAIT cancel the first WAIT, restoring the original Action', () => {
    const game = controlledGame(['Ada', 'Ben', 'Cy'])
    const [actorId, targetId, observerId] = game.ids
    const steal = action('STEAL')
    const firstWait = action('WAIT!')
    const secondWait = action('WAIT!', 1)
    const targetSymbol = symbolCards(['Flame'], 'double-wait-target')[0]
    let state = setPlayer(game.state, actorId, { actions: [steal] })
    state = setPlayer(state, targetId, { actions: [firstWait], symbols: [targetSymbol] })
    state = setPlayer(state, observerId, { actions: [secondWait] })

    state = beginAction(state, actorId, steal.id, { targetId }, NOW)
    state = playReaction(state, targetId, firstWait.id, NOW + 1)
    expect(state.pending?.reactions.map((play) => play.card.id)).toEqual([firstWait.id])
    state = playReaction(state, observerId, secondWait.id, NOW + 2)

    expect(state.pending).toBeNull()
    expect(getPlayer(state, actorId).symbols).toEqual([targetSymbol])
    expect(getPlayer(state, actorId).proofs).toEqual([steal])
    expect(getPlayer(state, targetId).symbols).toEqual([])
    expect(getPlayer(state, targetId).proofs).toEqual([])
    expect(getPlayer(state, observerId).proofs).toEqual([secondWait])
    expect(state.actionDiscard.map((card) => card.id)).toContain(firstWait.id)
    expect(state.actionDiscard.map((card) => card.id)).not.toContain(secondWait.id)
  })

  it('awards PROTECTED proof only when its block resolves', () => {
    const game = controlledGame()
    const [actorId, targetId] = game.ids
    const steal = action('STEAL')
    const protectedCard = action('PROTECTED')
    const targetSymbol = symbolCards(['Sun'], 'protected-target')[0]
    let state = setPlayer(game.state, actorId, { actions: [steal] })
    state = setPlayer(state, targetId, { actions: [protectedCard], symbols: [targetSymbol] })

    state = beginAction(state, actorId, steal.id, { targetId }, NOW)
    state = playReaction(state, targetId, protectedCard.id, NOW + 1)

    expect(getPlayer(state, targetId).symbols).toEqual([targetSymbol])
    expect(getPlayer(state, targetId).proofs).toEqual([protectedCard])
    expect(getPlayer(state, actorId).proofs).toEqual([])
    expect(state.actionDiscard.map((card) => card.id)).toContain(steal.id)
  })

  it('redirects STEAL with REVERSE and records the resolved Reaction as proof', () => {
    const game = controlledGame()
    const [actorId, targetId] = game.ids
    const steal = action('STEAL')
    const reverse = action('REVERSE')
    const actorSymbol = symbolCards(['Leaf'], 'reverse-actor')[0]
    const targetSymbol = symbolCards(['Moon'], 'reverse-target')[0]
    let state = setPlayer(game.state, actorId, { actions: [steal], symbols: [actorSymbol], patterns: [pattern('P06')] })
    state = setPlayer(state, targetId, { actions: [reverse], symbols: [targetSymbol] })

    state = beginAction(state, actorId, steal.id, { targetId }, NOW)
    state = playReaction(state, targetId, reverse.id, NOW + 1)

    expect(getPlayer(state, actorId).symbols).toEqual([])
    expect(getPlayer(state, actorId).proofs).toEqual([])
    expect(canScore(getPlayer(state, actorId), pattern('P06'))).toBe(false)
    expect(getPlayer(state, targetId).symbols).toEqual([targetSymbol, actorSymbol])
    expect(getPlayer(state, targetId).proofs).toEqual([reverse])
    expect(state.actionDiscard.map((card) => card.id)).toContain(steal.id)
    expect(canScore(getPlayer(state, targetId), pattern('P10'))).toBe(false)
  })

  it('gives a MINE responder the selected Market card and a Reaction proof', () => {
    const game = controlledGame()
    const [actorId, responderId] = game.ids
    const mine = action('MINE!')
    const selected = game.state.market[2]
    let state = setPlayer({ ...game.state, step: 'market' }, responderId, { actions: [mine] })

    state = takeMarket(state, actorId, selected.id, NOW)
    expect(state.pending?.kind).toBe('market')
    state = playReaction(state, responderId, mine.id, NOW + 1)

    expect(state.pending).toBeNull()
    expect(state.step).toBe('score')
    expect(getPlayer(state, actorId).symbols).toEqual([])
    expect(getPlayer(state, responderId).symbols).toEqual([selected])
    expect(getPlayer(state, responderId).proofs).toEqual([mine])
    expect(canScore(getPlayer(state, responderId), pattern('P09'))).toBe(true)
    expect(canScore(getPlayer(state, responderId), pattern('P10'))).toBe(false)
    expect(state.market).toHaveLength(5)
  })

  it('keeps a reaction window open until its deadline when an eligible card remains', () => {
    const game = controlledGame()
    const [actorId, targetId] = game.ids
    const peek = action('PEEK')
    const wait = action('WAIT!')
    let state = setPlayer(game.state, actorId, { actions: [peek] })
    state = setPlayer(state, targetId, { actions: [wait] })

    state = beginAction(state, actorId, peek.id, { targetId }, NOW)

    expect(state.pending?.deadline).toBe(NOW + REACTION_WINDOW_MS)
    expect(state.pending).not.toBeNull()
  })
})

describe('actor-selected blind SWAP', () => {
  it('exchanges the offered Symbol for the actor-selected face-down target Symbol', () => {
    const game = controlledGame()
    const [actorId, targetId] = game.ids
    const swap = action('SWAP')
    const offered = symbolCards(['Sun'], 'swap-offer')[0]
    const returns = symbolCards(['Wave', 'Leaf'], 'swap-return')
    let state = setPlayer(game.state, actorId, { actions: [swap], symbols: [offered] })
    state = setPlayer(state, targetId, { symbols: returns })

    state = beginAction(state, actorId, swap.id, {
      targetId,
      actorSymbolId: offered.id,
      targetSymbolId: returns[1].id,
    }, NOW)

    expect(state.pending).toBeNull()
    expect(state.pendingDecision).toBeNull()
    expect(state.step).toBe('convert')
    expect(getPlayer(state, actorId).symbols).toEqual([returns[1]])
    expect(getPlayer(state, actorId).proofs).toEqual([swap])
    expect(getPlayer(state, targetId).symbols).toEqual([returns[0], offered])
  })

  it('does not play SWAP until both selected Symbols are valid', () => {
    const game = controlledGame()
    const [actorId, targetId] = game.ids
    const swap = action('SWAP')
    const offered = symbolCards(['Sun'], 'invalid-swap-offer')[0]
    const targetCard = symbolCards(['Leaf'], 'invalid-swap-target')[0]
    let state = setPlayer(game.state, actorId, { actions: [swap], symbols: [offered] })
    state = setPlayer(state, targetId, { symbols: [targetCard] })

    expect(beginAction(state, actorId, swap.id, { targetId, actorSymbolId: offered.id }, NOW)).toBe(state)
    expect(beginAction(state, actorId, swap.id, {
      targetId,
      actorSymbolId: offered.id,
      targetSymbolId: 'missing-target-card',
    }, NOW)).toBe(state)
  })

  it('allows WAIT or PROTECTED against SWAP but never REVERSE', () => {
    const game = controlledGame()
    const [actorId, targetId] = game.ids
    const swap = action('SWAP')
    const offered = symbolCards(['Sun'], 'swap-reaction-offer')[0]
    const targetCard = symbolCards(['Leaf'], 'swap-reaction-target')[0]
    const wait = action('WAIT!')
    const protectedCard = action('PROTECTED')
    const reverse = action('REVERSE')
    let state = setPlayer(game.state, actorId, { actions: [swap], symbols: [offered] })
    state = setPlayer(state, targetId, { actions: [wait, protectedCard, reverse], symbols: [targetCard] })

    state = beginAction(state, actorId, swap.id, {
      targetId,
      actorSymbolId: offered.id,
      targetSymbolId: targetCard.id,
    }, NOW)
    expect(cardTitles(eligibleReactionCards(state, targetId))).toEqual(['PROTECTED', 'WAIT!'])
  })

  it('leaves both hands unchanged when PROTECTED blocks SWAP', () => {
    const game = controlledGame()
    const [actorId, targetId] = game.ids
    const swap = action('SWAP')
    const protectedCard = action('PROTECTED')
    const offered = symbolCards(['Sun'], 'blocked-swap-offer')[0]
    const targetCard = symbolCards(['Leaf'], 'blocked-swap-target')[0]
    let state = setPlayer(game.state, actorId, { actions: [swap], symbols: [offered] })
    state = setPlayer(state, targetId, { actions: [protectedCard], symbols: [targetCard] })

    state = beginAction(state, actorId, swap.id, {
      targetId,
      actorSymbolId: offered.id,
      targetSymbolId: targetCard.id,
    }, NOW)
    state = playReaction(state, targetId, protectedCard.id, NOW + 1)

    expect(state.pending).toBeNull()
    expect(getPlayer(state, actorId).symbols).toEqual([offered])
    expect(getPlayer(state, actorId).proofs).toEqual([])
    expect(getPlayer(state, targetId).symbols).toEqual([targetCard])
    expect(getPlayer(state, targetId).proofs).toEqual([protectedCard])
    expect(state.actionDiscard).toContainEqual(swap)
  })

  it('lets a bot actor choose a face-down target position without valuing its identity', () => {
    const game = controlledGame()
    const [actorId, targetId] = game.ids
    const swap = action('SWAP')
    const offered = symbolCards(['Sun'], 'bot-actor-swap-offer')[0]
    const targetCards = symbolCards(['Wave', 'Leaf'], 'bot-actor-swap-target')
    let state = setPlayer(game.state, actorId, { isBot: true, actions: [swap], symbols: [offered] })
    state = setPlayer(state, targetId, { symbols: targetCards })
    const random = vi.spyOn(Math, 'random').mockReturnValue(0.75)

    const move = planBotMove(state)

    expect(move).toMatchObject({
      kind: 'action',
      playerId: actorId,
      options: { targetId, actorSymbolId: offered.id, targetSymbolId: targetCards[1].id },
    })
    state = move ? applyBotMove(state, move, NOW) : state
    expect(getPlayer(state, actorId).symbols).toEqual([targetCards[1]])
    random.mockRestore()
  })
})

describe('legacy recipient-selected SWAP compatibility', () => {
  it('chooses the strategically best return card when a legacy decision expires', () => {
    const game = controlledGame()
    const [actorId, targetId] = game.ids
    const swap = action('SWAP')
    const offered = symbolCards(['Sun'], 'timeout-offer')[0]
    const targetCards = symbolCards(['Wave', 'Wave', 'Leaf'], 'timeout-target')
    let state: GameState = {
      ...game.state,
      pendingDecision: {
        id: 'legacy-swap-timeout',
        kind: 'swap',
        actorId,
        targetId,
        action: swap,
        offeredCard: offered,
        deadline: NOW + SWAP_DECISION_MS,
      },
    }
    state = setPlayer(state, targetId, { patterns: [pattern('P01')], symbols: targetCards })

    state = resolveSwapDecision(state, NOW + SWAP_DECISION_MS)

    expect(getPlayer(state, actorId).symbols).toEqual([targetCards[2]])
    expect(getPlayer(state, targetId).symbols).toEqual([targetCards[0], targetCards[1], offered])
  })

  it('lets a bot recipient resolve a legacy pending decision', () => {
    const game = controlledGame()
    const [actorId, targetId] = game.ids
    const swap = action('SWAP')
    const offered = symbolCards(['Moon'], 'bot-swap-offer')[0]
    const targetCard = symbolCards(['Flame'], 'bot-swap-target')[0]
    let state: GameState = {
      ...game.state,
      pendingDecision: {
        id: 'legacy-bot-swap',
        kind: 'swap',
        actorId,
        targetId,
        action: swap,
        offeredCard: offered,
        deadline: NOW + SWAP_DECISION_MS,
      },
    }
    state = setPlayer(state, targetId, { isBot: true, symbols: [targetCard] })

    const move = planBotMove(state)
    expect(move).toMatchObject({ kind: 'swap-response', playerId: targetId, card: targetCard })
    state = move ? applyBotMove(state, move, NOW + 900) : state
    expect(state.pendingDecision).toBeNull()
    expect(getPlayer(state, actorId).symbols).toEqual([targetCard])
  })
})

describe('two-player Duel rules', () => {
  it('keeps the original starter fixed and alternates one turn at a time', () => {
    const game = controlledGame()
    const [firstId, secondId] = game.ids
    let state: GameState = {
      ...game.state,
      rulesMode: 'duel',
      actionDeck: [action('PEEK'), action('DOUBLE PICK'), action('STEAL'), action('SWAP')],
    }

    state = endTurn(state)
    expect(state.players[state.currentPlayer].id).toBe(secondId)
    expect(state.round).toBe(1)

    state = endTurn(state)
    expect(state.players[state.currentPlayer].id).toBe(firstId)
    expect(state.players[state.firstMove].id).toBe(firstId)
    expect(state.round).toBe(2)
    expect(state.players.every((player) => player.actions.length === 1)).toBe(true)

    state = endTurn(state)
    expect(state.players[state.currentPlayer].id).toBe(secondId)
    state = endTurn(state)
    expect(state.players[state.currentPlayer].id).toBe(firstId)
    expect(state.players[state.firstMove].id).toBe(firstId)
    expect(state.round).toBe(3)
  })

  it('keeps Classic First Move Token rotation unchanged for three players', () => {
    const game = controlledGame(['Ada', 'Ben', 'Cy'])
    const [firstId, secondId, thirdId] = game.ids
    let state = endTurn(game.state)
    expect(state.players[state.currentPlayer].id).toBe(secondId)
    state = endTurn(state)
    expect(state.players[state.currentPlayer].id).toBe(thirdId)
    state = endTurn(state)
    expect(state.players[state.currentPlayer].id).toBe(secondId)
    expect(state.players[state.firstMove].id).toBe(secondId)
    expect(state.players[state.currentPlayer].id).not.toBe(firstId)
  })

  it('resolves Alliance as a global Ceasefire, draws 1 Action, and blocks hostile Actions', () => {
    const game = controlledGame()
    const [ownerId, opponentId] = game.ids
    const alliance = action('ALLIANCE')
    const drawn = action('DOUBLE PICK')
    const steal = action('STEAL')
    let state: GameState = { ...game.state, rulesMode: 'duel', actionDeck: [drawn] }
    state = setPlayer(state, ownerId, { actions: [alliance] })
    state = setPlayer(state, opponentId, { actions: [steal], symbols: symbolCards(['Wave'], 'duel-steal') })

    state = beginAction(state, ownerId, alliance.id, {}, NOW)

    expect(state.duelCeasefire).toEqual({ ownerId, startedRound: 1 })
    expect(getPlayer(state, ownerId).actions).toEqual([drawn])
    expect(getPlayer(state, ownerId).proofs).toEqual([alliance])

    state = endTurn(state)
    expect(state.players[state.currentPlayer].id).toBe(opponentId)
    expect(beginAction(state, opponentId, steal.id, { targetId: ownerId }, NOW + 1)).toBe(state)
    state = endTurn(state)
    expect(state.players[state.currentPlayer].id).toBe(ownerId)
    expect(state.duelCeasefire).not.toBeNull()
    state = endTurn(state)
    expect(state.duelCeasefire).toBeNull()
  })

  it('allows Wait! or Protected to cancel Duel Alliance but never Reverse', () => {
    const game = controlledGame()
    const [ownerId, opponentId] = game.ids
    const alliance = action('ALLIANCE')
    const wait = action('WAIT!')
    const protectedCard = action('PROTECTED')
    const reverse = action('REVERSE')
    let state: GameState = { ...game.state, rulesMode: 'duel', actionDeck: [action('PEEK')] }
    state = setPlayer(state, ownerId, { actions: [alliance] })
    state = setPlayer(state, opponentId, { actions: [wait, protectedCard, reverse] })

    state = beginAction(state, ownerId, alliance.id, {}, NOW)
    expect(cardTitles(eligibleReactionCards(state, opponentId))).toEqual(['PROTECTED', 'WAIT!'])
    state = playReaction(state, opponentId, protectedCard.id, NOW + 1)

    expect(state.duelCeasefire).toBeNull()
    expect(getPlayer(state, ownerId).actions).toEqual([])
    expect(getPlayer(state, ownerId).proofs).toEqual([])
    expect(getPlayer(state, opponentId).proofs).toEqual([protectedCard])
  })

  it('unlocks Friendly Trade by converting during the owner\'s Ceasefire and consumes only Alliance proof', () => {
    const game = controlledGame()
    const [ownerId] = game.ids
    const alliance = action('ALLIANCE')
    const allianceDraw = action('PEEK')
    const conversionDraw = action('DOUBLE PICK')
    const symbols = symbolCards(['Wave', 'Leaf'], 'duel-friendly')
    let state: GameState = {
      ...game.state,
      rulesMode: 'duel',
      actionDeck: [allianceDraw, conversionDraw],
    }
    state = setPlayer(state, ownerId, {
      actions: [alliance],
      symbols,
      patterns: [{ ...pattern('P12'), requirement: 'During your Alliance Ceasefire, convert 2 Symbols into 1 Action.' }],
    })

    state = beginAction(state, ownerId, alliance.id, {}, NOW)
    state = convertSymbols(state, ownerId, symbols.map((card) => card.id))

    expect(getPlayer(state, ownerId).milestones).toContain('DUEL_FRIENDLY_TRADE')
    expect(canScore(getPlayer(state, ownerId), pattern('P12'))).toBe(true)
    state = scorePattern({ ...state, step: 'score' }, ownerId, 'P12')

    const owner = getPlayer(state, ownerId)
    expect(owner.score).toBe(7)
    expect(owner.proofs).toEqual([])
    expect(owner.actions).toEqual([allianceDraw, conversionDraw])
    expect(owner.milestones).not.toContain('DUEL_FRIENDLY_TRADE')
    expect(state.actionDiscard).toContainEqual(alliance)
  })
})

describe('Alliances', () => {
  it('allows PROTECTED to block ALLIANCE while REVERSE remains unavailable', () => {
    const game = controlledGame()
    const [ownerId, partnerId] = game.ids
    const allianceCard = action('ALLIANCE')
    const protectedCard = action('PROTECTED')
    const reverse = action('REVERSE')
    let state = setPlayer(game.state, ownerId, { actions: [allianceCard] })
    state = setPlayer(state, partnerId, { actions: [protectedCard, reverse] })

    state = beginAction(state, ownerId, allianceCard.id, { targetId: partnerId }, NOW)

    expect(cardTitles(eligibleReactionCards(state, partnerId))).toEqual(['PROTECTED'])
    state = playReaction(state, partnerId, protectedCard.id, NOW + 1)
    expect(state.alliances).toEqual([])
    expect(getPlayer(state, ownerId).proofs).toEqual([])
    expect(getPlayer(state, partnerId).proofs).toEqual([protectedCard])
    expect(state.actionDiscard).toContainEqual(allianceCard)
  })

  it('escrows one offered card, lets the recipient choose any return, and blocks a second trade', () => {
    const game = controlledGame()
    const [ownerId, partnerId] = game.ids
    const allianceCard = action('ALLIANCE')
    const offered = symbolCards(['Wave'], 'trade-owner')[0]
    const requested = symbolCards(['Leaf'], 'trade-partner')[0]
    const otherPartnerCard = symbolCards(['Moon'], 'trade-partner-other')[0]
    let state = setPlayer(game.state, ownerId, { actions: [allianceCard], symbols: [offered] })
    state = setPlayer(state, partnerId, { symbols: [requested, otherPartnerCard] })

    state = beginAction(state, ownerId, allianceCard.id, { targetId: partnerId }, NOW)
    expect(state.alliances).toHaveLength(1)
    expect(state.alliances[0]).toMatchObject({ ownerId, partnerId, tradeUsed: false })
    expect(getPlayer(state, ownerId).proofs).toEqual([allianceCard])

    state = offerTrade(state, ownerId, offered.id)
    expect(getPlayer(state, ownerId).symbols).toEqual([])
    expect(state.alliances[0].proposal).toMatchObject({
      proposerId: ownerId,
      recipientId: partnerId,
      offeredCard: offered,
    })
    state = respondToTrade(state, partnerId, otherPartnerCard.id)

    expect(getPlayer(state, ownerId).symbols).toEqual([otherPartnerCard])
    expect(getPlayer(state, partnerId).symbols).toEqual([requested, offered])
    expect(state.alliances[0]).toMatchObject({ tradeUsed: true, proposal: undefined })

    const secondOffer = offerTrade(state, partnerId, offered.id)
    expect(secondOffer).toBe(state)
  })

  it('returns escrow on decline or proposer cancellation without consuming the trade', () => {
    const game = controlledGame()
    const [ownerId, partnerId] = game.ids
    const offered = symbolCards(['Wave'], 'decline-owner')[0]
    const alliance = { id: 'alliance', ownerId, partnerId, tradeUsed: false }
    let state = setPlayer({ ...game.state, alliances: [alliance] }, ownerId, { symbols: [offered] })

    state = offerTrade(state, ownerId, offered.id)
    expect(getPlayer(state, ownerId).symbols).toEqual([])
    state = respondToTrade(state, partnerId)

    expect(getPlayer(state, ownerId).symbols).toEqual([offered])
    expect(state.alliances[0]).toEqual(alliance)
    state = offerTrade(state, ownerId, offered.id)
    state = cancelTrade(state, ownerId)
    expect(getPlayer(state, ownerId).symbols).toEqual([offered])
    expect(state.alliances[0]).toEqual(alliance)
  })

  it('requires an accepted trade before a Collection score records Friendly Trade progress', () => {
    const game = controlledGame()
    const [ownerId, partnerId] = game.ids
    const allianceCard = action('ALLIANCE')
    const waves = symbolCards(['Wave', 'Wave', 'Wave'], 'alliance-score')
    const offered = symbolCards(['Sun'], 'alliance-offer')[0]
    const returned = symbolCards(['Leaf'], 'alliance-return')[0]
    let state = setPlayer(game.state, ownerId, { actions: [allianceCard], symbols: [offered] })
    state = setPlayer(state, partnerId, { symbols: [returned] })

    state = beginAction(state, ownerId, allianceCard.id, { targetId: partnerId }, NOW)
    state = offerTrade(state, ownerId, offered.id)
    state = respondToTrade(state, partnerId, returned.id)
    state = setPlayer({ ...state, step: 'score' }, ownerId, {
      patterns: [pattern('P01')],
      symbols: [...waves, returned],
    })
    state = scorePattern(state, ownerId, 'P01')

    const owner = getPlayer(state, ownerId)
    const partner = getPlayer(state, partnerId)
    expect(owner.score).toBe(4)
    expect(partner.score).toBe(1)
    expect(owner.milestones).toContain('FRIENDLY_TRADE')
    expect(canScore(owner, pattern('P12'))).toBe(true)
    expect(owner.proofs).toEqual([allianceCard])
    expect(state.alliances).toHaveLength(1)
  })

  it('does not unlock Friendly Trade when no Alliance trade was accepted', () => {
    const game = controlledGame()
    const [ownerId, partnerId] = game.ids
    const waves = symbolCards(['Wave', 'Wave', 'Wave'], 'untraded-score')
    let state: GameState = {
      ...game.state,
      step: 'score',
      alliances: [{ id: 'alliance', ownerId, partnerId, tradeUsed: false }],
    }
    state = setPlayer(state, ownerId, { patterns: [pattern('P01')], symbols: waves })
    state = scorePattern(state, ownerId, 'P01')
    expect(getPlayer(state, ownerId).milestones).toEqual([])
    expect(canScore(getPlayer(state, ownerId), pattern('P12'))).toBe(false)
  })

  it('returns an escrowed offer when the Alliance expires', () => {
    const game = controlledGame()
    const [ownerId, partnerId] = game.ids
    const offered = symbolCards(['Moon'], 'expiry-offer')[0]
    let state: GameState = {
      ...game.state,
      currentPlayer: 1,
      firstMove: 1,
      alliances: [{ id: 'alliance', ownerId, partnerId, tradeUsed: false }],
    }
    state = setPlayer(state, ownerId, { symbols: [offered] })
    state = offerTrade(state, ownerId, offered.id)
    state = endTurn(state)
    expect(state.players[state.currentPlayer].id).toBe(ownerId)
    expect(state.alliances).toEqual([])
    expect(getPlayer(state, ownerId).symbols).toEqual([offered])
  })

  it('lets a bot recipient strategically accept an equal-or-better Alliance trade', () => {
    const game = controlledGame()
    const [ownerId, partnerId] = game.ids
    const offered = symbolCards(['Wave'], 'bot-trade-offer')[0]
    const returned = symbolCards(['Leaf'], 'bot-trade-return')[0]
    let state: GameState = {
      ...game.state,
      alliances: [{ id: 'alliance', ownerId, partnerId, tradeUsed: false }],
    }
    state = setPlayer(state, ownerId, { symbols: [offered] })
    state = setPlayer(state, partnerId, { isBot: true, symbols: [returned] })
    state = offerTrade(state, ownerId, offered.id)

    const move = planBotMove(state)
    expect(move).toMatchObject({ kind: 'alliance-response', playerId: partnerId, card: returned })
    state = move ? applyBotMove(state, move, NOW + 900) : state
    expect(state.alliances[0].tradeUsed).toBe(true)
    expect(getPlayer(state, ownerId).symbols).toEqual([returned])
  })

  it('keeps an Alliance active across a round boundary until the owner actually starts their next turn', () => {
    const game = controlledGame()
    const [ownerId, partnerId] = game.ids
    const allianceCard = action('ALLIANCE')
    let state = setPlayer(game.state, ownerId, { actions: [allianceCard] })

    state = beginAction(state, ownerId, allianceCard.id, { targetId: partnerId }, NOW)
    state = completeTurn(state, ownerId, NOW + 10)
    state = completeTurn(state, partnerId, NOW + 20)
    const atRoundBoundary = {
      currentPlayerId: state.players[state.currentPlayer].id,
      firstMoveId: state.players[state.firstMove].id,
      allianceCount: state.alliances.length,
    }

    state = completeTurn(state, partnerId, NOW + 30)
    const whenOwnerStarts = {
      currentPlayerId: state.players[state.currentPlayer].id,
      allianceCount: state.alliances.length,
    }

    expect({ atRoundBoundary, whenOwnerStarts }).toEqual({
      atRoundBoundary: {
        currentPlayerId: partnerId,
        firstMoveId: partnerId,
        allianceCount: 1,
      },
      whenOwnerStarts: {
        currentPlayerId: ownerId,
        allianceCount: 0,
      },
    })
  })
})

describe('round limits and room compatibility', () => {
  it('lets only the host choose the lobby round limit', () => {
    const lobby = createLobby('Host')
    const joined = addPlayer(lobby.state, 'Guest')
    expect(setRoundLimit(joined.state, joined.playerId, 8)).toBe(joined.state)
    const configured = setRoundLimit(joined.state, lobby.playerId, 8)
    expect(configured.roundLimit).toBe(8)
    expect(startGame(configured).roundLimit).toBe(8)
  })

  it('finishes before drawing or passing the token after the selected full round', () => {
    const game = controlledGame()
    const state: GameState = {
      ...game.state,
      currentPlayer: 1,
      firstMove: 0,
      round: 6,
      roundLimit: 6,
      actionDeck: [action('PEEK')],
    }
    const finished = endTurn(state)
    expect(finished.status).toBe('finished')
    expect(finished.endReason).toBe('The 6-round limit was reached.')
    expect(finished.round).toBe(6)
    expect(finished.actionDeck).toEqual(state.actionDeck)
  })

  it('normalizes old room snapshots and safely clears legacy Alliance proposals', () => {
    const game = controlledGame()
    const [ownerId, partnerId] = game.ids
    const offered = symbolCards(['Sun'], 'legacy-offer')[0]
    const legacy = {
      ...setPlayer(game.state, ownerId, { symbols: [offered] }),
      roundLimit: undefined,
      rulesMode: undefined,
      duelCeasefire: undefined,
      pendingDecision: undefined,
      peekViews: [{ viewerId: ownerId, targetId: partnerId }],
      alliances: [{
        id: 'legacy-alliance',
        ownerId,
        partnerId,
        tradeUsed: false,
        proposal: {
          id: 'legacy-proposal',
          proposerId: ownerId,
          recipientId: partnerId,
          giveCardId: offered.id,
          requestedSymbol: 'Leaf',
        },
      }],
    } as unknown as GameState
    const normalized = normalizeGameState(legacy)
    expect(normalized.roundLimit).toBeNull()
    expect(normalized.rulesMode).toBe('classic')
    expect(normalized.duelCeasefire).toBeNull()
    expect(normalized.pendingDecision).toBeNull()
    expect(normalized.alliances[0].proposal).toBeUndefined()
    expect(normalized.peekViews[0]).toMatchObject({ viewerId: ownerId, targetId: partnerId })
    expect(normalized.peekViews[0].id).toContain('legacy-peek-')
    expect(getPlayer(normalized, ownerId).symbols).toEqual([offered])
  })
})

describe('end conditions', () => {
  it('finishes the current round after a player reaches 20 instead of ending immediately', () => {
    const game = controlledGame(['Ada', 'Ben', 'Cy'])
    const [leaderId, secondId, thirdId] = game.ids
    const scoringSymbols = symbolCards(['Wave', 'Wave', 'Wave'], 'winning-score')
    let state = setPlayer({ ...game.state, step: 'score' }, leaderId, {
      score: 17,
      patterns: [pattern('P01')],
      symbols: scoringSymbols,
    })

    state = scorePattern(state, leaderId, 'P01')
    expect(state).toMatchObject({
      status: 'playing',
      endTriggered: true,
      endReason: 'A player reached 20 points.',
      currentPlayer: 1,
    })
    expect(state.winnerIds).toEqual([])

    state = completeTurn(state, secondId, NOW + 10)
    expect(state.status).toBe('playing')
    expect(state.players[state.currentPlayer].id).toBe(thirdId)
    expect(getPlayer(state, secondId).symbols).toHaveLength(1)

    state = completeTurn(state, thirdId, NOW + 20)
    expect(state.status).toBe('finished')
    expect(state.endTriggered).toBe(true)
    expect(state.winnerIds).toEqual([leaderId])
    expect(getPlayer(state, thirdId).symbols).toHaveLength(1)
  })

  it('finishes immediately after scoring when the triggering player is last in the current round', () => {
    const game = controlledGame(['Ada', 'Ben', 'Cy'])
    const lastPlayerId = game.ids[2]
    const scoringSymbols = symbolCards(['Leaf', 'Leaf', 'Leaf'], 'last-score')
    let state: GameState = {
      ...game.state,
      currentPlayer: 2,
      step: 'score',
    }
    state = setPlayer(state, lastPlayerId, {
      score: 17,
      patterns: [pattern('P01')],
      symbols: scoringSymbols,
    })

    state = scorePattern(state, lastPlayerId, 'P01')

    expect(state.status).toBe('finished')
    expect(state.endReason).toBe('A player reached 20 points.')
    expect(state.winnerIds).toEqual([lastPlayerId])
  })

  it('also defers the exhausted-Market end condition until the round is complete', () => {
    const game = controlledGame()
    const [firstId, lastId] = game.ids
    let state: GameState = {
      ...game.state,
      step: 'market',
      symbolDeck: [],
    }

    state = takeMarket(state, firstId, state.market[0].id, NOW)
    expect(state).toMatchObject({
      status: 'playing',
      step: 'score',
      endTriggered: true,
      endReason: 'The Symbol Market can no longer be refilled.',
    })
    expect(state.market).toHaveLength(4)

    state = advanceStep(state, firstId)
    expect(state.status).toBe('playing')
    expect(state.players[state.currentPlayer].id).toBe(lastId)

    state = completeTurn(state, lastId, NOW + 10)
    expect(state.status).toBe('finished')
  })

  it('uses the published score/completed/Symbol/Action tiebreak order when finalizing', () => {
    const game = controlledGame()
    const [firstId, secondId] = game.ids
    const completed = [pattern('P01')]
    let state = setPlayer(
      { ...game.state, currentPlayer: 1, firstMove: 0, endTriggered: true, endReason: 'Test end.' },
      firstId,
      { score: 10, completed, symbols: symbolCards(['Wave', 'Leaf'], 'tie-first') },
    )
    state = setPlayer(state, secondId, {
      score: 10,
      completed,
      symbols: symbolCards(['Moon'], 'tie-second'),
      actions: [action('PEEK'), action('WAIT!')],
    })

    state = endTurn(state)

    expect(state.status).toBe('finished')
    expect(state.winnerIds).toEqual([firstId])
  })
})
