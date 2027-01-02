// Mirrors claude-code's Shaped<T>: a contract may not import.
export type Shaped<T> = { shape: string; value: T }

export type Readiness = 'not-yet' | 'open-mr' | 'merge'

export type Option = {
  label: string
  tradeoff: string
}

export type Decision = {
  question: string
  options: Option[]
  recommended: string
  why: string
}

export type StepStatus = 'done' | 'active' | 'blocked' | 'pending'

export type Step = {
  name: string
  status: StepStatus
  note: string
}

export type Progress = {
  title: string
  done: number
  total: number
  current: string
  isBlocked: boolean
  steps: Step[]
}

export type Board = {
  task: string
  workdir: string
  decided: string[]
  needs: Decision[]
  waiting: string[]
  readiness: Readiness
  readinessReason: string
  branch: string
  changed: number
  progressFile: string
  progress: Progress | null
}

// What the user opened in the pane.
export type View = {
  decision: number
  isWaitingOpen: boolean
  isDecidedOpen: boolean
}

declare module 'claude-code' {
  interface PluginState {
    'focus-board': { board: Shaped<Board>; view: View }
  }
}
