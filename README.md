# rin2yh/claude-code-plugins

rin2yh の汎用 Claude Code スキル・ルールをまとめた [プラグイン marketplace](https://code.claude.com/docs/en/plugin-marketplaces) です。

## インストール

```
/plugin marketplace add rin2yh/claude-code-plugins
/plugin install development-skills@rin2yh-plugins
/plugin install meta-skills@rin2yh-plugins
/plugin install fav-rules@rin2yh-plugins
/plugin install general-skills@rin2yh-plugins
/plugin install rex-shogun@rin2yh-plugins
```

## 収録プラグイン

| プラグイン | 内容 |
|---|---|
| `development-skills` | 開発ワークフロー系スキル集 |
| `meta-skills` | Claude Code のスキルやルールを作成・保守するメタスキル集 |
| `fav-rules` | 言語・領域別 `.claude/rules/` パック。`/fav-rules:install <category>` で配置 |
| `general-skills` | 領域を問わず使える汎用スキル集 |
| `rex-shogun` | Rex 上で将軍・家老・足軽の Claude Code 隊列を動かすマルチエージェント構成 |

## スキル呼び出し

スキルは `/plugin-name:skill-name` の形式で呼び出せます。Claude が文脈から判断して自動起動することもあります。

## fav-rules の使い方

```
/fav-rules:install ts          # ~/.claude/rules/ts/ に TypeScript 系ルールを配置
/fav-rules:install common      # 共通ルール (develop/response/github-actions/github-review)
/fav-rules:install all         # 全カテゴリ
/fav-rules:install ts project  # 現在のリポジトリの .claude/rules/ts/ に配置
```

カテゴリ一覧は `install-fav-rules --list` で確認できます。

## rex-shogun の使い方

[multi-agent-shogun](https://github.com/yohey-w/multi-agent-shogun) の階層構成を、tmux の代わりに Rex で動かす最小構成です。`rex` と `jq` が必要です。将軍（人間と話す）→ 家老（分解と割り振り）→ 足軽（実行）の順に指示が流れます。

```
/rex-shogun:deploy -n 3                # カレントディレクトリで将軍・家老・足軽 3 人を起動
/rex-shogun:deploy -n 3 -m opus,sonnet,haiku --karo-model sonnet   # 足軽ごとにモデルを固定
/rex-shogun:status                     # 生死・未読数・戦況板を確認
/rex-shogun:retreat --purge            # セッションを終了し、書状と戦況板も削除
```

- Rex の `shogun` セッションに、`honjin` ウィンドウ（将軍）と `jinchi` ウィンドウ（家老と足軽）ができます。指示は将軍に出します
- エージェント間の書状は `~/.local/state/rex-shogun/<session>/inbox/` に置かれ、`shogun-send` が宛先のブロックに `rex send` で通知します。見張り用の常駐プロセスはありません
- 宛先が確認画面を出しているときや、将軍の入力欄に入力途中の文字があるときは通知を見送ります。見送った通知は、裏で 30 秒おきに 10 回まで打ち直します。あわせて、宛先のターン終了時（Stop フック）か次のプロンプト送信時（UserPromptSubmit フック）にも知らせます
- 家老は任務に難易度（Bloom の分類 L1〜L6）を付け、そのレベルを扱える足軽のうち最も軽いモデルの空いている足軽に渡します。各モデルが扱える上限は haiku=3、sonnet=5、opus=6 が既定で、`-m sonnet:4` のように上書きできます
- `shogun-deploy` の `--` 以降は各 `claude` にそのまま渡ります（例: `-- --permission-mode acceptEdits`）
- 作業ディレクトリは事前に Claude Code で信頼済みにしておいてください。未信頼だと全エージェントで確認画面が出ます

## ディレクトリ構成

プラグインの詳細は各ディレクトリを参照してください。

```
.
├── .claude-plugin/
│   └── marketplace.json
└── plugins/
    ├── development-skills/
    ├── fav-rules/
    ├── general-skills/
    ├── meta-skills/
    └── rex-shogun/
```

## ローカルでの動作確認

```
/plugin marketplace add ./
/plugin install development-skills@rin2yh-plugins
```

marketplace 検証:

```
claude plugin validate .
```

## ライセンス

MIT
