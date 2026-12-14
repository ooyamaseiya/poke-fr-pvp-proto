import "./SpecialCutInOverlay.css";

// 特殊技（Zワザ等）カットイン演出：phase === 'cutin' のときだけ描画（それ以外 null：DOM に残さず、
// 次の攻撃時に CSS アニメーションを確実に再発火させる）。外部アセット不使用（CSS @keyframes のみ、750ms 以内）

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

export default function SpecialCutInOverlay({ animState }) {
  if (animState?.phase !== "cutin") return null;

  const isPlayerAttack = animState.attackerSide === "player";
  const accent = resolveCutinColor(animState.moveType);
  const gimmick = animState.gimmickType || "SPECIAL";
  const name = animState.attackerName || "";
  const moveName = animState.moveName || "";
  const isPerfect = animState.gimmickRank === "PERFECT";

  return (
    <div
      className={`scutin ${
        isPlayerAttack ? "scutin-from-left" : "scutin-from-right"
      }`}
      style={{ "--scutin-accent": accent }}
      aria-hidden="true"
    >
      <div className="scutin-dim" />
      <div className="scutin-slines" />
      <div className={`scutin-band ${isPerfect ? "scutin-perfect" : ""}`}>
        <span className="scutin-gimmick">{gimmick}</span>
        <div className="scutin-banner">
          <span className="scutin-poke-name">{name}</span>
          <span className="scutin-move-name">「{moveName}！」</span>
          {isPerfect && <span className="scutin-perfect-label">PERFECT!!</span>}
        </div>
      </div>
    </div>
  );
}
