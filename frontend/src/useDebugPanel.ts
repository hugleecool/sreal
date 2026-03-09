import { reactive, computed, ref } from 'vue'
import { RoomEvent, ConnectionState } from 'livekit-client'
import type { Room, Participant, RemoteParticipant, TranscriptionSegment, TrackPublication } from 'livekit-client'

// --- Types ---

export type TurnPhase = 'IDLE' | 'USER_SPEAKING' | 'WAITING' | 'AGENT_SPEAKING'

export interface ConnectionTiming {
  tokenStart?: number
  tokenEnd?: number
  sdkInitStart?: number
  sdkInitEnd?: number
  avatarLoadStart?: number
  avatarLoadEnd?: number
  livekitConnectStart?: number
  livekitConnectEnd?: number
}

export interface TurnRecord {
  index: number
  userSpeakStart: number
  userSpeakEnd?: number
  agentSpeakStart?: number
  userSpeakDuration?: number   // ms — how long user spoke
  ttfa?: number                // ms — user stops speaking → agent first audio detected
  serverSpeechTs?: number      // server timestamp: user_speech_committed
  serverAgentTs?: number       // server timestamp: agent_speech_committed
  timedOut?: boolean           // true if agent never responded
}

export interface DebugEvent {
  time: number
  type: 'connection' | 'turn' | 'data'
  message: string
}

export interface DebugState {
  connectionState: string
  connectionTimings: ConnectionTiming
  turnPhase: TurnPhase
  currentTurnStart: number | null
  waitingSince: number | null   // when WAITING started (for elapsed display)
  turnHistory: TurnRecord[]
  events: DebugEvent[]
  agentConnected: boolean
}

// --- Constants ---

const MAX_EVENTS = 30
const MAX_TURNS = 20
const USER_STOP_DEBOUNCE_MS = 500
// If agent hasn't spoken after this long, mark turn as timed out
const WAITING_TIMEOUT_MS = 30_000
// Ignore agent speaking if detected within this window after entering WAITING
// (likely residual audio from previous turn)
const AGENT_IGNORE_WINDOW_MS = 200

// --- State ---

const state = reactive<DebugState>({
  connectionState: 'disconnected',
  connectionTimings: {},
  turnPhase: 'IDLE',
  currentTurnStart: null,
  waitingSince: null,
  turnHistory: [],
  events: [],
  agentConnected: false,
})

// Reactive elapsed timer for WAITING phase (updated every 100ms)
const waitingElapsed = ref(0)
let waitingTimer: ReturnType<typeof setInterval> | null = null

let currentTurn: TurnRecord | null = null
let turnCounter = 0
let room: Room | null = null
let userStopTimer: ReturnType<typeof setTimeout> | null = null
let waitingTimeoutTimer: ReturnType<typeof setTimeout> | null = null

function startWaitingTimer() {
  stopWaitingTimer()
  waitingElapsed.value = 0
  waitingTimer = setInterval(() => {
    if (state.waitingSince) {
      waitingElapsed.value = performance.now() - state.waitingSince
    }
  }, 100)
}

function stopWaitingTimer() {
  if (waitingTimer) { clearInterval(waitingTimer); waitingTimer = null }
  waitingElapsed.value = 0
}

function addEvent(type: DebugEvent['type'], message: string) {
  state.events.unshift({ time: performance.now(), type, message })
  if (state.events.length > MAX_EVENTS) state.events.length = MAX_EVENTS
}

function enterWaiting() {
  if (currentTurn) currentTurn.userSpeakEnd = performance.now()
  state.turnPhase = 'WAITING'
  state.waitingSince = performance.now()
  startWaitingTimer()

  // Timeout protection
  waitingTimeoutTimer = setTimeout(() => {
    waitingTimeoutTimer = null
    if (state.turnPhase === 'WAITING' && currentTurn) {
      currentTurn.timedOut = true
      finishTurn()
      addEvent('turn', `#${turnCounter} TIMEOUT — no agent response`)
    }
  }, WAITING_TIMEOUT_MS)
}

function clearWaitingTimeout() {
  if (waitingTimeoutTimer) { clearTimeout(waitingTimeoutTimer); waitingTimeoutTimer = null }
  stopWaitingTimer()
  state.waitingSince = null
}

function finishTurn() {
  clearWaitingTimeout()
  if (!currentTurn) return
  const t = currentTurn
  if (t.userSpeakEnd) t.userSpeakDuration = t.userSpeakEnd - t.userSpeakStart
  if (t.userSpeakEnd && t.agentSpeakStart) t.ttfa = t.agentSpeakStart - t.userSpeakEnd
  state.turnHistory.unshift(t)
  if (state.turnHistory.length > MAX_TURNS) state.turnHistory.length = MAX_TURNS
  if (!t.timedOut) {
    addEvent('turn', `#${t.index} TTFA ${t.ttfa?.toFixed(0) ?? '?'}ms`)
  }
  currentTurn = null
  state.turnPhase = 'IDLE'
  state.currentTurnStart = null
}

// --- Room event handlers ---

function onConnectionStateChanged(connState: ConnectionState) {
  state.connectionState = connState
  addEvent('connection', `${connState}`)
}

function onParticipantConnected(p: RemoteParticipant) {
  state.agentConnected = true
  addEvent('connection', `Agent joined: ${p.identity}`)
}

function onParticipantDisconnected(p: RemoteParticipant) {
  if (room && room.remoteParticipants.size === 0) {
    state.agentConnected = false
  }
  addEvent('connection', `Agent left: ${p.identity}`)
}

function onActiveSpeakersChanged(speakers: Participant[]) {
  if (!room) return
  const localId = room.localParticipant.identity
  const localSpeaking = speakers.some(s => s.identity === localId)
  const agentSpeaking = speakers.some(s => s.identity !== localId)
  const now = performance.now()

  // --- IDLE: ignore agent-only speaking (e.g. agent greeting) ---
  if (state.turnPhase === 'IDLE' && !localSpeaking) {
    return
  }

  // --- IDLE: user starts speaking → new turn ---
  if (state.turnPhase === 'IDLE' && localSpeaking) {
    turnCounter++
    currentTurn = { index: turnCounter, userSpeakStart: now }
    state.turnPhase = 'USER_SPEAKING'
    state.currentTurnStart = now
    return
  }

  // --- USER_SPEAKING: debounce user silence ---
  if (state.turnPhase === 'USER_SPEAKING') {
    if (!localSpeaking && !userStopTimer) {
      userStopTimer = setTimeout(() => {
        userStopTimer = null
        enterWaiting()
      }, USER_STOP_DEBOUNCE_MS)
    } else if (localSpeaking && userStopTimer) {
      clearTimeout(userStopTimer)
      userStopTimer = null
    }
    return
  }

  // --- WAITING: agent starts speaking → record TTFA ---
  if (state.turnPhase === 'WAITING' && agentSpeaking) {
    // Ignore if too soon after entering WAITING (residual audio from last turn)
    if (state.waitingSince && (now - state.waitingSince) < AGENT_IGNORE_WINDOW_MS) {
      return
    }
    if (currentTurn) {
      currentTurn.agentSpeakStart = now
    }
    clearWaitingTimeout()
    state.turnPhase = 'AGENT_SPEAKING'
    return
  }

  // --- AGENT_SPEAKING: agent stops → finish turn ---
  if (state.turnPhase === 'AGENT_SPEAKING' && !agentSpeaking) {
    finishTurn()
  }
}

function onTranscriptionReceived(
  segments: TranscriptionSegment[],
  participant?: Participant,
  _publication?: TrackPublication
) {
  if (!segments.length) return
  // Use agent transcription as fallback signal for agent start
  if (state.turnPhase === 'WAITING' && participant && room && participant.identity !== room.localParticipant.identity) {
    const now = performance.now()
    // Same ignore window check
    if (state.waitingSince && (now - state.waitingSince) < AGENT_IGNORE_WINDOW_MS) {
      return
    }
    if (currentTurn && !currentTurn.agentSpeakStart) {
      currentTurn.agentSpeakStart = now
    }
    clearWaitingTimeout()
    state.turnPhase = 'AGENT_SPEAKING'
  }
}

function onDataReceived(
  payload: Uint8Array,
  _participant?: RemoteParticipant,
  _kind?: unknown,
  topic?: string
) {
  if (topic !== 'debug') return
  try {
    const data = JSON.parse(new TextDecoder().decode(payload))
    // Attach server timestamps to current turn for breakdown
    if (currentTurn) {
      if (data.event === 'user_speech_committed') {
        currentTurn.serverSpeechTs = data.timestamp
      } else if (data.event === 'agent_speech_committed') {
        currentTurn.serverAgentTs = data.timestamp
      }
    }
    addEvent('data', `${data.event}`)
  } catch {
    // ignore malformed
  }
}

function onReconnecting() {
  addEvent('connection', 'Reconnecting...')
}

function onReconnected() {
  addEvent('connection', 'Reconnected')
}

// --- Public API ---

export function useDebugPanel() {
  const avgTtfa = computed(() => {
    const turns = state.turnHistory.filter(t => t.ttfa != null && !t.timedOut)
    if (!turns.length) return null
    return turns.reduce((sum, t) => sum + t.ttfa!, 0) / turns.length
  })

  function markTiming(key: keyof ConnectionTiming) {
    state.connectionTimings[key] = performance.now()
  }

  function attachRoom(r: Room) {
    room = r
    state.connectionState = r.state
    state.agentConnected = r.remoteParticipants.size > 0

    r.on(RoomEvent.ConnectionStateChanged, onConnectionStateChanged)
    r.on(RoomEvent.ParticipantConnected, onParticipantConnected)
    r.on(RoomEvent.ParticipantDisconnected, onParticipantDisconnected)
    r.on(RoomEvent.ActiveSpeakersChanged, onActiveSpeakersChanged)
    r.on(RoomEvent.TranscriptionReceived, onTranscriptionReceived)
    r.on(RoomEvent.DataReceived, onDataReceived)
    r.on(RoomEvent.Reconnecting, onReconnecting)
    r.on(RoomEvent.Reconnected, onReconnected)

    addEvent('connection', 'Room attached')
  }

  function cleanup() {
    if (userStopTimer) { clearTimeout(userStopTimer); userStopTimer = null }
    clearWaitingTimeout()
    if (room) {
      room.off(RoomEvent.ConnectionStateChanged, onConnectionStateChanged)
      room.off(RoomEvent.ParticipantConnected, onParticipantConnected)
      room.off(RoomEvent.ParticipantDisconnected, onParticipantDisconnected)
      room.off(RoomEvent.ActiveSpeakersChanged, onActiveSpeakersChanged)
      room.off(RoomEvent.TranscriptionReceived, onTranscriptionReceived)
      room.off(RoomEvent.DataReceived, onDataReceived)
      room.off(RoomEvent.Reconnecting, onReconnecting)
      room.off(RoomEvent.Reconnected, onReconnected)
      room = null
    }
    currentTurn = null
    state.turnPhase = 'IDLE'
    state.currentTurnStart = null
    state.waitingSince = null
    state.connectionState = 'disconnected'
    state.agentConnected = false
  }

  function reset() {
    if (userStopTimer) { clearTimeout(userStopTimer); userStopTimer = null }
    clearWaitingTimeout()
    state.turnHistory.length = 0
    state.events.length = 0
    state.connectionTimings = {}
    turnCounter = 0
    currentTurn = null
    state.turnPhase = 'IDLE'
    state.currentTurnStart = null
    state.waitingSince = null
  }

  return {
    state,
    avgTtfa,
    waitingElapsed,
    markTiming,
    attachRoom,
    cleanup,
    reset,
  }
}
