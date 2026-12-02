import type { BeatCue, ReadingScript, Snapshot } from './types'
import { scriptFromSnapshot } from '../domain/script'
import { meta } from './workspace'

export interface Credential {
  /** 内容指纹：同一份凭证（含重复打开）映射到同一会话 */
  key: string
  fileName: string
  title: string
  issuedAt: string
  note: string
  script: ReadingScript
}

export type CredentialResult = Credential | { error: string }

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)

function asString(value: unknown): string {
  return typeof value === 'string' ? value.trim() : typeof value === 'number' || typeof value === 'boolean' ? String(value) : ''
}

/** 把 “3.2 秒 / 1200ms / 4s” 之类的时长统一成毫秒；无法识别返回 null。 */
export function parseDurationMs(value: unknown, unitHint: 'ms' | 'seconds' = 'seconds'): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return unitHint === 'ms' ? value : value * 1000
  }
  if (typeof value === 'string') {
    const match = value.trim().match(/(-?\d+(?:\.\d+)?)\s*(ms|毫秒|msec|s|秒)?/iu)
    if (!match) return null
    const amount = Number(match[1])
    if (!Number.isFinite(amount)) return null
    const unit = (match[2] ?? '').toLowerCase()
    if (unit === 'ms' || unit === '毫秒' || unit === 'msec') return amount
    return amount * 1000
  }
  return null
}

const TEXT_KEYS = ['text', 'line', 'content', 'label', 'prompt', 'say', 'words', 'body']
const MS_KEYS = ['dwellMs', 'durationMs', 'waitMs', 'holdMs', 'cueMs', 'ms']
const SECOND_KEYS = ['dwellSeconds', 'durationSeconds', 'waitSeconds', 'holdSeconds', 'seconds', 'sec', 'dwell', 'duration', 'wait', 'time']

function pickText(raw: Record<string, unknown>): string {
  for (const key of TEXT_KEYS) {
    const text = asString(raw[key])
    if (text) return text
  }
  return ''
}

function pickDwellMs(raw: Record<string, unknown>, fallback: number): number {
  for (const key of MS_KEYS) {
    if (raw[key] !== undefined) {
      const ms = parseDurationMs(raw[key], 'ms')
      if (ms !== null) return Math.max(0, ms)
    }
  }
  for (const key of SECOND_KEYS) {
    if (raw[key] !== undefined) {
      const ms = parseDurationMs(raw[key], 'seconds')
      if (ms !== null) return Math.max(0, ms)
    }
  }
  return fallback
}

function normalizeCue(raw: unknown, index: number, speed: number): BeatCue | null {
  if (typeof raw === 'string') {
    const text = raw.trim()
    if (!text) return null
    const chars = [...text].filter(letter => /[\p{L}\p{N}]/u.test(letter)).length
    return {
      id: `C${String(index + 1).padStart(4, '0')}`,
      kind: 'line', sectionId: '', section: '', group: '', voices: '领读', order: index + 1,
      lineNo: index + 1, lineCount: 1, text, chars,
      readMs: (chars * 60000) / speed, pauseMs: 0, breathMs: 0, qaMs: 0,
      dwellMs: (chars * 60000) / speed,
    }
  }
  if (!isRecord(raw)) return null
  const text = pickText(raw)
  if (!text) return null
  const chars = Number.isFinite(Number(raw.chars)) ? Number(raw.chars) : [...text].filter(letter => /[\p{L}\p{N}]/u.test(letter)).length
  const readMs = raw.readMs !== undefined ? (parseDurationMs(raw.readMs, 'ms') ?? (chars * 60000) / speed) : (chars * 60000) / speed
  const pauseMs = parseDurationMs(raw.pauseMs, 'ms') ?? 0
  const breathMs = parseDurationMs(raw.breathMs, 'ms') ?? 0
  const qaMs = parseDurationMs(raw.qaMs, 'ms') ?? 0
  const explicit = pickDwellMs(raw, Number.NaN)
  const dwellMs = Number.isFinite(explicit) ? explicit : readMs + pauseMs + breathMs + qaMs
  return {
    id: asString(raw.id) || `C${String(index + 1).padStart(4, '0')}`,
    kind: 'line',
    sectionId: asString(raw.sectionId ?? raw.paragraphId ?? raw.itemId),
    section: asString(raw.section ?? raw.paragraph ?? raw.title ?? raw.name),
    group: asString(raw.group ?? raw.story ?? raw.book),
    voices: asString(raw.voices ?? raw.voice ?? raw.reader) || '领读',
    order: Number(raw.order) || index + 1,
    lineNo: Number(raw.lineNo) || index + 1,
    lineCount: Number(raw.lineCount) || 1,
    text,
    chars, readMs, pauseMs, breathMs, qaMs, dwellMs,
    note: asString(raw.note ?? raw.hint ?? raw.tip) || undefined,
  }
}

function scriptFromCueList(cues: unknown[], container: Record<string, unknown>, title: string): ReadingScript | null {
  const speed = Number(container.speed ?? container.wordsPerMinute ?? container.wpm) || 132
  const normalized = cues.map((cue, index) => normalizeCue(cue, index, speed)).filter((cue): cue is BeatCue => cue !== null)
  if (!normalized.length) return null
  return {
    format: 'yesheng-reading-script',
    version: 1,
    title: asString(container.title ?? container.scriptTitle) || title,
    speed,
    width: Number(container.width) || 16,
    breath: Number(container.breath) || 0,
    response: Number(container.response) || 0,
    cues: normalized,
    totalMs: normalized.reduce((sum, cue) => sum + cue.dwellMs, 0),
    generatedAt: asString(container.generatedAt ?? container.issuedAt) || new Date().toISOString(),
  }
}

function fingerprint(parts: string[]): string {
  const source = parts.join('|')
  let hash = 2166136261
  for (let index = 0; index < source.length; index += 1) {
    hash ^= source.charCodeAt(index)
    hash = Math.imul(hash, 16777619)
  }
  return 'cred-' + (hash >>> 0).toString(16).padStart(8, '0') + '-' + source.length.toString(16)
}

function buildCredential(script: ReadingScript, data: Record<string, unknown> | undefined, fileName: string, run?: Snapshot, handoff?: Record<string, unknown>): Credential {
  const title = script.title || asString(data?.title ?? data?.workspace) || run?.scenario || fileName.replace(/\.json$/iu, '')
  const issuedAt = asString(handoff?.at) || run?.at || asString(data?.issuedAt ?? data?.signedAt ?? data?.createdAt) || script.generatedAt || new Date().toISOString()
  const note = asString(handoff?.note) || asString(data?.note)
  const key = fingerprint([title, issuedAt, script.cues.map(cue => `${cue.id}:${cue.text}:${Math.round(cue.dwellMs)}`).join('\n')])
  return { key, fileName, title, issuedAt, note, script }
}

/** 解析编辑发来的交接凭证文本，兼容本站导出与常见的领读脚本 JSON。 */
export function normalizeCredential(data: unknown, fileName: string): CredentialResult {
  // 兼容 { credential: {...} } / { data: {...} } / { payload: {...} } 之类的外层包装。
  let current: unknown = data
  for (let depth = 0; depth < 2; depth += 1) {
    if (isRecord(current) && !isRecord(current.run) && !isRecord(current.script) && !Array.isArray(current.cues) && !Array.isArray(current.lines)) {
      const wrapper = current.credential ?? current.data ?? current.payload ?? current.handoff
      if (wrapper && (isRecord(wrapper) || Array.isArray(wrapper))) {
        current = wrapper
        continue
      }
    }
    break
  }
  data = current

  if (!isRecord(data) && !Array.isArray(data)) {
    return { error: '凭证内容无法识别，请选择编辑签发的交接凭证 JSON 文件。' }
  }
  const root = isRecord(data) ? data : undefined
  const handoff = isRecord(root?.handoff) ? root.handoff : undefined
  const run = isRecord(root?.run) ? (root.run as Snapshot) : undefined

  // 1) 本站导出的完整信封：{ workspace, run, handoff }
  if (run && (Array.isArray(run.script?.cues) || run.result?.findings?.length)) {
    const script = run.script && Array.isArray(run.script.cues) && run.script.cues.length
      ? run.script
      : scriptFromSnapshot(run)
    return buildCredential(script, root, fileName, run, handoff)
  }

  // 2) 直接携带 script 对象或数组
  if (root?.script && (isRecord(root.script) || Array.isArray(root.script))) {
    const rawScript = root.script as Record<string, unknown> | unknown[]
    const cues = Array.isArray(rawScript)
      ? rawScript
      : Array.isArray(rawScript.cues) ? rawScript.cues : Array.isArray(rawScript.lines) ? rawScript.lines : undefined
    const container = Array.isArray(rawScript) ? root : rawScript
    if (cues) {
      const script = scriptFromCueList(cues, container as Record<string, unknown>, asString(root?.title) || fileName)
      if (script) return buildCredential(script, root, fileName, undefined, handoff)
    }
  }

  // 3) 根上直接是 cues / lines 列表
  for (const key of ['cues', 'lines', 'beats', 'prompts', 'items']) {
    const list = root?.[key]
    if (Array.isArray(list)) {
      const script = scriptFromCueList(list, root ?? {}, asString(root?.title) || fileName)
      if (script) return buildCredential(script, root, fileName, undefined, handoff)
    }
  }

  // 4) 整个 JSON 就是提示数组
  if (Array.isArray(data)) {
    const script = scriptFromCueList(data, {}, fileName)
    if (script) return buildCredential(script, undefined, fileName)
  }

  return { error: '凭证里没有可领读的断句提示，请确认打开的是编辑签发的交接凭证。' }
}

export function parseCredentialText(text: string, fileName: string): CredentialResult {
  let data: unknown
  try {
    data = JSON.parse(text)
  } catch {
    return { error: '这份文件不是有效的 JSON 凭证，请重新选择编辑发来的交接凭证。' }
  }
  return normalizeCredential(data, fileName)
}

/** 把当前站点浏览器里已签发的演算记录直接变成可领读凭证（同机演示用）。 */
export function credentialFromRun(run: Snapshot, handoff: { at: string; note: string } | undefined, fileName?: string): CredentialResult {
  return normalizeCredential({ workspace: meta.title, run, handoff: handoff ?? null }, fileName ?? `${meta.slug}-${run.id.slice(0, 8)}.json`)
}
