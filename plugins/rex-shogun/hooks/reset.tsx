import type { EngineInterface, Register } from 'claude-code'

// 隊列の者（SHOGUN_AGENT のあるセッション）は、文脈が一定のトークン数を超えたら会話を新しくして続ける。
// 割合で決めないのは、1M の文脈窓では自動の要約が窓の 4 割ほどで走り、割合の閾値に届かないため
// 待機になったところで、まず引き継ぎを書かせ、書けたら /clear で会話を空にし、
// 引き継ぎを読んで続きから進めるよう指示する。殿のセッションでは何もしない

// 取り次ぎに要る状態は戦況板と任務帳にあるので、文脈は小さく保つ。起きるたびに文脈全体を読み直すため、
// 文脈の大きさがそのまま 1 回の費用になる
const DEFAULT_TOKENS = 150_000
// 引き継ぎを書かなかったときは、この分だけ増えるまで頼み直さない
const RETRY_STEP = 30_000

type Phase = { kind: 'watching' } | { kind: 'writing'; since: number } | { kind: 'declined'; until: number }

// モジュールの変数は会話を新しくしても残り、プラグインの再読み込みでだけ初めに戻る
let phase: Phase = { kind: 'watching' }
let acting = false

// SHOGUN_RESET_TOKENS でトークン数を変えられる。0 なら止める
export const resetTokens = (raw: string | undefined): number => {
  if (raw === undefined || raw.trim() === '') return DEFAULT_TOKENS
  const n = Number(raw)
  return Number.isInteger(n) && n >= 0 ? n : DEFAULT_TOKENS
}

export const handoffPrompt = (tokens: number, file: string): string =>
  [
    `[rex-shogun] 文脈が ${Math.round(tokens / 1000)}k トークンに達した。会話を新しくする前に、引き継ぎを ${file} に Write ツールで書け（上書きでよい）。`,
    '書くこと: 自分の役割、抱えている任務と進み具合、次の一手、返事を待っている書状や判断、気をつけること。',
    '書いたら新しい作業は始めずにターンを終えよ。会話を新しくした後、この引き継ぎを読ませて続けさせる。',
  ].join('\n')

export const resumePrompt = (agent: string, dir: string, file: string): string =>
  [
    `[rex-shogun] 文脈を空にするため会話を新しくした。お前は隊列の ${agent} である。`,
    'Skill ツールで rex-shogun:shogun を読み直して役割を確かめ、',
    `${file} の引き継ぎと戦況板（${dir}/dashboard.md）を Read で読み、shogun-inbox で未読の書状を確かめてから、続きを進めよ。`,
  ].join('\n')

async function step($: EngineInterface) {
  const agent = await $.env.get('SHOGUN_AGENT')
  const dir = await $.env.get('SHOGUN_DIR')
  if (!agent || !dir) return
  const limit = resetTokens(await $.env.get('SHOGUN_RESET_TOKENS'))
  if (limit === 0) return
  const file = `${dir}/handoff/${agent}.md`
  const tokens = (await $.session.usage()).context.tokens ?? 0

  if (phase.kind === 'writing') {
    const since = phase.since
    const stat = await $.fs.stat(file).catch(() => undefined)
    if (!stat || stat.mtimeMs < since) {
      phase = { kind: 'declined', until: tokens + RETRY_STEP }
      return
    }
    phase = { kind: 'watching' }
    // 人が /clear を打ったのと同じに会話を空にする。断られたら、次に待機になったとき割合を見直す
    const cleared = await $.command
      .run({ command: 'clear' })
      .then(() => true)
      .catch(() => false)
    if (!cleared) return
    await $.prompt.submit({ text: resumePrompt(agent, dir, file) })
    return
  }

  if (tokens < limit) {
    phase = { kind: 'watching' }
    return
  }
  if (phase.kind === 'declined' && tokens < phase.until) return
  phase = { kind: 'writing', since: await $.clock.now() }
  await $.prompt.submit({ text: handoffPrompt(tokens, file) })
}

export const registerReset = (on: Parameters<Register>[0]) => {
  on('session.state', async ($, e, next) => {
    const echoed = await next(e)
    if (e.status !== 'idle' || acting) return echoed
    acting = true
    try {
      await step($)
    } finally {
      acting = false
    }
    return echoed
  }).catch((_$, e, next) => next(e))
}
