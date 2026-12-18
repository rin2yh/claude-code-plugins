import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { Snapshot } from '../types'

// 殿のセッションに置く戦況ペイン。shogun-status --json を 5 秒ごとに読み、
// 判断待ちの事柄は押すだけで shogun-answer に渡す。

const PANE = 'shogun'
const COMMAND = 'shogun-pane'
const POLL_MS = 5000

const session = atom({ plugin: 'rex-shogun', key: 'session' } as const, null)
const snapshot = atom({ plugin: 'rex-shogun', key: 'snapshot' } as const, null, {
  shape: 'snapshot-1',
})
const error = atom({ plugin: 'rex-shogun', key: 'error' } as const, null)
const answering = atom({ plugin: 'rex-shogun', key: 'answering' } as const, [])

const LABEL = /^[a-z0-9][a-z0-9-]*$/

// shogun-deploy の引数から隊列の名前を取る。-s がなければ既定の shogun
export const deployedSession = (command: string): string | null => {
  const m = /(?:^|[\s;&|/])shogun-deploy\b([^;&|\n]*)/.exec(command)
  const s = m ? /(?:^|\s)-s\s+(\S+)/.exec(m[1] ?? '') : null
  if (!m) return null
  return s?.[1] ?? 'shogun'
}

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

// Rex の program_status の state を、顔ぶれに出す言葉と色にする。知らない値は待機と同じ扱い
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

async function refresh($: EngineInterface) {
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
  await refresh($)
}

// pick は選択肢の番号、または殿が書いた一言。
// 押した時点でペインから消し（楽観的更新）、伝えられなければ戻して知らせる
async function answer($: EngineInterface, target: string, id: string, pick: number | string) {
  if (typeof pick === 'string' && !pick.trim()) return
  if ((await read($, answering)).includes(id)) return
  const how = typeof pick === 'number' ? [String(pick)] : ['--text', pick]
  await update($, answering, ids => [...ids, id])
  const done = () => update($, answering, ids => ids.filter(x => x !== id))
  const ran = await $.process.run([`${$.plugin.root}/bin/shogun-answer`, '-s', target, id, ...how])
  const said = (ran.stdout + ran.stderr).trim()
  if (ran.exitCode === 0) {
    $.ui.toast(`下知を伝えた: ${said}`)
    // 答えた記録が載った戦況を読んでから外す。先に外すと古い戦況で一瞬戻る
    await refresh($)
    await done()
  } else {
    $.ui.toast(`伝えられなかった: ${said}`)
    await done()
    await refresh($)
  }
}

export const register: Register = on => {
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
  }).catch(($, e, next) => next(e))

  on('tool.call', { tool: 'Bash' }, async ($, e, next) => {
    const ran = await next(e)
    const target = deployedSession(e.command)
    if (target && LABEL.test(target) && ran.deny === undefined && ran.isError !== true) {
      await show($, target)
    }
    return ran
  }).catch(($, e, next) => next(e))

  on('ui.close', async ($, e, next) => {
    if (e.id === PANE) await update($, session, () => null)
    return next(e)
  }).catch(($, e, next) => next(e))

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const { Box, Text, Button, Input, Markdown } = $.ui.resolve(e)
    const target = await read($, session)
    const snap = await read($, snapshot)
    const failed = await read($, error)
    const hidden = await read($, answering)
    const decisions = snap?.decisions.filter(d => !hidden.includes(d.id)) ?? []
    // shogun-ask を通さず確認ダイアログで止まっている者。押しても答えられないので、場所だけ知らせる
    const blocked = snap?.agents.filter(a => a.state === 'up' && a.activity === 'blocked') ?? []

    return (
      <Box flexDirection="column">
        {failed && <Text color="red">{failed}</Text>}
        {!snap && !failed && <Text dimColor>{target ?? '-'} の戦況を読んでいる…</Text>}
        {snap && (
          <Box flexDirection="column">
            <Text bold>判断・依頼</Text>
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
            {decisions.map(d => (
              <Box flexDirection="column" marginBottom={1}>
                <Text>
                  <Text color={d.kind === 'request' ? 'cyan' : 'yellow'}>{d.kind === 'request' ? '【依頼】' : '【判断】'}</Text>
                  {d.question} <Text dimColor>（{d.from}）</Text>
                </Text>
                <Box flexDirection="row" flexWrap="wrap" gap={1}>
                  {d.options.map((o, i) => (
                    <Button key={`${d.id}-${i + 1}`} onPress={() => answer($, snap.session, d.id, i + 1)}>
                      {`${i + 1}. ${o}`}
                    </Button>
                  ))}
                </Box>
                <Input
                  key={`${d.id}-text`}
                  placeholder="一言で返す（Enter で送る）"
                  submitLabel="送る"
                  onSubmit={v => answer($, snap.session, d.id, v)}
                />
              </Box>
            ))}

            <Text bold>顔ぶれ</Text>
            {snap.agents.map(a => {
              const act = a.state === 'up' ? activityLabel(a.activity) : null
              return (
                <Box flexDirection="column">
                  <Text>
                    <Text color={a.state === 'up' ? 'green' : 'red'}>{a.state === 'up' ? '●' : '○'}</Text>
                    {` ${a.agent.padEnd(10)} `}
                    {act &&
                      (act.color ? (
                        <Text color={act.color}>{`${act.text} `}</Text>
                      ) : (
                        <Text dimColor>{`${act.text} `}</Text>
                      ))}
                    <Text bold={a.unread > 0}>{`未読${a.unread}`}</Text>
                    <Text dimColor>{` ${a.model}${a.max_bloom === '-' ? '' : ` L${a.max_bloom}`}`}</Text>
                  </Text>
                  {act?.color && a.activity_msg && (
                    <Box paddingLeft={2}>
                      <Text dimColor wrap="truncate-end">
                        {a.activity_msg}
                      </Text>
                    </Box>
                  )}
                </Box>
              )
            })}

            <Text bold>戦況板</Text>
            <Box overflowY="scroll" flexDirection="column">
              <Markdown text={tablesToLists(snap.dashboard)} />
            </Box>
          </Box>
        )}
      </Box>
    )
  })
}
