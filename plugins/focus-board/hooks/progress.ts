import type { Progress, Step, StepStatus } from '../types'

const MARKS: [StepStatus | 'skipped', RegExp][] = [
  ['done', /✅|✔|\[x\]|\bdone\b/i],
  ['skipped', /⏭|\bskipped\b/i],
  ['active', /▶|\bin progress\b|\brunning\b/i],
  ['blocked', /⛔|\bblocked\b/i],
  ['pending', /⬚|\bpending\b/i],
]
const FAILED = /^(failed\b|blocked\b|⛔)/i

const cells = (line: string): string[] =>
  line.trim().replace(/^\||\|$/g, '').split(/(?<!\\)\|/).map(cell => cell.trim().replaceAll('\\|', '|'))

// The first mark wins: a reason after it ("blocked: until X is done") may hold another.
const statusOf = (cell: string): StepStatus | 'skipped' => {
  const found = MARKS.map(([status, mark]) => ({ status, at: cell.search(mark) }))
    .filter(({ at }) => at >= 0)
    .sort((a, b) => a.at - b.at)
  return found[0]?.status ?? 'pending'
}

function fromTable(lines: string[], title: string): Progress | null {
  const head = lines.findIndex(line => line.startsWith('|') && cells(line).includes('Status'))
  if (head < 0) return null

  const names = cells(lines[head] ?? '')
  const rows: string[][] = []
  for (const line of lines.slice(head + 2)) {
    if (!line.startsWith('|')) break
    rows.push(cells(line))
  }

  const steps = rows.flatMap((row): Step[] => {
    const cell = row[names.indexOf('Status')] ?? ''
    const status = statusOf(cell)
    if (status === 'skipped') return []

    const now = row[names.indexOf('Now')] ?? ''
    // A blocked row's reason sits in the status cell.
    const reason = cell.match(/blocked:?\s*(.*)$/i)?.[1] ?? ''
    return [
      {
        name: row[names.indexOf('Step')] ?? '',
        status,
        note: status === 'blocked' ? reason || now : now,
      },
    ]
  })
  const open = steps.filter(step => step.status !== 'done')
  const step =
    open.find(one => one.status === 'blocked') ??
    open.find(one => one.status === 'active') ??
    open[0]

  return {
    title,
    done: steps.length - open.length,
    total: steps.length,
    current: [step?.name, step?.note].filter(Boolean).join(': '),
    isBlocked: step?.status === 'blocked',
    steps,
  }
}

function fromChecklist(lines: string[], title: string): Progress | null {
  const items = lines.filter(line => /^\s*- \[[ x~]\]/i.test(line))
  if (items.length === 0) return null

  const name = (line: string) => line.replace(/^\s*- \[.\]\s*/, '')
  const open = items.filter(line => !/\[x\]/i.test(line))
  return {
    title,
    done: items.length - open.length,
    total: items.length,
    current: name(open.find(line => /\[~\]/.test(line)) ?? open[0] ?? ''),
    isBlocked: false,
    steps: items.map(line => ({
      name: name(line),
      status: /\[x\]/i.test(line) ? 'done' : /\[~\]/.test(line) ? 'active' : 'pending',
      note: '',
    })),
  }
}

// One step per line: every line but the last is over.
function fromLog(lines: string[]): Progress | null {
  const written = lines.map(line => line.trim()).filter(line => line !== '')
  const title = written.find(line => line.startsWith('title:'))?.slice(6).trim() ?? 'Run'
  const counts = written.join('\n').match(/\d+(?:\/| of )\d+/g)
  const [done = 0, total = 0] = counts?.at(-1)?.split(/\/| of /).map(Number) ?? []
  const last = written.at(-1) ?? ''
  if (last === '') return null

  const logged = written.filter(line => !line.startsWith('title:'))
  const steps: Step[] = logged.map((name, index) => {
    if (FAILED.test(name)) return { name, status: 'blocked', note: '' }
    const isRunning = index === logged.length - 1 && !/^done$/i.test(name)
    return { name, status: isRunning ? 'active' : 'done', note: '' }
  })

  // A failed item the run went past does not block it.
  return { title, done, total, current: last, isBlocked: FAILED.test(last), steps }
}

export function readProgress(path: string, text: string): Progress | null {
  const lines = text.split(/\r?\n/)
  if (path.endsWith('.log')) return fromLog(lines)

  const title = lines.find(line => line.startsWith('# '))?.slice(2).trim() ?? 'Progress'
  return fromTable(lines, title) ?? fromChecklist(lines, title)
}
