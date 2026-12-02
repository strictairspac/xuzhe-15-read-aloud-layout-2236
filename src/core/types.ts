export type InputValue = string | number
export type Field = { key: string; label: string; type: 'number' | 'text' | 'select'; unit?: string; min?: number; max?: number; step?: number; options?: string[] }
export type Item = { id: string; name: string; group: string; values: Record<string, InputValue>; note: string }
export type Scenario = { name: string; description: string; values: Record<string, InputValue> }
export type Tone = 'good' | 'warn' | 'neutral'
export type Finding = { id: string; title: string; detail: string; value: string; tone: Tone }
export type Metric = { label: string; value: string; detail: string }
export type Mark = { label: string; value: number; limit?: number; group?: string }
export type Plot = { title: string; unit: string; marks: Mark[]; variant: 'bars' | 'line' | 'range' | 'matrix' | 'stack' }
export type Result = { headline: string; summary: string; metrics: Metric[]; findings: Finding[]; plot: Plot }
export type Parameters = Record<string, InputValue>

export type Role = 'operator' | 'reviewer' | 'reader'
export type Snapshot = { id: string; at: string; scenario: string; parameters: Parameters; inputs: string[]; result: Result; script?: ReadingScript }
export type Handoff = { runId: string; at: string; note: string }
export type State = { items: Item[]; runs: Snapshot[]; handoffs: Handoff[]; role: Role }

/** 签发凭证里的一处带节拍提示（对应一条不可拆意群排出的领读行）。 */
export type BeatCue = {
  id: string
  kind: 'line'
  sectionId: string
  section: string
  group: string
  voices: string
  order: number
  lineNo: number
  lineCount: number
  text: string
  chars: number
  /** 按字速算出的朗读时长（毫秒） */
  readMs: number
  /** 行内标点停顿（毫秒） */
  pauseMs: number
  /** 本行之后的换气间隔（毫秒，段内最后一行为 0） */
  breathMs: number
  /** 问答段落末行附带的孩子接话留时（毫秒） */
  qaMs: number
  /** 签发时定下的本行总留时（毫秒），领读页按它计时 */
  dwellMs: number
  note?: string
}

/** 交接凭证内嵌的断句与留时清单，签发后不再随重算改变。 */
export type ReadingScript = {
  format: 'yesheng-reading-script'
  version: 1
  title: string
  speed: number
  width: number
  breath: number
  response: number
  cues: BeatCue[]
  totalMs: number
  generatedAt: string
}

export type SessionMode = 'live' | 'manual'
export type SessionStatus = 'running' | 'done'

/** 周六领读现场的进度，持久化在当前站点，中断后回到第一处未确认提示。 */
export type ReadingSession = {
  version: 1
  /** 凭证内容指纹：同一份凭证重复打开时保持同一会话 */
  key: string
  fileName: string
  title: string
  issuedAt: string
  note: string
  script: ReadingScript
  /** 已确认（已领读完）的提示 id，按确认顺序 */
  confirmedIds: string[]
  /** 第一处未确认提示的 id */
  currentId: string
  status: SessionStatus
  /** live：按签发留时用墙钟倒计时；manual：中断恢复后由领读人决定 */
  mode: SessionMode
  /** 恢复后是否仍在等待领读人决定（显示恢复提示） */
  recoveryPending: boolean
  cueStartedAt: number | null
  cueDeadline: number | null
  startedAt: number
  updatedAt: number
  finishedAt: number | null
}
