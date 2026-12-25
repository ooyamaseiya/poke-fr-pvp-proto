import { useEffect, useRef, useState } from "react";
import { evaluateMegaShoot } from "../../utils/battleLogic.js";
import { playUiSfx, playCutInSfx } from "../../utils/battleSfx.js";
import { useI18n } from "../../i18n/i18n.jsx";
import "./MegaShootModal.css";

const TIME_LIMIT_MS = 4000;
const RESULT_SHOW_MS = 550;
const TOTAL_TARGETS = 3;
// 発射とみなす最小の上方向スワイプ量（px）。
// 静止タップの震えで誤発射しないようにする。
const MIN_SWIPE_DY = -30;
const FLIGHT_MS = 200;

export default function MegaShootModal({ isOpen, onComplete }) {
  const { t } = useI18n();
  const [phase, setPhase] = useState("playing");
  const [timeLeft, setTimeLeft] = useState(TIME_LIMIT_MS);
  const [result, setResult] = useState(null);
  const [flight, setFlight] = useState(null);
  const [hitFlags, setHitFlags] = useState([false, false, false]);

  const judgedRef = useRef(false);
  const hitsRef = useRef(0);
  const hitRef = useRef([false, false, false]);
  const flightActiveRef = useRef(false);
  const startRef = useRef(0);
  const rafRef = useRef(0);
  const flightTimerRef = useRef(0);
  const resultTimerRef = useRef(0);
  const pointerStartRef = useRef(null);
  const orbRef = useRef(null);
  const targetRefs = useRef([]);
  const onCompleteRef = useRef(onComplete);
  onCompleteRef.current = onComplete;

  const reducedMotion =
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  const finish = (r) => {
    if (judgedRef.current) return;
    judgedRef.current = true;
    flightActiveRef.current = false;
    cancelAnimationFrame(rafRef.current);
    window.clearTimeout(flightTimerRef.current);
    window.clearTimeout(resultTimerRef.current);
    setResult(r);
    setFlight(null);
    setPhase("result");
    if (r.rank === "PERFECT") playCutInSfx();
    else if (r.rank === "GOOD") playUiSfx("confirm");
    else playUiSfx("cancel");
    resultTimerRef.current = window.setTimeout(() => {
      onCompleteRef.current?.(r);
    }, RESULT_SHOW_MS);
  };

  // スワイプ方向のレイと各標的の円交差で命中判定。
  // 角度幅は「オーブから見た標的の視界半角」で決める（レイアウト非依存）。
  const resolveShot = (originX, originY, dx, dy) => {
    let best = -1;
    let bestDist = Infinity;
    targetRefs.current.forEach((el, i) => {
      if (!el || hitRef.current[i]) return;
      const r = el.getBoundingClientRect();
      const tx = r.left + r.width / 2;
      const ty = r.top + r.height / 2;
      const dist = Math.hypot(tx - originX, ty - originY);
      if (dist === 0) return;
      const halfWidth = Math.asin(Math.min(1, (r.width / 2) / dist));
      const toTarget = Math.atan2(ty - originY, tx - originX);
      const swipe = Math.atan2(dy, dx);
      let delta = Math.abs(swipe - toTarget);
      if (delta > Math.PI) delta = 2 * Math.PI - delta;
      if (delta <= halfWidth && dist < bestDist) {
        best = i;
        bestDist = dist;
      }
    });
    if (best < 0) {
      playUiSfx("cancel");
      return;
    }
    hitRef.current[best] = true;
    hitsRef.current += 1;
    setHitFlags(hitRef.current.slice());
    playUiSfx("confirm");
    if (hitsRef.current >= TOTAL_TARGETS) {
      finish(evaluateMegaShoot(hitsRef.current, TOTAL_TARGETS));
    }
  };

  // PC/キーボードフォールバック：標的を直接タップ/クリックでも発射・命中する
  const shootTarget = (i) => {
    if (judgedRef.current || hitRef.current[i]) return;
    const el = targetRefs.current[i];
    if (!el) return;
    const r = el.getBoundingClientRect();
    const orb = orbRef.current?.getBoundingClientRect();
    const dx = r.left + r.width / 2 - (orb ? orb.left + orb.width / 2 : 0);
    const dy = r.top + r.height / 2 - (orb ? orb.top + orb.height / 2 : 0);
    if (dy >= 0) return; // 標的がオーブ下にある異常配置は発射しない
    if (flightActiveRef.current) return;
    const originX = orb ? orb.left + orb.width / 2 : 0;
    const originY = orb ? orb.top + orb.height / 2 : 0;
    flightActiveRef.current = true;
    setFlight({ dx, dy });
    flightTimerRef.current = window.setTimeout(() => {
      flightActiveRef.current = false;
      setFlight(null);
      resolveShot(originX, originY, dx, dy);
    }, reducedMotion ? 0 : FLIGHT_MS);
  };

  const onPointerDown = (e) => {
    if (judgedRef.current) return;
    pointerStartRef.current = { x: e.clientX, y: e.clientY };
  };

  const onPointerUp = (e) => {
    if (judgedRef.current || !pointerStartRef.current) return;
    const dx = e.clientX - pointerStartRef.current.x;
    const dy = e.clientY - pointerStartRef.current.y;
    pointerStartRef.current = null;
    if (dy >= MIN_SWIPE_DY) return;
    if (flightActiveRef.current) return;
    const orb = orbRef.current?.getBoundingClientRect();
    if (!orb) return;
    flightActiveRef.current = true;
    setFlight({ dx, dy });
    flightTimerRef.current = window.setTimeout(() => {
      flightActiveRef.current = false;
      setFlight(null);
      resolveShot(
        orb.left + orb.width / 2,
        orb.top + orb.height / 2,
        dx,
        dy,
      );
    }, reducedMotion ? 0 : FLIGHT_MS);
  };

  useEffect(() => {
    if (!isOpen) return undefined;
    judgedRef.current = false;
    hitsRef.current = 0;
    hitRef.current = [false, false, false];
    flightActiveRef.current = false;
    pointerStartRef.current = null;
    setHitFlags([false, false, false]);
    setTimeLeft(TIME_LIMIT_MS);
    setPhase("playing");
    setResult(null);
    setFlight(null);
    startRef.current = performance.now();

    const tick = (now) => {
      const left = TIME_LIMIT_MS - (now - startRef.current);
      if (left <= 0) {
        setTimeLeft(0);
        finish(evaluateMegaShoot(hitsRef.current, TOTAL_TARGETS));
        return;
      }
      setTimeLeft(left);
      rafRef.current = window.requestAnimationFrame(tick);
    };
    rafRef.current = window.requestAnimationFrame(tick);

    // スワイプの pointerup はステージ外で離しても判定できるように window 側で捕捉
    window.addEventListener("pointerup", onPointerUp);

    return () => {
      cancelAnimationFrame(rafRef.current);
      window.clearTimeout(flightTimerRef.current);
      window.clearTimeout(resultTimerRef.current);
      window.removeEventListener("pointerup", onPointerUp);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  if (!isOpen) return null;

  const badgeText =
    result?.rank === "PERFECT"
      ? t("megaShoot.badgePerfect")
      : result?.rank === "GOOD"
        ? t("megaShoot.badgeGood")
        : t("megaShoot.badgeMiss");

  return (
    <div className="mega-shoot-modal" role="dialog" aria-label={t("megaShoot.title")}>
      <div className="mega-shoot-window">
        <div className="mega-shoot-title">{t("megaShoot.title")}</div>
        <p className="mega-shoot-hint">{t("megaShoot.hint")}</p>
        <div
          className="mega-shoot-stage"
          onPointerDown={onPointerDown}
          onPointerUp={onPointerUp}
          onPointerCancel={() => (pointerStartRef.current = null)}
        >
          {[0, 1, 2].map((i) => (
            <button
              key={i}
              type="button"
              className={`mega-shoot-target mega-shoot-target-${i}${
                hitFlags[i] ? " is-hit" : ""
              }`}
              ref={(el) => (targetRefs.current[i] = el)}
              onClick={() => shootTarget(i)}
              aria-label={`ターゲット ${i + 1}`}
            >
              <span className="mega-shoot-target-core" aria-hidden="true" />
            </button>
          ))}
          <div
            ref={orbRef}
            className={`mega-shoot-orb${flight ? " is-flying" : ""}`}
            style={
              flight
                ? { transform: `translate(${flight.dx}px, ${flight.dy}px)` }
                : undefined
            }
            aria-hidden="true"
          />
        </div>
        <div className="mega-shoot-timer" aria-hidden="true">
          <div
            className="mega-shoot-timer-fill"
            style={{ width: `${(timeLeft / TIME_LIMIT_MS) * 100}%` }}
          />
        </div>
        {phase === "result" && (
          <div className="mega-shoot-badge">
            <span className="mega-shoot-badge-text">{badgeText}</span>
          </div>
        )}
      </div>
    </div>
  );
}
