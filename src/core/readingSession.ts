import type { BeatCue, ReadingSession } from './types'
import type { Credential } from './credential'
import { meta } from './workspace'

export const SESSION_KEY = meta.slug + ':reading-session:v1'

export function currentCue(session: ReadingSession): BeatCue | undefined {
  return session.script.cues.find(cue => cue.id === session.currentId) ?? session.script.cues[0]
}

export function cuePosition(session: ReadingSession): number {
  const index = session.script.cues.findIndex(cue => cue.id === session.currentId)
  return index < 0 ? 1 : index + 1
}

export function loadSession(): ReadingSession | null {
  try {
    const raw = localStorage.getItem(SESSION_KEY)
    if (!raw) return null
    const data = JSON.parse(raw) as ReadingSession
    if (!data || data.version !== 1 || !data.script || !Array.isArray(data.script.cues) || data.script.cues.length === 0) return null
    if (typeof data.key !== 'string' || typeof data.currentId !== 'string') return null
    if (!data.confirmedIds || !Array.isArray(data.confirmedIds)) data.confirmedIds = []
    return data
  } catch {
    return null
  }
}

export function persistSession(session: ReadingSession): string {
  try {
    localStorage.setItem(SESSION_KEY, JSON.stringify(session))
    return ''
  } catch {
    return '领读进度无法写入本机存储，请检查浏览器存储空间。'
  }
}

export function clearStoredSession() {
  try {
    localStorage.removeItem(SESSION_KEY)
  } catch {
    /* 存储不可用时仅影响跨刷新恢复 */
  }
}

/** 打开（或显式切换到）一份凭证时，从第一处提示开始新的领读会话。 */
export function createSession(credential: Credential, now: number = Date.now()): ReadingSession {
  const first = credential.script.cues[0]
  return {
    version: 1,
    key: credential.key,
    fileName: credential.fileName,
    title: credential.title,
    issuedAt: credential.issuedAt,
    note: credential.note,
    script: credential.script,
    confirmedIds: [],
    currentId: first.id,
    status: 'running',
    mode: 'live',
    recoveryPending: false,
    cueStartedAt: now,
    cueDeadline: now + first.dwellMs,
    startedAt: now,
    updatedAt: now,
    finishedAt: null,
  }
}

/**
 * 意外中断（刷新、关闭平板页面、浏览器重启）后恢复：
 * 回到第一处未确认的提示；中断期间经过的时间无法折算成领读留时，
 * 因此不自动续跑倒计时，交由领读人决定何时往下走。
 */
export function recoverSession(session: ReadingSession, now: number = Date.now()): ReadingSession {
  const next = session.script.cues.find(cue => !session.confirmedIds.includes(cue.id))
  if (!next) {
    return { ...session, status: 'done', currentId: session.script.cues[session.script.cues.length - 1].id, mode: 'manual', recoveryPending: false, cueStartedAt: null, cueDeadline: null, finishedAt: session.finishedAt ?? now, updatedAt: now }
  }
  return {
    ...session,
    currentId: next.id,
    status: 'running',
    mode: 'manual',
    recoveryPending: true,
    cueStartedAt: null,
    cueDeadline: null,
    updatedAt: now,
  }
}

/** 确认当前提示（计时到点自动确认或领读人手动确认），前进到第一处未确认提示。 */
export function confirmCurrent(session: ReadingSession, now: number = Date.now()): ReadingSession {
  const confirmedIds = session.confirmedIds.includes(session.currentId)
    ? session.confirmedIds
    : [...session.confirmedIds, session.currentId]
  const next = session.script.cues.find(cue => !confirmedIds.includes(cue.id))
  if (!next) {
    return {
      ...session,
      confirmedIds,
      status: 'done',
      mode: 'manual',
      recoveryPending: false,
      cueStartedAt: null,
      cueDeadline: null,
      finishedAt: now,
      updatedAt: now,
    }
  }
  return {
    ...session,
    confirmedIds,
    currentId: next.id,
    status: 'running',
    mode: 'live',
    recoveryPending: false,
    cueStartedAt: now,
    cueDeadline: now + next.dwellMs,
    finishedAt: null,
    updatedAt: now,
  }
}

/** 领读人决定为恢复后的当前提示重新按签发留时计时。 */
export function startCurrentTimer(session: ReadingSession, now: number = Date.now()): ReadingSession {
  const cue = currentCue(session)
  if (!cue || session.status !== 'running') return session
  return {
    ...session,
    mode: 'live',
    recoveryPending: false,
    cueStartedAt: now,
    cueDeadline: now + cue.dwellMs,
    updatedAt: now,
  }
}

export function credentialFromSession(session: ReadingSession): Credential {
  return {
    key: session.key,
    fileName: session.fileName,
    title: session.title,
    issuedAt: session.issuedAt,
    note: session.note,
    script: session.script,
  }
}
