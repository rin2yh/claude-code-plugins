import { expect, test } from 'claude-code/testing'

import { resetPercent } from './reset'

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

const usage = (percent: number) => ({
  value: { startedAt: 0, context: { window: 200000, tokens: percent * 2000, percent }, rateLimits: [] },
})

test('割合は既定で 50、SHOGUN_RESET_PERCENT で変えられ、0 なら止める', () => {
  expect(resetPercent(undefined)).toBe(50)
  expect(resetPercent('')).toBe(50)
  expect(resetPercent('70')).toBe(70)
  expect(resetPercent('0')).toBe(0)
  expect(resetPercent('abc')).toBe(50)
  expect(resetPercent('150')).toBe(50)
})

test('50% を超えたら引き継ぎを書かせ、書けたら会話を新しくして続けさせる', async ($, on) => {
  let percent = 40
  let written = -1
  let clears = 0
  const prompts: string[] = []
  on('session.state', (_, e) => ({ status: e.status }))
  on('env.get', (_, e) => ({ value: ENV[e.name] }))
  on('session.usage', () => usage(percent))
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

  percent = 55
  await idle($)
  expect(prompts[0]).toContain('文脈が 55% に達した')
  expect(prompts[0]).toContain(FILE)

  written = 2000
  await idle($)
  expect(clears).toBe(1)
  expect(prompts[1]).toContain('お前は隊列の karo')
  expect(prompts[1]).toContain(FILE)

  percent = 3
  await idle($)
  expect(prompts.length).toBe(2)
})

test('引き継ぎを書かなければ会話は新しくせず、10% 増えるまで頼み直さない', async ($, on) => {
  let percent = 60
  let clears = 0
  const prompts: string[] = []
  on('session.state', (_, e) => ({ status: e.status }))
  on('env.get', (_, e) => ({ value: ENV[e.name] }))
  on('session.usage', () => usage(percent))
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

  for (const p of [60, 60, 65, 70]) {
    percent = p
    await idle($)
  }
  expect(clears).toBe(0)
  expect(prompts.map(t => /文脈が (\d+)%/.exec(t)?.[1])).toEqual(['60', '70'])
})

test('隊列の外（殿のセッション）では何もしない', async ($, on) => {
  const prompts: string[] = []
  on('session.state', (_, e) => ({ status: e.status }))
  on('env.get', () => ({ value: undefined }))
  on('session.usage', () => usage(90))
  on('prompt.submit', (_, e) => {
    prompts.push(e.text)
    return { text: e.text }
  })
  await idle($)
  expect(prompts).toEqual([])
})
