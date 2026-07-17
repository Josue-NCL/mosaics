import { createClient } from '@supabase/supabase-js'
import { normalizeGameState, type GameState } from './game'

const projectUrl = import.meta.env.VITE_SUPABASE_URL as string | undefined
const publishableKey = (import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY ?? import.meta.env.VITE_SUPABASE_ANON_KEY) as
  | string
  | undefined

export const isSupabaseConfigured = Boolean(projectUrl && publishableKey)
export const supabase = isSupabaseConfigured
  ? createClient(projectUrl!, publishableKey!, {
      auth: { persistSession: false, autoRefreshToken: false },
      realtime: { params: { eventsPerSecond: 12 } },
    })
  : null

export type RoomSnapshot = {
  state: GameState
  revision: number
}

export type RoomPresenceSnapshot = {
  onlinePlayerIds: string[]
  synced: boolean
}

type StoredRoom = RoomSnapshot & {
  code: string
  updated_at: string
}

export class RoomConflictError extends Error {
  constructor() {
    super('Another player moved first. The table has been refreshed.')
    this.name = 'RoomConflictError'
  }
}

export async function createStoredRoom(state: GameState): Promise<RoomSnapshot> {
  const normalizedState = normalizeGameState(state)
  if (!supabase) {
    const snapshot = { state: normalizedState, revision: 0 }
    localStorage.setItem(storageKey(state.roomCode), JSON.stringify(snapshot))
    broadcast(state.roomCode, snapshot)
    return snapshot
  }
  const { data, error } = await supabase.rpc('mosaic_create_room', {
    p_code: state.roomCode,
    p_state: normalizedState,
  })
  if (error) throw error
  return normalizeSnapshot(data, state)
}

export async function loadRoom(code: string): Promise<RoomSnapshot | null> {
  const roomCode = normalizeCode(code)
  if (!supabase) {
    const stored = localStorage.getItem(storageKey(roomCode))
    if (!stored) return null
    const snapshot = JSON.parse(stored) as RoomSnapshot
    return { ...snapshot, state: normalizeGameState(snapshot.state) }
  }
  const { data, error } = await supabase
    .from('mosaic_rooms')
    .select('state, revision')
    .eq('code', roomCode)
    .gt('expires_at', new Date().toISOString())
    .maybeSingle()
  if (error) throw error
  return data ? { state: normalizeGameState(data.state as GameState), revision: Number(data.revision) } : null
}

export async function saveRoom(state: GameState, expectedRevision: number): Promise<RoomSnapshot> {
  const normalizedState = normalizeGameState(state)
  if (!supabase) {
    const stored = localStorage.getItem(storageKey(state.roomCode))
    const current = stored ? (JSON.parse(stored) as RoomSnapshot) : null
    if (current && current.revision !== expectedRevision) throw new RoomConflictError()
    const snapshot = { state: normalizedState, revision: expectedRevision + 1 }
    localStorage.setItem(storageKey(state.roomCode), JSON.stringify(snapshot))
    broadcast(state.roomCode, snapshot)
    return snapshot
  }
  const { data, error } = await supabase.rpc('mosaic_save_room', {
    p_code: state.roomCode,
    p_expected_revision: expectedRevision,
    p_state: normalizedState,
  })
  if (error) throw error
  const row = Array.isArray(data) ? data[0] : data
  if (!row) throw new RoomConflictError()
  return { state: normalizeGameState(row.state as GameState), revision: Number(row.revision) }
}

export function subscribeRoom(code: string, onSnapshot: (snapshot: RoomSnapshot) => void) {
  const roomCode = normalizeCode(code)
  if (!supabase) {
    if (typeof BroadcastChannel === 'undefined') return () => undefined
    const channel = new BroadcastChannel(`mosaic-room-${roomCode}`)
    channel.onmessage = (event: MessageEvent<RoomSnapshot>) => onSnapshot({
      ...event.data,
      state: normalizeGameState(event.data.state),
    })
    return () => channel.close()
  }
  const channel = supabase
    .channel(`mosaic-room-${roomCode}`)
    .on(
      'postgres_changes',
      { event: 'UPDATE', schema: 'public', table: 'mosaic_rooms', filter: `code=eq.${roomCode}` },
      (payload) => {
        const next = payload.new as StoredRoom | undefined
        if (next?.state) onSnapshot({ state: normalizeGameState(next.state), revision: Number(next.revision) })
      },
    )
    .subscribe()
  return () => {
    void supabase.removeChannel(channel)
  }
}

export function subscribeRoomPresence(
  code: string,
  playerId: string,
  onPresence: (snapshot: RoomPresenceSnapshot) => void,
) {
  const roomCode = normalizeCode(code)
  if (!supabase) return subscribeLocalPresence(roomCode, playerId, onPresence)

  const channel = supabase.channel(`mosaic-presence-${roomCode}`, {
    config: { presence: { key: playerId } },
  })
  const emitPresence = () => {
    const presenceState = channel.presenceState() as Record<string, Array<{ player_id?: string }>>
    const onlinePlayerIds = [...new Set(
      Object.values(presenceState)
        .flat()
        .map((presence) => presence.player_id)
        .filter((id): id is string => Boolean(id)),
    )]
    onPresence({ onlinePlayerIds, synced: true })
  }

  channel
    .on('presence', { event: 'sync' }, emitPresence)
    .subscribe((status) => {
      if (status !== 'SUBSCRIBED') return
      void channel.track({ player_id: playerId, online_at: new Date().toISOString() })
      emitPresence()
    })

  return () => {
    void channel.untrack()
    void supabase.removeChannel(channel)
  }
}

type LocalPresenceMessage = {
  type: 'hello' | 'presence' | 'leave'
  playerId: string
  at: number
}

function subscribeLocalPresence(
  roomCode: string,
  playerId: string,
  onPresence: (snapshot: RoomPresenceSnapshot) => void,
) {
  if (typeof BroadcastChannel === 'undefined') {
    onPresence({ onlinePlayerIds: [playerId], synced: true })
    return () => undefined
  }

  const channel = new BroadcastChannel(`mosaic-presence-${roomCode}`)
  const seen = new Map<string, number>([[playerId, Date.now()]])
  const emit = () => {
    const now = Date.now()
    const onlinePlayerIds = [...seen.entries()]
      .filter(([, lastSeen]) => now - lastSeen < 7500)
      .map(([id]) => id)
    onPresence({ onlinePlayerIds, synced: true })
  }
  const announce = (type: LocalPresenceMessage['type'] = 'presence') => {
    const message: LocalPresenceMessage = { type, playerId, at: Date.now() }
    channel.postMessage(message)
  }

  channel.onmessage = (event: MessageEvent<LocalPresenceMessage>) => {
    const message = event.data
    if (!message?.playerId) return
    if (message.type === 'leave') seen.delete(message.playerId)
    else seen.set(message.playerId, message.at)
    if (message.type === 'hello') announce()
    emit()
  }

  announce('hello')
  emit()
  const heartbeat = window.setInterval(() => {
    seen.set(playerId, Date.now())
    announce()
    emit()
  }, 2500)

  return () => {
    window.clearInterval(heartbeat)
    announce('leave')
    channel.close()
  }
}

function normalizeSnapshot(data: unknown, fallbackState: GameState): RoomSnapshot {
  const row = Array.isArray(data) ? data[0] : data
  if (!row || typeof row !== 'object') return { state: fallbackState, revision: 0 }
  const value = row as { state?: GameState; revision?: number }
  return { state: normalizeGameState(value.state ?? fallbackState), revision: Number(value.revision ?? 0) }
}

function normalizeCode(code: string) {
  return code.trim().toUpperCase()
}

function storageKey(code: string) {
  return `mosaic-room-${normalizeCode(code)}`
}

function broadcast(code: string, snapshot: RoomSnapshot) {
  if (typeof BroadcastChannel === 'undefined') return
  const channel = new BroadcastChannel(`mosaic-room-${normalizeCode(code)}`)
  channel.postMessage(snapshot)
  channel.close()
}
