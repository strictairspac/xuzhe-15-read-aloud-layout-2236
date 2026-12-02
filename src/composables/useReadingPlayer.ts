import { computed, ref } from 'vue'
import type { ReadingSession } from '../core/types'
import { credentialFromRun, normalizeCredential, parseCredentialText, type Credential } from '../core/credential'
import {
  confirmCurrent,
  createSession,
  credentialFromSession,
  currentCue,
  loadSession,
  persistSession,
  recoverSession,
  startCurrentTimer,
} from '../core/readingSession'
import type { Snapshot, Handoff } from '../core/types'

type OpenOutcome =
  | { kind: 'started' }
  | { kind: 'same'; title: string }
  | { kind: 'blocked'; title: string }

const session = ref<ReadingSession | null>(null)
/** 当前提示的剩余毫秒，由墙钟截止时间推算，后台节流也不会累计误差。 */
const remainingMs = ref(0)
const importError = ref('')
const blockedCredential = ref<Credential | null>(null)
const sameCredentialTitle = ref('')
const switchArmed = ref(false)
const storageError = ref('')

let ticker: ReturnType<typeof setInterval> | null = null
let initialized = false

const cue = computed(() => (session.value ? currentCue(session.value) : undefined))
const position = computed(() => {
  if (!session.value) return 0
  const index = session.value.script.cues.findIndex(item => item.id === session.value?.currentId)
  return index < 0 ? 1 : index + 1
})
const total = computed(() => session.value?.script.cues.length ?? 0)
const confirmedCount = computed(() => session.value?.confirmedIds.length ?? 0)
const remainingSeconds = computed(() => Math.max(0, remainingMs.value / 1000))
const cueProgress = computed(() => {
  const current = cue.value
  if (!current || current.dwellMs <= 0) return 1
  if (session.value?.mode === 'manual' || session.value?.cueDeadline == null) return 0
  return Math.min(1, Math.max(0, 1 - remainingMs.value / current.dwellMs))
})
const sessionProgress = computed(() => (total.value ? confirmedCount.value / total.value : 0))

function syncRemaining() {
  const current = cue.value
  const state = session.value
  if (!current || !state) {
    remainingMs.value = 0
    return
  }
  if (state.mode === 'live' && state.cueDeadline != null) {
    remainingMs.value = Math.max(0, state.cueDeadline - Date.now())
  } else {
    remainingMs.value = current.dwellMs
  }
}

function apply(next: ReadingSession) {
  session.value = next
  storageError.value = persistSession(next)
  syncRemaining()
}

function tick() {
  const state = session.value
  if (!state || state.status !== 'running' || state.mode !== 'live' || state.cueDeadline == null) {
    syncRemaining()
    return
  }
  const left = state.cueDeadline - Date.now()
  if (left <= 0) {
    // 签发留时到点：确认这处提示并进入下一处（后台回来时同样按截止时间补齐）。
    apply(confirmCurrent(state))
  } else {
    remainingMs.value = left
  }
}

function handleVisibility() {
  if (document.visibilityState === 'visible') tick()
}

function init() {
  if (initialized) return
  initialized = true
  const stored = loadSession()
  if (stored) {
    // 整页重新加载（意外中断）：恢复到第一处未确认提示，并交领读人决定节奏。
    apply(recoverSession(stored))
  } else {
    syncRemaining()
  }
  ticker = setInterval(tick, 100)
  document.addEventListener('visibilitychange', handleVisibility)
  window.addEventListener('pageshow', handleVisibility)
  window.addEventListener('focus', tick)
}

function openCredential(credential: Credential): OpenOutcome {
  importError.value = ''
  const state = session.value
  if (state && state.status === 'running' && state.key !== credential.key) {
    // 误开另一份凭证：绝不覆盖正在领读的进度，只挂起新凭证等待显式切换。
    blockedCredential.value = credential
    switchArmed.value = false
    sameCredentialTitle.value = ''
    return { kind: 'blocked', title: credential.title }
  }
  if (state && state.key === credential.key) {
    // 重试打开同一份：原样保留进度，不重新开始。
    sameCredentialTitle.value = credential.title
    blockedCredential.value = null
    switchArmed.value = false
    syncRemaining()
    return { kind: 'same', title: credential.title }
  }
  blockedCredential.value = null
  sameCredentialTitle.value = ''
  switchArmed.value = false
  apply(createSession(credential))
  return { kind: 'started' }
}

async function openFile(file: File): Promise<OpenOutcome | null> {
  importError.value = ''
  try {
    const text = await file.text()
    const result = parseCredentialText(text, file.name)
    if ('error' in result) {
      importError.value = result.error
      return null
    }
    return openCredential(result)
  } catch {
    importError.value = '无法读取这份文件，请把编辑发来的交接凭证 JSON 重新拷到平板后再试。'
    return null
  }
}

function openRun(run: Snapshot, handoff?: Handoff) {
  importError.value = ''
  const result = credentialFromRun(run, handoff)
  if ('error' in result) {
    importError.value = result.error
    return
  }
  openCredential(result)
}

function confirmCurrentCue() {
  const state = session.value
  if (!state || state.status === 'done') return
  apply(confirmCurrent(state))
}

function startCueTimer() {
  const state = session.value
  if (!state) return
  apply(startCurrentTimer(state))
}

function armSwitch(armed: boolean) {
  switchArmed.value = armed
}

function switchToBlocked() {
  const credential = blockedCredential.value
  if (!credential || !switchArmed.value) return
  blockedCredential.value = null
  switchArmed.value = false
  sameCredentialTitle.value = ''
  apply(createSession(credential))
}

function dismissBlocked() {
  blockedCredential.value = null
  switchArmed.value = false
}

function dismissSameNotice() {
  sameCredentialTitle.value = ''
}

function restartCurrent() {
  const state = session.value
  if (!state) return
  sameCredentialTitle.value = ''
  blockedCredential.value = null
  apply(createSession(credentialFromSession(state)))
}

export function useReadingPlayer() {
  return {
    session,
    cue,
    position,
    total,
    confirmedCount,
    remainingMs,
    remainingSeconds,
    cueProgress,
    sessionProgress,
    importError,
    blockedCredential,
    sameCredentialTitle,
    switchArmed,
    storageError,
    init,
    openFile,
    openCredential,
    openRun,
    confirmCurrentCue,
    startCueTimer,
    armSwitch,
    switchToBlocked,
    dismissBlocked,
    dismissSameNotice,
    restartCurrent,
    tick,
  }
}
