import type { ClientModule } from 'claude-code'

// 戦況ペインに置く見えない時計。5 秒ごとに hooks モジュールへ 'tick' を送り、戦況を読み直させる。
// hooks モジュールの $.clock.every は /reload-plugins で止まり、始め直す手がかりもないが、
// この時計はペインに描かれているあいだ動き、読み直しの後もペインが描き直されたところで始まり直す
const POLL_MS = 5000

const Ticker: ClientModule<null, true> = (_props, surface) => {
  if (surface.state === undefined) {
    surface.setState(true)
    surface.every(POLL_MS, () => surface.post('tick'))
  }
  return surface.elements.Box({})
}

export default Ticker
