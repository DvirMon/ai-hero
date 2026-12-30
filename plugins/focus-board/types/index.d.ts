export type Readiness = 'not-yet' | 'open-mr' | 'merge'

export type Progress = {
  title: string
  done: number
  total: number
  current: string
}

export type Board = {
  task: string
  workdir: string
  decided: string[]
  needs: string[]
  waiting: string[]
  readiness: Readiness
  readinessReason: string
  branch: string
  changed: number
  progressFile: string
  progress: Progress | null
}

declare module 'claude-code' {
  interface PluginState {
    'focus-board': { board: Board }
  }
}
