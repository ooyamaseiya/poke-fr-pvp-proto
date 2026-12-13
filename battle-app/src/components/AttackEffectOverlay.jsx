import "./AttackEffectOverlay.css";

// タイプ別攻撃エフェクト：外部アセット・アニメーションライブラリ不使用（インライン SVG + CSS @keyframes のみ）

const TYPE_THEME_MAP = {
  "ノーマル": { primary: "#E2E8F0", secondary: "#94A3B8", glow: "#FFFFFF" },
  "ほのお": { primary: "#F97316", secondary: "#EF4444", glow: "#FDE047" },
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

function resolveTheme(moveType) {
  return TYPE_THEME_MAP[moveType] || FALLBACK_THEME;
}

const MOVE_EFFECT_MAP = {
  ふぶき: "blizzard",
};

// moveType 未設定時はテンプレートのデフォルト配色へフォールバック（テスト互換）
const TEMPLATE_DEFAULT_TYPE = {
  blizzard: "こおり",
};

function resolveEffectTemplate(moveType, moveCategory, moveName) {
  if (typeof moveName === "string") {
    const specialized = MOVE_EFFECT_MAP[moveName.trim()];
    if (specialized) return specialized;
  }
  if (moveCategory === "変化") return "aura";
  if (moveCategory === "特殊") {
    if (["ほのお", "でんき", "どく", "ゴースト", "あく"].includes(moveType)) {
      return "burst";
    }
    if (["こおり", "エスパー", "フェアリー", "はがね"].includes(moveType)) {
      return "sparkle";
    }
    return "beam";
  }
  if (["はがね", "こおり", "フェアリー"].includes(moveType)) return "sparkle";
  return "slash";
}

// スロット座標：ステージのレイアウト（BattleScreen.css の足元基準配置）と揃える
const PLAYER_SLOTS = [
  { x: 15, y: 84 },
  { x: 38, y: 80 },
  { x: 60, y: 84 },
];
const ENEMY_SLOTS = [
  { x: 42, y: 58 },
  { x: 62, y: 56 },
  { x: 82, y: 58 },
];

function getSlot(side, index) {
  const slots = side === "player" ? PLAYER_SLOTS : ENEMY_SLOTS;
  const i =
    Number.isInteger(index) && index >= 0 && index < slots.length
      ? index
      : 1;
  return slots[i];
}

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

const SPARKLE_OFFSETS = [
  { x: -11, y: -9 },
  { x: 11, y: -7 },
  { x: -9, y: 9 },
  { x: 10, y: 8 },
];

const AURA_PARTICLES = [
  { x: -6, y: 0, delay: 0 },
  { x: 0, y: 2, delay: 90 },
  { x: 6, y: 0, delay: 180 },
];

const STAR_POINTS =
  "0,-5 1.25,-1.25 5,0 1.25,1.25 0,5 -1.25,1.25 -5,0 -1.25,-1.25";

function SlashFX({ targets }) {
  return (
    <g>
      {targets.map((target, ti) => (
        <g key={ti}>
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
      ))}
    </g>
  );
}

function BeamFX({ origin, targets }) {
  return (
    <g>
      {targets.map((target, ti) => (
        <g key={ti}>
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
      ))}
    </g>
  );
}

function BurstFX({ targets, showBolt }) {
  return (
    <g>
      {targets.map((target, ti) => (
        <g key={ti}>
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
      ))}
    </g>
  );
}

function SparkleFX({ targets }) {
  return (
    <g>
      {targets.map((target, ti) => (
        <g key={ti}>
          {SPARKLE_OFFSETS.map((o, i) => (
            <g
              key={i}
              transform={`translate(${target.x + o.x} ${target.y + o.y})`}
            >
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
      ))}
    </g>
  );
}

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

const BLIZZARD_DIR = {
  player: { dirX: 1, drop: -6 }, // 左下→右上
  enemy: { dirX: -1, drop: 6 }, // 右上→左下
};

const BLIZZARD_STREAKS = [
  { y: 2, slope: 6, width: 1.8, delay: 0, color: "primary" },
  { y: 12, slope: 4, width: 2.4, delay: 40, color: "glow" },
  { y: 20, slope: 8, width: 1.4, delay: 20, color: "primary" },
  { y: 26, slope: 5, width: 2.0, delay: 70, color: "secondary" },
  { y: 8, slope: 10, width: 1.2, delay: 30, color: "glow" },
  { y: 16, slope: 7, width: 1.6, delay: 90, color: "primary" },
];

const BLIZZARD_CRYSTALS = [
  { x: 18, y: 6, scale: 0.9, delay: 0, color: "glow" },
  { x: 38, y: 20, scale: 1.2, delay: 60, color: "primary" },
  { x: 50, y: 4, scale: 1.0, delay: 30, color: "glow" },
  { x: 62, y: 24, scale: 0.8, delay: 90, color: "primary" },
  { x: 82, y: 8, scale: 1.1, delay: 50, color: "glow" },
  { x: 30, y: 28, scale: 0.7, delay: 110, color: "primary" },
  { x: 70, y: 16, scale: 0.9, delay: 130, color: "glow" },
];

const SNOW_POINTS =
  "4,0 0.9,0.5 2,3.5 0,1 -2,3.5 -0.9,0.5 -4,0 -0.9,-0.5 -2,-3.5 0,-1 2,-3.5 0.9,-0.5";

function BlizzardFX({ isPlayerAttack, targets }) {
  const area = isPlayerAttack ? { top: 44, height: 28 } : { top: 66, height: 34 };
  const dir = isPlayerAttack ? BLIZZARD_DIR.player : BLIZZARD_DIR.enemy;
  const xStart = dir.dirX > 0 ? 0 : 100;
  const xEnd = dir.dirX > 0 ? 100 : 0;
  const slip = 14 * dir.dirX;

  return (
    <g>
      <rect
        className="fx-blizzard-curtain"
        x={0}
        y={area.top}
        width={100}
        height={area.height}
      />
      {BLIZZARD_STREAKS.map((s, i) => (
        <line
          key={i}
          className={`fx-blizzard-streak fx-blizzard-streak-${s.color}`}
          x1={xStart}
          y1={area.top + s.y}
          x2={xEnd}
          y2={area.top + s.y + s.slope}
          pathLength={100}
          style={{
            strokeWidth: s.width,
            animationDelay: `${s.delay}ms`,
          }}
        />
      ))}
      {BLIZZARD_CRYSTALS.map((c, i) => (
        <g key={i} transform={`translate(${c.x} ${area.top + c.y}) scale(${c.scale})`}>
          <polygon
            className={`fx-blizzard-crystal fx-blizzard-crystal-${c.color}`}
            points={SNOW_POINTS}
            style={{
              "--fx-slip": `${slip}px`,
              "--fx-drop": `${dir.drop}px`,
              animationDelay: `${c.delay}ms`,
            }}
          />
        </g>
      ))}
      {/* 被弾リング：prefers-reduced-motion 環境下での代替表示にも使用 */}
      {targets.map((target, ti) => (
        <circle key={ti} className="fx-ring" cx={target.x} cy={target.y} r={7} />
      ))}
    </g>
  );
}

function ChargeOrbFX({ origin }) {
  const dots = [
    { dx: -14, dy: 0, delay: 0 },
    { dx: 14, dy: 0, delay: 0 },
    { dx: 0, dy: -14, delay: 40 },
    { dx: 0, dy: 14, delay: 40 },
  ];
  return (
    <g>
      {dots.map((d, i) => (
        <circle
          key={i}
          className="fx-charge-dot"
          cx={origin.x + d.dx}
          cy={origin.y + d.dy}
          r={1.8}
          style={{
            "--charge-dx": `${-d.dx}px`,
            "--charge-dy": `${-d.dy}px`,
            animationDelay: `${d.delay}ms`,
          }}
        />
      ))}
      <circle className="fx-charge-core" cx={origin.x} cy={origin.y} r={4} />
    </g>
  );
}

function WindStormFX({ isPlayerAttack, targets }) {
  const area = isPlayerAttack ? { top: 44, height: 28 } : { top: 66, height: 34 };
  const dir = isPlayerAttack ? BLIZZARD_DIR.player : BLIZZARD_DIR.enemy;
  const xStart = dir.dirX > 0 ? 0 : 100;
  const xEnd = dir.dirX > 0 ? 100 : 0;
  const streaks = [
    { y: 2, slope: 6, width: 1.8, delay: 0, color: "primary" },
    { y: 12, slope: 4, width: 2.2, delay: 40, color: "glow" },
    { y: 20, slope: 8, width: 1.5, delay: 20, color: "primary" },
    { y: 8, slope: 10, width: 1.2, delay: 60, color: "glow" },
    { y: 26, slope: 5, width: 1.8, delay: 90, color: "secondary" },
  ];
  return (
    <g>
      <rect
        className="fx-blizzard-curtain"
        x={0}
        y={area.top}
        width={100}
        height={area.height}
      />
      {streaks.map((s, i) => (
        <line
          key={i}
          className={`fx-blizzard-streak fx-blizzard-streak-${s.color}`}
          x1={xStart}
          y1={area.top + s.y}
          x2={xEnd}
          y2={area.top + s.y + s.slope}
          pathLength={100}
          style={{
            strokeWidth: s.width,
            animationDelay: `${s.delay}ms`,
          }}
        />
      ))}
      {targets.map((target, ti) => (
        <circle key={ti} className="fx-ring" cx={target.x} cy={target.y} r={6} />
      ))}
    </g>
  );
}

function GroundWaveFX({ targets }) {
  return (
    <g>
      {targets.map((target, ti) => (
        <g key={ti}>
          <ellipse className="fx-ground-wave" cx={target.x} cy={target.y + 4} rx={14} ry={4} />
          <ellipse
            className="fx-ground-wave fx-ground-wave-b"
            cx={target.x}
            cy={target.y + 4}
            rx={10}
            ry={3}
            style={{ animationDelay: "60ms" }}
          />
          <line
            className="fx-ground-line"
            x1={target.x - 20}
            y1={target.y + 9}
            x2={target.x + 20}
            y2={target.y + 9}
          />
        </g>
      ))}
    </g>
  );
}

function IceCrystalsFX({ targets }) {
  const offsets = [
    { x: -10, y: -8, scale: 1.0, delay: 0 },
    { x: 10, y: -6, scale: 0.8, delay: 50 },
    { x: -7, y: 8, scale: 0.9, delay: 20 },
    { x: 8, y: 7, scale: 0.7, delay: 70 },
    { x: 0, y: -11, scale: 0.6, delay: 40 },
  ];
  return (
    <g>
      {targets.map((target, ti) => (
        <g key={ti}>
          {offsets.map((o, i) => (
            <g
              key={i}
              transform={`translate(${target.x + o.x} ${target.y + o.y}) scale(${o.scale})`}
            >
              <polygon
                className="fx-ice-crystal"
                points={SNOW_POINTS}
                style={{ animationDelay: `${o.delay}ms` }}
              />
            </g>
          ))}
          <circle className="fx-ring" cx={target.x} cy={target.y} r={6} />
        </g>
      ))}
    </g>
  );
}

function BoltStrikeFX({ targets }) {
  return (
    <g>
      {targets.map((target, ti) => (
        <g key={ti}>
          <polyline
            className="fx-bolt-strike"
            points={`${target.x + 6},${target.y - 24} ${target.x - 4},${
              target.y - 14
            } ${target.x + 3},${target.y - 6} ${target.x - 2},${target.y}`}
          />
          <circle className="fx-ring" cx={target.x} cy={target.y} r={5} />
        </g>
      ))}
    </g>
  );
}

function renderLayerPart(partId, { origin, targets, isPlayerAttack }) {
  switch (partId) {
    case "aura_rise":
      return <AuraFX origin={origin} />;
    case "charge_orb":
      return <ChargeOrbFX origin={origin} />;
    case "beam_ray":
      return <BeamFX origin={origin} targets={targets} />;
    case "wind_storm":
      return <WindStormFX isPlayerAttack={isPlayerAttack} targets={targets} />;
    case "ground_wave":
      return <GroundWaveFX targets={targets} />;
    case "slash_cross":
      return <SlashFX targets={targets} />;
    case "burst_ring":
      return <BurstFX targets={targets} showBolt={false} />;
    case "sparkle_star":
      return <SparkleFX targets={targets} />;
    case "ice_crystals":
      return <IceCrystalsFX targets={targets} />;
    case "bolt_strike":
      return <BoltStrikeFX targets={targets} />;
    default:
      return null;
  }
}

// phase !== 'effect' のときは null を返す（DOM に残さず、次の攻撃時に
// CSS アニメーションを確実に再発火させるため）
export default function AttackEffectOverlay({ animState }) {
  if (animState?.phase !== "effect") return null;

  const isPlayerAttack = animState.attackerSide === "player";

  const fxLayers = Array.isArray(animState.fxLayers)
    ? animState.fxLayers
        .filter((l) => typeof l === "string" && l.trim() !== "")
        .slice(0, 3)
    : [];
  const isLayerMode = fxLayers.length > 0;

  const template = isLayerMode
    ? "layers"
    : resolveEffectTemplate(
        animState.moveType,
        animState.moveCategory,
        animState.moveName,
      );

  const themeType = animState.fxColorType || animState.moveType;
  const theme =
    (themeType && TYPE_THEME_MAP[themeType]) ||
    resolveTheme(TEMPLATE_DEFAULT_TYPE[template] ?? themeType);
  const showBolt =
    !isLayerMode && template === "burst" && animState.moveType === "でんき";

  const origin = getSlot(animState.attackerSide, animState.attackerIndex);
  const targetList =
    Array.isArray(animState.targetIndices) && animState.targetIndices.length > 0
      ? animState.targetIndices
      : [animState.defenderIndex ?? 1];
  const targets = targetList.map((i) => getSlot(animState.defenderSide, i));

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
        {isLayerMode
          ? fxLayers.map((partId, i) => (
              <g key={`${partId}-${i}`}>
                {renderLayerPart(partId, { origin, targets, isPlayerAttack })}
              </g>
            ))
          : (
            <>
              {template === "slash" && <SlashFX targets={targets} />}
              {template === "beam" && <BeamFX origin={origin} targets={targets} />}
              {template === "burst" && (
                <BurstFX targets={targets} showBolt={showBolt} />
              )}
              {template === "sparkle" && <SparkleFX targets={targets} />}
              {template === "aura" && <AuraFX origin={origin} />}
              {template === "blizzard" && (
                <BlizzardFX isPlayerAttack={isPlayerAttack} targets={targets} />
              )}
            </>
          )}
      </svg>
    </div>
  );
}
