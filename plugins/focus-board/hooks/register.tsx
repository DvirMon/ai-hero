import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import { readProgress } from './progress'
import type { Board, Decision, Readiness, StepStatus, View } from '../types'

const PANE = 'focus-board'
const POLL_MS = 3000
const SHOWN_STEPS = 30

const EMPTY: Board = {
  task: '',
  workdir: '',
  decided: [],
  needs: [],
  waiting: [],
  readiness: 'not-yet',
  readinessReason: '',
  branch: '',
  changed: 0,
  progressFile: '',
  progress: null,
}

// Bump the shape when Board changes: a stored value of the old shape reads as EMPTY.
const board = atom({ plugin: 'focus-board', key: 'board' } as const, EMPTY, { shape: 'board-3' })

const CLOSED: View = { decision: 0, isWaitingOpen: false, isDecidedOpen: false }

const view = atom({ plugin: 'focus-board', key: 'view' } as const, CLOSED)

type State = 'needs' | 'waiting' | 'open-mr' | 'merge' | StepStatus

// Color carries status only, always beside a symbol and a word.
const STATUS: Record<State, { symbol: string; word: string; color: string }> = {
  needs: { symbol: '!', word: 'needs you', color: 'error' },
  blocked: { symbol: '✕', word: 'blocked', color: 'error' },
  waiting: { symbol: '…', word: 'waiting', color: 'warning' },
  active: { symbol: '▶', word: 'in progress', color: 'ide' },
  pending: { symbol: '○', word: 'pending', color: 'inactive' },
  done: { symbol: '✓', word: 'done', color: 'success' },
  'open-mr': { symbol: '✓', word: 'ready to open MR', color: 'success' },
  merge: { symbol: '✓', word: 'ready to merge', color: 'success' },
}

const overall = (now: Board): State => {
  if (now.needs.length > 0) return 'needs'
  if (now.progress?.isBlocked) return 'blocked'
  if (now.waiting.length > 0) return 'waiting'
  return now.readiness === 'not-yet' ? 'active' : now.readiness
}

const LIST = { type: 'array', items: { type: 'string' } }

const STRING = { type: 'string' }

const NEEDS = {
  type: 'array',
  description: 'Decisions the user must make',
  items: {
    anyOf: [
      STRING,
      {
        type: 'object',
        properties: {
          question: STRING,
          options: {
            type: 'array',
            items: { type: 'object', properties: { label: STRING, tradeoff: STRING } },
          },
          recommended: { type: 'string', description: 'An option label' },
          why: STRING,
        },
        required: ['question'],
      },
    ],
  },
}

const strings = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : []

const text = (value: unknown): string => (typeof value === 'string' ? value : '')

const verdict = (value: unknown): Readiness =>
  value === 'open-mr' || value === 'merge' ? value : 'not-yet'

const record = (value: unknown): Record<string, unknown> =>
  typeof value === 'object' && value !== null ? { ...value } : {}

const decisions = (value: unknown): Decision[] =>
  (Array.isArray(value) ? value : []).flatMap(item => {
    const raw = record(typeof item === 'string' ? { question: item } : item)
    const question = text(raw.question)
    if (question === '') return []

    const options = (Array.isArray(raw.options) ? raw.options : [])
      .map(option => record(option))
      .map(option => ({ label: text(option.label), tradeoff: text(option.tradeoff) }))
      .filter(option => option.label !== '')
    return [{ question, options, recommended: text(raw.recommended), why: text(raw.why) }]
  })

// Only fills the box: the user sends it. A typed draft stays, the answer goes after it.
async function answer($: EngineInterface, reply: string): Promise<void> {
  const draft = await $.prompt.read()
  const gap = draft.text === '' || draft.text.endsWith('\n') ? '' : '\n'
  const filled = await $.prompt.fill({ text: gap + reply, mode: 'append' })
  if (!filled.isFilled) await $.ui.toast(`Could not fill the prompt. Answer: ${reply}`)
}

async function refreshProgress($: EngineInterface): Promise<void> {
  const { progressFile, progress } = await read($, board)
  if (progressFile === '') return

  let next
  try {
    next = readProgress(progressFile, String(await $.fs.read(progressFile)))
  } catch {
    return
  }
  // Writing redraws, so only write a change.
  if (JSON.stringify(next) === JSON.stringify(progress)) return
  await update($, board, now => ({ ...now, progress: next }))
}

async function refreshGit($: EngineInterface): Promise<void> {
  const { workdir } = await read($, board)
  const dir = workdir === '' ? '.' : workdir
  try {
    const branch = await $.process.run(['git', '-C', dir, 'branch', '--show-current'])
    const status = await $.process.run(['git', '-C', dir, 'status', '--porcelain'])
    await update($, board, now => ({
      ...now,
      branch: branch.stdout.trim(),
      changed: status.stdout.split('\n').filter(Boolean).length,
    }))
  } catch {
    return
  }
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await $.tool.register({
      name: 'focus_update',
      description:
        'Update the focus board the user watches. Lists replace the previous ones. ' +
        'Call at the start and end of a task, and when a decision, need or wait changes. ' +
        'Give each need options with trade-offs, your recommended one and why.',
      inputSchema: {
        type: 'object',
        properties: {
          task: { type: 'string', description: 'One line: what you work on' },
          workdir: { type: 'string', description: 'Absolute path of the checkout being changed' },
          decided: LIST,
          needs: NEEDS,
          waiting: LIST,
          readiness: { type: 'string', enum: ['not-yet', 'open-mr', 'merge'] },
          readinessReason: { type: 'string' },
          progressFile: { type: 'string', description: 'Absolute path of a progress .md or .log' },
        },
        required: ['task'],
      },
      isDeferred: false,
    })
    await $.command.register({ name: 'board', description: 'Open the focus board pane' })
    $.clock.every(POLL_MS, () => refreshProgress($))
    return next(e)
  })

  on('tool.call', { tool: 'mcp__focus-board__focus_update' }, async ($, e) => {
    const input: Record<string, unknown> = { ...e }
    const before = JSON.stringify((await read($, board)).needs)
    await update($, board, now => {
      const task = text(input.task)
      const isFinished = now.progress !== null && now.progress.done === now.progress.total
      // A finished file leaves the board with its task; an unfinished one stays.
      const kept = task !== now.task && isFinished ? '' : now.progressFile
      const progressFile = text(input.progressFile) || kept
      return {
        ...now,
        task,
        workdir: text(input.workdir) || now.workdir,
        decided: strings(input.decided),
        needs: decisions(input.needs),
        waiting: strings(input.waiting),
        readiness: verdict(input.readiness),
        readinessReason: text(input.readinessReason),
        progressFile,
        progress: progressFile === now.progressFile ? now.progress : null,
      }
    })
    const after = JSON.stringify((await read($, board)).needs)
    if (after !== before) await update($, view, was => ({ ...was, decision: 0 }))
    await refreshGit($)
    await refreshProgress($)
    return { result: 'Board updated.' }
  })

  on('tool.call', { tool: ['Edit', 'Write'] }, async ($, e, next) => {
    const result = await next(e)
    const path = String(e.file_path)
    if (!result.deny && !result.isError && /[\\/]progress\.(md|log)$/.test(path)) {
      await update($, board, now => ({ ...now, progressFile: path }))
      await refreshProgress($)
    }
    return result
  })

  on('turn.complete', async ($, e, next) => {
    await refreshGit($)
    return next(e)
  })

  on('command.run', { command: 'board' }, async $ => {
    await $.ui.open({ id: PANE, title: 'Focus', closeOnEscape: true })
    return {}
  })

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    const now = await read($, board)
    const { Text } = $.ui.resolve(e)
    if (now.task === '' && !now.progress) {
      return <Text dimColor>Focus · idle  (focus_update starts it)</Text>
    }
    const { symbol, word, color } = STATUS[overall(now)]
    const detail = now.needs[0]?.question ?? now.progress?.current ?? ''

    return (
      <Text wrap="truncate-end" maxLines={1}>
        <Text bold color={color}>
          {symbol} {word}
        </Text>
        <Text bold> · {now.task || now.progress?.title}</Text>
        {now.progress && now.progress.total > 0 ? (
          <Text dimColor>
            {' '}
            · {now.progress.done}/{now.progress.total}
          </Text>
        ) : null}
        {detail ? <Text dimColor> · {detail}</Text> : null}
      </Text>
    )
  })

  on('ui.render', { component: 'Pane' }, async ($, e, next) => {
    if (e.requestId !== PANE) return next(e)

    const now = await read($, board)
    const open = await read($, view)
    const { Box, Text, Button, Progress } = $.ui.resolve(e)
    const chip = STATUS[overall(now)]
    const opened = open.decision < now.needs.length ? open.decision : 0

    const card = (need: Decision) => (
      <Box
        flexDirection="column"
        rowGap={1}
        borderStyle="round"
        borderColor={STATUS.needs.color}
        paddingX={1}
      >
        <Text bold>
          <Text color={STATUS.needs.color}>{STATUS.needs.symbol} </Text>
          {need.question}
        </Text>
        {need.options.map((option, index) => (
          <Box flexDirection="column">
            <Box flexDirection="row" columnGap={1} flexWrap="wrap">
              <Button
                key={`option-${index}`}
                label={option.label}
                onPress={() => answer($, `${need.question}: ${option.label}`)}
              />
              {option.label === need.recommended ? (
                <Text bold color={STATUS.done.color}>
                  {STATUS.done.symbol} recommended
                </Text>
              ) : null}
            </Box>
            {option.tradeoff ? <Text dimColor>{option.tradeoff}</Text> : null}
          </Box>
        ))}
        {need.options.length === 0 ? (
          <Box flexDirection="row">
            <Button key="answer" label="Answer" onPress={() => answer($, `${need.question}: `)} />
          </Box>
        ) : null}
        {need.recommended || need.why ? (
          <Text dimColor>
            {need.recommended ? `Recommended: ${need.recommended}. ` : ''}
            {need.why}
          </Text>
        ) : null}
      </Box>
    )

    const folded = (
      key: 'isWaitingOpen' | 'isDecidedOpen',
      title: string,
      items: string[],
      color?: string,
    ) =>
      items.length === 0 ? null : (
        <Box flexDirection="column">
          <Box flexDirection="row">
            <Button
              key={key}
              plain
              onPress={() => update($, view, was => ({ ...was, [key]: !was[key] }))}
            >
              <Text color={color} dimColor={!color}>
                {open[key] ? '▾' : '▸'} {title} ({items.length})
              </Text>
            </Button>
          </Box>
          {open[key] ? items.map(item => <Text dimColor>  {item}</Text>) : null}
        </Box>
      )

    const steps = now.progress?.steps ?? []
    let excess = steps.length - SHOWN_STEPS
    // Only finished steps give way, oldest first.
    const shown = steps.filter(step => step.status !== 'done' || excess-- <= 0)
    const hidden = steps.length - shown.length
    const bar = now.progress?.isBlocked
      ? STATUS.blocked.color
      : now.progress && now.progress.done === now.progress.total
        ? STATUS.done.color
        : STATUS.active.color

    return (
      <Box flexDirection="column" rowGap={1}>
        <Box flexDirection="column">
          <Text bold size="heading">
            {now.task || 'No task yet'}
          </Text>
          {now.task || now.progress ? (
            <Box flexDirection="row">
              <Text bold color="inverseText" backgroundColor={chip.color}>
                {' '}
                {chip.symbol} {chip.word.toUpperCase()}{' '}
              </Text>
            </Box>
          ) : null}
          {now.readinessReason ? <Text dimColor>{now.readinessReason}</Text> : null}
        </Box>
        {now.needs.length > 0 ? (
          <Box flexDirection="column">
            {now.needs.map((need, index) =>
              index === opened ? (
                card(need)
              ) : (
                <Box flexDirection="row">
                  <Button
                    key={`need-${index}`}
                    plain
                    onPress={() => update($, view, was => ({ ...was, decision: index }))}
                  >
                    <Text color={STATUS.needs.color}>▸ {STATUS.needs.symbol} </Text>
                    <Text>{need.question}</Text>
                  </Button>
                </Box>
              ),
            )}
          </Box>
        ) : null}
        {now.progress ? (
          <Box flexDirection="column">
            {now.progress.total > 0 ? (
              <Progress
                label={now.progress.title || 'Progress'}
                value={now.progress.done}
                max={now.progress.total}
                valueText={`${now.progress.done}/${now.progress.total}`}
                color={bar}
              />
            ) : (
              <Text bold>{now.progress.title}</Text>
            )}
            {hidden > 0 ? <Text dimColor>{hidden} earlier done steps</Text> : null}
            {shown.map(step => (
              <Text>
                <Text color={STATUS[step.status].color}>
                  {STATUS[step.status].symbol} {STATUS[step.status].word}
                </Text>
                {'  '}
                {step.name}
                {step.note && step.status !== 'done' ? (
                  <Text dimColor> · {step.note}</Text>
                ) : null}
              </Text>
            ))}
          </Box>
        ) : null}
        {now.waiting.length > 0 || now.decided.length > 0 ? (
          <Box flexDirection="column">
            {folded(
              'isWaitingOpen',
              `${STATUS.waiting.symbol} ${STATUS.waiting.word}`,
              now.waiting,
              STATUS.waiting.color,
            )}
            {folded('isDecidedOpen', 'decided without asking', now.decided)}
          </Box>
        ) : null}
        {now.branch ? (
          <Text dimColor>
            {now.branch} · {now.changed} changed
          </Text>
        ) : null}
      </Box>
    )
  })
}
