# TANUPIO: NEON ARENA 2.0.0

PC・タブレット・スマートフォン対応のネオンアクションシューター。2.0.0 でゲーム全体を一から作り直しました。

[今すぐプレイ](https://chi20253032.github.io/tanupio/)

## ゲームモード
- **SURVIVAL** — 無限ウェーブ。5ウェーブごとにボス。25体撃破後、低確率で隠しボス NULL Ω（HP 8,200）が乱入。
- **STORY** — 全8ステージ。規定数を撃破すると専用ボスが出現。最終ステージ「NEON END」のボスは NULL Ω。
- **AI CO-OP** — AIパートナーと協力して生き残る（経験値は共有、AIも自動で強化）。
- **AI VERSUS** — 弾を読んで回避するAIライバルと3本先取の対決。ラウンドごとに双方へ同じ強化を付与。
- **AI DEMO** — 自律AIのプレイを観戦。
- **ONLINE DUEL** — 1対1のオンライン対戦（クイックマッチ / 招待ルーム）。
- **ONLINE CO-OP** — 招待ルームで最大10人のオンライン協力サバイバル（ホストが敵を管理）。

## 操作
| 操作 | PC | タッチ |
| --- | --- | --- |
| 移動 | WASD / 矢印 | 画面左側をドラッグ |
| 照準・射撃 | マウス＋クリック / J | 画面右側をドラッグ |
| ダッシュ（無敵） | Space / Shift / 右クリック | DASH ボタン |
| ノヴァ（敵弾消去＋衝撃波） | E / Q | NOVA ボタン |
| 一時停止 | Esc / P | II ボタン |

レベルアップ時は13種類の強化（オートファイア、マルチショット、貫通弾、クリティカルなど）から3択で選びます。

## 構成
```
index.html / style.css   画面と見た目
js/main.js               画面遷移・HUD・オンラインロビー
js/game.js               シミュレーションと描画
js/ai.js                 自律AI（脅威評価・弾回避・スキル判断）
js/data.js               敵・強化・ステージ定義
js/input.js              キーボード・マウス・デュアルスティック
js/audio.js              Web Audio 効果音
js/net.js                WebSocket クライアント
server/matchmaking.cjs   マッチメイキング / リレーサーバー（Render）
```

## ローカル実行とテスト
```bash
npm install
PORT=10000 node server/matchmaking.cjs &
python3 -m http.server 4173 &
npm test
```
ブラウザを別の場所に入れている場合は `CHROMIUM_PATH` で実行ファイルを指定できます。
