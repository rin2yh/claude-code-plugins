# rex-shogun

[multi-agent-shogun](https://github.com/yohey-w/multi-agent-shogun) の階層構成を、tmux の代わりに Rex で動かすプラグインです。将軍・家老・軍師・足軽の Claude Code を 1 つの Rex セッションに並べ、書状（inbox）でやり取りさせます。

## 必要なもの

- Rex（`rex` コマンド）
- `jq`
- Claude Code で信頼済みの作業ディレクトリ。未信頼だと、全員の起動時に確認画面が出ます
- 軍師は検分でテストや lint を流し、足軽は作業でコマンドを使います。確認画面で止まらないよう、`-- --permission-mode acceptEdits` や allow の設定を作業に合わせてください

## インストール

```
/plugin marketplace add rin2yh/claude-code-plugins
/plugin install rex-shogun@rin2yh-plugins
```

## 使い方

```
/rex-shogun:deploy -n 3                                  # 将軍・家老・軍師・足軽 3 人で出陣
/rex-shogun:deploy -n 3 -m opus,sonnet,haiku --gunshi-model opus   # モデルを役ごとに固定
/rex-shogun:deploy -n 2 --no-gunshi                      # 軍師を置かない
/rex-shogun:status                                       # 顔ぶれ・生死・未読数・戦況板
/rex-shogun:update --reread                              # 最新版にし、動いている隊列に読み込ませる
/rex-shogun:retreat --purge                              # セッションを終え、書状と戦況板も消す
```

出陣したら、Rex の `honjin` ウィンドウにいる将軍に指示を出します。

## 戦況ペイン（ベータ版）

> ベータ版です。表示や `shogun-ask` / `shogun-answer` の仕様は変わることがあります。

`/rex-shogun:deploy` で出陣すると、出陣を命じた殿のセッションの横に戦況ペインが開きます。5 秒ごとに `shogun-status --json` を読み、次の内容を表示します。

- 新しい依頼: 一番上の入力欄に書いて Enter を押すと、殿からの新しい依頼として将軍に書状が届きます（`shogun-order`）
- 将軍からの依頼: 将軍が `shogun-ask` で載せた問い（判断）と、`shogun-ask --request` で載せた作業の頼み（依頼）。一度に開くのは一件だけで、ほかは一行に畳まれ、`▸` を押すと開きます。選択肢のボタンを押すか入力欄に一言書いて送ると、答えが `tono`（殿）からの書状として将軍に届きます。確認ダイアログで止まっている者がいれば、その問いも出します（答えはその者のペインで）。ペインで答えた内容は、殿が次に話しかけたとき、このセッションの Claude にも添えて知らせます
- 顔ぶれ: 生死・動作状態（作業中・確認待ち・待機など、作業中は内容も）・未読数・モデル・`MAX_BLOOM`
- 戦況板: `dashboard.md` の中身。下命は陣ごとに分け、進行中の陣は枠で囲んでやることを並べ、完了した陣は 1 行に畳む。表は箇条書きにし、完了・合格の行は件数だけ、メモは 60 字で切る

`/shogun-pane` で開閉できます。`/shogun-pane ikusa` のように名前を渡すと、その隊列を表示します。名前を省いて開くと `SHOGUN_SESSION`、それもなければ `shogun` を表示します。

選択肢に収まらない判断は、`honjin` の将軍に直接話しかけてください。

## 役割

| 役 | 仕事 | やらないこと |
|---|---|---|
| 将軍（shogun） | 殿（人間）の依頼を目的にまとめて家老へ下命し、結果を殿に伝える。殿の判断が要る事柄を戦況ペインに載せる | 実装、軍師や足軽との直接のやり取り |
| 家老（karo） | 下命の分解、難易度付け、割り振り、合否の最終判断、戦況板の管理 | 実装。軍師がいるときは深い調査と検分も軍師に任せる |
| 軍師（gunshi） | 分析・設計・評価・分解案（L4〜L6 の考える仕事）と、足軽の成果の検分 | 実装、足軽への指示、将軍への直接報告 |
| 足軽（ashigaru1〜8） | 任務の実行と、完了条件の確認 | 担当範囲の外の変更、戦況板の編集 |

指示と報告は次のように流れます。

```
殿 ─ 将軍 ⇄ 家老 ⇄ 軍師
              │      ▲
              ▼      │ 完了報告（検分の依頼）
             足軽 ───┘
```

- 家老は、調査や設計が要る下命をまず軍師に頼み、その策をもとに任務を分けます
- 足軽は完了報告を軍師に送ります。軍師が検分して合否を家老に返し、家老が完了にするか差し戻すかを決めます
- `--no-gunshi` で出陣すると、足軽は家老に報告し、家老が検分まで行います

## 出陣のオプション

| オプション | 内容 |
|---|---|
| `-n N` | 足軽の人数（1〜8、既定 3） |
| `-s SESSION` | Rex のセッション名（既定 `shogun`） |
| `-m MODELS` | 足軽のモデル。1 つなら全員に、複数なら人数分をカンマ区切りで並べる。`モデル:上限` で任せる難易度の上限も指定できる |
| `--shogun-model M` / `--karo-model M` / `--gunshi-model M` | 将軍・家老・軍師のモデル |
| `--no-gunshi` | 軍師を置かない |
| `-- ARGS...` | 以降を各 `claude` にそのまま渡す（例: `-- --permission-mode acceptEdits`） |

モデルを指定しない役は、Claude Code の既定のモデルで動きます。

## 難易度と足軽の選び方

家老は任務に Bloom の分類で難易度 L1〜L6 を付けます。

| レベル | 内容 |
|---|---|
| L1 記憶 / L2 理解 / L3 応用 | 探す・要約する・手順のある作業 |
| L4 分析 / L5 評価 / L6 創造 | 原因調査・比較・新しい設計 |

成果物が判断材料だけの任務は軍師に、ファイルを変える任務は足軽に渡します。足軽は、難易度の上限（`MAX_BLOOM`）がその任務以上の者のうち、いちばん軽いモデルの空いている足軽を選びます。上限の既定は haiku=3、sonnet=5、opus とその他=6 で、`-m sonnet:4` のように上書きできます。

## Rex 上の配置

| ウィンドウ | ブロック |
|---|---|
| `honjin` | 将軍 |
| `jinchi` | 左に家老と軍師、右に足軽を縦に並べる |

ブロックのラベルは `shogun` / `karo` / `gunshi` / `ashigaruN` です。

## 書状の届け方

- 書状は `${XDG_STATE_HOME:-~/.local/state}/rex-shogun/<session>/inbox/<宛先>/` にファイルとして置かれます
- `shogun-send` は、宛先の入力欄が空なら通知文を貼り付けて Enter を押し、宛先を起こします。見張り用の常駐プロセスはありません
- 宛先が確認画面を出しているときや、入力欄に打ちかけの文字があるときは通知を見送ります
- 見送った通知は、裏で 30 秒おきに 10 回まで打ち直します。宛先のターン終了時（Stop フック）と次のプロンプト送信時（UserPromptSubmit フック）にも、未読があると知らせます
- 同じ宛先への通知は、宛先ごとのロックで 1 通ずつ順に行います
- 戦況板は `<session>/dashboard.md` です。家老が書き、軍師は検分の結果だけを書き足します
- 殿の判断待ちは `<session>/decisions/<ID>.json` です。答えると `answer` が埋まり、ペインから消えます

## セッション名が変わったとき

- 出陣時に Rex のセッション ID を `<session>/session_id` に記録し、`shogun-send`・`shogun-status`・`shogun-retreat` はラベルではなくこの ID でセッションを探します。セッション名が変わっても書状は届きます
- `session_id` がない隊列（この仕組みより前に出陣した隊列）では、隊列の中から呼ばれたときは自分のブロックのセッションを、それ以外はラベルで引いたセッションを記録します
- 記録した ID のセッションがなければ、同じ名前の別セッションは拾わずに「見つからない」と出して終了コード 1 で終わります。`shogun-send` は書状を inbox に置いたうえで、通知していないことを伝えます
- セッション名が出陣時の名前と違っていれば、`shogun-send`・`shogun-status`・`shogun-retreat` と Stop フック・SessionStart フックが元の名前に戻し、`<session>/session.log` に時刻・旧ラベル・呼び出し元・結果を残します
- 同じ名前を別のセッションが使っているときは戻さず、警告とログだけを残します
- 名前を変えたままにしたいときは、環境変数 `SHOGUN_KEEP_LABEL=1` を設定します
- 各エージェントには、SessionStart フックが「セッション名を変えない」と伝えます

## 文脈が増えたとき

- 隊列の者は、ターンを終えて待機になるたびに文脈の使用率を確かめます。50% を超えていれば、次の順で会話を空にして続けます
  1. 引き継ぎを `<session>/handoff/<名前>.md` に書くよう頼む。書く内容は、役割、抱えている任務と進み具合、次の一手、返事を待っている書状や判断、気をつけること
  2. 引き継ぎが書かれたら `/clear` を打つ
  3. 役割（`rex-shogun:shogun` スキル）、引き継ぎ、戦況板、未読の書状を読み直して続きを進めるよう頼む
- 引き継ぎが書かれなかったときは会話を空にせず、使用率がさらに 10% 増えるまで頼み直しません
- 割合は環境変数 `SHOGUN_RESET_PERCENT` で変えられます。`0` にすると止まります
- 自動の要約（compact）や手で打った `/clear` の後には、SessionStart フックが役割と引き継ぎのありかを伝えます
- 殿のセッションでは何もしません

## コマンド

| コマンド | 内容 |
|---|---|
| `shogun-deploy` | 出陣。`/rex-shogun:deploy` から呼ばれる |
| `shogun-status [--json]` | 顔ぶれ・生死・動作状態・未読数・モデル・`MAX_BLOOM` を表示する。動作状態は Claude Code が Rex に知らせている値（`program_status`）。`--json` では判断待ち・最近の書状・戦況板も出す |
| `shogun-retreat [--purge]` | セッションを終える。`--purge` で状態も消す |
| `shogun-reload [--reread [伝えること]]` | 隊列の全員と呼び出したペインに `/reload-plugins` を打つ。待機になった者から打つ。`--reread` で手引きの読み直しも打つ。`/rex-shogun:update` から呼ばれる |
| `shogun-send <宛先> <本文>` | 書状を送る（隊列の中で使う） |
| `shogun-inbox` | 自分宛ての未読を読む（隊列の中で使う） |
| `shogun-ask <問い> <選択肢>...` | 殿の判断を戦況ペインに載せる（将軍だけが使う）。`--request <依頼>` で殿への依頼を載せる |
| `shogun-order [-s SESSION] <依頼>` | 殿からの新しい依頼を将軍へ書状で届ける。戦況ペインの入力欄から呼ばれる |
| `shogun-answer [-s SESSION] <ID> <番号>` または `<ID> --text <一言>` | 判断や依頼に答え、起票した将軍へ書状で届ける。戦況ペインのボタンから呼ばれる |

同じ名前で出陣し直すと、前回の状態は `<state>/rex-shogun/.archive/` に退避されます。

## 本家との違い

- tmux の代わりに Rex のセッション・ウィンドウ・ブロックを使い、セッションは ID で、宛先はブロックのラベルで指定します
- 書状は YAML のキューではなく Markdown のファイルで、見張りの常駐プロセスを置きません
- 次の機能は入れていません: ntfy での通知、Claude Code 以外の CLI への切り替え、モデルの動的な切り替え（足軽ごとのモデルは出陣時に固定します）

## 開発

```
mise x shellcheck@0.12.0 -- shellcheck -x bin/* hooks/*.sh lib/*.sh
claude plugin validate .
claude plugin test .
claude plugin validate ../..
```

hooks/*.tsx と types/*.d.ts の lint と format は、リポジトリのルートで [mise](https://mise.jdx.dev/) から Biome を使います（設定は `mise.toml` と `biome.json`）。

```
mise run lint     # 検査だけ（biome check）
mise run format   # 整形と安全な修正（biome check --write）
```
