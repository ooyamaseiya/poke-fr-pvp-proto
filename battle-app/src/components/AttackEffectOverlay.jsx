import "./AttackEffectOverlay.css";
import { FX_LAYER_CATALOG } from "../data/fxCatalog.js";
import {
  AuraRiseFX,
  BoltStrikeFX,
  BeamRayFX,
  BurstRingFX,
  ChargeOrbFX,
  ClawTripleFX,
  DarkMistFX,
  GroundStompFX,
  GroundWaveFX,
  IceCrystalsFX,
  MeteorRainFX,
  PillarEruptFX,
  RockDropFX,
  SlashCrossFX,
  SparkleStarFX,
  TargetFrame,
  WaveSurgeFX,
  WindStormFX,
} from "./fx8/fxParts.jsx";

// 8bit風攻撃エフェクト：擬似ドット絵（<rect> 2×2 グリッド・直角 <polyline> のみ）＋
// steps() コマ送り CSS アニメーション。曲線・円・アンチエイリアス禁止。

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

// 技名で固定パーツへ割り当てる（モック技マスタとの対応）
const MOVE_PART_MAP = {
  ふぶき: "wind_storm",
};

// moveType 未設定時はテンプレートのデフォルト配色へフォールバック（テスト互換）
const TEMPLATE_DEFAULT_TYPE = {
  wind_storm: "こおり",
};

function resolveEffectTemplate(moveType, moveCategory, moveName) {
  if (typeof moveName === "string") {
    const specialized = MOVE_PART_MAP[moveName.trim()];
    if (specialized) return specialized;
  }
  if (moveCategory === "変化") return "aura_rise";
  if (moveCategory === "特殊") {
    if (["ほのお", "でんき", "どく", "ゴースト", "あく"].includes(moveType)) {
      return "burst_ring";
    }
    if (["こおり", "エスパー", "フェアリー", "はがね"].includes(moveType)) {
      return "sparkle_star";
    }
    return "beam_ray";
  }
  if (["はがね", "こおり", "フェアリー"].includes(moveType)) return "sparkle_star";
  return "slash_cross";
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

const PART_IDS = new Set(
  [
    ...FX_LAYER_CATALOG.layer1,
    ...FX_LAYER_CATALOG.layer2,
    ...FX_LAYER_CATALOG.layer3,
  ].map((p) => p.id),
);

function renderLayerPart(partId, { origin, targets, isPlayerAttack, scale }) {
  switch (partId) {
    case "aura_rise":
      return <AuraRiseFX origin={origin} scale={scale} />;
    case "charge_orb":
      return <ChargeOrbFX origin={origin} scale={scale} />;
    case "ground_stomp":
      return <GroundStompFX origin={origin} scale={scale} />;
    case "dark_mist":
      return <DarkMistFX origin={origin} scale={scale} />;
    case "beam_ray":
      return <BeamRayFX origin={origin} targets={targets} scale={scale} />;
    // 画面全体を覆うフィールド系（フラッシュ幕・波壁）はサイズをそのまま維持
    case "wind_storm":
      return <WindStormFX isPlayerAttack={isPlayerAttack} />;
    case "ground_wave":
      return <GroundWaveFX origin={origin} targets={targets} scale={scale} />;
    case "meteor_rain":
      return <MeteorRainFX targets={targets} scale={scale} />;
    case "wave_surge":
      return <WaveSurgeFX isPlayerAttack={isPlayerAttack} />;
    case "slash_cross":
      return <SlashCrossFX targets={targets} scale={scale} />;
    case "burst_ring":
      return <BurstRingFX targets={targets} scale={scale} />;
    case "sparkle_star":
      return <SparkleStarFX targets={targets} scale={scale} />;
    case "ice_crystals":
      return <IceCrystalsFX targets={targets} scale={scale} />;
    case "bolt_strike":
      return <BoltStrikeFX targets={targets} scale={scale} />;
    case "rock_drop":
      return <RockDropFX targets={targets} scale={scale} />;
    case "pillar_erupt":
      return <PillarEruptFX targets={targets} scale={scale} />;
    case "claw_triple":
      return <ClawTripleFX targets={targets} scale={scale} />;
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
        .filter((l) => PART_IDS.has(l))
        .slice(0, 4)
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

  // 技ごとのサイズ倍率：エフェクトが画面に大きすぎる問題を解消するため、
  // ターゲット中心・発射元中心基準で縮小・拡大する倍率を解決する。
  const scale =
    typeof animState.fxScale === "number" && animState.fxScale > 0
      ? animState.fxScale
      : 0.7;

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
      data-fx-scale={scale}
      style={{
        "--fx-primary": theme.primary,
        "--fx-secondary": theme.secondary,
        "--fx-glow": theme.glow,
        "--fx-scale": scale,
      }}
      aria-hidden="true"
    >
      <svg
        className="fx-svg"
        viewBox="0 0 100 100"
        preserveAspectRatio="none"
        shapeRendering="crispEdges"
      >
        {isLayerMode
          ? fxLayers.map((partId, i) => (
              <g key={`${partId}-${i}`}>
                {renderLayerPart(partId, {
                  origin,
                  targets,
                  isPlayerAttack,
                  scale,
                })}
              </g>
            ))
          : renderLayerPart(template, {
              origin,
              targets,
              isPlayerAttack,
              scale,
            })}
        <TargetFrame targets={targets} scale={scale} />
      </svg>
    </div>
  );
}
