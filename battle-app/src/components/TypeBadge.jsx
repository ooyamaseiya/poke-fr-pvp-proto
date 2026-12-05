import {
  IconCircleDot,
  IconFlame,
  IconDroplet,
  IconBolt,
  IconLeaf,
  IconSnowflake,
  IconSwords,
  IconSkull,
  IconMountain,
  IconFeather,
  IconEye,
  IconBug,
  IconHexagon,
  IconGhost,
  IconCrown,
  IconMoon,
  IconShield,
  IconSparkles,
} from "@tabler/icons-react";
import "./TypeBadge.css";

// 18タイプ定義マップ（アイコン・背景色・文字/アイコン色）
const TYPE_MAP = {
  "ノーマル": { icon: IconCircleDot, bg: "#A8A77A", fg: "#FFFFFF" },
  "ほのお": { icon: IconFlame, bg: "#F97316", fg: "#FFFFFF" },
  "みず": { icon: IconDroplet, bg: "#3B82F6", fg: "#FFFFFF" },
  "でんき": { icon: IconBolt, bg: "#EAB308", fg: "#181818" },
  "くさ": { icon: IconLeaf, bg: "#22C55E", fg: "#FFFFFF" },
  "こおり": { icon: IconSnowflake, bg: "#38BDF8", fg: "#181818" },
  "かくとう": { icon: IconSwords, bg: "#C03038", fg: "#FFFFFF" },
  "どく": { icon: IconSkull, bg: "#9333EA", fg: "#FFFFFF" },
  "じめん": { icon: IconMountain, bg: "#CA8A04", fg: "#FFFFFF" },
  "ひこう": { icon: IconFeather, bg: "#60A5FA", fg: "#FFFFFF" },
  "エスパー": { icon: IconEye, bg: "#EC4899", fg: "#FFFFFF" },
  "むし": { icon: IconBug, bg: "#84CC16", fg: "#181818" },
  "いわ": { icon: IconHexagon, bg: "#A16207", fg: "#FFFFFF" },
  "ゴースト": { icon: IconGhost, bg: "#6366F1", fg: "#FFFFFF" },
  "ドラゴン": { icon: IconCrown, bg: "#4F46E5", fg: "#FFFFFF" },
  "あく": { icon: IconMoon, bg: "#475569", fg: "#FFFFFF" },
  "はがね": { icon: IconShield, bg: "#64748B", fg: "#FFFFFF" },
  "フェアリー": { icon: IconSparkles, bg: "#F472B6", fg: "#FFFFFF" },
};

/**
 * タイプアイコンバッジ（金銀風・太枠UIに馴染ませる）
 * @param {string} type - 日本語のタイプ名（例: "ほのお", "はがね"）
 * @param {boolean} showLabel - true のときはアイコンの横にタイプ名テキストも表示
 * @param {'sm'|'md'} size - 'sm' はアイコン12px、'md' はアイコン14px
 */
export default function TypeBadge({ type, showLabel = false, size = "sm" }) {
  if (!type || typeof type !== "string") return null;
  const def = TYPE_MAP[type];
  if (!def) return null;

  const Icon = def.icon;
  const iconSize = size === "md" ? 14 : 12;

  return (
    <span
      className={`type-badge ${showLabel ? "type-badge-with-label" : "type-badge-icon-only"}`}
      style={{ backgroundColor: def.bg, color: def.fg }}
      title={type}
      aria-label={type}
    >
      <Icon size={iconSize} stroke={2.5} />
      {showLabel && <span>{type}</span>}
    </span>
  );
}
