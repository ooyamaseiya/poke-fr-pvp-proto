import "./AttackEffectOverlay.css";

// ===== Step UI-3: タイプ別・分類別攻撃エフェクト（AttackEffectOverlay）=====
// 演出状態 animState.phase === 'effect' のときだけ描画し、
// 技タイプ（18タイプ）×技分類（物理・特殊・変化）に応じた 5 テンプレートを描画する。
// 外部アセット・アニメーションライブラリ不使用：インライン SVG + CSS @keyframes のみ。

// ① 18タイプ配色マップ：moveType（日本語タイプ名）→ { primary, secondary, glow }
// 未設定・未知のタイプは「ノーマル」へフォールバックする。
const TYPE_THEME_MAP = {
  "ノーマル": { primary: "#E2E8F0", secondary: "#94A3B8", glow: "#FFFFFF" },
  "ほのオ": { primary: "#F97316", secondary: "#EF4444", glow: "#FDE047" },
  "みず": { primary: "#38BDF8", secondary: "#2563EB", glow: "#BAE6FD" },
  "でんき": { primary: "#FACC15", secondary: "#F59E0B", glow: "#FEF9C3" },
  "くさ": { primary: "#4ADE80", secondary: "#16A34A", glow: "#BBF7D0" },
  "こおり": { primary: "#67E8F9", secondary: "#06B6D4", glow: "#ECFEFF" },
  "かくとう": { primary: "#EA580C", secondary: "#B91C1C", glow: "#FDBA74" },
  "どく": { primary: "#C084FC", secondary: "#7E22CE", glow: "#E9D5FF" },
  "じめん": { primary: "#D97706", secondary: "#92400E", glow: "#FDE68A" },
  "ひこう": { primary: "#93C5FD", secondary: "#3B82F6", glow: "#EFF6FF" },
  "エスパー": { primary: "#F472B6", secondary: "#DB2777", glow: "#FCE7F3" },
  "むし": { primary: "#A3E635", secondary: "#65A30D", glow: "#ECFCCB" },
  "いわ": { primary: "#CA8A04", secondary: "#78716C", glow: "#FEF08A" },
  "ゴースト": { primary: "#818CF8", secondary: "#4338CA", glow: "#C7D2FE" },
  "ドラゴン": { primary: "#6366F1", secondary: "#4F46E5", glow: "#A5B4FC" },
  "あく": { primary: "#64748B", secondary: "#1E293B", glow: "#CBD5E1" },
  "はがね": { primary: "#CBD5E1", secondary: "#64748B", glow: "#F8FAFC" },
  "フェアリー": { primary: "#F9A8D4", secondary: "#EC4899", glow: "#FDF2F8" },
};

const FALLBACK_THEME = TYPE_THEME_MAP["ノーマル"];

// タイプ配色ルックアップ（未知・未設定 → ノーマル）
function resolveTheme(moveType) {
  return TYPE_THEME_MAP[moveType] || FALLBACK_THEME;
}

// ② 動きのテンプレート（5種類）の自動選択ロジック
//   変化                          → 'aura'
//   特殊: ほのオ/でんき/どく/ゴースト/あく → 'burst'
//         こおり/エスパー/フェアリー/はがね  → 'sparkle'
//         その他（みず・くさ・ドラゴン等）  → 'beam'
//   物理（または未指定）: はがね/こおり/フェアリー → 'sparkle'
//                        その他（かくとう・ノーマル等） → 'slash'
function resolveEffectTemplate(moveType, moveCategory) {
  if (moveCategory === "変化") return "aura";
  if (moveCategory === "特殊") {
    if (["ほのオ", "でんき", "どく", "ゴースト", "あく"].includes(moveType)) {
      return "burst";
    }
    if (["こおり", "エスパー", "フェアリー", "はがね"].includes(moveType)) {
      return "sparkle";
    }
    return "beam";
  }
  // 物理（または未指定）
  if (["はがね", "こおり", "フェアリー"].includes(moveType)) return "sparkle";
  return "slash";
}

// 攻撃方向のアンカー座標（viewBox 0 0 100 100）
// 味方攻撃（player → enemy）: 起点 左下 / 被弾点 右上
// 敵攻撃（enemy → player）: 起点 右上 / 被弾点 左下
const PLAYER_ORIGIN = { x: 24, y: 74 };
const ENEMY_ORIGIN = { x: 74, y: 30 };

// 爆発・斬撃のドット火花（8個：60°間隔の放射方向、半径約14）
const BURST_DOTS = [
  { dx: 14, dy: 0 },
  { dx: 7, dy: 12 },
  { dx: -7, dy: 12 },
  { dx: -14, dy: 0 },
  { dx: -7, dy: -12 },
  { dx: 7, dy: -12 },
  { dx: 0, dy: 14 },
  { dx: 0, dy: -14 },
];

// 十字星の配置（4個：被弾点の周囲に偏りなく散らす）
const SPARKLE_OFFSETS = [
  { x: -11, y: -9 },
  { x: 11, y: -7 },
  { x: -9, y: 9 },
  { x: 10, y: 8 },
];

// オーラ粒子（3個：攻撃側の足元から上昇。時間差を delay で表現）
const AURA_PARTICLES = [
  { x: -6, y: 0, delay: 0 },
  { x: 0, y: 2, delay: 90 },
  { x: 6, y: 0, delay: 180 },
];

// 4芒星 polygon（中心原点、外径 5・内径 1.25）
const STAR_POINTS =
  "0,-5 1.25,-1.25 5,0 1.25,1.25 0,5 -1.25,1.25 -5,0 -1.25,-1.25";

// ---- ① slash（斬撃・打撃系）----
// 被弾点中心に斜め交差する 2 本の光線 + 衝撃リング + 6 個のドット火花
function SlashFX({ target }) {
  return (
    <g>
      <line
        className="fx-slash"
        x1={target.x - 16}
        y1={target.y + 16}
        x2={target.x + 16}
        y2={target.y - 16}
      />
      <line
        className="fx-slash fx-slash-b"
        x1={target.x - 16}
        y1={target.y - 16}
        x2={target.x + 16}
        y2={target.y + 16}
      />
      <circle className="fx-ring" cx={target.x} cy={target.y} r={7} />
      {BURST_DOTS.slice(0, 6).map((d, i) => (
        <circle
          key={i}
          className="fx-dot"
          cx={target.x}
          cy={target.y}
          r={1.6}
          style={{
            "--fx-dx": `${d.dx}px`,
            "--fx-dy": `${d.dy}px`,
            animationDelay: `${i * 30}ms`,
          }}
        />
      ))}
    </g>
  );
}

// ---- ② beam（飛翔・ビーム系）----
// 起点 → 被弾点への太めのエネルギー線（外枠 primary + 芯 glow、dashoffset で伸びて消える）
// + 被弾点での着弾フラッシュリング
function BeamFX({ origin, target }) {
  return (
    <g>
      <line
        className="fx-beam-outer"
        x1={origin.x}
        y1={origin.y}
        x2={target.x}
        y2={target.y}
        pathLength={100}
      />
      <line
        className="fx-beam-core"
        x1={origin.x}
        y1={origin.y}
        x2={target.x}
        y2={target.y}
        pathLength={100}
      />
      <circle className="fx-ring" cx={target.x} cy={target.y} r={6} />
      <circle
        className="fx-ring fx-ring-b"
        cx={target.x}
        cy={target.y}
        r={6}
      />
    </g>
  );
}

// ---- ③ burst（爆発・波動系）----
// 被弾点中心から放射状に広がる二重の衝撃波リング + 8 個のドットパーティクル
// （でんき の場合はジグザグ稲波パスを叠加する）
function BurstFX({ target, showBolt }) {
  return (
    <g>
      <circle className="fx-ring" cx={target.x} cy={target.y} r={7} />
      <circle className="fx-ring fx-ring-b" cx={target.x} cy={target.y} r={7} />
      {BURST_DOTS.map((d, i) => (
        <circle
          key={i}
          className="fx-dot"
          cx={target.x}
          cy={target.y}
          r={1.7}
          style={{
            "--fx-dx": `${d.dx}px`,
            "--fx-dy": `${d.dy}px`,
            animationDelay: `${i * 20}ms`,
          }}
        />
      ))}
      {showBolt && (
        <polyline
          className="fx-bolt"
          points={`${target.x - 14},${target.y + 2} ${target.x - 6},${
            target.y - 5
          } ${target.x + 1},${target.y + 3} ${target.x + 8},${
            target.y - 5
          } ${target.x + 15},${target.y + 1}`}
        />
      )}
    </g>
  );
}

// ---- ④ sparkle（金属・光沢系）----
// 被弾点周囲に 4 個の十字星（4芒星）が時間差でキラッと拡大・回転・発光
// + 中央の鋭い斜めフラッシュ
function SparkleFX({ target }) {
  return (
    <g>
      {SPARKLE_OFFSETS.map((o, i) => (
        <g key={i} transform={`translate(${target.x + o.x} ${target.y + o.y})`}>
          <polygon
            className="fx-sparkle"
            points={STAR_POINTS}
            style={{ animationDelay: `${i * 60}ms` }}
          />
        </g>
      ))}
      <line
        className="fx-spark-flash"
        x1={target.x - 12}
        y1={target.y + 12}
        x2={target.x + 12}
        y2={target.y - 12}
      />
    </g>
  );
}

// ---- ⑤ aura（変化・オーラ系）----
// 攻撃側の足元から上方向へ 3 本の楕円リングと粒がふわっと上昇して消える
function AuraFX({ origin }) {
  return (
    <g>
      <ellipse
        className="fx-aura-ring"
        cx={origin.x}
        cy={origin.y}
        rx={9}
        ry={3.2}
      />
      <ellipse
        className="fx-aura-ring fx-aura-ring-b"
        cx={origin.x}
        cy={origin.y}
        rx={7}
        ry={2.6}
        style={{ animationDelay: "90ms" }}
      />
      <ellipse
        className="fx-aura-ring fx-aura-ring-c"
        cx={origin.x}
        cy={origin.y}
        rx={5}
        ry={2}
        style={{ animationDelay: "180ms" }}
      />
      {AURA_PARTICLES.map((p, i) => (
        <circle
          key={i}
          className="fx-aura-particle"
          cx={origin.x + p.x}
          cy={origin.y + p.y}
          r={1.4}
          style={{ animationDelay: `${p.delay}ms` }}
        />
      ))}
    </g>
  );
}

// 攻撃エフェクトオーバーレイ（Step UI-3）
// Props: { animState }
// - phase !== 'effect' のときは null を返す（DOM に残さず、次の攻撃時に
//   CSS アニメーションを確実に再発火させるため）。
// - 配色はルート要素の CSS 変数（--fx-primary / --fx-secondary / --fx-glow）
//   で全テンプレートに注入される。
export default function AttackEffectOverlay({ animState }) {
  if (animState?.phase !== "effect") return null;

  const isPlayerAttack = animState.attackerSide === "player";
  const theme = resolveTheme(animState.moveType);
  const template = resolveEffectTemplate(
    animState.moveType,
    animState.moveCategory,
  );
  const showBolt =
    template === "burst" && animState.moveType === "でんき";

  // 攻撃方向に応じた起点・被弾点
  const origin = isPlayerAttack ? PLAYER_ORIGIN : ENEMY_ORIGIN;
  const target = isPlayerAttack ? ENEMY_ORIGIN : PLAYER_ORIGIN;

  return (
    <div
      className="fx-overlay"
      data-fx-template={template}
      style={{
        "--fx-primary": theme.primary,
        "--fx-secondary": theme.secondary,
        "--fx-glow": theme.glow,
      }}
      aria-hidden="true"
    >
      <svg className="fx-svg" viewBox="0 0 100 100" preserveAspectRatio="none">
        {template === "slash" && <SlashFX target={target} />}
        {template === "beam" && <BeamFX origin={origin} target={target} />}
        {template === "burst" && <BurstFX target={target} showBolt={showBolt} />}
        {template === "sparkle" && <SparkleFX target={target} />}
        {template === "aura" && <AuraFX origin={origin} />}
      </svg>
    </div>
  );
}
