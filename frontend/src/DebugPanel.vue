<script setup lang="ts">
import { ref, onMounted, onBeforeUnmount, computed } from 'vue'
import { useDebugPanel, type TurnPhase } from './useDebugPanel'

const props = defineProps<{ visible: boolean }>()
const emit = defineEmits<{ (e: 'update:visible', v: boolean): void }>()

const { state, avgTtfa, waitingElapsed, reset } = useDebugPanel()

const collapsed = ref(false)

function onKeydown(e: KeyboardEvent) {
  if (e.ctrlKey && e.key === 'd') {
    e.preventDefault()
    emit('update:visible', !props.visible)
  }
}

onMounted(() => window.addEventListener('keydown', onKeydown))
onBeforeUnmount(() => window.removeEventListener('keydown', onKeydown))

function ms(v?: number | null) {
  return v != null ? `${Math.round(v)}ms` : '—'
}

function sec(ms: number) {
  return (ms / 1000).toFixed(1) + 's'
}

function timingDiff(start?: number, end?: number) {
  return start != null && end != null ? `${Math.round(end - start)}ms` : '—'
}

// Server-side processing time (between user_speech_committed and agent_speech_committed)
function serverProcessing(t: { serverSpeechTs?: number; serverAgentTs?: number }) {
  if (t.serverSpeechTs && t.serverAgentTs) {
    return `${Math.round((t.serverAgentTs - t.serverSpeechTs) * 1000)}ms`
  }
  return ''
}

const phaseLabel: Record<TurnPhase, string> = {
  IDLE: 'Idle',
  USER_SPEAKING: 'User speaking',
  WAITING: 'Waiting for agent...',
  AGENT_SPEAKING: 'Agent speaking',
}

const phaseColor: Record<TurnPhase, string> = {
  IDLE: '#888',
  USER_SPEAKING: '#4caf50',
  WAITING: '#ff9800',
  AGENT_SPEAKING: '#2196f3',
}

const connColor = computed(() => {
  const s = state.connectionState
  if (s === 'connected') return '#4caf50'
  if (s === 'reconnecting') return '#ff9800'
  return '#f44336'
})

function eventColor(type: string) {
  const map: Record<string, string> = {
    connection: '#2196f3',
    turn: '#e91e63',
    data: '#ff9800',
  }
  return map[type] ?? '#888'
}

function formatTime(t: number) {
  const d = new Date(performance.timeOrigin + t)
  return d.toLocaleTimeString('en-US', { hour12: false } as any)
}
</script>

<template>
  <div v-if="visible" class="debug-panel" :class="{ collapsed }">
    <div class="debug-header" @click="collapsed = !collapsed">
      <span class="debug-title">
        <span class="conn-dot" :style="{ background: connColor }"></span>
        Debug
      </span>
      <span style="display: flex; gap: 4px;">
        <button class="dbtn" @click.stop="reset" title="Reset">R</button>
        <button class="dbtn" @click.stop="emit('update:visible', false)" title="Close">X</button>
        <span class="collapse-arrow">{{ collapsed ? '+' : '-' }}</span>
      </span>
    </div>

    <div v-if="!collapsed" class="debug-body">
      <!-- Connection -->
      <section>
        <h4>Connection</h4>
        <div class="kv-grid">
          <span>State</span><span :style="{ color: connColor }">{{ state.connectionState }}</span>
          <span>Agent</span><span>{{ state.agentConnected ? 'Online' : 'Offline' }}</span>
          <span>Token</span><span>{{ timingDiff(state.connectionTimings.tokenStart, state.connectionTimings.tokenEnd) }}</span>
          <span>SDK Init</span><span>{{ timingDiff(state.connectionTimings.sdkInitStart, state.connectionTimings.sdkInitEnd) }}</span>
          <span>Avatar</span><span>{{ timingDiff(state.connectionTimings.avatarLoadStart, state.connectionTimings.avatarLoadEnd) }}</span>
          <span>LiveKit</span><span>{{ timingDiff(state.connectionTimings.livekitConnectStart, state.connectionTimings.livekitConnectEnd) }}</span>
        </div>
      </section>

      <!-- Current Phase with live elapsed -->
      <section>
        <div class="phase-indicator" :style="{ color: phaseColor[state.turnPhase] }">
          {{ phaseLabel[state.turnPhase] }}
          <span v-if="state.turnPhase === 'WAITING'" class="waiting-elapsed">
            {{ sec(waitingElapsed) }}
          </span>
        </div>
      </section>

      <!-- TTFA History -->
      <section v-if="state.turnHistory.length">
        <h4>
          E2E Latency (TTFA)
          <span v-if="avgTtfa != null" class="avg-badge">avg {{ ms(avgTtfa) }}</span>
          <span class="turn-count">{{ state.turnHistory.length }} turns</span>
        </h4>
        <div class="ttfa-help">user stops speaking → agent first audio</div>
        <div class="turn-table-wrap">
          <table class="turn-table">
            <thead>
              <tr>
                <th>#</th>
                <th>User spoke</th>
                <th>TTFA</th>
                <th>Server</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="t in state.turnHistory" :key="t.index" :class="{ 'timeout-row': t.timedOut }">
                <td>{{ t.index }}</td>
                <td>{{ ms(t.userSpeakDuration) }}</td>
                <td class="ttfa-cell">{{ t.timedOut ? 'TIMEOUT' : ms(t.ttfa) }}</td>
                <td class="server-cell">{{ serverProcessing(t) }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <!-- Event Log -->
      <section v-if="state.events.length">
        <h4>Log</h4>
        <div class="event-log">
          <div v-for="(ev, i) in state.events" :key="i" class="event-row">
            <span class="event-time">{{ formatTime(ev.time) }}</span>
            <span class="event-tag" :style="{ background: eventColor(ev.type) }">{{ ev.type }}</span>
            <span class="event-msg">{{ ev.message }}</span>
          </div>
        </div>
      </section>
    </div>
  </div>
</template>

<style scoped>
.debug-panel {
  position: fixed;
  bottom: 16px;
  right: 16px;
  width: 380px;
  max-height: 80vh;
  background: #1a1a2e;
  color: #e0e0e0;
  border: 1px solid #333;
  border-radius: 10px;
  font-family: 'SF Mono', 'Fira Code', monospace;
  font-size: 12px;
  z-index: 9999;
  box-shadow: 0 4px 24px rgba(0,0,0,0.5);
  display: flex;
  flex-direction: column;
  overflow: hidden;
}
.debug-panel.collapsed { max-height: none; }
.debug-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 8px 12px;
  background: #16213e;
  cursor: pointer;
  user-select: none;
}
.debug-title {
  display: flex;
  align-items: center;
  gap: 6px;
  font-weight: 600;
  font-size: 13px;
}
.conn-dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  display: inline-block;
}
.collapse-arrow { font-size: 10px; opacity: 0.6; }
.dbtn {
  background: none;
  border: 1px solid #444;
  color: #aaa;
  border-radius: 4px;
  width: 22px;
  height: 22px;
  font-size: 11px;
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 0;
}
.dbtn:hover { background: #333; color: #fff; }
.debug-body {
  overflow-y: auto;
  padding: 8px 12px;
}
.debug-body section { margin-bottom: 10px; }
.debug-body h4 {
  margin: 0 0 4px 0;
  font-size: 11px;
  text-transform: uppercase;
  color: #888;
  letter-spacing: 0.5px;
  display: flex;
  align-items: center;
  gap: 8px;
}
.ttfa-help {
  font-size: 10px;
  color: #555;
  margin-bottom: 4px;
  font-style: italic;
}
.avg-badge {
  background: #e91e63;
  color: #fff;
  padding: 1px 6px;
  border-radius: 3px;
  font-size: 10px;
  font-weight: 600;
  text-transform: none;
}
.turn-count {
  color: #666;
  font-weight: 400;
  margin-left: auto;
  text-transform: none;
}
.kv-grid {
  display: grid;
  grid-template-columns: auto 1fr;
  gap: 2px 12px;
}
.kv-grid span:nth-child(odd) { color: #999; }
.kv-grid span:nth-child(even) { font-weight: 500; }
.phase-indicator {
  font-size: 14px;
  font-weight: 600;
  padding: 2px 0;
  display: flex;
  align-items: center;
  gap: 8px;
}
.waiting-elapsed {
  font-size: 18px;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
}
.turn-table-wrap { overflow-x: auto; }
.turn-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 11px;
}
.turn-table th {
  text-align: left;
  color: #888;
  font-weight: 500;
  padding: 2px 6px;
  border-bottom: 1px solid #333;
}
.turn-table td {
  padding: 2px 6px;
  border-bottom: 1px solid #222;
}
.ttfa-cell { color: #e91e63; font-weight: 600; }
.server-cell { color: #ff9800; font-size: 10px; }
.timeout-row { opacity: 0.5; }
.timeout-row .ttfa-cell { color: #f44336; }
.event-log {
  max-height: 120px;
  overflow-y: auto;
}
.event-row {
  display: flex;
  gap: 6px;
  align-items: baseline;
  padding: 1px 0;
  line-height: 1.4;
}
.event-time { color: #666; flex-shrink: 0; font-size: 10px; }
.event-tag {
  font-size: 9px;
  padding: 1px 4px;
  border-radius: 3px;
  color: #fff;
  flex-shrink: 0;
  text-transform: uppercase;
}
.event-msg {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
</style>
