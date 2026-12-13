function StadiumBackdrop() {
  return (
    <>
      <div className="battle-sky" aria-hidden="true">
        <svg
          className="battle-sky-stadium"
          viewBox="0 0 420 100"
          preserveAspectRatio="xMidYMax slice"
        >
          <defs>
            <pattern
              id="battle-crowd-dots"
              width="14"
              height="10"
              patternUnits="userSpaceOnUse"
            >
              <circle cx="3" cy="3" r="1.6" fill="rgba(255, 255, 255, 0.4)" />
              <circle cx="10" cy="7" r="1.4" fill="rgba(255, 255, 255, 0.26)" />
            </pattern>
          </defs>
          <path d="M0 36 Q210 12 420 36 L420 60 L0 60 Z" fill="#46688f" />
          <path
            d="M0 36 Q210 12 420 36 L420 60 L0 60 Z"
            fill="url(#battle-crowd-dots)"
          />
          <path d="M0 60 L420 60 L420 88 L0 88 Z" fill="#365578" />
          <path
            d="M0 60 L420 60 L420 88 L0 88 Z"
            fill="url(#battle-crowd-dots)"
          />
          <g>
            <rect x="30" y="12" width="4" height="26" fill="#5a7391" />
            <rect x="22" y="5" width="20" height="8" rx="3" fill="#e8f1fa" />
            <rect x="150" y="12" width="4" height="26" fill="#5a7391" />
            <rect x="142" y="5" width="20" height="8" rx="3" fill="#e8f1fa" />
            <rect x="266" y="12" width="4" height="26" fill="#5a7391" />
            <rect x="258" y="5" width="20" height="8" rx="3" fill="#e8f1fa" />
            <rect x="386" y="12" width="4" height="26" fill="#5a7391" />
            <rect x="378" y="5" width="20" height="8" rx="3" fill="#e8f1fa" />
          </g>
          <rect x="0" y="88" width="420" height="4" fill="#f4f8fc" />
          <g fill="#e8f0f8">
            <rect x="18" y="92" width="3" height="8" />
            <rect x="70" y="92" width="3" height="8" />
            <rect x="122" y="92" width="3" height="8" />
            <rect x="174" y="92" width="3" height="8" />
            <rect x="226" y="92" width="3" height="8" />
            <rect x="278" y="92" width="3" height="8" />
            <rect x="330" y="92" width="3" height="8" />
            <rect x="382" y="92" width="3" height="8" />
          </g>
        </svg>
      </div>

      <div className="battle-ground-2d" aria-hidden="true">
        <svg
          className="battle-ground-svg"
          viewBox="0 0 420 360"
          preserveAspectRatio="none"
        >
          <defs>
            <linearGradient id="grass-base" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#6ec468" />
              <stop offset="50%" stopColor="#449647" />
              <stop offset="100%" stopColor="#2a6b31" />
            </linearGradient>
          </defs>
          <rect x="0" y="0" width="420" height="360" fill="url(#grass-base)" />
          <g fill="rgba(255, 255, 255, 0.06)">
            <polygon points="175,0 245,0 290,360 130,360" />
            <polygon points="35,0 105,0 -30,360 -190,360" />
            <polygon points="315,0 385,0 610,360 450,360" />
          </g>
          <g fill="rgba(10, 40, 14, 0.07)">
            <rect x="0" y="18" width="420" height="22" />
            <rect x="0" y="68" width="420" height="36" />
            <rect x="0" y="148" width="420" height="54" />
            <rect x="0" y="264" width="420" height="76" />
          </g>
          <g fill="none" stroke="rgba(255, 255, 255, 0.55)">
            <line x1="56" y1="16" x2="364" y2="16" strokeWidth="2" />
            <line x1="56" y1="16" x2="-8" y2="360" strokeWidth="3.5" />
            <line x1="364" y1="16" x2="428" y2="360" strokeWidth="3.5" />
          </g>
          <g
            fill="none"
            stroke="rgba(255, 255, 255, 0.9)"
            strokeWidth="4.5"
            filter="drop-shadow(0 1px 1px rgba(0, 0, 0, 0.3))"
          >
            <line x1="27" y1="175" x2="182" y2="175" />
            <line x1="238" y1="175" x2="393" y2="175" />
            <ellipse cx="210" cy="175" rx="102" ry="34" />
          </g>
          <ellipse
            cx="210"
            cy="175"
            rx="28"
            ry="10"
            fill="rgba(255, 255, 255, 0.88)"
            stroke="rgba(255, 255, 255, 0.95)"
            strokeWidth="3.5"
          />
        </svg>
        {/* 敵側台座（楕円） */}
        <div className="battle-base-enemy" />
        {/* 味方側台座（楕円） */}
        <div className="battle-base-player" />
      </div>
    </>
  );
}

export default StadiumBackdrop;
