import type { EngineInterface, Register, RenderSurface } from 'claude-code'
import { atom, read, update } from 'claude-code'

import type { Decision, Snapshot } from '../types'
import { registerReset } from './reset'

// 殿のセッションに置く戦況ペイン。shogun-status --json を 5 秒ごとに読み、
// 判断待ちの事柄は押すだけで shogun-answer に渡す。

const PANE = 'shogun'
const COMMAND = 'shogun-pane'
const POLL_MS = 5000
// 新しい依頼の入力欄は、ふだん 1 行で場所を取らず、書いた文が端に届いたら折り返す分だけ伸ばす
const ORDER_MAX_ROWS = 5
// 入力欄の枠（2）・左右の余白（2）・›と間（2）を除いた、Input に与える幅
export const orderWidth = (bodyColumns: number): number => Math.max(12, bodyColumns - 6)
// Input が右に添える案内の桁。1 行のときは「⏎ 送る」、2 行からは「⏎ 送る · \⏎ new line」になり、
// その幅は全行で文から引かれる（端末で測った値に間を足したもの）
const ORDER_HINT_ONE = 8
const ORDER_HINT_MANY = 23

// 全角の文字は端末で 2 桁を取る
const WIDE =
  /[\u1100-\u115F\u2E80-\u303E\u3041-\uA4CF\uAC00-\uD7A3\uF900-\uFAFF\uFE30-\uFE4F\uFF00-\uFF60\uFFE0-\uFFE6]|[\u{1F000}-\u{3FFFD}]/u
const columnsOf = (line: string): number => [...line].reduce((n, c) => n + (WIDE.test(c) ? 2 : 1), 0)

// 入力欄に要る高さ（行）。改行ごと・幅に収まらない分の折り返しを数え、1〜ORDER_MAX_ROWS に収める。
// 足りないと文の頭が上へ流れて見えなくなるので、案内の幅を引いて多めに数える
export const orderRows = (text: string, bodyColumns: number): number => {
  const lines = text.split('\n')
  if (lines.length === 1 && columnsOf(text) <= orderWidth(bodyColumns) - ORDER_HINT_ONE) return 1
  const width = Math.max(10, orderWidth(bodyColumns) - ORDER_HINT_MANY)
  const rows = lines.reduce((n, line) => n + Math.max(1, Math.ceil(columnsOf(line) / width)), 0)
  return Math.min(ORDER_MAX_ROWS, Math.max(1, rows))
}

const session = atom({ plugin: 'rex-shogun', key: 'session' } as const, null)
const snapshot = atom({ plugin: 'rex-shogun', key: 'snapshot' } as const, null, {
  shape: 'snapshot-1',
})
const error = atom({ plugin: 'rex-shogun', key: 'error' } as const, null)
const answering = atom({ plugin: 'rex-shogun', key: 'answering' } as const, [])
const told = atom({ plugin: 'rex-shogun', key: 'told' } as const, [])
const expanded = atom({ plugin: 'rex-shogun', key: 'expanded' } as const, null)
const expandedOrders = atom({ plugin: 'rex-shogun', key: 'expandedOrders' } as const, null)
const showOldOrders = atom({ plugin: 'rex-shogun', key: 'showOldOrders' } as const, false)
const orderDraft = atom({ plugin: 'rex-shogun', key: 'orderDraft' } as const, '')
const orderTyped = atom({ plugin: 'rex-shogun', key: 'orderTyped' } as const, '')

const LABEL = /^[a-z0-9][a-z0-9-]*$/

// shogun-deploy の引数から隊列の名前を取る。-s がなければテーマの既定（britannia なら britannia、ほかは shogun）
export const deployedSession = (command: string): string | null => {
  const m = /(?:^|[\s;&|/])shogun-deploy\b([^;&|\n]*)/.exec(command)
  if (!m) return null
  const args = m[1] ?? ''
  const s = /(?:^|\s)-s\s+(\S+)/.exec(args)
  if (s?.[1]) return s[1]
  return /(?:^|\s)--theme\s+britannia(?:\s|$)/.test(args) ? 'britannia' : 'shogun'
}

// ペインに出す呼び名。隊列のテーマ（shogun-status の theme）ごとに変える。知らないテーマは和風
type Words = { leader: string; board: string; orders: string }
const WORDS: Record<string, Words> = {
  shogun: { leader: '将軍', board: '戦況板', orders: '下命' },
  britannia: { leader: 'ゼロ', board: '戦略図', orders: '勅命' },
}
export const wordsOf = (theme: string | undefined): Words => WORDS[theme ?? ''] ?? WORDS.shogun

// 顔ぶれに出す名前。テーマの呼び名に、書状の宛先に使う ID を括弧で添える（例: ジェレミア(karo)）
const NAMES: Record<string, { fixed: Record<string, string>; ashigaru: string }> = {
  shogun: { fixed: { shogun: '将軍', karo: '家老', gunshi: '軍師' }, ashigaru: '足軽' },
  britannia: { fixed: { shogun: 'ゼロ', karo: 'ジェレミア', gunshi: 'シュナイゼル' }, ashigaru: 'ブリタニア兵' },
}
export const displayName = (theme: string | undefined, agent: string): string => {
  const names = NAMES[theme ?? ''] ?? NAMES.shogun
  const n = /^ashigaru(\d+)$/.exec(agent)?.[1]
  const name = names?.fixed[agent] ?? (n ? `${names?.ashigaru}${n}` : undefined)
  return name ? `${name}(${agent})` : agent
}
// 全角を 2 桁と数えて、width 桁まで空白で埋める
export const padColumns = (text: string, width: number): string =>
  text + ' '.repeat(Math.max(0, width - columnsOf(text)))

const cells = (line: string): string[] =>
  line
    .trim()
    .replace(/^\|/, '')
    .replace(/(?<!\\)\|$/, '')
    .split(/(?<!\\)\|/)
    .map(c => c.trim())

const SEPARATOR = /^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)*\|?\s*$/

// 片付いた行は数だけ出す。状態・判定の列がこの値の行
const SETTLED: Record<string, string> = { 状態: '完了', 判定: '合格' }
const NOTE_MAX = 60

const clip = (text: string): string => {
  const chars = [...text]
  return chars.length > NOTE_MAX ? `${chars.slice(0, NOTE_MAX).join('')}…` : text
}

// 戦況板の表は狭いペインで崩れるので、一行一項目の箇条書きに直す。
// 先頭の列を太字に、最後の列（メモ・指摘）は短く切ってコロンの後ろに置く。
// 完了・合格の行は省き、何件あったかだけ書く
export const tablesToLists = (markdown: string): string => {
  const lines = markdown.split('\n')
  const out: string[] = []
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? ''
    if (!line.trim().startsWith('|') || !SEPARATOR.test(lines[i + 1] ?? '')) {
      out.push(line)
      continue
    }
    const header = cells(line)
    const col = header.findIndex(h => h in SETTLED)
    const settledValue = col >= 0 ? SETTLED[header[col] ?? ''] : undefined
    let settled = 0
    for (i += 2; i < lines.length && (lines[i] ?? '').trim().startsWith('|'); i++) {
      const row = cells(lines[i] ?? '')
      if (settledValue && row[col] === settledValue) {
        settled++
        continue
      }
      const [head, ...rest] = row
      const note = rest.length > 1 ? (rest.pop() ?? '') : ''
      const middle = rest.filter(c => c !== '').join(' · ')
      out.push(`- **${head || '-'}**${middle ? ` ${middle}` : ''}${note ? `: ${clip(note)}` : ''}`)
    }
    if (settled > 0) out.push(`- ほか${settledValue} ${settled} 件`)
    i--
  }
  return out.join('\n')
}

// standing は【常設】【運用】のように、片付くことのない決まりごと
export type Order = { name: string; done: boolean; standing: boolean; items: string[]; notes: string[] }

const STANDING = /^(常設|運用)/
const quiet = (o: Order): boolean => o.done || o.standing

const OPEN = '（(「『[【'
const CLOSE = '）)」』]】'

// 括弧の外にある区切りでだけ切る
const splitTop = (text: string, sep: RegExp): string[] => {
  const parts: string[] = []
  let depth = 0
  let cur = ''
  for (const ch of text) {
    if (OPEN.includes(ch)) depth++
    if (CLOSE.includes(ch)) depth = Math.max(0, depth - 1)
    if (depth === 0 && sep.test(ch)) {
      parts.push(cur)
      cur = ''
    } else {
      cur += ch
    }
  }
  parts.push(cur)
  return parts.map(p => p.trim()).filter(p => p !== '')
}

// 「【第3陣】A、B、C。条件。」を、やること（A・B・C）と添え書き（条件）に分ける。
// (1) (2) と番号が振ってあれば番号で分ける
const parseOrder = (name: string, body: string): Order => {
  const [first = '', ...notes] = splitTop(body, /[。]/)
  const numbered = first
    .split(/\s*[(（]\d+[)）]\s*/)
    .map(x => x.trim())
    .filter(x => x !== '')
  const items = /[(（]1[)）]/.test(first) ? numbered : splitTop(first, /[、]/)
  return { name: name.replace(DONE_SUFFIX, ''), done: isDone(name, body), standing: STANDING.test(name), items, notes }
}

const DONE_SUFFIX = /[・:：\s]*(完了|済み?|見送り|取り下げ|中止)$/

// 陣が片付いたか。【第3陣・完了】のように名に印があるか、本文の頭が ✓ か、
// 本文に「（完了・マージ済み）」のような括弧書きの印があれば片付いたとみなす
const isDone = (name: string, body: string): boolean =>
  /完了/.test(name) || DONE_SUFFIX.test(name) || /^\s*[✓✔✅]/.test(body) || /[(（]\s*完了/.test(body)

// 完了した陣は先頭（新しい方）から keep 件だけ残し、残りは件数にする。進行中の陣はすべて残す。
// 常設・運用の決まりごとは陣と混ぜず standing に分ける（進行中の陣のようにずっと目立たせない）
export const foldOrders = (orders: Order[], keep = 3): { shown: Order[]; hidden: number; standing: Order[] } => {
  let done = 0
  const standing = orders.filter(o => o.standing && !o.done)
  const rest = orders.filter(o => !standing.includes(o))
  const shown = rest.filter(o => !o.done || ++done <= keep)
  return { shown, hidden: rest.length - shown.length, standing }
}

// 【常設】が何行もあるように名前が重なると、開け閉めとボタンが混ざるので、2 つ目から「常設 2」と番号を振る
const numberDuplicates = () => {
  const seen = new Map<string, number>()
  return (o: Order): Order => {
    const n = (seen.get(o.name) ?? 0) + 1
    seen.set(o.name, n)
    return n === 1 ? o : { ...o, name: `${o.name} ${n}` }
  }
}

// 戦況板の「## 下命」を陣ごとに切り出す。【…】で始まる行が 1 つもなければ切り出さない。
// 残り（rest）からは下命の節と、ペインの見出しと重なる先頭の「# 戦況」を除く
export const splitOrders = (markdown: string): { orders: Order[] | null; rest: string } => {
  const lines = markdown.split('\n')
  const start = lines.findIndex(l => /^##\s*下命\s*$/.test(l))
  const drop = (ls: string[]) => (/^#\s*戦況\s*$/.test(ls[0] ?? '') ? ls.slice(1) : ls)
  if (start < 0) return { orders: null, rest: drop(lines).join('\n') }
  let end = lines.findIndex((l, i) => i > start && /^#{1,2}\s/.test(l))
  if (end < 0) end = lines.length
  const orders = lines
    .slice(start + 1, end)
    .map(l => /^\s*【([^】]+)】(.*)$/.exec(l))
    .filter((m): m is RegExpExecArray => m !== null)
    .map(m => parseOrder(m[1] ?? '', m[2] ?? ''))
    .map(numberDuplicates())
  if (orders.length === 0) return { orders: null, rest: drop(lines).join('\n') }
  return { orders, rest: drop([...lines.slice(0, start), ...lines.slice(end)]).join('\n') }
}

// Rex の program_status の state を、顔ぶれに出す言葉と色にする。知らない値は待機と同じ扱い
// 名のある者が顔ぶれでたまに漏らす一言。テーマ → 役 → 動作状態（working / blocked / idle）。
// 作品のセリフは引かず、その人物の語調で書いた短い言葉だけを置く
type Quips = Partial<Record<'working' | 'blocked' | 'idle', string[]>>
const QUIPS: Record<string, Record<string, Quips>> = {
  britannia: {
    shogun: {
      working: ['ゼロとして、世界の明日を守る', 'この仮面に誓った約束は、違えない', 'ゼロは死なない。役目がある限り'],
      blocked: ['ここは君が決めてくれ、ルルーシュ', 'ルルーシュ、君ならどうする'],
      idle: ['世界はまだ、ゼロを必要としている', '次の命を待とう。君の騎士として'],
    },
    karo: {
      working: ['この忠義、存分に果たさせていただく！', '兵どもよ、陛下のために！', 'ご覧あれ、これぞ忠義の働き！'],
      blocked: ['しばし、陛下のご裁可を賜りたく！', '忠義ゆえに、ここは伺わねばならぬ'],
      idle: ['陛下、次なるご命令を！', '忠義に休みなど要らぬ！'],
    },
    gunshi: {
      working: ['興味深い盤面だね', '道筋はもう見えているよ', '少し、駒を動かしてみようか'],
      blocked: ['ここは陛下に委ねるべきだろう', '私が決めることではないね'],
      idle: ['さて、次の一手を待とうか', 'ゼロに仕える。それが今の私の役目だよ'],
    },
  },
}
// 一言を出す間隔（ミリ秒）と、その間に口を開く割合（1 / QUIP_ODDS）
export const QUIP_SLOT_MS = 2 * 60 * 1000
const QUIP_ODDS = 3

const hash = (text: string): number => [...text].reduce((h, c) => (h * 31 + (c.codePointAt(0) ?? 0)) >>> 0, 7)

// slot は時刻を QUIP_SLOT_MS で割った番号。同じ slot の間は同じ一言を出し、たいていの slot は黙る。
// 名のない者（足軽）、知らないテーマ、エラーや状態の読めないときは黙る
export const quipOf = (
  theme: string | undefined,
  agent: string,
  activity: string | undefined,
  slot: number,
): string | null => {
  const mood =
    activity === 'working' || activity === 'blocked'
      ? activity
      : activity === 'idle' || activity === 'done'
        ? 'idle'
        : null
  const lines = mood ? QUIPS[theme ?? '']?.[agent]?.[mood] : undefined
  if (!lines || lines.length === 0) return null
  const h = hash(`${agent}:${slot}`)
  if (h % QUIP_ODDS !== 0) return null
  const line = lines[Math.floor(h / QUIP_ODDS) % lines.length]
  return line ? `「${line}」` : null
}

export const activityLabel = (activity: string | undefined): { text: string; color?: string } | null => {
  switch (activity) {
    case undefined:
    case '-':
    case '':
      return null
    case 'working':
      return { text: '作業中', color: 'yellow' }
    case 'blocked':
      return { text: '確認待ち', color: 'magenta' }
    case 'error':
      return { text: 'エラー', color: 'red' }
    default:
      return { text: '待機' }
  }
}

// 開いている陣。進行中の陣は既定で先頭の一つだけ開き、完了した陣は既定で畳む。
// 殿が開け閉めした陣はその通りにする（いくつ開いてもよい）
export const openOrders = (orders: Order[], toggled: Record<string, boolean> | null): string[] => {
  const first = orders.find(o => !o.done && !o.standing)?.name
  return orders.filter(o => toggled?.[o.name] ?? o.name === first).map(o => o.name)
}

// 将軍からの判断・依頼は一度に一件だけ開く。null なら先頭を開き、'' なら全部畳む。
// 開いていた件が片付いて消えたら、先頭を開く
export const openDecision = (ids: string[], chosen: string | null): string | null => {
  if (chosen === '') return null
  return chosen !== null && ids.includes(chosen) ? chosen : (ids[0] ?? null)
}

// 判断・依頼の問いを見出しの一行と本文に分ける。将軍がコマンドの出力ごと問いに貼ると数十行になり、
// 選択肢と入力欄が画面の外に押し出されて答えられなくなるので、本文は先頭の limit 行だけ見せる
export const splitQuestion = (question: string, limit = 6): { title: string; body: string[]; hidden: number } => {
  const lines = question.split('\n').map(l => l.trimEnd())
  const at = lines.findIndex(l => l.trim() !== '')
  const title = at < 0 ? '' : (lines[at] ?? '').trim()
  const rest = at < 0 ? [] : lines.slice(at + 1)
  while (rest.length > 0 && rest[rest.length - 1] === '') rest.pop()
  while (rest.length > 0 && rest[0] === '') rest.shift()
  return { title, body: rest.slice(0, limit), hidden: Math.max(0, rest.length - limit) }
}

// コマンドのボタンに出す名前。複数行の塊は一行目と残りの行数だけにする
export const commandLabel = (command: string): string => {
  const [first = '', ...more] = command.split('\n')
  return more.length > 0 ? `${first} …（ほか ${more.length} 行）` : first
}

// 文中のコマンドを拾う。``` で囲んだ塊はまるごと一つ、`…` は一つずつ。同じものは一度だけ
export const commandsIn = (text: string): string[] => {
  const found: string[] = []
  const rest = text.replace(/```[^\n]*\n([\s\S]*?)```/g, (_, body: string) => {
    found.push(body.trim())
    return ''
  })
  for (const m of rest.matchAll(/`([^`\n]+)`/g)) found.push((m[1] ?? '').trim())
  return [...new Set(found.filter(c => c !== ''))]
}

async function copy($: EngineInterface, text: string, surface: RenderSurface) {
  const r = await $.ui.copy({ text, surface })
  $.ui.toast(r.isCopied ? `写した: ${text}` : `写せなかった（${r.reason}）`)
}

async function toggle($: EngineInterface, id: string, isOpen: boolean) {
  await update($, expanded, () => (isOpen ? '' : id))
}

async function toggleOldOrders($: EngineInterface) {
  await update($, showOldOrders, prev => !prev)
}

async function toggleOrder($: EngineInterface, name: string, isOpen: boolean) {
  await update($, expandedOrders, prev => ({ ...(prev ?? {}), [name]: !isOpen }))
}

// 読み込み中に次の周期が来ても重ねて走らせない（遅い回が積み重なってペインが止まるのを防ぐ）
let refreshing = false

async function refresh($: EngineInterface) {
  if (refreshing) return
  refreshing = true
  try {
    await load($)
  } finally {
    refreshing = false
  }
}

async function load($: EngineInterface) {
  const target = await read($, session)
  if (!target) return
  const ran = await $.process.run([`${$.plugin.root}/bin/shogun-status`, '-s', target, '--json'], {
    timeoutMs: 15000,
  })
  if (ran.exitCode !== 0) {
    await update($, error, () => ran.stderr.trim() || `shogun-status exited ${ran.exitCode}`)
    return
  }
  try {
    const parsed = JSON.parse(ran.stdout) as Snapshot
    await update($, snapshot, () => parsed)
    await update($, error, () => null)
  } catch {
    await update($, error, () => 'shogun-status --json returned something unreadable')
  }
}

async function show($: EngineInterface, target: string) {
  await update($, session, () => target)
  await update($, snapshot, () => null)
  await update($, error, () => null)
  await $.ui.open({ id: PANE, title: `戦況 ${target} (beta)` })
  // 読み込みは待たない。ペインは先に開き、読めたところで描き直す
  void refresh($)
}

// pick は選択肢の番号、または殿が書いた一言。
// 押した時点でペインから消し（楽観的更新）、伝えられなければ戻して知らせる
async function answer($: EngineInterface, target: string, d: Decision, pick: number | string) {
  const id = d.id
  if (typeof pick === 'string' && !pick.trim()) return
  if ((await read($, answering)).includes(id)) return
  const how = typeof pick === 'number' ? [String(pick)] : ['--text', pick]
  await update($, answering, ids => [...ids, id])
  const done = () => update($, answering, ids => ids.filter(x => x !== id))
  const ran = await $.process.run([`${$.plugin.root}/bin/shogun-answer`, '-s', target, id, ...how])
  const said = (ran.stdout + ran.stderr).trim()
  if (ran.exitCode === 0) {
    $.ui.toast(`下知を伝えた: ${said}`)
    const chosen = typeof pick === 'number' ? (d.options[pick - 1] ?? String(pick)) : pick
    const kind = d.kind === 'request' ? '依頼' : '判断'
    await update($, told, xs => [
      ...xs,
      `${kind}「${d.question}」に「${chosen}」と答えた（${d.from} へ書状で伝え済み）`,
    ])
    // 答えた記録が載った戦況を読んでから外す。先に外すと古い戦況で一瞬戻る
    await refresh($)
    await done()
  } else {
    $.ui.toast(`伝えられなかった: ${said}`)
    await done()
    await refresh($)
  }
}

// 殿の新しい依頼を shogun-order で将軍へ送る。
// Enter の時点で入力欄を空にし（楽観的更新）、送り終わりを待たずに次の依頼を書ける。
// 伝えられなければ、その文を入力欄に戻して知らせる
async function order($: EngineInterface, target: string, text: string) {
  if (!text.trim()) return
  await update($, orderDraft, () => '')
  await update($, orderTyped, () => '')
  const ran = await $.process.run([`${$.plugin.root}/bin/shogun-order`, '-s', target, '--', text])
  const said = (ran.stdout + ran.stderr).trim()
  if (ran.exitCode === 0) {
    $.ui.toast(`依頼を伝えた: ${said}`)
    await update($, told, xs => [...xs, `新しい依頼「${text.trim()}」を送った（shogun へ書状で伝え済み）`])
  } else {
    $.ui.toast(`伝えられなかった（入力欄に戻した）: ${said}`)
    await update($, orderDraft, () => text)
    await update($, orderTyped, () => text)
  }
  await refresh($)
}

export const register: Register = on => {
  registerReset(on)

  on('session.start', async ($, e, next) => {
    await $.command.register({
      name: COMMAND,
      description: '[beta] rex-shogun の戦況ペインを開閉する（引数で隊列の名前）',
    })
    $.clock.every(POLL_MS, () => refresh($))
    const kept = await read($, session)
    if (kept) void $.ui.open({ id: PANE, title: `戦況 ${kept} (beta)` })
    return next(e)
  })

  // 引数なし: 開いていれば閉じ、閉じていれば前回か既定の隊列で開く。引数あり: その隊列で開く
  on('command.run', { command: COMMAND }, async ($, e) => {
    const arg = e.args.trim()
    const current = await read($, session)
    if (!arg && current) {
      await $.ui.close({ id: PANE })
      return { text: '戦況ペインを閉じた。' }
    }
    const target = arg || (await $.env.get('SHOGUN_SESSION')) || 'shogun'
    if (!LABEL.test(target)) return { text: `隊列の名前は [a-z0-9][a-z0-9-]* で: ${target}` }
    await show($, target)
    return { text: `戦況ペインを開いた: ${target}` }
  }).catch((_$, e, next) => next(e))

  on('tool.call', { tool: 'Bash' }, async ($, e, next) => {
    const ran = await next(e)
    const target = deployedSession(e.command)
    if (target && LABEL.test(target) && ran.deny === undefined && ran.isError !== true) {
      await show($, target)
    }
    return ran
  }).catch((_$, e, next) => next(e))

  // 戦況ペインで答えたことを、このセッションの Claude にも知らせる。
  // 知らせないと、殿が答え済みの事柄を「将軍に伝えましょうか」と聞き返してくる
  on('prompt.submit', async ($, e, next) => {
    const pending = await read($, told)
    if (pending.length === 0) return next(e)
    await update($, told, () => [])
    const note = [
      '[rex-shogun] 殿が戦況ペインから次のとおり答え・依頼し、将軍へ書状で伝え済み。改めて伝える必要はない。',
      ...pending.map(x => `- ${x}`),
    ].join('\n')
    return next({ ...e, context: [...(e.context ?? []), note] })
  }).catch((_$, e, next) => next(e))

  on('ui.close', async ($, e, next) => {
    if (e.id === PANE) await update($, session, () => null)
    return next(e)
  }).catch((_$, e, next) => next(e))

  // ペインの中の時計（ticker.tsx）が 5 秒ごとに送る合図で戦況を読み直す。
  // session.start で始めた $.clock.every は /reload-plugins で止まるので、ペインが開いているあいだはこちらが頼り
  on('ui.message', async ($, e, next) => {
    if (e.requestId === PANE && e.element === 'ticker') void refresh($)
    return next(e)
  }).catch((_$, e, next) => next(e))

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const elements = $.ui.resolve(e)
    const { Box, Text, Button, Input, Markdown } = elements
    // Client を持たない描画先（VS Code など）では時計を置けないので、session.start の周期に任せる
    const Client = 'Client' in elements ? elements.Client : undefined
    // 節の見出しは罫線に載せて区切る。線は残りの幅に一行だけ見せ、溢れた分は折り返して隠す。
    // 切り詰め（wrap="truncate-end" や "clip"）だと端末は端に … を出すので使わない。
    // 線の Box は幅 0 から伸ばし、見出しは縮めない。でないと長い線に押されて見出しが折り返される
    const heading = (title: string, first = false) => (
      <Box flexDirection="row" marginTop={first ? 0 : 1}>
        <Box flexShrink={0}>
          <Text>
            <Text dimColor>{'── '}</Text>
            <Text bold>{title}</Text>
          </Text>
        </Box>
        <Box flexGrow={1} flexShrink={1} width={0} height={1} overflow="hidden" paddingLeft={1}>
          <Text dimColor>{'─'.repeat(e.props.bodyColumns)}</Text>
        </Box>
      </Box>
    )
    const target = await read($, session)
    const snap = await read($, snapshot)
    const failed = await read($, error)
    const hidden = await read($, answering)
    const draft = await read($, orderDraft)
    const typed = await read($, orderTyped)
    const board = splitOrders(snap?.dashboard ?? '')
    const showOld = await read($, showOldOrders)
    const orders = board.orders && foldOrders(board.orders, showOld ? Infinity : 3)
    const hiddenOld = board.orders ? foldOrders(board.orders).hidden : 0
    const openedOrders = openOrders(
      [...(orders?.shown ?? []), ...(orders?.standing ?? [])],
      await read($, expandedOrders),
    )
    const boardCommands = commandsIn(snap?.dashboard ?? '')
    const words = wordsOf(snap?.theme)
    const quipSlot = Math.floor(Date.now() / QUIP_SLOT_MS)
    const agentNames = new Map((snap?.agents ?? []).map(a => [a.agent, displayName(snap?.theme, a.agent)]))
    const nameWidth = Math.max(10, ...[...agentNames.values()].map(columnsOf))
    const decisions = snap?.decisions.filter(d => !hidden.includes(d.id)) ?? []
    const opened = openDecision(
      decisions.map(d => d.id),
      await read($, expanded),
    )
    // shogun-ask を通さず確認ダイアログで止まっている者。押しても答えられないので、場所だけ知らせる
    const blocked = snap?.agents.filter(a => a.state === 'up' && a.activity === 'blocked') ?? []

    // 下命の一行。畳んだ陣は 1 行、開いた陣は枠で囲んでやることを並べる。
    // 常設・運用の決まりごとは完了の陣と同じく薄く出し、黄色で目立たせない
    const orderRow = (o: Order) =>
      !openedOrders.includes(o.name) ? (
        <Button key={`order-${o.name}-toggle`} onPress={() => toggleOrder($, o.name, false)}>
          <Box>
            {quiet(o) ? (
              <Text dimColor wrap="truncate-end">{`${o.done ? '✓' : '・'} ${o.name}  ${o.items.join('、')}`}</Text>
            ) : (
              <Text wrap="truncate-end">
                {'▸ '}
                <Text bold color="yellow">
                  {o.name}
                </Text>
                {`  ${o.items.join('、')}`}
              </Text>
            )}
          </Box>
        </Button>
      ) : (
        <Box flexDirection="column" borderStyle="round" borderColor={quiet(o) ? 'gray' : 'yellow'} paddingX={1}>
          <Button key={`order-${o.name}-toggle`} onPress={() => toggleOrder($, o.name, true)}>
            <Box>
              {quiet(o) ? (
                <Text dimColor>{`${o.done ? '✓' : '▾'} ${o.name}`}</Text>
              ) : (
                <Text bold color="yellow">{`▾ ${o.name}`}</Text>
              )}
            </Box>
          </Button>
          {o.items.map(item => (
            <Text dimColor={quiet(o)}>{`・${item}`}</Text>
          ))}
          {o.notes.map(note => (
            <Text dimColor>{note}</Text>
          ))}
        </Box>
      )

    return (
      <Box flexDirection="column">
        {Client && <Client key="ticker" module="./ticker.tsx" />}
        {failed && <Text color="red">{failed}</Text>}
        {!snap && !failed && <Text dimColor>{target ?? '-'} の戦況を読んでいる…</Text>}
        {snap && (
          <Box flexDirection="column">
            {/* 殿から将軍へ送る新しい依頼。将軍からの依頼と混ざらないよう、節を分けて一番上に置く */}
            {heading('新しい依頼', true)}
            {/* Input の label は後ろに「:」が付くので、› は Text で前に置く */}
            <Box borderStyle="round" borderColor="cyan" paddingX={1} flexDirection="row" gap={1}>
              <Text color="cyan">›</Text>
              {/* 書いた分だけ高さを伸ばして折り返す。Input は幅（桁）を持つ Box の中でしか折り返さず、
                  幅がないと改行のない長い文は端で … に切られるので、枠・余白・› を除いた幅を与える */}
              <Box width={orderWidth(e.props.bodyColumns)}>
                <Input
                  key="order"
                  rows={orderRows(typed, e.props.bodyColumns)}
                  value={draft}
                  onInput={v => update($, orderTyped, () => v)}
                  placeholder={`${words.leader}に伝えることを書き、Enter で送る`}
                  submitLabel="送る"
                  onSubmit={v => order($, snap.session, v)}
                />
              </Box>
            </Box>

            {heading(`${words.leader}からの依頼${decisions.length > 0 ? ` ${decisions.length} 件` : ''}`)}
            {decisions.length === 0 && blocked.length === 0 && <Text dimColor>なし</Text>}
            {blocked.map(a => (
              <Box flexDirection="column" marginBottom={1}>
                <Text>
                  <Text color="magenta">{`${a.agent} が自分のペインで止まっている`}</Text>
                  <Text dimColor>（そのペインで答える）</Text>
                </Text>
                {a.activity_msg && (
                  <Box paddingLeft={2}>
                    <Text>{a.activity_msg}</Text>
                  </Box>
                )}
              </Box>
            ))}
            {decisions.map(d => {
              const isOpen = d.id === opened
              const q = splitQuestion(d.question)
              return (
                <Box flexDirection="column" marginBottom={isOpen ? 1 : 0}>
                  {/* Box を挟んだ Button はカードとして括弧なしで描かれ、行全体が押せる */}
                  <Button key={`${d.id}-toggle`} onPress={() => toggle($, d.id, isOpen)}>
                    <Box>
                      <Text wrap={isOpen ? 'wrap' : 'truncate-end'}>
                        {isOpen ? '▾ ' : '▸ '}
                        <Text color={d.kind === 'request' ? 'cyan' : 'yellow'}>
                          {d.kind === 'request' ? '【依頼】' : '【判断】'}
                        </Text>
                        {q.title} <Text dimColor>（{d.from}）</Text>
                      </Text>
                    </Box>
                  </Button>
                  {isOpen && (
                    <Box flexDirection="column">
                      {q.body.length > 0 && (
                        <Box flexDirection="column" paddingLeft={2}>
                          {q.body.map(line => (
                            <Text wrap="wrap">{line === '' ? ' ' : line}</Text>
                          ))}
                          {q.hidden > 0 && <Text dimColor>{`…ほか ${q.hidden} 行（${d.from} のペインで見る）`}</Text>}
                        </Box>
                      )}
                      {commandsIn(d.question).map((c, i) => (
                        <Button key={`${d.id}-copy-${i}`} plain onPress={p => copy($, c, p.surface)}>
                          {`⧉ ${commandLabel(c)}`}
                        </Button>
                      ))}
                      <Box flexDirection="row" flexWrap="wrap" columnGap={3}>
                        {d.options.map((o, i) => (
                          // plain で hotkey があると「1: 選択肢」と描かれ、数字キーでも押せる
                          <Button
                            key={`${d.id}-${i + 1}`}
                            plain
                            hotkey={i < 9 ? String(i + 1) : undefined}
                            onPress={() => answer($, snap.session, d, i + 1)}
                          >
                            {i < 9 ? o : `${i + 1}: ${o}`}
                          </Button>
                        ))}
                      </Box>
                      <Box
                        borderStyle="round"
                        borderColor={d.kind === 'request' ? 'cyan' : 'yellow'}
                        paddingX={1}
                        flexDirection="row"
                        gap={1}
                      >
                        <Text color={d.kind === 'request' ? 'cyan' : 'yellow'}>›</Text>
                        <Input
                          key={`${d.id}-text`}
                          placeholder="一言で返す（Enter で送る）"
                          submitLabel="送る"
                          onSubmit={v => answer($, snap.session, d, v)}
                        />
                      </Box>
                    </Box>
                  )}
                </Box>
              )
            })}

            {heading('顔ぶれ')}
            {snap.agents.map(a => {
              const act = a.state === 'up' ? activityLabel(a.activity) : null
              const quip = a.state === 'up' ? quipOf(snap.theme, a.agent, a.activity, quipSlot) : null
              return (
                <Box flexDirection="column">
                  <Box flexDirection="row" flexWrap="wrap">
                    <Box flexShrink={0}>
                      <Text>
                        <Text color={a.state === 'up' ? 'green' : 'red'}>{a.state === 'up' ? '●' : '○'}</Text>
                        {` ${padColumns(agentNames.get(a.agent) ?? a.agent, nameWidth)} `}
                        {act &&
                          (act.color ? (
                            <Text color={act.color}>{`${act.text} `}</Text>
                          ) : (
                            <Text dimColor>{`${act.text} `}</Text>
                          ))}
                        <Text bold={a.unread > 0}>{`未読${a.unread}`}</Text>
                        <Text dimColor>{` ${a.model}`}</Text>
                      </Text>
                    </Box>
                    {act?.color && a.activity_msg && (
                      // 右横に 24 桁取れなければ次の行に回る
                      <Box flexGrow={1} flexShrink={1} width={24} paddingLeft={2}>
                        <Text dimColor wrap="truncate-end">
                          {a.activity_msg}
                        </Text>
                      </Box>
                    )}
                  </Box>
                  {quip && (
                    <Box paddingLeft={2}>
                      <Text italic color="magenta" wrap="truncate-end">
                        {quip}
                      </Text>
                    </Box>
                  )}
                </Box>
              )
            })}

            {heading(words.board)}
            <Box overflowY="scroll" flexDirection="column">
              {orders && (
                <Box flexDirection="column" marginBottom={1}>
                  <Text bold>{words.orders}</Text>
                  {orders.shown.map(orderRow)}
                  {hiddenOld > 0 && (
                    <Button key="orders-old-toggle" onPress={() => toggleOldOrders($)}>
                      <Box>
                        <Text dimColor>
                          {showOld ? `▾ 古い完了 ${hiddenOld} 陣を畳む` : `▸ ほか完了 ${hiddenOld} 陣（押すと見る）`}
                        </Text>
                      </Box>
                    </Button>
                  )}
                </Box>
              )}
              {orders && orders.standing.length > 0 && (
                <Box flexDirection="column" marginBottom={1}>
                  <Text bold>常設の方針</Text>
                  {orders.standing.map(orderRow)}
                </Box>
              )}
              <Markdown text={tablesToLists(board.rest)} />
              {boardCommands.length > 0 && (
                <Box flexDirection="column" marginTop={1}>
                  <Text bold>コマンド（押すと写す）</Text>
                  {boardCommands.map((c, i) => (
                    <Button key={`board-copy-${i}`} plain onPress={p => copy($, c, p.surface)}>
                      {`⧉ ${c}`}
                    </Button>
                  ))}
                </Box>
              )}
            </Box>
          </Box>
        )}
      </Box>
    )
  })
}
