import { describe, expect, it } from 'vitest'

import {
  REACTION_WINDOW_MS,
  addPlayer,
  advanceStep,
  beginAction,
  buildDecks,
  canScore,
  createLobby,
  eligibleReactionCards,
  endTurn,
  offerTrade,
  passReaction,
  patternCards,
  playReaction,
  respondToTrade,
  scorePattern,
  startGame,
  takeMarket,
  convertSymbols,
} from '../src/game'
import type {
  ActionCard,
  ActionName,
  GameState,
  PatternCard,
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
    turnSerial: 1,
    step: 'action',
    picksRemaining: 1,
    pending: null,
    alliances: [],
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

  it('does not start outside the supported 2-4 player range', () => {
    const { state } = createLobby('Solo')
    expect(startGame(state)).toBe(state)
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
    expect(state.peekViews).toContainEqual({ viewerId: actorId, targetId })
    expect(getPlayer(state, actorId).proofs).toEqual([peek])
    expect(getPlayer(state, targetId).actions).toEqual([targetWait])
    expect(getPlayer(state, observerId).actions).toEqual([observerWait])
  })

  it('lets one WAIT cancel the original Action and records only the WAIT as proof', () => {
    const game = controlledGame()
    const [actorId, targetId] = game.ids
    const steal = action('STEAL')
    const wait = action('WAIT!')
    const targetSymbol = symbolCards(['Moon'], 'wait-target')[0]
    let state = setPlayer(game.state, actorId, { actions: [steal] })
    state = setPlayer(state, targetId, { actions: [wait], symbols: [targetSymbol] })

    state = beginAction(state, actorId, steal.id, { targetId }, NOW)
    state = playReaction(state, targetId, wait.id, NOW + 1)

    expect(state.pending).toBeNull()
    expect(getPlayer(state, actorId).symbols).toEqual([])
    expect(getPlayer(state, actorId).proofs).toEqual([])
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
    let state = setPlayer(game.state, actorId, { actions: [steal], symbols: [actorSymbol] })
    state = setPlayer(state, targetId, { actions: [reverse], symbols: [targetSymbol] })

    state = beginAction(state, actorId, steal.id, { targetId }, NOW)
    state = playReaction(state, targetId, reverse.id, NOW + 1)

    expect(getPlayer(state, actorId).symbols).toEqual([])
    expect(getPlayer(state, targetId).symbols).toEqual([targetSymbol, actorSymbol])
    expect(getPlayer(state, targetId).proofs).toEqual([reverse])
    expect(canScore(getPlayer(state, targetId), pattern('P10'))).toBe(true)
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
    expect(canScore(getPlayer(state, responderId), pattern('P10'))).toBe(true)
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

describe('Alliances', () => {
  it('forms an Alliance, supports one accepted voluntary trade, and blocks a second trade', () => {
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

    state = offerTrade(state, ownerId, offered.id, 'Leaf')
    expect(state.alliances[0].proposal).toMatchObject({
      proposerId: ownerId,
      recipientId: partnerId,
      giveCardId: offered.id,
      requestedSymbol: 'Leaf',
    })
    state = respondToTrade(state, partnerId, requested.id)

    expect(getPlayer(state, ownerId).symbols).toEqual([requested])
    expect(getPlayer(state, partnerId).symbols).toEqual([otherPartnerCard, offered])
    expect(state.alliances[0]).toMatchObject({ tradeUsed: true, proposal: undefined })

    const secondOffer = offerTrade(state, partnerId, offered.id, 'Leaf')
    expect(secondOffer).toBe(state)
  })

  it('does not consume the one trade opportunity when a proposal is declined', () => {
    const game = controlledGame()
    const [ownerId, partnerId] = game.ids
    const offered = symbolCards(['Wave'], 'decline-owner')[0]
    const alliance = { id: 'alliance', ownerId, partnerId, tradeUsed: false }
    let state = setPlayer({ ...game.state, alliances: [alliance] }, ownerId, { symbols: [offered] })

    state = offerTrade(state, ownerId, offered.id, 'Sun')
    state = respondToTrade(state, partnerId)

    expect(state.alliances[0]).toEqual(alliance)
    const retry = offerTrade(state, ownerId, offered.id, 'Moon')
    expect(retry.alliances[0].proposal?.requestedSymbol).toBe('Moon')
  })

  it('awards both Allied players +1 and records Friendly Trade progress for a Collection score', () => {
    const game = controlledGame()
    const [ownerId, partnerId] = game.ids
    const allianceCard = action('ALLIANCE')
    const waves = symbolCards(['Wave', 'Wave', 'Wave'], 'alliance-score')
    let state = setPlayer(game.state, ownerId, { actions: [allianceCard] })

    state = beginAction(state, ownerId, allianceCard.id, { targetId: partnerId }, NOW)
    state = setPlayer({ ...state, step: 'score' }, ownerId, {
      patterns: [pattern('P01')],
      symbols: waves,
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
