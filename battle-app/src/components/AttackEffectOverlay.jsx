import "./AttackEffectOverlay.css";

// ===== Step UI-3: タイプ別・分類別攻撃エフェクト（AttackEffectOverlay）=====
// 演出状態 animState.phase === 'effect' のときだけ描画し、
// 技タイプ（18タイプ）×技分類（物理・特殊・変化）に応じた 5 テンプレートを描画する。
// 外部アセット・アニメーションライブラリ不使用：インライン SVG + CSS @keyframes のみ。
//
// Step 2 追加：技名（animState.moveName）を最優先で判定する専用エフェクト基盤。
// MOVE_EFFECT_MAP に登録された技名は専用テンプレート（現状: ふぶき → blizzard）で
// 描画し、未登録の技は従来の 5 テンプレート判定へフォールバックする。

// ① 18タイプ配色マップ：moveType（日本語タイプ名）→ { primary, secondary, glow }
// 未設定・未知のタイプは「ノーマル」へフォールバックする。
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

// タイプ配色ルックアップ（未知・未設定 → ノーマル）
function resolveTheme(moveType) {
  return TYPE_THEME_MAP[moveType] || FALLBACK_THEME;
}

// ②-Step2 技名 → 専用エフェクトテンプレート名のマップ（最優先で判定される）
const MOVE_EFFECT_MAP = {
  ふぶき: "blizzard",
};

// 専用テンプレートのデフォルト配色：animState.moveType 未設定（空文字）または
// 未知タイプの場合に、専用テンプレート側の配色へフォールバックする。
// （例: テストポケモン T004「ふぶき」は moveType 未設定 → こおりで描画）
const TEMPLATE_DEFAULT_TYPE = {
  blizzard: "こおり",
};

// ② 動きのテンプレート（5種類）の自動選択ロジック
//   技名が MOVE_EFFECT_MAP に一致 → 専用テンプレート（最優先）
//   変化                          → 'aura'
//   特殊: ほのお/でんき/どく/ゴースト/あく → 'burst'
//         こおり/エスパー/フェアリー/はがね  → 'sparkle'
//         その他（みず・くさ・ドラゴン等）  → 'beam'
//   物理（または未指定）: はがね/こおり/フェアリー → 'sparkle'
//                        その他（かくとう・ノーマル等） → 'slash'
function resolveEffectTemplate(moveType, moveCategory, moveName) {
  // Step 2: 技名（前後空白トリム）による専用テンプレート判定を最優先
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
  // 物理（または未指定）
  if (["はがね", "こおり", "フェアリー"].includes(moveType)) return "sparkle";
  return "slash";
}

// 3スロット基準座標マップ（viewBox 0 0 100 100）
// 2D斜め対峙トレーナー視点：足元基準配置の胴体中心付近に合わせる。
// 敵（奥・右寄せ）：足元 top 71% / 69% / 71% → 胴体中心 y ≈ 56〜58
// 味方（手前・左寄せ）：足元 top 106% / 100% / 106% → 胴体中心 y ≈ 80〜84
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

// スロット座標ルックアップ（index が 0〜2 の範囲外・非整数 → 中央スロット 1）
function getSlot(side, index) {
  const slots = side === "player" ? PLAYER_SLOTS : ENEMY_SLOTS;
  const i =
    Number.isInteger(index) && index >= 0 && index < slots.length
      ? index
      : 1;
  return slots[i];
}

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
// 各被弾点（targets 全座標）中心に斜め交差する 2 本の光線 + 衝撃リング
// + 6 個のドット火花。多点は同時描画で全体攻撃のヒット感を出す。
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

// ---- ② beam（飛翔・ビーム系）----
// 起点（1点）→ 各被弾点（targets 最大3点）への太めのエネルギー線
// （外枠 primary + 芯 glow、dashoffset で伸びて消える）+ 着弾フラッシュリング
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

// ---- ③ burst（爆発・波動系）----
// 各被弾点（targets 全座標）中心から放射状に広がる二重の衝撃波リング
// + 8 個のドットパーティクル（でんき の場合はジグザグ稲波パスを叠加する）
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

// ---- ④ sparkle（金属・光沢系）----
// 各被弾点（targets 全座標）周囲に 4 個の十字星（4芒星）が時間差で
// キラッと拡大・回転・発光 + 中央の鋭い斜めフラッシュ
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

// ---- ⑥ blizzard（専用: ふぶき）----
// 相手陣地全体を吹き荒れる猛吹雪：
// 冷気フラッシュ幕 + 強風ストリーク線 + 氷晶 + 被弾リング。
// isPlayerAttack: 味方攻撃 → 上半分（相手陣地）を 左→右 へ吹き抜ける
//                  敵攻撃   → 下半分（味方陣地）を 右→左 へ吹き抜ける
// 風向き方向ベクトル（ストリーク・氷晶のスライド方向）
const BLIZZARD_DIR = {
  player: { dirX: 1, drop: -6 }, // 左下→右上
  enemy: { dirX: -1, drop: 6 }, // 右上→左下
};

// 強風ストリーク線（6本）：y = 陣地上端からのオフセット、slope = 横幅100に対する落差
const BLIZZARD_STREAKS = [
  { y: 2, slope: 6, width: 1.8, delay: 0, color: "primary" },
  { y: 12, slope: 4, width: 2.4, delay: 40, color: "glow" },
  { y: 20, slope: 8, width: 1.4, delay: 20, color: "primary" },
  { y: 26, slope: 5, width: 2.0, delay: 70, color: "secondary" },
  { y: 8, slope: 10, width: 1.2, delay: 30, color: "glow" },
  { y: 16, slope: 7, width: 1.6, delay: 90, color: "primary" },
];

// 氷晶・雪の結晶（7個）：相手陣地の左(x≈18)・中(x≈50)・右(x≈82)に散らす
const BLIZZARD_CRYSTALS = [
  { x: 18, y: 6, scale: 0.9, delay: 0, color: "glow" },
  { x: 38, y: 20, scale: 1.2, delay: 60, color: "primary" },
  { x: 50, y: 4, scale: 1.0, delay: 30, color: "glow" },
  { x: 62, y: 24, scale: 0.8, delay: 90, color: "primary" },
  { x: 82, y: 8, scale: 1.1, delay: 50, color: "glow" },
  { x: 30, y: 28, scale: 0.7, delay: 110, color: "primary" },
  { x: 70, y: 16, scale: 0.9, delay: 130, color: "glow" },
];

// 6方向クロスの雪の結晶 polygon（中心原点、外径 4・内径 1、12頂点）
const SNOW_POINTS =
  "4,0 0.9,0.5 2,3.5 0,1 -2,3.5 -0.9,0.5 -4,0 -0.9,-0.5 -2,-3.5 0,-1 2,-3.5 0.9,-0.5";

function BlizzardFX({ isPlayerAttack, targets }) {
  // 吹き荒れる対象エリア：
  //   味方攻撃 → 相手陣地（敵：右上 y=44〜72）
  //   敵攻撃   → 味方陣地（味方：左下 y=66〜100）
  const area = isPlayerAttack ? { top: 44, height: 28 } : { top: 66, height: 34 };
  const dir = isPlayerAttack ? BLIZZARD_DIR.player : BLIZZARD_DIR.enemy;
  const xStart = dir.dirX > 0 ? 0 : 100; // 吹雪の出発端
  const xEnd = dir.dirX > 0 ? 100 : 0; // 吹雪の到達端
  const slip = 14 * dir.dirX; // 氷晶のスライド量（px = ユーザー単位）

  return (
    <g>
      {/* 1. 冷気フラッシュ幕：対象陣地エリア全体を覆う半透明の幕 */}
      <rect
        className="fx-blizzard-curtain"
        x={0}
        y={area.top}
        width={100}
        height={area.height}
      />
      {/* 2. 強風ストリーク線：陣地横幅いっぱいに斜めに高速で吹き抜ける */}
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
      {/* 3. 氷晶・雪の結晶：回転＋拡大＋風向きへスライドしながら消える */}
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
      {/* 4. 被弾リング：各ターゲットスロット（targets）に配置。
          prefers-reduced-motion 環境下での代替フェード表示にも使用 */}
      {targets.map((target, ti) => (
        <circle key={ti} className="fx-ring" cx={target.x} cy={target.y} r={7} />
      ))}
    </g>
  );
}

// ---- ⑦〜⑪ Step 3: レイヤー単位のパーツ（3レイヤー・最大3枚重ね）----
// レイヤーIDごとに描画できるパーツをパーツマップ（renderLayerPart）で共通化。
// 既存テンプレート（slash / beam / burst / sparkle / aura / blizzard）の
// 描画関数を再利用し、新パーツを足す構成にする。

// ---- ⑦ charge_orb（発生系：光球収束）----
// 攻撃起点を中心に 4 個の光点が収束しながら中央の光球が膨らんで消える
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

// ---- ⑧ wind_storm（軌道・全体系：吹雪・疾風ストリーク）----
// 被弾側の陣地エリアを高速ストリーク線が横切るとともに
// 半透明の疾風フラッシュ幕が全体を覆う。blizzard と同構造の汎用版。
function WindStormFX({ isPlayerAttack, targets }) {
  // 吹き荒れる対象エリア：
  //   味方攻撃 → 相手陣地（敵：右上 y=44〜72）
  //   敵攻撃   → 味方陣地（味方：左下 y=66〜100）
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

// ---- ⑨ ground_wave（軌道・全体系：地走り衝撃波）----
// 各被弾点の足元を水平方向へ地走りする楕円衝撃波 2 重 + 地面ライン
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

// ---- ⑩ ice_crystals（着弾系：氷晶散乱）----
// 各被弾点の周囲に雪の結晶が散乱し、回転しながら下がって消える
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

// ---- ⑪ bolt_strike（着弾系：稲妻）----
// 各被弾点の上方からジグザグの稲波が落ちる + 着弾リング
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

// レイヤーパーツID → 描画関数のマップ（最大3レイヤー: [発生層, 軌道・全体層, 着弾層]）
// 発生系   : aura_rise / charge_orb
// 軌道・全体系 : beam_ray / wind_storm / ground_wave
// 着弾系   : slash_cross / burst_ring / sparkle_star / ice_crystals / bolt_strike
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

// 攻撃エフェクトオーバーレイ（Step UI-3 + Step 3 レイヤー基盤）
// Props: { animState }
// - phase !== 'effect' のときは null を返す（DOM に残さず、次の攻撃時に
//   CSS アニメーションを確実に再発火させるため）。
// - 配色はルート要素の CSS 変数（--fx-primary / --fx-secondary / --fx-glow）
//   で全テンプレートに注入される。
// - Step 2: 技名（animState.moveName）が MOVE_EFFECT_MAP に一致すると
//   専用テンプレート（blizzard）で描画する。
// - Step 3: animState.fxLayers（空でない配列）が渡された場合は、
//   指定されたパーツIDを順番に重ねて <g> 描画（最大3レイヤー）。
//   animState.fxColorType が指定されていれば配色テーマ解決で moveType より優先。
//   fxLayers が未指定または空の場合は、従来の MOVE_EFFECT_MAP →
//   moveType × moveCategory の自動判定へ完全フォールバック。
export default function AttackEffectOverlay({ animState }) {
  if (animState?.phase !== "effect") return null;

  const isPlayerAttack = animState.attackerSide === "player";

  // Step 3: レイヤーID配列（空要素・無効値を除外、最大3要素）
  const fxLayers = Array.isArray(animState.fxLayers)
    ? animState.fxLayers
        .filter((l) => typeof l === "string" && l.trim() !== "")
        .slice(0, 3)
    : [];
  const isLayerMode = fxLayers.length > 0;

  // テンプレート：レイヤーモードは "layers"、
  // それ以外は従来の 技名 → moveType × moveCategory 自動判定。
  const template = isLayerMode
    ? "layers"
    : resolveEffectTemplate(
        animState.moveType,
        animState.moveCategory,
        animState.moveName,
      );

  // 配色：fxColorType > moveType（Step 3）。
  // 両方未設定（空文字）または未知タイプのときは、
  // 専用テンプレートのデフォルト配色（blizzard → こおり）または
  // ノーマル配色へフォールバック。
  const themeType = animState.fxColorType || animState.moveType;
  const theme =
    (themeType && TYPE_THEME_MAP[themeType]) ||
    resolveTheme(TEMPLATE_DEFAULT_TYPE[template] ?? themeType);
  // でんきのジグザグ稲波は従来テンプレート（burst）時のみ追加。
  // レイヤーモードでは bolt_strike パーツで別途制御する。
  const showBolt =
    !isLayerMode && template === "burst" && animState.moveType === "でんき";

  // 攻撃起点：攻撃者のスロット座標（index 範囲外・非整数 → 中央スロット 1）
  const origin = getSlot(animState.attackerSide, animState.attackerIndex);
  // 着弾座標リスト：targetIndices（空の場合は [defenderIndex ?? 1]）の
  // 各インデックスを防御側のスロット座標へ変換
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
