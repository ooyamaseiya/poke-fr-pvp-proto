import "./PhaseSplashOverlay.css";

// フェーズ遷移スプラッシュ：渡された splash がある間だけ描画し、
// 終了後にアンマウント（次の表示時に CSS アニメーションを確実に再発火させる）。
// pointer-events: none の非ブロッキング設計で、フェード中にカードタップを阻害しない。

const VARIANT_CLASS = {
  p1: "phase-splash-p1",
  p2: "phase-splash-p2",
  gold: "phase-splash-gold",
  neutral: "phase-splash-neutral",
};

export default function PhaseSplashOverlay({ splash }) {
  if (!splash) return null;

  const variantClass = VARIANT_CLASS[splash.variant] ?? VARIANT_CLASS.neutral;

  return (
    <div
      key={splash.key}
      className={`phase-splash ${variantClass}`}
      data-splash-key={splash.key}
      aria-hidden="true"
    >
      <div className="phase-splash-backdrop" />
      <div className="phase-splash-banner">
        <span className="phase-splash-title">{splash.title}</span>
        {splash.subtitle ? (
          <span className="phase-splash-subtitle">{splash.subtitle}</span>
        ) : null}
      </div>
    </div>
  );
}
