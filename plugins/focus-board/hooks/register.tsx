import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import { readProgress } from './progress'
import type { Board, Readiness } from '../types'

const PANE = 'focus-board'
const POLL_MS = 3000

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

const board = atom({ plugin: 'focus-board', key: 'board' } as const, EMPTY)

const VERDICT: Record<Readiness, string> = {
  'not-yet': 'not ready',
  'open-mr': 'ready to open MR',
  merge: 'ready to merge',
}

const LIST = { type: 'array', items: { type: 'string' } }

const strings = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : []

const text = (value: unknown): string => (typeof value === 'string' ? value : '')

const verdict = (value: unknown): Readiness =>
  value === 'open-mr' || value === 'merge' ? value : 'not-yet'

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
        'Call at the start and end of a task, and when a decision, need or wait changes.',
      inputSchema: {
        type: 'object',
        properties: {
          task: { type: 'string', description: 'One line: what you work on' },
          workdir: { type: 'string', description: 'Absolute path of the checkout being changed' },
          decided: LIST,
          needs: LIST,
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
        needs: strings(input.needs),
        waiting: strings(input.waiting),
        readiness: verdict(input.readiness),
        readinessReason: text(input.readinessReason),
        progressFile,
        progress: progressFile === now.progressFile ? now.progress : null,
      }
    })
    await refreshGit($)
    await refreshProgress($)
    return { result: 'Board updated.' }
  })

  on('tool.call', { tool: ['Edit', 'Write'] }, async ($, e, next) => {
    const result = await next(e)
    const path = String(e.file_path)
    if (!result.deny && !result.isError && /\/progress\.(md|log)$/.test(path)) {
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
    const { Box, Text } = $.ui.resolve(e)
    if (now.task === '' && !now.progress) {
      return <Text dimColor>Focus · idle  (focus_update starts it)</Text>
    }
    const color = now.needs.length > 0 ? 'red' : now.waiting.length > 0 ? 'yellow' : 'green'

    return (
      <Box flexDirection="column">
        <Text wrap="truncate-end">
          <Text color={color}>● </Text>
          <Text bold>{now.task}</Text>
          <Text dimColor> · {VERDICT[now.readiness]}</Text>
        </Text>
        {now.needs[0] ? (
          <Text color="red" wrap="truncate-end">
            Needs you ({now.needs.length}): {now.needs[0]}
          </Text>
        ) : null}
        {now.progress ? (
          <Text dimColor wrap="truncate-end">
            {now.progress.title} {now.progress.done}/{now.progress.total} · {now.progress.current}
          </Text>
        ) : null}
      </Box>
    )
  })

  on('ui.render', { component: 'Pane' }, async ($, e, next) => {
    if (e.requestId !== PANE) return next(e)

    const now = await read($, board)
    const { Box, Text } = $.ui.resolve(e)
    const section = (title: string, items: string[], color?: 'red' | 'yellow') =>
      items.length === 0 ? null : (
        <Box flexDirection="column">
          <Text bold color={color}>
            {title}
          </Text>
          {items.map(item => (
            <Text>- {item}</Text>
          ))}
        </Box>
      )

    return (
      <Box flexDirection="column" rowGap={1}>
        <Box flexDirection="column">
          <Text bold>{now.task || 'No task yet'}</Text>
          {now.branch ? (
            <Text dimColor>
              {now.branch} · {now.changed} changed
            </Text>
          ) : null}
          <Text>
            {VERDICT[now.readiness]}
            {now.readinessReason ? `: ${now.readinessReason}` : ''}
          </Text>
        </Box>
        {section('Needs you', now.needs, 'red')}
        {section('Waiting on', now.waiting, 'yellow')}
        {section('Decided without asking', now.decided)}
        {now.progress
          ? section(`${now.progress.title} ${now.progress.done}/${now.progress.total}`, [
              now.progress.current,
            ])
          : null}
      </Box>
    )
  })
}
