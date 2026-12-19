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
  /** decision: 選択肢から選ぶ判断。request: 殿にやってもらう依頼（完了 / できない）。古い記録にはない */
  kind?: 'decision' | 'request'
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
  /** 出陣時のテーマ（shogun / britannia）。古い隊列の記録にはない */
  theme?: string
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
      /** 殿が答えを押し、shogun-answer が終わるのを待っている判断・依頼の ID */
      answering: string[]
      /** 戦況ペインから将軍へ伝えたが、このセッションの Claude にはまだ知らせていない答えと依頼 */
      told: string[]
      /** 戦況ペインで開いている判断・依頼の ID。null は先頭を開く、'' は全部畳む */
      expanded: string | null
      /** 戦況ペインで殿が開け閉めした進行中の陣（名前 → 開いているか）。null はまだ触っておらず先頭だけ開く */
      expandedOrders: Record<string, boolean> | null
      /** 戦況ペインで「ほか完了 N 陣」を開き、古い完了の陣まで見せているか */
      showOldOrders: boolean
      /** 新しい依頼の入力欄に描く文。送れなかった依頼を戻すときだけ入り、送るたびに空にする */
      orderDraft: string
      /** 新しい依頼の入力欄に今書かれている文。入力欄の高さを決めるためだけに持つ */
      orderTyped: string
    }
  }
}
