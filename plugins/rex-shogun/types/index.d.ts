export type Agent = {
  agent: string
  state: 'up' | 'down'
  unread: number
  model: string
  max_bloom: string
  /** Claude Code が Rex に知らせている動作状態（idle / working / done / blocked / error）。読めなければ "-" */
  activity?: string
  /** 作業中の内容の一行 */
  activity_msg?: string
}

export type Decision = {
  id: string
  from: string
  at: string
  question: string
  options: string[]
  answer: string | null
}

export type Letter = {
  at: string
  to: string
  from: string
  subject: string
  unread: boolean
}

export type Snapshot = {
  session: string
  dir: string
  agents: Agent[]
  dashboard: string
  decisions: Decision[]
  letters: Letter[]
}

declare module 'claude-code' {
  interface PluginState {
    'rex-shogun': {
      session: string | null
      snapshot: Shaped<Snapshot | null>
      error: string | null
    }
  }
}
