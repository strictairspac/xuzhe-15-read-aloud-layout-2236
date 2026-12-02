import { evaluate } from '../domain/analysis'
import { buildScript } from '../domain/script'
import type { Item, Parameters, Snapshot } from './types'

export function createSnapshot(items: Item[], values: Parameters, scenario: string): Snapshot {
  const inputs = items.map(item => item.name + ' · ' + item.id)
  const parameters = { ...values }
  const at = new Date().toISOString()
  const result = evaluate(items, parameters)
  return {
    id: crypto.randomUUID(),
    at,
    scenario, parameters, inputs,
    result,
    script: buildScript(items, parameters, undefined, at),
  }
}
