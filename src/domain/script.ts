import type { BeatCue, Item, Parameters, ReadingScript, Snapshot } from '../core/types'
import { meta } from '../core/workspace'
import { punctuationSeconds, readableLength, segmentLines } from './analysis'

const clampNumber = (value: unknown, fallback: number, min: number, max: number) => {
  const numeric = Number(value)
  return Number.isFinite(numeric) ? Math.min(max, Math.max(min, numeric)) : fallback
}

export function timingParameters(parameters: Parameters | undefined) {
  return {
    width: clampNumber(parameters?.width, 16, 4, 40),
    speed: clampNumber(parameters?.speed, 132, 40, 360),
    breath: clampNumber(parameters?.breath, 0.6, 0, 5),
    response: clampNumber(parameters?.response, 3, 0, 30),
  }
}

/** 与断句排演完全一致的单行留时分解，单位毫秒。 */
export function cueTiming(text: string, speed: number, breathSeconds: number, isLastInSection: boolean, isQa: boolean, responseSeconds: number) {
  const chars = readableLength(text)
  const readMs = (chars * 60000) / speed
  const pauseMs = punctuationSeconds(text) * 1000
  const breathMs = isLastInSection ? 0 : breathSeconds * 1000
  const qaMs = isQa && isLastInSection ? responseSeconds * 1000 : 0
  return { chars, readMs, pauseMs, breathMs, qaMs, dwellMs: readMs + pauseMs + breathMs + qaMs }
}

function pickTitle(items: Item[], fallback: string) {
  const groups = items.map(item => item.group?.trim()).filter(Boolean)
  if (!groups.length) return fallback
  const counts = new Map<string, number>()
  for (const group of groups) counts.set(group, (counts.get(group) ?? 0) + 1)
  return [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'zh-CN'))[0][0]
}

/** 演算时生成凭证内嵌的节拍清单：断句与留时在签发那一刻固定下来。 */
export function buildScript(items: Item[], parameters: Parameters, title?: string, generatedAt: string = new Date().toISOString()): ReadingScript {
  const { width, speed, breath, response } = timingParameters(parameters)
  const ordered = [...items].sort((a, b) => Number(a.values.order) - Number(b.values.order))
  const cues: BeatCue[] = []
  for (const item of ordered) {
    const text = String(item.values.text ?? '')
    const lines = segmentLines(text, width)
    const voices = String(item.values.voices ?? '领读')
    const isQa = voices === '问答'
    lines.forEach((line, index) => {
      const timing = cueTiming(line, speed, breath, index === lines.length - 1, isQa, response)
      cues.push({
        id: `${item.id}#L${index + 1}`,
        kind: 'line',
        sectionId: item.id,
        section: item.name,
        group: item.group,
        voices,
        order: Number(item.values.order) || 0,
        lineNo: index + 1,
        lineCount: lines.length,
        text: line,
        note: item.note,
        ...timing,
      })
    })
  }
  return {
    format: 'yesheng-reading-script',
    version: 1,
    title: title?.trim() || pickTitle(ordered, meta.title),
    speed, width, breath, response,
    cues,
    totalMs: cues.reduce((sum, cue) => sum + cue.dwellMs, 0),
    generatedAt,
  }
}

const QUESTION_END = /[？?]$/u

/**
 * 兼容旧版凭证：快照里没有结构化 script 时，从复核结论的断句明细还原提示，
 * 并用演算参数按同一套公式补回签发留时；问答留时按末行问号识别。
 */
export function scriptFromSnapshot(run: Snapshot): ReadingScript {
  if (run.script && Array.isArray(run.script.cues) && run.script.cues.length) return run.script
  const { width, speed, breath, response } = timingParameters(run.parameters)
  const cues: BeatCue[] = []
  for (const finding of run.result?.findings ?? []) {
    if (!finding.detail || finding.detail === '该段没有可排的意群。') continue
    const parts = finding.detail.includes(' ／ ') ? finding.detail.split(' ／ ') : finding.detail.split(/\s*[／/]\s*/u)
    const lines = parts.map(part => part.trim()).filter(Boolean)
    if (!lines.length) continue
    const isQa = QUESTION_END.test(lines[lines.length - 1])
    lines.forEach((line, index) => {
      const isLast = index === lines.length - 1
      const timing = cueTiming(line, speed, breath, isLast, isQa, response)
      cues.push({
        id: `${finding.id}#L${index + 1}`,
        kind: 'line',
        sectionId: finding.id,
        section: finding.title,
        group: run.scenario ?? '',
        voices: isQa ? '问答' : '领读',
        order: cues.length,
        lineNo: index + 1,
        lineCount: lines.length,
        text: line,
        ...timing,
      })
    })
  }
  return {
    format: 'yesheng-reading-script',
    version: 1,
    title: run.scenario?.trim() || meta.title,
    speed, width, breath, response,
    cues,
    totalMs: cues.reduce((sum, cue) => sum + cue.dwellMs, 0),
    generatedAt: run.at ?? new Date().toISOString(),
  }
}
