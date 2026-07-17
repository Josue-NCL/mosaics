import {
  actionNeedsTarget,
  advanceStep,
  allianceForPlayer,
  autoAdvanceTurn,
  beginAction,
  bestExchangeCard,
  canPlayActionCard,
  canScore,
  convertSymbols,
  currentPlayer,
  eligibleReactionCards,
  leastUsefulSymbol,
  offerTrade,
  passReaction,
  playReaction,
  respondToSwap,
  respondToTrade,
  scorePattern,
  symbolHandValue,
  takeMarket,
  type ActionCard,
  type ActionOptions,
  type GameState,
  type PatternCard,
  type Player,
  type SymbolCard,
} from './game'

export type BotMove =
  | { kind: 'normalize'; playerId: string }
  | { kind: 'advance'; playerId: string }
  | { kind: 'action'; playerId: string; card: ActionCard; options: ActionOptions }
  | { kind: 'convert'; playerId: string; cardIds: string[] }
  | { kind: 'market'; playerId: string; card: SymbolCard }
  | { kind: 'score'; playerId: string; pattern: PatternCard }
  | { kind: 'reaction'; playerId: string; card: ActionCard }
  | { kind: 'pass-reaction'; playerId: string }
  | { kind: 'swap-response'; playerId: string; card: SymbolCard }
  | { kind: 'alliance-offer'; playerId: string; card: SymbolCard }
  | { kind: 'alliance-response'; playerId: string; card?: SymbolCard }

const actionPriority: Record<ActionCard['title'], number> = {
  'DOUBLE PICK': 100,
  STEAL: 90,
  'MARKET REFRESH': 80,
  ALLIANCE: 70,
  SWAP: 60,
  PEEK: 50,
  'WILD SYMBOL': 0,
  'WAIT!': 0,
  'MINE!': 0,
  PROTECTED: 0,
  REVERSE: 0,
}

const reactionPriority: Record<ActionCard['title'], number> = {
  REVERSE: 100,
  PROTECTED: 90,
  'MINE!': 80,
  'WAIT!': 70,
  STEAL: 0,
  SWAP: 0,
  PEEK: 0,
  'MARKET REFRESH': 0,
  'WILD SYMBOL': 0,
  ALLIANCE: 0,
  'DOUBLE PICK': 0,
}

export function planBotMove(state: GameState): BotMove | null {
  if (state.status !== 'playing') return null

  if (state.pending) {
    const responder = state.players.find((player) => player.isBot && eligibleReactionCards(state, player.id).length > 0)
    if (!responder) return null
    const cards = eligibleReactionCards(state, responder.id)
      .sort((left, right) => reactionPriority[right.title] - reactionPriority[left.title])
    return cards[0]
      ? { kind: 'reaction', playerId: responder.id, card: cards[0] }
      : { kind: 'pass-reaction', playerId: responder.id }
  }

  const swapTarget = state.players.find((player) => player.id === state.pendingDecision?.targetId && player.isBot)
  if (state.pendingDecision && swapTarget) {
    const card = bestExchangeCard(swapTarget, state.pendingDecision.offeredCard)
    return card ? { kind: 'swap-response', playerId: swapTarget.id, card } : null
  }

  const botProposal = state.alliances.find((alliance) => {
    const recipient = state.players.find((player) => player.id === alliance.proposal?.recipientId)
    return Boolean(alliance.proposal && recipient?.isBot)
  })?.proposal
  if (botProposal) {
    const recipient = state.players.find((player) => player.id === botProposal.recipientId)!
    const card = bestExchangeCard(recipient, botProposal.offeredCard)
    const acceptedValue = card
      ? symbolHandValue({
          ...recipient,
          symbols: [...recipient.symbols.filter((held) => held.id !== card.id), botProposal.offeredCard],
        })
      : Number.NEGATIVE_INFINITY
    return {
      kind: 'alliance-response',
      playerId: recipient.id,
      card: acceptedValue >= symbolHandValue(recipient) ? card : undefined,
    }
  }

  const bot = currentPlayer(state)
  if (!bot?.isBot) return null

  const botAlliance = state.alliances.find((alliance) =>
    alliance.ownerId === bot.id && !alliance.tradeUsed && !alliance.proposal,
  )
  const offeredCard = botAlliance && leastUsefulSymbol(bot)
  if (offeredCard) return { kind: 'alliance-offer', playerId: bot.id, card: offeredCard }

  const normalized = autoAdvanceTurn(state)
  if (normalized !== state) return { kind: 'normalize', playerId: bot.id }

  if (state.step === 'action') {
    const actions = bot.actions
      .filter((card) => canPlayActionCard(state, bot, card))
      .sort((left, right) => actionPriority[right.title] - actionPriority[left.title])
    for (const card of actions) {
      const options = botActionOptions(state, bot, card)
      if (options) return { kind: 'action', playerId: bot.id, card, options }
    }
    return { kind: 'advance', playerId: bot.id }
  }

  if (state.step === 'convert') {
    return { kind: 'convert', playerId: bot.id, cardIds: chooseConversion(bot) }
  }

  if (state.step === 'market') {
    const card = chooseMarketCard(state, bot)
    return card ? { kind: 'market', playerId: bot.id, card } : { kind: 'normalize', playerId: bot.id }
  }

  const pattern = bot.patterns
    .filter((card) => canScore(bot, card))
    .sort((left, right) => right.points - left.points)[0]
  return pattern
    ? { kind: 'score', playerId: bot.id, pattern }
    : { kind: 'normalize', playerId: bot.id }
}

export function applyBotMove(state: GameState, move: BotMove, now = Date.now()): GameState {
  if (state.status !== 'playing') return state
  if (move.kind === 'normalize') return autoAdvanceTurn(state)
  if (move.kind === 'advance') return advanceStep(state, move.playerId)
  if (move.kind === 'action') return beginAction(state, move.playerId, move.card.id, move.options, now)
  if (move.kind === 'convert') return convertSymbols(state, move.playerId, move.cardIds)
  if (move.kind === 'market') return takeMarket(state, move.playerId, move.card.id, now)
  if (move.kind === 'score') return scorePattern(state, move.playerId, move.pattern.id)
  if (move.kind === 'reaction') return playReaction(state, move.playerId, move.card.id, now)
  if (move.kind === 'pass-reaction') return passReaction(state, move.playerId, now)
  if (move.kind === 'swap-response') return respondToSwap(state, move.playerId, move.card.id)
  if (move.kind === 'alliance-offer') return offerTrade(state, move.playerId, move.card.id)
  if (move.kind === 'alliance-response') return respondToTrade(state, move.playerId, move.card?.id)
  return state
}

function botActionOptions(state: GameState, bot: Player, action: ActionCard): ActionOptions | null {
  if (!actionNeedsTarget(state, action)) return {}
  const opponents = state.players.filter((player) => player.id !== bot.id)

  if (action.title === 'STEAL') {
    const target = [...opponents].sort((left, right) => right.symbols.length - left.symbols.length)
      .find((player) => player.symbols.length > 0)
    return target ? { targetId: target.id } : null
  }

  if (action.title === 'SWAP') {
    const actorCard = leastUsefulSymbol(bot)
    const target = opponents.find((player) => player.symbols.length > 0)
    const targetCard = target?.symbols[Math.floor(Math.random() * target.symbols.length)]
    return actorCard && target && targetCard
      ? { targetId: target.id, actorSymbolId: actorCard.id, targetSymbolId: targetCard.id }
      : null
  }

  if (action.title === 'ALLIANCE') {
    if (allianceForPlayer(state, bot.id)) return null
    const target = opponents.find((player) => !allianceForPlayer(state, player.id))
    return target ? { targetId: target.id } : null
  }

  const target = opponents[0]
  return target ? { targetId: target.id } : null
}

function chooseConversion(bot: Player) {
  const first = leastUsefulSymbol(bot)
  const second = first && leastUsefulSymbol({ ...bot, symbols: bot.symbols.filter((card) => card.id !== first.id) })
  return [first, second].filter((card): card is SymbolCard => Boolean(card)).map((card) => card.id)
}

function chooseMarketCard(state: GameState, bot: Player) {
  return [...state.market]
    .sort((left, right) => marketCardValue(bot, right) - marketCardValue(bot, left))[0]
}

function marketCardValue(bot: Player, card: SymbolCard) {
  const simulated = { ...bot, symbols: [...bot.symbols, card] }
  const readyPoints = simulated.patterns
    .filter((pattern) => canScore(simulated, pattern))
    .reduce((total, pattern) => total + pattern.points, 0)
  const matching = bot.symbols.filter((held) => held.title === card.title).length
  const newSuit = bot.symbols.some((held) => held.title === card.title) ? 0 : 1
  return readyPoints * 100 + matching * 8 + newSuit * 3
}
