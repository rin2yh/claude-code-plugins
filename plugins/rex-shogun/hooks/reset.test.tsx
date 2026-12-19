import { expect, test } from 'claude-code/testing'

import { resetTokens } from './reset'

const ENV: Record<string, string> = {
  SHOGUN_AGENT: 'karo',
  SHOGUN_DIR: '/state/rex-shogun/shogun',
}
const FILE = '/state/rex-shogun/shogun/handoff/karo.md'

// session.state は知らせるだけのイベントで、呼んだ側はプラグインの処理を待たずに戻る。
// 処理が済むまで少し待つ
const idle = async ($: { session: { state: (e: { status: 'busy' | 'idle' }) => Promise<unknown> } }) => {
  await $.session.state({ status: 'busy' })
  await $.session.state({ status: 'idle' })
  await new Promise(r => setTimeout(r, 200))
}

// 1M の窓で、割合はトークン数より小さく出る（割合では閾値に届かない場面を再現する）
const usage = (tokens: number) => ({
  value: { startedAt: 0, context: { window: 1_000_000, tokens, percent: tokens / 10_000 }, rateLimits: [] },
})

test('トークン数は既定で 150000、SHOGUN_RESET_TOKENS で変えられ、0 なら止める', () => {
  expect(resetTokens(undefined)).toBe(150_000)
  expect(resetTokens('')).toBe(150_000)
  expect(resetTokens('80000')).toBe(80_000)
  expect(resetTokens('0')).toBe(0)
  expect(resetTokens('abc')).toBe(150_000)
  expect(resetTokens('-1')).toBe(150_000)
  expect(resetTokens('1.5')).toBe(150_000)
})

test('150k トークンを超えたら引き継ぎを書かせ、書けたら会話を新しくして続けさせる', async ($, on) => {
  let tokens = 140_000
  let written = -1
  let clears = 0
  const prompts: string[] = []
  on('session.state', (_, e) => ({ status: e.status }))
  on('env.get', (_, e) => ({ value: ENV[e.name] }))
  on('session.usage', () => usage(tokens))
  on('clock.now', () => ({ value: 1000 }))
  on('fs.stat', (_, e) => {
    if (e.path !== FILE || written < 0) throw new Error('ENOENT')
    return { value: { kind: 'file', size: 10, mtimeMs: written, isLink: false } }
  })
  on('command.run', { command: 'clear' }, () => {
    clears++
    return { value: { text: '' } }
  })
  on('prompt.submit', (_, e) => {
    prompts.push(e.text)
    return { text: e.text }
  })

  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('command.register', () => ({ value: { command: 'shogun-pane' } }))
  on('clock.every', () => ({ value: undefined }))
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await idle($)
  expect(prompts).toEqual([])

  tokens = 160_000
  await idle($)
  expect(prompts[0]).toContain('文脈が 160k トークンに達した')
  expect(prompts[0]).toContain(FILE)

  written = 2000
  await idle($)
  expect(clears).toBe(1)
  expect(prompts[1]).toContain('お前は隊列の karo')
  expect(prompts[1]).toContain(FILE)

  tokens = 30_000
  await idle($)
  expect(prompts.length).toBe(2)
})

test('引き継ぎを書かなければ会話は新しくせず、30k トークン増えるまで頼み直さない', async ($, on) => {
  let tokens = 160_000
  let clears = 0
  const prompts: string[] = []
  on('session.state', (_, e) => ({ status: e.status }))
  on('env.get', (_, e) => ({ value: ENV[e.name] }))
  on('session.usage', () => usage(tokens))
  on('clock.now', () => ({ value: 1000 }))
  on('fs.stat', () => {
    throw new Error('ENOENT')
  })
  on('command.run', { command: 'clear' }, () => {
    clears++
    return { value: { text: '' } }
  })
  on('prompt.submit', (_, e) => {
    prompts.push(e.text)
    return { text: e.text }
  })

  for (const n of [160_000, 160_000, 180_000, 190_000]) {
    tokens = n
    await idle($)
  }
  expect(clears).toBe(0)
  expect(prompts.map(t => /文脈が (\d+)k/.exec(t)?.[1])).toEqual(['160', '190'])
})

test('隊列の外（殿のセッション）では何もしない', async ($, on) => {
  const prompts: string[] = []
  on('session.state', (_, e) => ({ status: e.status }))
  on('env.get', () => ({ value: undefined }))
  on('session.usage', () => usage(900_000))
  on('prompt.submit', (_, e) => {
    prompts.push(e.text)
    return { text: e.text }
  })
  await idle($)
  expect(prompts).toEqual([])
})
