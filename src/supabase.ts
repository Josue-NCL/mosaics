import { createClient } from '@supabase/supabase-js'
import type { GameState } from './game'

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
  if (!supabase) {
    const snapshot = { state, revision: 0 }
    localStorage.setItem(storageKey(state.roomCode), JSON.stringify(snapshot))
    broadcast(state.roomCode, snapshot)
    return snapshot
  }
  const { data, error } = await supabase.rpc('mosaic_create_room', {
    p_code: state.roomCode,
    p_state: state,
  })
  if (error) throw error
  return normalizeSnapshot(data, state)
}

export async function loadRoom(code: string): Promise<RoomSnapshot | null> {
  const roomCode = normalizeCode(code)
  if (!supabase) {
    const stored = localStorage.getItem(storageKey(roomCode))
    return stored ? (JSON.parse(stored) as RoomSnapshot) : null
  }
  const { data, error } = await supabase
    .from('mosaic_rooms')
    .select('state, revision')
    .eq('code', roomCode)
    .gt('expires_at', new Date().toISOString())
    .maybeSingle()
  if (error) throw error
  return data ? { state: data.state as GameState, revision: Number(data.revision) } : null
}

export async function saveRoom(state: GameState, expectedRevision: number): Promise<RoomSnapshot> {
  if (!supabase) {
    const stored = localStorage.getItem(storageKey(state.roomCode))
    const current = stored ? (JSON.parse(stored) as RoomSnapshot) : null
    if (current && current.revision !== expectedRevision) throw new RoomConflictError()
    const snapshot = { state, revision: expectedRevision + 1 }
    localStorage.setItem(storageKey(state.roomCode), JSON.stringify(snapshot))
    broadcast(state.roomCode, snapshot)
    return snapshot
  }
  const { data, error } = await supabase.rpc('mosaic_save_room', {
    p_code: state.roomCode,
    p_expected_revision: expectedRevision,
    p_state: state,
  })
  if (error) throw error
  const row = Array.isArray(data) ? data[0] : data
  if (!row) throw new RoomConflictError()
  return { state: row.state as GameState, revision: Number(row.revision) }
}

export function subscribeRoom(code: string, onSnapshot: (snapshot: RoomSnapshot) => void) {
  const roomCode = normalizeCode(code)
  if (!supabase) {
    if (typeof BroadcastChannel === 'undefined') return () => undefined
    const channel = new BroadcastChannel(`mosaic-room-${roomCode}`)
    channel.onmessage = (event: MessageEvent<RoomSnapshot>) => onSnapshot(event.data)
    return () => channel.close()
  }
  const channel = supabase
    .channel(`mosaic-room-${roomCode}`)
    .on(
      'postgres_changes',
      { event: 'UPDATE', schema: 'public', table: 'mosaic_rooms', filter: `code=eq.${roomCode}` },
      (payload) => {
        const next = payload.new as StoredRoom | undefined
        if (next?.state) onSnapshot({ state: next.state, revision: Number(next.revision) })
      },
    )
    .subscribe()
  return () => {
    void supabase.removeChannel(channel)
  }
}

function normalizeSnapshot(data: unknown, fallbackState: GameState): RoomSnapshot {
  const row = Array.isArray(data) ? data[0] : data
  if (!row || typeof row !== 'object') return { state: fallbackState, revision: 0 }
  const value = row as { state?: GameState; revision?: number }
  return { state: value.state ?? fallbackState, revision: Number(value.revision ?? 0) }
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
