import { expect, test } from 'claude-code/testing'

import {
  commandLabel,
  commandsIn,
  deployedSession,
  displayName,
  foldOrders,
  openDecision,
  openOrders,
  orderRows,
  orderWidth,
  padColumns,
  quipOf,
  splitOrders,
  splitQuestion,
  tablesToLists,
  wordsOf,
} from './pane'

// ペインは状態の読み込みを待たずに開くので、読み終わるまで数周回す
const loaded = async () => {
  for (let i = 0; i < 10; i++) await new Promise(r => setTimeout(r, 0))
}

const SNAPSHOT = {
  session: 'shogun',
  dir: '/state/rex-shogun/shogun',
  agents: [
    { agent: 'shogun', state: 'up', unread: 0, model: 'opus', max_bloom: '-', activity: 'done', activity_msg: '' },
    {
      agent: 'karo',
      state: 'up',
      unread: 0,
      model: 'sonnet',
      max_bloom: '-',
      activity: 'working',
      activity_msg: '下命を分ける',
    },
    {
      agent: 'gunshi',
      state: 'up',
      unread: 0,
      model: 'opus',
      max_bloom: '-',
      activity: 'blocked',
      activity_msg: 'answer: 策を選ぶ (A · B)',
    },
    { agent: 'ashigaru1', state: 'down', unread: 2, model: 'haiku', max_bloom: '3' },
  ],
  dashboard: '# 戦況\n\n- 調査中\n',
  decisions: [
    {
      id: '20261218T100000-1',
      from: 'shogun',
      at: '2026-12-18T10:00:00+0900',
      question: 'DB を消してよいか',
      options: ['消す', '残す'],
      answer: null,
    },
    {
      id: '20261218T100100-2',
      kind: 'request',
      from: 'shogun',
      at: '2026-12-18T10:01:00+0900',
      question: 'wrangler login してほしい',
      options: ['完了', 'できない'],
      answer: null,
    },
  ],
  letters: [{ at: '20261218T110000', to: 'shogun', from: 'karo', subject: '報告: 完了', unread: true }],
}

const PANE = {
  plugin: 'rex-shogun',
  component: 'Pane',
  requestId: 'shogun',
  props: {
    title: '戦況 shogun (beta)',
    isFocused: false,
    bodyColumns: 60,
    placement: 'dock',
    scroll: { offset: 0, bodyRows: 30 },
    view: {},
  },
} as const

test('出陣するとペインが開き、判断を押すと shogun-answer に渡る', async ($, on) => {
  const runs: string[][] = []
  on('command.register', () => ({ value: { command: 'shogun-pane' } }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('ui.toast', () => ({ value: {} }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('tool.call', () => ({ result: {} }))
  on('process.run', (_, e) => {
    runs.push(e.argv.map(a => a.replace(/^.*\/bin\//, '')))
    const isStatus = e.argv[0]?.endsWith('shogun-status')
    return {
      value: { exitCode: 0, stdout: isStatus ? JSON.stringify(SNAPSHOT) : 'sent: tono -> shogun', stderr: '' },
    }
  })

  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await $.tool.call({ tool: 'Bash', command: 'shogun-deploy -n 3' })
  await loaded()
  expect(runs[0]).toEqual(['shogun-status', '-s', 'shogun', '--json'])

  for (const surface of ['terminal', 'desktop'] as const) {
    const ui = await $.ui.mount({ ...PANE, surface })
    expect((await ui.find({ type: 'Text', text: /DB を消してよいか/ }))?.text).toContain('DB を消してよいか')
    expect(await ui.find({ type: 'Text', text: /karo→shogun 報告: 完了/ })).toBeUndefined()
    expect((await ui.find({ type: 'Text', text: /^● 将軍\(shogun\)/ }))?.text).toContain('待機 未読0')
    expect((await ui.find({ type: 'Text', text: /^● 家老\(karo\)/ }))?.text).toContain('作業中 未読0')
    expect(await ui.find({ type: 'Text', text: '下命を分ける' })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /gunshi が自分のペインで止まっている/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: 'answer: 策を選ぶ (A · B)' })).toBeDefined()
    await ui.unmount()
  }

  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await ui.press({ key: '20261218T100000-1-2' })
  expect(runs).toContainEqual(['shogun-answer', '-s', 'shogun', '20261218T100000-1', '2'])
  expect(await ui.find({ type: 'Text', text: /【依頼】wrangler login してほしい/ })).toBeDefined()
  await ui.press({ key: '20261218T100100-2-toggle' })
  await ui.press({ key: '20261218T100100-2-1' })
  expect(runs).toContainEqual(['shogun-answer', '-s', 'shogun', '20261218T100100-2', '1'])
  await ui.press({ key: '20261218T100000-1-toggle' })
  await ui.input({ key: '20261218T100000-1-text', text: '今日は残す' })
  expect(runs).toContainEqual(['shogun-answer', '-s', 'shogun', '20261218T100000-1', '--text', '今日は残す'])
  await ui.unmount()
})

test('将軍からの依頼は一件だけ開き、見出しを押すと開け閉めできる', async ($, on) => {
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('tool.call', () => ({ result: {} }))
  on('process.run', () => ({ value: { exitCode: 0, stdout: JSON.stringify(SNAPSHOT), stderr: '' } }))
  await $.tool.call({ tool: 'Bash', command: 'shogun-deploy' })
  await loaded()

  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect(await ui.find({ type: 'Text', text: /将軍からの依頼 2 件/ })).toBeDefined()
  expect(await ui.find({ type: 'Button', key: '20261218T100000-1-1' })).toBeDefined()
  expect(await ui.find({ type: 'Button', key: '20261218T100100-2-1' })).toBeUndefined()

  await ui.press({ key: '20261218T100100-2-toggle' })
  expect(await ui.find({ type: 'Button', key: '20261218T100000-1-1' })).toBeUndefined()
  expect(await ui.find({ type: 'Button', key: '20261218T100100-2-1' })).toBeDefined()

  await ui.press({ key: '20261218T100100-2-toggle' })
  expect(await ui.find({ type: 'Button', key: '20261218T100000-1-1' })).toBeUndefined()
  expect(await ui.find({ type: 'Button', key: '20261218T100100-2-1' })).toBeUndefined()
  await ui.unmount()
})

test('進行中の陣は先頭だけ開いて始まり、見出しを押すとほかの陣もいくつでも開け閉めできる', async ($, on) => {
  const dashboard = ['## 下命', '【第3陣】A を直す、B を足す。', '【第2陣】C を調べる。', '【第1陣・完了】D。'].join(
    '\n',
  )
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('tool.call', () => ({ result: {} }))
  on('process.run', () => ({ value: { exitCode: 0, stdout: JSON.stringify({ ...SNAPSHOT, dashboard }), stderr: '' } }))
  await $.tool.call({ tool: 'Bash', command: 'shogun-deploy' })
  await loaded()

  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect(await ui.find({ type: 'Text', text: '・A を直す' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: '・C を調べる' })).toBeUndefined()

  await ui.press({ key: 'order-第2陣-toggle' })
  expect(await ui.find({ type: 'Text', text: '・A を直す' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: '・C を調べる' })).toBeDefined()

  await ui.press({ key: 'order-第3陣-toggle' })
  expect(await ui.find({ type: 'Text', text: '・A を直す' })).toBeUndefined()
  expect(await ui.find({ type: 'Text', text: '・C を調べる' })).toBeDefined()

  await ui.press({ key: 'order-第2陣-toggle' })
  expect(await ui.find({ type: 'Text', text: '・C を調べる' })).toBeUndefined()
  expect(await ui.find({ type: 'Button', key: 'order-第3陣-toggle' })).toBeDefined()
  await ui.unmount()
})

test('常設・運用の決まりごとは下命と分けて「常設の方針」に畳んで出し、押すと開く', async ($, on) => {
  const dashboard = [
    '## 下命',
    '【常設】気づいた改善は直す。',
    '【第2陣】C を調べる。',
    '【運用】拒否されたら家老が見る。',
    '【常設】CI の検査は家老が足す。',
  ].join('\n')
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('tool.call', () => ({ result: {} }))
  on('process.run', () => ({ value: { exitCode: 0, stdout: JSON.stringify({ ...SNAPSHOT, dashboard }), stderr: '' } }))
  await $.tool.call({ tool: 'Bash', command: 'shogun-deploy' })
  await loaded()

  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect(await ui.find({ type: 'Text', text: '常設の方針' })).toBeDefined()
  // 先頭に常設があっても、既定で開くのは進行中の陣
  expect(await ui.find({ type: 'Text', text: '・C を調べる' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: '・気づいた改善は直す' })).toBeUndefined()
  expect(await ui.find({ type: 'Text', text: /・ 運用 {2}拒否されたら家老が見る/ })).toBeDefined()

  // 同じ名前の 2 つ目は「常設 2」になり、別々に開け閉めできる
  await ui.press({ key: 'order-常設-toggle' })
  expect(await ui.find({ type: 'Text', text: '・気づいた改善は直す' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: '・CI の検査は家老が足す' })).toBeUndefined()
  await ui.press({ key: 'order-常設 2-toggle' })
  expect(await ui.find({ type: 'Text', text: '・CI の検査は家老が足す' })).toBeDefined()
  await ui.unmount()
})

test('古い完了の陣は畳んであり、押すと全部出る。完了の陣も押すと中身を開ける', async ($, on) => {
  const dashboard = [
    '## 下命',
    '【第5陣】E。',
    '【第4陣・完了】D。',
    '【第3陣・完了】C。',
    '【第2陣・完了】B。',
    '【第1陣・完了】A を直す。条件あり。',
  ].join('\n')
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('tool.call', () => ({ result: {} }))
  on('process.run', () => ({ value: { exitCode: 0, stdout: JSON.stringify({ ...SNAPSHOT, dashboard }), stderr: '' } }))
  await $.tool.call({ tool: 'Bash', command: 'shogun-deploy' })
  await loaded()

  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect(await ui.find({ type: 'Button', key: 'order-第1陣-toggle' })).toBeUndefined()
  expect(await ui.find({ type: 'Text', text: /ほか完了 1 陣/ })).toBeDefined()

  await ui.press({ key: 'orders-old-toggle' })
  expect(await ui.find({ type: 'Button', key: 'order-第1陣-toggle' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: '・A を直す' })).toBeUndefined()

  await ui.press({ key: 'order-第1陣-toggle' })
  expect(await ui.find({ type: 'Text', text: '・A を直す' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: '条件あり' })).toBeDefined()

  await ui.press({ key: 'orders-old-toggle' })
  expect(await ui.find({ type: 'Button', key: 'order-第1陣-toggle' })).toBeUndefined()
  expect(await ui.find({ type: 'Text', text: /ほか完了 1 陣/ })).toBeDefined()
  await ui.unmount()
})

test('一番上の入力欄から、将軍へ新しい依頼を送れる', async ($, on) => {
  const runs: string[][] = []
  const seen: (readonly string[] | undefined)[] = []
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('ui.toast', () => ({ value: {} }))
  on('tool.call', () => ({ result: {} }))
  on('prompt.submit', (_, e) => {
    seen.push(e.context)
    return { text: e.text }
  })
  on('process.run', (_, e) => {
    runs.push(e.argv.map(a => a.replace(/^.*\/bin\//, '')))
    const isStatus = e.argv[0]?.endsWith('shogun-status')
    return { value: { exitCode: 0, stdout: isStatus ? JSON.stringify(SNAPSHOT) : 'sent: tono -> shogun', stderr: '' } }
  })
  await $.tool.call({ tool: 'Bash', command: 'shogun-deploy' })
  await loaded()

  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  // ふだんは 1 行、長く書いたら折り返す分だけ伸び、送れば 1 行に戻る
  expect((await ui.find({ key: 'order' }))?.props.rows).toBe(1)
  // 2 行からは案内「⏎ 送る · \⏎ new line」が幅を取るので、80 桁の文は 3 行になる
  await ui.input({ key: 'order', text: 'あ'.repeat(40), kind: 'change' })
  expect((await ui.find({ key: 'order' }))?.props.rows).toBe(3)
  await ui.input({ key: 'order', text: '   ' })
  expect(runs.some(r => r[0] === 'shogun-order')).toBe(false)
  await ui.input({ key: 'order', text: 'README を英訳して' })
  expect(runs).toContainEqual(['shogun-order', '-s', 'shogun', '--', 'README を英訳して'])
  expect((await ui.find({ key: 'order' }))?.props.rows).toBe(1)
  await ui.unmount()

  await $.prompt.submit({ text: '進み具合は？' })
  expect(seen[0]?.join('\n')).toContain('新しい依頼「README を英訳して」を送った')
})

test('新しい依頼は送り終わりを待たずに次を書け、送れなかった依頼は入力欄に戻る', async ($, on) => {
  const toasts: string[] = []
  let release: (v: unknown) => void = () => {}
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('ui.toast', (_, e) => {
    toasts.push(String(e.text))
    return { value: {} }
  })
  on('tool.call', () => ({ result: {} }))
  on('process.run', async (_, e) => {
    if (e.argv[0]?.endsWith('shogun-order')) {
      if (e.argv.at(-1) === '遅い依頼') {
        await new Promise(r => {
          release = r
        })
      }
      return { value: { exitCode: 1, stdout: '', stderr: 'no such session' } }
    }
    return { value: { exitCode: 0, stdout: JSON.stringify(SNAPSHOT), stderr: '' } }
  })
  await $.tool.call({ tool: 'Bash', command: 'shogun-deploy' })
  await loaded()

  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  const slow = ui.input({ key: 'order', text: '遅い依頼' })
  await loaded()
  expect((await ui.find({ key: 'order' }))?.props.value).toBe('')
  expect((await ui.find({ key: 'order' }))?.props.placeholder).toBe('将軍に伝えることを書き、Enter で送る')
  release(undefined)
  await slow
  expect((await ui.find({ key: 'order' }))?.props.value).toBe('遅い依頼')
  expect(toasts.some(t => t.includes('伝えられなかった'))).toBe(true)
  await ui.unmount()
})

test('orderRows: 短い文は 1 行、幅を越える分と改行で伸び、5 行で止まる', () => {
  // 改行のない長い文も折り返せるよう、Input には枠・余白・› を除いた幅を与える
  expect(orderWidth(60)).toBe(54)
  expect(orderRows('', 60)).toBe(1)
  expect(orderRows('README を英訳して', 60)).toBe(1)
  expect(orderRows('あ'.repeat(24), 60)).toBe(2)
  expect(orderRows('一\n二\n三', 60)).toBe(3)
  expect(orderRows('あ'.repeat(500), 60)).toBe(5)
})

test('開く件が消えたら先頭を開き、全部畳んだらそのままにする', () => {
  expect(openDecision(['a', 'b'], null)).toBe('a')
  expect(openDecision(['a', 'b'], 'b')).toBe('b')
  expect(openDecision(['a'], 'b')).toBe('a')
  expect(openDecision(['a', 'b'], '')).toBeNull()
  expect(openDecision([], null)).toBeNull()
})

test('戦況板の表は箇条書きに直し、ほかはそのまま残す', () => {
  const board = [
    '# 戦況',
    '',
    '## 任務',
    '| 任務ID | 難易度 | 担当 | 状態 | メモ |',
    '|---|---|---|---|---|',
    '| task-001 | L3 | ashigaru1 | 作業中 | PR #1 を出した |',
    '| task-002 | L2 | | 保留 | |',
    '| task-000 | L2 | ashigaru2 | 完了 | マージ済み |',
    '| task-003 | L4 | ashigaru3 | 完了 | |',
    '',
    '## 検分',
    '| 任務ID | 担当 | 判定 | 指摘 |',
    '|---|---|---|---|',
    `| task-000 | ashigaru2 | 不合格 | ${'あ'.repeat(70)} |`,
    '| task-003 | ashigaru3 | 合格 | なし |',
    '',
    '後書き',
  ].join('\n')
  expect(tablesToLists(board)).toBe(
    [
      '# 戦況',
      '',
      '## 任務',
      '- **task-001** L3 · ashigaru1 · 作業中: PR #1 を出した',
      '- **task-002** L2 · 保留',
      '- ほか完了 2 件',
      '',
      '## 検分',
      `- **task-000** ashigaru2 · 不合格: ${'あ'.repeat(60)}…`,
      '- ほか合格 1 件',
      '',
      '後書き',
    ].join('\n'),
  )
})

test('押した判断はすぐ消え、伝えられなければ戻る', async ($, on) => {
  let release: (v: unknown) => void = () => {}
  let fail = false
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('ui.toast', () => ({ value: {} }))
  on('tool.call', () => ({ result: {} }))
  on('process.run', async (_, e) => {
    if (e.argv[0]?.endsWith('shogun-answer')) {
      await new Promise(r => {
        release = r
      })
      return { value: { exitCode: fail ? 1 : 0, stdout: '', stderr: fail ? 'no such decision' : '' } }
    }
    return { value: { exitCode: 0, stdout: JSON.stringify(SNAPSHOT), stderr: '' } }
  })
  await $.tool.call({ tool: 'Bash', command: 'shogun-deploy' })
  await loaded()

  fail = true
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  const pressed = ui.press({ key: '20261218T100000-1-1' })
  await new Promise(r => setTimeout(r, 0))
  expect(await ui.find({ type: 'Text', text: /DB を消してよいか/ })).toBeUndefined()
  release(undefined)
  await pressed
  expect(await ui.find({ type: 'Text', text: /DB を消してよいか/ })).toBeDefined()
  await ui.unmount()
})

test('完了した陣は新しい 3 つだけ見せ、残りは件数にする。進行中の陣は全部見せる', () => {
  const o = (name: string, done: boolean, standing = false) => ({ name, done, standing, items: [], notes: [] })
  const orders = [
    o('常設', false, true),
    o('第7陣', false),
    o('第6陣', true),
    o('急ぎ', false),
    o('第5陣', true),
    o('第4陣', true),
    o('第3陣', true),
    o('第2陣', false),
    o('第1陣', true),
  ]
  const { shown, hidden } = foldOrders(orders)
  expect(shown.map(x => x.name)).toEqual(['第7陣', '第6陣', '急ぎ', '第5陣', '第4陣', '第2陣'])
  expect(hidden).toBe(2)
  // 常設・運用の決まりごとは陣と分けて standing に置く
  expect(foldOrders(orders).standing.map(x => x.name)).toEqual(['常設'])
  expect(foldOrders([o('第1陣', true)])).toEqual({ shown: [o('第1陣', true)], hidden: 0, standing: [] })
})

test('下命は陣ごとに、やることと添え書きに分ける', () => {
  const board = [
    '# 戦況',
    '',
    '## 下命',
    '【第2陣】フォームのエラー表示（項目単位、全画面）、#97 鍵を現行1本（案C）。CI 全 pass で auto-merge。',
    '【第1陣・完了】(1) wt の片付け (2) renovate.json に追記。force push 禁止。',
    '',
    '## 任務',
    '- なし',
  ].join('\n')
  expect(splitOrders(board)).toEqual({
    orders: [
      {
        name: '第2陣',
        done: false,
        standing: false,
        items: ['フォームのエラー表示（項目単位、全画面）', '#97 鍵を現行1本（案C）'],
        notes: ['CI 全 pass で auto-merge'],
      },
      {
        name: '第1陣',
        done: true,
        standing: false,
        items: ['wt の片付け', 'renovate.json に追記'],
        notes: ['force push 禁止'],
      },
    ],
    rest: ['', '## 任務', '- なし'].join('\n'),
  })
  const done = splitOrders(
    [
      '## 下命',
      '【第5陣】E2E の待ち方を正す。',
      '【第4陣・見送り】文字数上限。',
      '【第3陣】フォームのエラー表示（完了・マージ済み）。',
      '【急ぎ】✓ Workers Builds の原因と対応。',
      '【第2陣済】wt の片付け。',
    ].join('\n'),
  ).orders?.map(o => [o.name, o.done])
  expect(done).toEqual([
    ['第5陣', false],
    ['第4陣', true],
    ['第3陣', true],
    ['急ぎ', true],
    ['第2陣', true],
  ])
  expect(splitOrders('# 戦況\n\n## 下命\n目的だけ\n')).toEqual({
    orders: null,
    rest: '\n## 下命\n目的だけ\n',
  })
})

test('ペインで答えた内容は、次のプロンプトに添えてこのセッションの Claude に知らせる', async ($, on) => {
  const seen: (readonly string[] | undefined)[] = []
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('ui.toast', () => ({ value: {} }))
  on('tool.call', () => ({ result: {} }))
  on('prompt.submit', (_, e) => {
    seen.push(e.context)
    return { text: e.text }
  })
  on('process.run', (_, e) => ({
    value: { exitCode: 0, stdout: e.argv[0]?.endsWith('shogun-status') ? JSON.stringify(SNAPSHOT) : '', stderr: '' },
  }))
  await $.tool.call({ tool: 'Bash', command: 'shogun-deploy' })
  await loaded()
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await ui.press({ key: '20261218T100000-1-2' })
  await ui.unmount()

  await $.prompt.submit({ text: '進み具合は？' })
  await $.prompt.submit({ text: 'ほかには？' })
  expect(seen[0]?.join('\n')).toContain('判断「DB を消してよいか」に「残す」と答えた')
  expect(seen[1]).toBeUndefined()
})

test('-s を付けた出陣はその隊列を見る', async ($, on) => {
  const runs: string[][] = []
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('tool.call', () => ({ result: {} }))
  on('process.run', (_, e) => {
    runs.push([...e.argv])
    return { value: { exitCode: 1, stdout: '', stderr: 'no state' } }
  })

  await $.tool.call({ tool: 'Bash', command: 'cd /work && shogun-deploy -n 2 -s ikusa -- --model opus' })
  await loaded()
  expect(runs[0]?.slice(1)).toEqual(['-s', 'ikusa', '--json'])

  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect((await ui.find({ type: 'Text', text: /no state/ }))?.text).toBe('no state')
  await ui.unmount()
})

test('shogun-deploy 以外の Bash ではペインを開かない', async ($, on) => {
  let opened = 0
  on('ui.open', () => {
    opened++
    return { value: { isPlaced: true } }
  })
  on('tool.call', () => ({ result: {} }))

  await $.tool.call({ tool: 'Bash', command: 'shogun-status' })
  expect(opened).toBe(0)
})

test('文中の `…` と ``` の塊をコマンドとして拾う', () => {
  expect(commandsIn('`wrangler login` してから `gh auth status` を見る。もう一度 `wrangler login`')).toEqual([
    'wrangler login',
    'gh auth status',
  ])
  expect(commandsIn('手順:\n```sh\ncd go-tickets\nwrangler login\n```\n終わったら `pnpm dev`')).toEqual([
    'cd go-tickets\nwrangler login',
    'pnpm dev',
  ])
  expect(commandsIn('コマンドなし')).toEqual([])
})

test('依頼と戦況板のコマンドは押すとクリップボードに写る', async ($, on) => {
  const copied: { text: string; surface?: string }[] = []
  const snap = {
    ...SNAPSHOT,
    dashboard: '# 戦況\n\n- 殿に `pnpm deploy` を頼む\n',
    decisions: [{ ...SNAPSHOT.decisions[1], question: '`wrangler login` してほしい' }],
  }
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('ui.toast', () => ({ value: {} }))
  on('ui.copy', (_, e) => {
    copied.push({ text: e.text, surface: e.surface })
    return { value: { isCopied: true } }
  })
  on('tool.call', () => ({ result: {} }))
  on('process.run', () => ({ value: { exitCode: 0, stdout: JSON.stringify(snap), stderr: '' } }))
  await $.tool.call({ tool: 'Bash', command: 'shogun-deploy' })
  await loaded()

  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await ui.press({ key: '20261218T100100-2-copy-0' })
  await ui.press({ key: 'board-copy-0' })
  expect(copied).toEqual([
    { text: 'wrangler login', surface: 'terminal' },
    { text: 'pnpm deploy', surface: 'terminal' },
  ])
  await ui.unmount()
})

test('splitQuestion: 一行目を見出しにし、本文は先頭の limit 行だけ残す', () => {
  const q = ['ローカルの鍵がない件の直し方', 'Already up to date', '', 'a', 'b', 'c', 'd', 'e', ''].join('\n')
  expect(splitQuestion(q, 3)).toEqual({
    title: 'ローカルの鍵がない件の直し方',
    body: ['Already up to date', '', 'a'],
    hidden: 4,
  })
  expect(splitQuestion('一行だけ')).toEqual({ title: '一行だけ', body: [], hidden: 0 })
  expect(splitQuestion('\n\n  先頭が空行  \n本文')).toEqual({ title: '先頭が空行', body: ['本文'], hidden: 0 })
})

test('commandLabel: 複数行のコマンドは一行目と残りの行数にする', () => {
  expect(commandLabel('wrangler login')).toBe('wrangler login')
  expect(commandLabel('cd app\npnpm i\npnpm dev')).toBe('cd app …（ほか 2 行）')
})

test('進行中の陣は既定で先頭だけ開き、完了した陣は畳む。開け閉めした陣はいくつでもその通りにする', () => {
  const o = (name: string, done = false) => ({ name, done, items: [], notes: [] })
  expect(openOrders([o('x', true), o('a'), o('b'), o('c')], null)).toEqual(['a'])
  expect(openOrders([o('a'), o('b'), o('c')], { b: true, c: true })).toEqual(['a', 'b', 'c'])
  expect(openOrders([o('a'), o('b')], { a: false })).toEqual([])
  expect(openOrders([o('a'), o('x', true)], { x: true })).toEqual(['a', 'x'])
  expect(openOrders([], { a: true })).toEqual([])
})

test('deployedSession: -s がなければテーマの既定の名前になる', () => {
  expect(deployedSession('shogun-deploy -n 3')).toBe('shogun')
  expect(deployedSession('shogun-deploy --theme britannia')).toBe('britannia')
  expect(deployedSession('shogun-deploy --theme shogun')).toBe('shogun')
  expect(deployedSession('shogun-deploy --theme britannia -s geass')).toBe('geass')
  expect(deployedSession('ls; bin/shogun-deploy -s war')).toBe('war')
  expect(deployedSession('shogun-status')).toBe(null)
})

test('wordsOf: テーマごとの呼び名を返し、知らないテーマは和風にする', () => {
  expect(wordsOf('britannia')).toEqual({ leader: 'ゼロ', board: '戦略図', orders: '勅命' })
  expect(wordsOf('shogun').leader).toBe('将軍')
  expect(wordsOf(undefined).board).toBe('戦況板')
  expect(wordsOf('unknown').orders).toBe('下命')
})

test('britannia の隊列では、ペインの呼び名がゼロ・戦略図・勅命になる', async ($, on) => {
  const runs: string[][] = []
  on('command.register', () => ({ value: { command: 'shogun-pane' } }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('tool.call', () => ({ result: {} }))
  on('process.run', (_, e) => {
    runs.push(e.argv.map(a => a.replace(/^.*\/bin\//, '')))
    const snap = {
      ...SNAPSHOT,
      session: 'britannia',
      theme: 'britannia',
      dashboard: '# 戦況\n\n## 下命\n【第1陣】A を直す。\n',
    }
    return { value: { exitCode: 0, stdout: JSON.stringify(snap), stderr: '' } }
  })

  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await $.tool.call({ tool: 'Bash', command: 'shogun-deploy --theme britannia' })
  await loaded()
  expect(runs[0]).toEqual(['shogun-status', '-s', 'britannia', '--json'])

  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect(await ui.find({ type: 'Text', text: /ゼロからの依頼/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /戦略図/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: '勅命' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /将軍からの依頼/ })).toBeUndefined()
  expect(await ui.find({ type: 'Text', text: /^● ジェレミア\(karo\)/ })).toBeDefined()
  await ui.unmount()
})

test('quipOf: britannia の名のある者だけが、たまにその人の語調で一言漏らす', () => {
  const slots = Array.from({ length: 60 }, (_, i) => i)
  const said = slots.map(i => quipOf('britannia', 'karo', 'working', i))
  // たまにだけ話す。話すときは名前付きの一言で、同じ slot なら同じ言葉
  expect(said.some(x => x === null)).toBe(true)
  const spoken = said.filter((x): x is string => x !== null)
  expect(spoken.length).toBeGreaterThan(0)
  expect(spoken.length).toBeLessThan(slots.length / 2)
  for (const x of spoken) expect(x).toMatch(/^「.+」$/)
  const at = said.findIndex(x => x !== null)
  expect(quipOf('britannia', 'karo', 'working', at)).toBe(said[at] ?? null)

  for (const i of slots) {
    expect(quipOf('britannia', 'ashigaru1', 'working', i)).toBe(null)
    expect(quipOf('shogun', 'karo', 'working', i)).toBe(null)
    expect(quipOf(undefined, 'karo', 'working', i)).toBe(null)
    expect(quipOf('britannia', 'karo', 'error', i)).toBe(null)
    expect(quipOf('britannia', 'karo', '-', i)).toBe(null)
  }
  const idle = slots.map(i => quipOf('britannia', 'gunshi', 'done', i)).find(x => x !== null)
  expect(idle).toMatch(/^「.+」$/)
  const blocked = slots.map(i => quipOf('britannia', 'shogun', 'blocked', i)).find(x => x !== null)
  expect(blocked).toMatch(/^「.+」$/)
})

test('displayName: テーマの呼び名に ID を括弧で添え、全角を 2 桁として揃える', () => {
  expect(displayName(undefined, 'shogun')).toBe('将軍(shogun)')
  expect(displayName('shogun', 'ashigaru2')).toBe('足軽2(ashigaru2)')
  expect(displayName('britannia', 'karo')).toBe('ジェレミア(karo)')
  expect(displayName('britannia', 'gunshi')).toBe('シュナイゼル(gunshi)')
  expect(displayName('britannia', 'ashigaru1')).toBe('ブリタニア兵1(ashigaru1)')
  expect(displayName('britannia', 'stranger')).toBe('stranger')
  expect(padColumns('ゼロ(shogun)', 14)).toBe('ゼロ(shogun)  ')
  expect(padColumns('long-name', 3)).toBe('long-name')
})

test('session.start を経ずに読み込まれても（/reload-plugins の後）、ペインの中の時計が 5 秒ごとに戦況を読み直させる', async ($, on) => {
  const runs: string[][] = []
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('tool.call', () => ({ result: {} }))
  on('process.run', (_, e) => {
    runs.push(e.argv.map(a => a.replace(/^.*\/bin\//, '')))
    return { value: { exitCode: 0, stdout: JSON.stringify(SNAPSHOT), stderr: '' } }
  })

  await $.tool.call({ tool: 'Bash', command: 'shogun-deploy' })
  await loaded()
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  const before = runs.length
  await ui.advance(4999)
  await loaded()
  expect(runs.length).toBe(before)
  await ui.advance(1)
  await loaded()
  expect(runs.length).toBe(before + 1)
  expect(runs.at(-1)).toEqual(['shogun-status', '-s', 'shogun', '--json'])
  await ui.unmount()
})
