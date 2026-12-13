import "./AttackEffectOverlay.css";
import { FX_LAYER_CATALOG } from "../data/fxCatalog.js";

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

const INK = "#181818";
const DOT = 2;

function Dot({ x, y, w = DOT, h = DOT, fill, className, style }) {
  return (
    <rect
      x={x}
      y={y}
      width={w}
      height={h}
      fill={fill}
      className={className}
      style={style}
    />
  );
}

// 2×2 ドットを2グリッド単位にスナップ（ピクセルグリッド整列）
function snap(v) {
  return Math.round(v / DOT) * DOT;
}

// w×h の矩形ドット枠（2×2 ドットの集まり）
function frameDots(x, y, w, h, fill) {
  const dots = [];
  for (let c = 0; c < w / DOT; c++) {
    dots.push({ x: x + c * DOT, y });
    dots.push({ x: x + c * DOT, y: y + h - DOT });
  }
  for (let r = 1; r < h / DOT; r++) {
    dots.push({ x, y: y + r * DOT });
    dots.push({ x: x + w - DOT, y: y + r * DOT });
  }
  return dots.map((d, i) => <Dot key={i} x={d.x} y={d.y} fill={fill} />);
}

// 起点→終点の直角階段折線（x 方向4 / y 方向2 のステップでジグザグ化）
function stairPoints(x0, y0, x1, y1) {
  const pts = [[snap(x0), snap(y0)]];
  let x = pts[0][0];
  let y = pts[0][1];
  while (x !== x1 || y !== y1) {
    const dx = x1 - x;
    const dy = y1 - y;
    if (Math.abs(dx) >= Math.abs(dy)) {
      x += Math.sign(dx) * Math.min(4, Math.abs(dx));
    } else {
      y += Math.sign(dy) * Math.min(2, Math.abs(dy));
    }
    pts.push([x, y]);
  }
  return pts;
}

function AuraRiseFX({ origin, scale }) {
  const rows = [
    { dy: 6, half: 7, color: "var(--fx-primary)", delay: 0 },
    { dy: 4, half: 4, color: "var(--fx-secondary)", delay: 60 },
    { dy: 2, half: 2, color: "var(--fx-glow)", delay: 120 },
  ];
  const particles = [
    { x: -6, y: 0, delay: 0 },
    { x: 0, y: 1, delay: 50 },
    { x: 6, y: 0, delay: 100 },
    { x: 0, y: 3, delay: 150 },
  ];
  return (
    <ScaleGroup center={origin} scale={scale}>
      {rows.map((row, i) => (
        <g
          key={i}
          className="fx8-aura-row"
          style={{ animationDelay: `${row.delay}ms` }}
        >
          {Array.from({ length: row.half * 2 + 1 }, (_, k) => (
            <Dot
              key={k}
              x={origin.x - row.half * DOT + k * DOT}
              y={origin.y + row.dy}
              fill={row.color}
            />
          ))}
        </g>
      ))}
      {particles.map((p, i) => (
        <Dot
          key={i}
          className="fx8-aura-particle"
          x={origin.x + p.x}
          y={origin.y + p.y}
          fill="var(--fx-glow)"
          style={{ animationDelay: `${p.delay}ms` }}
        />
      ))}
    </ScaleGroup>
  );
}

function ChargeOrbFX({ origin, scale }) {
  const dots = [
    { dx: -12, dy: 0, delay: 0 },
    { dx: 12, dy: 0, delay: 0 },
    { dx: 0, dy: -12, delay: 40 },
    { dx: 0, dy: 12, delay: 40 },
    { dx: -12, dy: -12, delay: 80 },
    { dx: 12, dy: -12, delay: 80 },
    { dx: -12, dy: 12, delay: 120 },
    { dx: 12, dy: 12, delay: 120 },
  ];
  const coreRing = [
    [-3, -3], [-1, -3], [1, -3],
    [-3, -1], [1, -1],
    [-3, 1], [-1, 1], [1, 1],
  ];
  return (
    <ScaleGroup center={origin} scale={scale}>
      {dots.map((d, i) => (
        <Dot
          key={i}
          className="fx8-charge-dot"
          x={origin.x + d.dx - 1}
          y={origin.y + d.dy - 1}
          fill="var(--fx-glow)"
          style={{
            "--charge-dx": `${-d.dx}px`,
            "--charge-dy": `${-d.dy}px`,
            animationDelay: `${d.delay}ms`,
          }}
        />
      ))}
      <g className="fx8-charge-core">
        {coreRing.map(([ox, oy], i) => (
          <Dot
            key={i}
            x={origin.x + ox}
            y={origin.y + oy}
            fill="var(--fx-primary)"
          />
        ))}
        <Dot x={origin.x - 1} y={origin.y - 1} fill="var(--fx-glow)" />
      </g>
    </ScaleGroup>
  );
}

function GroundStompFX({ origin, scale }) {
  const cy = origin.y + 6;
  const frames = [
    { w: 14, h: 4, delay: 0 },
    { w: 24, h: 6, delay: 70 },
    { w: 34, h: 8, delay: 140 },
  ];
  const dust = [
    { x: -14, y: 4, dx: -8, delay: 0 },
    { x: 14, y: 4, dx: 8, delay: 60 },
    { x: -10, y: 8, dx: -6, delay: 120 },
    { x: 10, y: 8, dx: 6, delay: 180 },
  ];
  return (
    <ScaleGroup center={origin} scale={scale}>
      {frames.map((f, i) => (
        <g
          key={i}
          className="fx8-stomp-frame"
          style={{ animationDelay: `${f.delay}ms` }}
        >
          {frameDots(origin.x - f.w / 2, cy - f.h / 2, f.w, f.h, "var(--fx-primary)")}
        </g>
      ))}
      {dust.map((d, i) => (
        <Dot
          key={i}
          className="fx8-stomp-dust"
          x={origin.x + d.x}
          y={cy + d.y}
          fill="var(--fx-secondary)"
          style={{
            "--dust-dx": `${d.dx}px`,
            "--dust-dy": "-4px",
            animationDelay: `${d.delay}ms`,
          }}
        />
      ))}
    </ScaleGroup>
  );
}

function DarkMistFX({ origin, scale }) {
  const chunks = [
    { x: -10, y: 2, shape: "square", color: "var(--fx-secondary)", delay: 0 },
    { x: -4, y: -6, shape: "cross", color: "var(--fx-primary)", delay: 50 },
    { x: 2, y: 0, shape: "square", color: "var(--fx-primary)", delay: 100 },
    { x: 8, y: 4, shape: "cross", color: "var(--fx-secondary)", delay: 150 },
    { x: 0, y: 6, shape: "cross", color: "var(--fx-primary)", delay: 200 },
  ];
  const SQUARE = [[0, 0], [2, 0], [0, 2], [2, 2]];
  const CROSS = [[2, 0], [0, 0], [4, 0], [2, -2], [2, 2]];
  return (
    <ScaleGroup center={origin} scale={scale}>
      {chunks.map((c, i) => (
        <g
          key={i}
          className="fx8-mist-chunk"
          style={{ animationDelay: `${c.delay}ms` }}
        >
          {(c.shape === "square" ? SQUARE : CROSS).map(([ox, oy], j) => (
            <Dot
              key={j}
              x={origin.x + c.x + ox}
              y={origin.y + c.y + oy}
              fill={c.color}
            />
          ))}
        </g>
      ))}
    </ScaleGroup>
  );
}

function beamDots(origin, target) {
  const dx = target.x - origin.x;
  const dy = target.y - origin.y;
  const len = Math.hypot(dx, dy) || 1;
  const n = Math.max(8, Math.round(len / 2.5));
  const px = -dy / len;
  const py = dx / len;
  const seen = new Map();
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const cx = origin.x + dx * t;
    const cy = origin.y + dy * t;
    for (const [off, core] of [[-2, false], [0, true], [2, false]]) {
      const x = snap(cx + px * off);
      const y = snap(cy + py * off);
      const key = `${x},${y}`;
      const prev = seen.get(key);
      if (!prev || (core && !prev.core)) seen.set(key, { x, y, core });
    }
  }
  return [...seen.values()];
}

function energyDots(origin, target) {
  const dx = target.x - origin.x;
  const dy = target.y - origin.y;
  const len = Math.hypot(dx, dy) || 1;
  const px = -dy / len;
  const py = dx / len;
  const tStops = [0.3, 0.55, 0.8];
  return tStops.map((t, i) => ({
    x: snap(origin.x + dx * t + px * 4),
    y: snap(origin.y + dy * t + py * 4),
    core: i % 2 === 0,
    delay: i * 40,
  }));
}

function BeamRayFX({ origin, targets, scale }) {
  return (
    <g>
      {targets.map((target, ti) => (
        <ScaleGroup key={ti} center={target} scale={scale}>
          {beamDots(origin, target).map((d, i) => (
            <Dot
              key={i}
              className="fx8-beam-dot"
              x={d.x}
              y={d.y}
              fill={d.core ? "var(--fx-glow)" : "var(--fx-primary)"}
            />
          ))}
          {energyDots(origin, target).map((d, i) => (
            <Dot
              key={i}
              className="fx8-beam-energy"
              x={d.x}
              y={d.y}
              fill={d.core ? "var(--fx-glow)" : "var(--fx-primary)"}
              style={{ animationDelay: `${d.delay}ms` }}
            />
          ))}
        </ScaleGroup>
      ))}
    </g>
  );
}

function WindStormFX({ isPlayerAttack }) {
  const area = isPlayerAttack ? { top: 12, height: 36 } : { top: 52, height: 36 };
  const dir = isPlayerAttack ? 1 : -1;
  const xStart = dir > 0 ? -24 : 112;
  const streaks = [
    { y: 4, len: 8, delay: 0, color: "primary" },
    { y: 8, len: 10, delay: 40, color: "glow" },
    { y: 12, len: 12, delay: 80, color: "primary" },
    { y: 16, len: 10, delay: 120, color: "primary" },
    { y: 20, len: 8, delay: 0, color: "glow" },
    { y: 24, len: 12, delay: 40, color: "secondary" },
    { y: 28, len: 10, delay: 80, color: "primary" },
    { y: 32, len: 8, delay: 120, color: "glow" },
  ];
  return (
    <g>
      <rect
        className="fx8-wind-curtain"
        x={0}
        y={area.top}
        width={100}
        height={area.height}
        fill="var(--fx-secondary)"
      />
      {streaks.map((s, i) => (
        <g
          key={i}
          className="fx8-wind-streak"
          style={{
            "--wind-run": `${120 * dir}px`,
            animationDelay: `${s.delay}ms`,
          }}
        >
          {Array.from({ length: s.len }, (_, k) => (
            <Dot
              key={k}
              x={xStart + k * DOT}
              y={area.top + s.y}
              fill={`var(--fx-${s.color})`}
            />
          ))}
        </g>
      ))}
    </g>
  );
}

function GroundWaveFX({ origin, targets, scale }) {
  const start = { x: origin.x, y: origin.y + 6 };
  return (
    <g>
      {targets.map((target, ti) => {
        const points = stairPoints(
          start.x,
          start.y,
          target.x,
          target.y + 6,
        )
          .map(([x, y]) => `${x},${y}`)
          .join(" ");
        return (
          <ScaleGroup key={ti} center={target} scale={scale}>
            <polyline className="fx8-wave-edge" points={points} pathLength={100} />
            <polyline
              className="fx8-wave-body"
              points={points}
              pathLength={100}
            />
          </ScaleGroup>
        );
      })}
    </g>
  );
}

function MeteorRainFX({ targets, scale }) {
  return (
    <g>
      {targets.map((target, ti) => {
        const x = target.x - 3;
        const y = target.y - 3;
        const corners = [[0, 0], [4, 0], [0, 4], [4, 4]];
        const edges = [[2, 0], [0, 2], [4, 2], [2, 4]];
        return (
          <ScaleGroup key={ti} center={target} scale={scale}>
            <g
              className="fx8-meteor"
              style={{ animationDelay: `${ti * 60}ms` }}
            >
              {corners.map(([ox, oy], i) => (
                <Dot key={i} x={x + ox} y={y + oy} fill={INK} />
              ))}
              {edges.map(([ox, oy], i) => (
                <Dot key={i} x={x + ox} y={y + oy} fill="var(--fx-primary)" />
              ))}
              <Dot x={x + 2} y={y + 2} fill="var(--fx-glow)" />
            </g>
          </ScaleGroup>
        );
      })}
    </g>
  );
}

function WaveSurgeFX({ isPlayerAttack }) {
  const area = isPlayerAttack ? { top: 12, height: 36 } : { top: 52, height: 36 };
  const dy = isPlayerAttack ? -10 : 10;
  const heights = [3, 2, 4, 3, 2, 4, 3, 2, 4, 3, 2, 4, 3, 2, 4, 3, 2, 4, 3, 2, 4, 3, 2, 4, 3];
  const rows = [
    { top: area.top + 6, delay: 0 },
    { top: area.top + area.height - 14, delay: 60 },
  ];
  return (
    <g>
      {rows.map((row, ri) => (
        <g
          key={ri}
          className="fx8-surge-wall"
          style={{ "--surge-dy": `${dy}px`, animationDelay: `${row.delay}ms` }}
        >
          {heights.map((h, i) => (
            <g key={i}>
              {Array.from({ length: h }, (_, r) => (
                <Dot
                  key={r}
                  x={i * 4}
                  y={row.top + r * DOT}
                  fill={
                    r === 0
                      ? "var(--fx-glow)"
                      : r === h - 1
                        ? "var(--fx-secondary)"
                        : "var(--fx-primary)"
                  }
                />
              ))}
            </g>
          ))}
        </g>
      ))}
    </g>
  );
}

function SlashCrossFX({ targets, scale }) {
  const sparks = [
    { x: 12, y: 0, delay: 0 },
    { x: -12, y: 0, delay: 30 },
    { x: 0, y: 12, delay: 60 },
    { x: 0, y: -12, delay: 90 },
    { x: 8, y: -8, delay: 120 },
    { x: -8, y: 8, delay: 150 },
  ];
  return (
    <g>
      {targets.map((target, ti) => (
        <ScaleGroup key={ti} center={target} scale={scale}>
          <g className="fx8-slash-x">
            {Array.from({ length: 9 }, (_, i) => {
              const off = -8 + i * DOT;
              const core = i >= 3 && i <= 5;
              const fill = core ? "var(--fx-glow)" : "var(--fx-primary)";
              return (
                <g key={i}>
                  <Dot x={target.x + off - 1} y={target.y - off - 1} fill={fill} />
                  <Dot x={target.x + off - 1} y={target.y + off - 1} fill={fill} />
                </g>
              );
            })}
          </g>
          {sparks.map((s, i) => (
            <Dot
              key={i}
              className="fx8-slash-spark"
              x={target.x + s.x - 1}
              y={target.y + s.y - 1}
              fill="var(--fx-glow)"
              style={{
                "--spark-dx": `${s.x * 0.8}px`,
                "--spark-dy": `${s.y * 0.8}px`,
                animationDelay: `${s.delay}ms`,
              }}
            />
          ))}
        </ScaleGroup>
      ))}
    </g>
  );
}

function BurstRingFX({ targets, scale }) {
  const sparks = [
    { x: 14, y: 0 },
    { x: 7, y: 12 },
    { x: -7, y: 12 },
    { x: -14, y: 0 },
    { x: -7, y: -12 },
    { x: 7, y: -12 },
    { x: 0, y: 14 },
    { x: 0, y: -14 },
  ];
  return (
    <g>
      {targets.map((target, ti) => (
        <ScaleGroup key={ti} center={target} scale={scale}>
          <g className="fx8-burst-frame">
            {frameDots(target.x - 3, target.y - 3, 6, 6, "var(--fx-primary)")}
            {frameDots(target.x - 2, target.y - 2, 4, 4, "var(--fx-glow)")}
          </g>
          {sparks.map((s, i) => (
            <Dot
              key={i}
              className="fx8-burst-spark"
              x={target.x + s.x - 1}
              y={target.y + s.y - 1}
              fill="var(--fx-glow)"
              style={{
                "--spark-dx": `${s.x}px`,
                "--spark-dy": `${s.y}px`,
                animationDelay: `${i * 25}ms`,
              }}
            />
          ))}
        </ScaleGroup>
      ))}
    </g>
  );
}

function SparkleStarFX({ targets, scale }) {
  const offsets = [
    { x: -11, y: -9, delay: 0 },
    { x: 11, y: -7, delay: 100 },
    { x: -9, y: 9, delay: 0 },
    { x: 10, y: 8, delay: 100 },
  ];
  const PLUS = [[-2, -1], [0, -1], [2, -1], [-1, -3], [-1, 1], [1, -3], [1, 1]];
  const XMARK = [[-3, -3], [3, -3], [-3, 3], [3, 3]];
  return (
    <g>
      {targets.map((target, ti) => (
        <ScaleGroup key={ti} center={target} scale={scale}>
          {offsets.map((o, i) => (
            <g key={i}>
              <g
                className="fx8-star-plus"
                style={{ animationDelay: `${o.delay}ms` }}
              >
                {PLUS.map(([ox, oy], j) => (
                  <Dot
                    key={j}
                    x={target.x + o.x + ox}
                    y={target.y + o.y + oy}
                    fill="var(--fx-glow)"
                  />
                ))}
              </g>
              <g
                className="fx8-star-x"
                style={{ animationDelay: `${o.delay}ms` }}
              >
                {XMARK.map(([ox, oy], j) => (
                  <Dot
                    key={j}
                    x={target.x + o.x + ox}
                    y={target.y + o.y + oy}
                    fill="var(--fx-primary)"
                  />
                ))}
              </g>
            </g>
          ))}
        </ScaleGroup>
      ))}
    </g>
  );
}

function IceCrystalsFX({ targets, scale }) {
  const offsets = [
    { x: -10, y: -8, delay: 0 },
    { x: 10, y: -6, delay: 40 },
    { x: -7, y: 8, delay: 80 },
    { x: 8, y: 7, delay: 120 },
  ];
  const ARMS = [[-2, 0], [2, 0], [0, -2], [0, 2], [-4, 0], [4, 0], [0, -4], [0, 4]];
  const DIAGONALS = [[-2, -2], [2, -2], [-2, 2], [2, 2]];
  return (
    <g>
      {targets.map((target, ti) => (
        <ScaleGroup key={ti} center={target} scale={scale}>
          {offsets.map((o, i) => {
            const cx = target.x + o.x;
            const cy = target.y + o.y;
            return (
              <g
                key={i}
                className="fx8-crystal"
                style={{
                  "--crystal-dx": `${o.x * 0.7}px`,
                  "--crystal-dy": `${o.y * 0.7}px`,
                  animationDelay: `${o.delay}ms`,
                }}
              >
                <Dot x={cx - 1} y={cy - 1} fill="var(--fx-primary)" />
                {ARMS.map(([ox, oy], j) => (
                  <Dot
                    key={j}
                    x={cx - 1 + ox}
                    y={cy - 1 + oy}
                    fill="var(--fx-glow)"
                  />
                ))}
                {DIAGONALS.map(([ox, oy], j) => (
                  <Dot
                    key={8 + j}
                    x={cx - 1 + ox}
                    y={cy - 1 + oy}
                    fill="var(--fx-glow)"
                  />
                ))}
              </g>
            );
          })}
        </ScaleGroup>
      ))}
    </g>
  );
}

function BoltStrikeFX({ targets, scale }) {
  return (
    <g>
      {targets.map((target, ti) => {
        const x = target.x;
        const y = target.y;
        const points = [
          [x - 4, y - 26],
          [x - 4, y - 14],
          [x + 4, y - 14],
          [x + 4, y - 4],
          [x - 2, y - 4],
          [x - 2, y + 2],
          [x, y + 2],
        ]
          .map(([px, py]) => `${px},${py}`)
          .join(" ");
        return (
          <ScaleGroup key={ti} center={target} scale={scale}>
            <polyline className="fx8-bolt-edge" points={points} />
            <polyline className="fx8-bolt-primary" points={points} />
            <polyline className="fx8-bolt-core" points={points} />
          </ScaleGroup>
        );
      })}
    </g>
  );
}

function RockDropFX({ targets, scale }) {
  const rockDots = [
    [2, -6, INK],
    [4, -6, INK],
    [6, -6, INK],
    [0, -4, INK],
    [2, -4, "var(--fx-secondary)"],
    [4, -4, "var(--fx-primary)"],
    [6, -4, "var(--fx-secondary)"],
    [0, -2, INK],
    [2, -2, "var(--fx-secondary)"],
    [4, -2, "var(--fx-primary)"],
    [6, -2, "var(--fx-secondary)"],
    [0, 0, "var(--fx-secondary)"],
    [2, 0, "var(--fx-secondary)"],
    [4, 0, "var(--fx-secondary)"],
    [6, 0, INK],
  ];
  const shards = [
    { x: -14, y: -8, dx: -8, dy: -6 },
    { x: 12, y: -8, dx: 8, dy: -6 },
    { x: -14, y: 4, dx: -8, dy: 6 },
    { x: 12, y: 4, dx: 8, dy: 6 },
  ];
  return (
    <g>
      {targets.map((target, ti) => (
        <ScaleGroup key={ti} center={target} scale={scale}>
          <g className="fx8-rock">
            {rockDots.map(([ox, oy, fill], i) => (
              <Dot key={i} x={target.x + ox} y={target.y + oy} fill={fill} />
            ))}
          </g>
          {shards.map((s, i) => (
            <g
              key={i}
              className="fx8-rock-shard"
              style={{
                "--shard-dx": `${s.dx}px`,
                "--shard-dy": `${s.dy}px`,
              }}
            >
              {Array.from({ length: 9 }, (_, k) => {
                const ox = (k % 3) * DOT;
                const oy = Math.floor(k / 3) * DOT;
                return (
                  <Dot
                    key={k}
                    x={target.x + s.x + ox}
                    y={target.y + s.y + oy}
                    fill={k === 4 ? "var(--fx-primary)" : INK}
                  />
                );
              })}
            </g>
          ))}
        </ScaleGroup>
      ))}
    </g>
  );
}

function PillarEruptFX({ targets, scale }) {
  return (
    <g>
      {targets.map((target, ti) => (
        <ScaleGroup key={ti} center={target} scale={scale}>
          <g className="fx8-pillar">
            {Array.from({ length: 13 }, (_, r) => (
              <g key={r}>
                <Dot x={target.x - 4} y={target.y - 24 + r * DOT} fill={INK} />
                <Dot
                  x={target.x - 2}
                  y={target.y - 24 + r * DOT}
                  fill="var(--fx-primary)"
                />
                <Dot x={target.x} y={target.y - 24 + r * DOT} fill="var(--fx-glow)" />
                <Dot x={target.x + 2} y={target.y - 24 + r * DOT} fill={INK} />
              </g>
            ))}
          </g>
        </ScaleGroup>
      ))}
    </g>
  );
}

function ClawTripleFX({ targets, scale }) {
  const lines = [
    { ox: -8, oy: -8, delay: 0 },
    { ox: -8, oy: -4, delay: 50 },
    { ox: -8, oy: 0, delay: 100 },
  ];
  return (
    <g>
      {targets.map((target, ti) => (
        <ScaleGroup key={ti} center={target} scale={scale}>
          {lines.map((line, li) => (
            <g
              key={li}
              className="fx8-claw"
              style={{ animationDelay: `${line.delay}ms` }}
            >
              {Array.from({ length: 5 }, (_, i) => (
                <Dot
                  key={i}
                  x={target.x + line.ox + i * DOT - 1}
                  y={target.y + line.oy + i * DOT - 1}
                  fill={i % 2 === 0 ? "var(--fx-glow)" : "var(--fx-primary)"}
                />
              ))}
            </g>
          ))}
        </ScaleGroup>
      ))}
    </g>
  );
}

// prefers-reduced-motion 環境下の代替表示：対象スロット上のシンプルなドット枠
function TargetFrame({ targets, scale }) {
  const PERIMETER = [
    [-4, -4], [-2, -4], [0, -4], [2, -4],
    [-4, -2], [2, -2],
    [-4, 0], [2, 0],
  ];
  return (
    <g className="fx8-target-frame">
      {targets.map((target, ti) => (
        <ScaleGroup key={ti} center={target} scale={scale}>
          {PERIMETER.map(([ox, oy], i) => (
            <Dot
              key={i}
              x={target.x + ox}
              y={target.y + oy}
              fill="var(--fx-glow)"
            />
          ))}
        </ScaleGroup>
      ))}
    </g>
  );
}

// 絶対座標で描画するパーツを基準点（ターゲット中心・発射元中心）を基点にスケーリングし、
// 位置ズレなく中心基準で縮小・拡大する。scale===1 は恒等変換のため素通し。
function ScaleGroup({ center, scale, children }) {
  if (scale === 1) return <g>{children}</g>;
  const { x, y } = center;
  return (
    <g
      transform={`translate(${x}, ${y}) scale(${scale}) translate(${-x}, ${-y})`}
    >
      {children}
    </g>
  );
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
