import "./SpecialCutInOverlay.css";

// ===== Step UI-4: 特殊技（Zワザ等）カットイン演出（SpecialCutInOverlay）=====
// animState.phase === 'cutin' のときだけ描画（それ以外 null：DOM に残さず、
// 次の攻撃時に CSS アニメーションを確実に再発火させる）。
// 外部アセット不使用：CSS @keyframes のみで完結（再生時間 750ms 以内）。

// タイプカラー（moveType）→ アクセントカラー（ゴールド〜シアン系の高輝度）
const CUTIN_TYPE_COLOR = {
  "はがね": "#FFD700",
  "こおり": "#7DE3F0",
  "ドラゴン": "#6C7BFF",
  "でんき": "#FFE93B",
  "エスパー": "#F472B6",
  "ゴースト": "#818CF8",
  "かくとう": "#FF7A2F",
  "フェアリー": "#FF9AD5",
  "ノーマル": "#E2E8F0",
};
// 未設定・未知のタイプはゴールド（金銀の「特殊技」らしく）
const DEFAULT_CUTIN_COLOR = "#FFD700";

function resolveCutinColor(moveType) {
  return CUTIN_TYPE_COLOR[moveType] || DEFAULT_CUTIN_COLOR;
}

// 特殊技カットインオーバーレイ
// Props: { animState }
// - phase !== 'cutin' のときは null を返す
// - ギミック種別バッジ：animState.gimmickType || 'SPECIAL'
// - ポケモン名＋技名バナー：animState.attackerName / animState.moveName
// - タイプカラー：animState.moveType に応じたアクセント（--scutin-accent）
export default function SpecialCutInOverlay({ animState }) {
  if (animState?.phase !== "cutin") return null;

  const isPlayerAttack = animState.attackerSide === "player";
  const accent = resolveCutinColor(animState.moveType);
  const gimmick = animState.gimmickType || "SPECIAL";
  const name = animState.attackerName || "";
  const moveName = animState.moveName || "";

  return (
    <div
      className={`scutin ${
        isPlayerAttack ? "scutin-from-left" : "scutin-from-right"
      }`}
      style={{ "--scutin-accent": accent }}
      aria-hidden="true"
    >
      {/* 背景暗転（rgba(0,0,0,0.72)） */}
      <div className="scutin-dim" />
      {/* 集中線／閃光ライン（白いスピードライン） */}
      <div className="scutin-slines" />
      {/* 斜めカットイン帯（skewY(-6deg)、左/右からスライドイン） */}
      <div className="scutin-band">
        <span className="scutin-gimmick">{gimmick}</span>
        <div className="scutin-banner">
          <span className="scutin-poke-name">{name}</span>
          <span className="scutin-move-name">「{moveName}！」</span>
        </div>
      </div>
    </div>
  );
}
