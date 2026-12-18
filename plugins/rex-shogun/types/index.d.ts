export type Agent = {
  agent: string
  state: 'up' | 'down'
  unread: number
  model: string
  max_bloom: string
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
