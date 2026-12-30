import type { Progress } from '../types'

const DONE = /✅|✔|\[x\]|\bdone\b/i
const SKIPPED = /⏭|\bskipped\b/i
const ACTIVE = /▶|\bin progress\b|\brunning\b/i
const BLOCKED = /⛔|\bblocked\b/i

const cells = (line: string): string[] =>
  line.trim().replace(/^\||\|$/g, '').split(/(?<!\\)\|/).map(cell => cell.trim())

function fromTable(lines: string[], title: string): Progress | null {
  const head = lines.findIndex(line => line.startsWith('|') && cells(line).includes('Status'))
  if (head < 0) return null

  const names = cells(lines[head] ?? '')
  const rows: string[][] = []
  for (const line of lines.slice(head + 2)) {
    if (!line.startsWith('|')) break
    rows.push(cells(line))
  }

  const status = (row: string[]) => row[names.indexOf('Status')] ?? ''
  const counted = rows.filter(row => !SKIPPED.test(status(row)))
  const open = counted.filter(row => !DONE.test(status(row)))
  const row =
    open.find(r => BLOCKED.test(status(r))) ?? open.find(r => ACTIVE.test(status(r))) ?? open[0]
  const note = row?.[names.indexOf('Now')] ?? ''
  const step = row?.[names.indexOf('Step')] ?? ''
  const why = row && BLOCKED.test(status(row)) ? status(row) : note

  return {
    title,
    done: counted.length - open.length,
    total: counted.length,
    current: [step, why].filter(Boolean).join(': '),
  }
}

function fromChecklist(lines: string[], title: string): Progress | null {
  const items = lines.filter(line => /^\s*- \[[ x~]\]/i.test(line))
  if (items.length === 0) return null

  const open = items.filter(line => !/\[x\]/i.test(line))
  return {
    title,
    done: items.length - open.length,
    total: items.length,
    current: (open[0] ?? '').replace(/^\s*- \[.\]\s*/, ''),
  }
}

function fromLog(lines: string[]): Progress | null {
  const written = lines.filter(line => line.trim() !== '')
  const title = written.find(line => line.startsWith('title:'))?.slice(6).trim() ?? 'Run'
  const counts = written.join('\n').match(/\d+(?:\/| of )\d+/g)
  const [done = 0, total = 0] = counts?.at(-1)?.split(/\/| of /).map(Number) ?? []
  const last = written.at(-1) ?? ''
  if (last === '') return null

  return { title, done, total, current: last }
}

export function readProgress(path: string, text: string): Progress | null {
  const lines = text.split('\n')
  if (path.endsWith('.log')) return fromLog(lines)

  const title = lines.find(line => line.startsWith('# '))?.slice(2).trim() ?? 'Progress'
  return fromTable(lines, title) ?? fromChecklist(lines, title)
}
