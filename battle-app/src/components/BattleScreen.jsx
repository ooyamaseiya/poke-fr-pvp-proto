import { useEffect, useRef, useState } from "react";
import { useBattleAudio } from "../hooks/useBattleAudio.js";
import { playAttackSequence } from "../utils/battleAnimation.js";
import { playBgm, stopBgm } from "../utils/battleBgm.js";
import {
  INITIAL_ANIM_STATE,
  MAX_TURNS,
  calcTotalRemainingHp,
  calculateDamage,
  computeDamageResult,
  countAlive,
  determineTurnOrder,
  judgeBattleResult,
  makeField,
  normalizeTeam,
  preventSoftlock,
  updateFatigue,
} from "../utils/battleLogic.js";
import { speak, stopSpeaking, unlockTts } from "../utils/battleTts.js";
import { getMoveRecipe, loadMoveMaster } from "../utils/moveApi.js";
import BattleAudioControls from "./battle/BattleAudioControls.jsx";
import BattleConfirmBox from "./battle/BattleConfirmBox.jsx";
import BattleStage from "./battle/BattleStage.jsx";
import "./BattleScreen.css";
import BenchSelectModal from "./BenchSelectModal.jsx";
import ResultModal from "./ResultModal.jsx";

// 既存単体テスト（test-fatigue.mjs / verify-unit.mjs）互換のための re-export
export {
  MAX_TURNS,
  calcTotalRemainingHp,
  calculateDamage,
  computeDamageResult,
  countAlive,
  judgeBattleResult,
  preventSoftlock,
  updateFatigue,
};

const PHASE_SELECT_P1 = "SELECT_P1";
const PHASE_HANDOVER_TO_P2 = "HANDOVER_TO_P2";
const PHASE_SELECT_P2 = "SELECT_P2";
const PHASE_SPEED_RESULT = "SPEED_RESULT";
const PHASE_EXEC_FIRST = "EXEC_FIRST";
const PHASE_EXEC_SECOND = "EXEC_SECOND";
const PHASE_REPLACE_P1 = "REPLACE_P1";
const PHASE_HANDOVER_REPLACE_P2 = "HANDOVER_REPLACE_P2";
const PHASE_REPLACE_P2 = "REPLACE_P2";
const PHASE_TEST_END = "TEST_END";
const PHASE_RESULT = "RESULT";

// バトル画面（オフライン2人対戦）
export default function BattleScreen({ p1Team, p2Team, onBack }) {
  const p1 = normalizeTeam(p1Team);
  const p2 = normalizeTeam(p2Team);

  const [p1Field, setP1Field] = useState(() => makeField(p1));
  const [p2Field, setP2Field] = useState(() => makeField(p2));
  const [p1Bench, setP1Bench] = useState(() => (p1Team || []).slice(3, 6));
  const [p2Bench, setP2Bench] = useState(() => (p2Team || []).slice(3, 6));
  const [turnPhase, setTurnPhase] = useState(PHASE_SELECT_P1);
  const [pendingIndex, setPendingIndex] = useState(null);
  const [turn, setTurn] = useState(1);
  const [p1SelectedIndex, setP1SelectedIndex] = useState(null);
  const [p2SelectedIndex, setP2SelectedIndex] = useState(null);
  const [turnOrder, setTurnOrder] = useState(null);
  const [message, setMessage] = useState("");
  const [battleResult, setBattleResult] = useState(null);
  const [animState, setAnimState] = useState(INITIAL_ANIM_STATE);
  const [isAnimating, setIsAnimating] = useState(false);

  const {
    sfxMuted,
    ttsMuted,
    bgmMuted,
    toggleSfx,
    toggleTts,
    toggleBgm,
  } = useBattleAudio();

  const lastSpokenKeyRef = useRef("");
  const sequenceIdRef = useRef(0);

  useEffect(() => {
    return () => {
      sequenceIdRef.current += 1;
      stopSpeaking();
      stopBgm();
    };
  }, []);

  // Step 3: 技マスタ（演出レシピ）の取得・キャッシュ（オフライン時は静かに無視）
  useEffect(() => {
    loadMoveMaster();
  }, []);

  const waitStep = (ms, seqId) =>
    new Promise((resolve) => {
      window.setTimeout(() => {
        resolve(sequenceIdRef.current === seqId);
      }, ms);
    });

  const p1InitialTotal = p1.length + (p1Team || []).slice(3, 6).length;
  const p2InitialTotal = p2.length + (p2Team || []).slice(3, 6).length;
  const p1KoCount = Math.max(0, p2InitialTotal - countAlive(p2Field, p2Bench));
  const p2KoCount = Math.max(0, p1InitialTotal - countAlive(p1Field, p1Bench));

  const selectP1 = (i) => {
    setP1SelectedIndex(i);
    setTurnPhase(PHASE_HANDOVER_TO_P2);
  };

  const selectP2 = (i) => {
    setP2SelectedIndex(i);
    const result = determineTurnOrder(p1Field[p1SelectedIndex], p2Field[i]);
    setTurnOrder(result);
    setTurnPhase(PHASE_SPEED_RESULT);
    runTurnFlow(result, p1Field, p2Field, p1SelectedIndex, i);
  };

  const confirmSelection = () => {
    if (pendingIndex === null) return;
    const chosen = pendingIndex;
    setPendingIndex(null);
    if (turnPhase === PHASE_SELECT_P1) selectP1(chosen);
    else if (turnPhase === PHASE_SELECT_P2) selectP2(chosen);
  };

  const executeSingleAttack = async ({
    seqId,
    attackerSide,
    defenderSide,
    attackerIndex,
    defenderIndex,
    attacker,
    defenderField,
  }) => {
    const { nextField, totalDamage } = computeDamageResult(
      attacker,
      defenderField,
    );
    // 攻撃前の生存ポケモンのインデックス配列（全体攻撃の対象スロット）
    const targetIndices = defenderField
      .map((p, i) => (p.isFainted ? null : i))
      .filter((i) => i !== null);
    // Step 3: 技マスタ（/api/moves）から技名の演出レシピを解決。
    // 未登録・オフライン（null）の場合は従来どおり自動エフェクト・SE で再生する。
    const recipe = getMoveRecipe(attacker.moveName);
    const baseAnim = {
      attackerSide,
      defenderSide,
      attackerIndex,
      defenderIndex,
      targetIndices,
      moveName: attacker.moveName || "",
      moveType: attacker.moveType || "",
      moveCategory: attacker.moveCategory || "",
      isSpecial: !!attacker.isSpecial,
      effectiveness: 1,
      damage: totalDamage,
      gimmickType: attacker.gimmickType || "",
      attackerName: attacker.name || "",
      fxColorType: recipe ? recipe.fxColorType : "",
      fxLayers: recipe ? recipe.fxLayers : [],
      fxDurationMs: recipe ? recipe.fxDurationMs : 450,
      sfxAttackId: recipe ? recipe.sfxAttackId : "",
      sfxHitId: recipe ? recipe.sfxHitId : "",
    };
    const faintedNames = nextField.filter((p) => p.isFainted).map((p) => p.name);
    const completed = await playAttackSequence({
      baseAnim,
      announceMessage: `P${attackerSide === "player" ? "1" : "2"} の ${attacker.name} の ${attacker.moveName}！`,
      speakAttackText: `${attacker.name}の${attacker.moveName}！`,
      waitStep: (ms) => waitStep(ms, seqId),
      setAnimState,
      setMessage,
      onHpDrop: () => {
        if (defenderSide === "player") setP1Field(nextField);
        else setP2Field(nextField);
      },
      faintedNames,
    });

    if (!completed) {
      return { canceled: true, nextDefenderField: defenderField };
    }
    return { canceled: false, nextDefenderField: nextField };
  };

  const proceedAfterP1Replace = (latestP1Field, latestP2Field, latestP2Bench) => {
    if (latestP2Field.some((p) => p.isFainted) && latestP2Bench.length > 0) {
      setTurnPhase(PHASE_HANDOVER_REPLACE_P2);
      setMessage(
        "P2の ポケモンが たおれた！ つぎに だす ポケモンを えらんでね！",
      );
      return;
    }
    if (
      latestP1Field.every((p) => p.isFainted) ||
      latestP2Field.every((p) => p.isFainted)
    ) {
      setTurnPhase(PHASE_TEST_END);
      setMessage("せんぱつ 3たいが ぜんめつした！ リセットしてね");
      return;
    }
    setTurn((prev) => prev + 1);
    setTurnPhase(PHASE_SELECT_P1);
  };

  const runTurnFlow = async (order, p1F0, p2F0, p1Sel, p2Sel) => {
    let p1F = p1F0;
    let p2F = p2F0;
    const p1Attacked = new Set();
    const p2Attacked = new Set();
    const seqId = sequenceIdRef.current;

    try {
      if (!(await waitStep(1200, seqId))) return;
      setIsAnimating(true);

      const firstPlayer = order.first;
      const secondPlayer = order.second;
      const firstPokemon = firstPlayer === "P1" ? p1F[p1Sel] : p2F[p2Sel];
      const firstSide = firstPlayer === "P1" ? "player" : "enemy";
      const secondSide = secondPlayer === "P1" ? "player" : "enemy";

      if (firstPlayer === "P1") p1Attacked.add(p1Sel);
      else p2Attacked.add(p2Sel);

      setTurnPhase(PHASE_EXEC_FIRST);
      const firstResult = await executeSingleAttack({
        seqId,
        attackerSide: firstSide,
        defenderSide: secondSide,
        attackerIndex: firstPlayer === "P1" ? p1Sel : p2Sel,
        defenderIndex: secondPlayer === "P1" ? p1Sel : p2Sel,
        attacker: firstPokemon,
        defenderField: secondPlayer === "P1" ? p1F : p2F,
      });
      if (firstResult.canceled) return;
      if (secondPlayer === "P1") p1F = firstResult.nextDefenderField;
      else p2F = firstResult.nextDefenderField;

      const secondPokemon = secondPlayer === "P1" ? p1F[p1Sel] : p2F[p2Sel];
      if (secondPokemon.isFainted || secondPokemon.currentHp <= 0) {
        setMessage(`${secondPokemon.name} は たおれた！`);
        speak(`${secondPokemon.name}はたおれた！`);
        if (!(await waitStep(1200, seqId))) return;
      } else {
        if (secondPlayer === "P1") p1Attacked.add(p1Sel);
        else p2Attacked.add(p2Sel);
        setTurnPhase(PHASE_EXEC_SECOND);
        const secondResult = await executeSingleAttack({
          seqId,
          attackerSide: secondSide,
          defenderSide: firstSide,
          attackerIndex: secondPlayer === "P1" ? p1Sel : p2Sel,
          defenderIndex: firstPlayer === "P1" ? p1Sel : p2Sel,
          attacker: secondPokemon,
          defenderField: firstPlayer === "P1" ? p1F : p2F,
        });
        if (secondResult.canceled) return;
        if (firstPlayer === "P1") p1F = secondResult.nextDefenderField;
        else p2F = secondResult.nextDefenderField;
      }

      p1F = updateFatigue(p1F, p1Attacked);
      p2F = updateFatigue(p2F, p2Attacked);
      setP1Field(p1F);
      setP2Field(p2F);

      setP1SelectedIndex(null);
      setP2SelectedIndex(null);
      setTurnOrder(null);
      setPendingIndex(null);

      const isBattleOver =
        countAlive(p1F, p1Bench) === 0 ||
        countAlive(p2F, p2Bench) === 0 ||
        turn >= MAX_TURNS;

      if (isBattleOver) {
        setBattleResult(
          judgeBattleResult(
            p1F,
            p1Bench,
            p2F,
            p2Bench,
            p1InitialTotal,
            p2InitialTotal,
          ),
        );
        setTurnPhase(PHASE_RESULT);
        return;
      }

      if (p1F.some((p) => p.isFainted) && p1Bench.length > 0) {
        setTurnPhase(PHASE_REPLACE_P1);
        setMessage(
          "P1の ポケモンが たおれた！ つぎに だす ポケモンを えらんでね！",
        );
      } else {
        proceedAfterP1Replace(p1F, p2F, p2Bench);
      }
    } finally {
      setAnimState(INITIAL_ANIM_STATE);
      setIsAnimating(false);
    }
  };

  const replaceFromBench = (playerKey, benchIndex) => {
    const isP1 = playerKey === "P1";
    const field = isP1 ? p1Field : p2Field;
    const bench = isP1 ? p1Bench : p2Bench;
    const faintedIndex = field.findIndex((p) => p.isFainted);
    if (faintedIndex === -1) return;

    const benchPokemon = bench[benchIndex];
    const freshPokemon = {
      ...benchPokemon,
      currentHp: benchPokemon.maxHp,
      isFainted: false,
      fatigueTurns: 0,
    };
    const nextField = field.map((p, i) =>
      i === faintedIndex ? freshPokemon : p,
    );
    const nextBench = bench.filter((_, i) => i !== benchIndex);

    if (isP1) {
      setP1Field(nextField);
      setP1Bench(nextBench);
    } else {
      setP2Field(nextField);
      setP2Bench(nextBench);
    }
    setMessage(`${playerKey} は ${benchPokemon.name} を くりだした！`);

    if (nextField.some((p) => p.isFainted) && nextBench.length > 0) {
      setTurnPhase(isP1 ? PHASE_REPLACE_P1 : PHASE_REPLACE_P2);
    } else {
      setP1SelectedIndex(null);
      setP2SelectedIndex(null);
      setTurnOrder(null);
      proceedAfterP1Replace(
        isP1 ? nextField : p1Field,
        isP1 ? p2Field : nextField,
        isP1 ? p2Bench : nextBench,
      );
    }
  };

  const resetSelection = () => {
    sequenceIdRef.current += 1;
    setAnimState(INITIAL_ANIM_STATE);
    setIsAnimating(false);
    setP1SelectedIndex(null);
    setP2SelectedIndex(null);
    setTurnOrder(null);
    setPendingIndex(null);
    setTurnPhase(PHASE_SELECT_P1);
  };

  const resetAll = () => {
    sequenceIdRef.current += 1;
    setAnimState(INITIAL_ANIM_STATE);
    setIsAnimating(false);
    setP1Field(makeField(p1));
    setP2Field(makeField(p2));
    setP1Bench((p1Team || []).slice(3, 6));
    setP2Bench((p2Team || []).slice(3, 6));
    setTurn(1);
    setP1SelectedIndex(null);
    setP2SelectedIndex(null);
    setTurnOrder(null);
    setPendingIndex(null);
    setTurnPhase(PHASE_SELECT_P1);
    setBattleResult(null);
  };

  const p1Selected = p1SelectedIndex !== null ? p1Field[p1SelectedIndex] : null;
  const p2Selected = p2SelectedIndex !== null ? p2Field[p2SelectedIndex] : null;
  const isSelectingPhase =
    turnPhase === PHASE_SELECT_P1 || turnPhase === PHASE_SELECT_P2;
  const activeTeam = turnPhase === PHASE_SELECT_P1 ? p1Field : p2Field;
  const pendingPokemon =
    isSelectingPhase && pendingIndex !== null ? activeTeam[pendingIndex] : null;

  let displayMessage = "";
  if (
    turnPhase === PHASE_EXEC_FIRST ||
    turnPhase === PHASE_EXEC_SECOND ||
    turnPhase === PHASE_REPLACE_P1 ||
    turnPhase === PHASE_HANDOVER_REPLACE_P2 ||
    turnPhase === PHASE_REPLACE_P2 ||
    turnPhase === PHASE_TEST_END
  ) {
    displayMessage = message;
  } else if (turnPhase === PHASE_SELECT_P1) {
    displayMessage = "P1の ターン！ こうげきする ポケモンを タップしてね！";
  } else if (turnPhase === PHASE_SELECT_P2) {
    displayMessage = "P2の ターン！ こうげきする ポケモンを タップしてね！";
  } else if (turnPhase === PHASE_SPEED_RESULT && turnOrder) {
    const firstPokemon = turnOrder.first === "P1" ? p1Selected : p2Selected;
    displayMessage = turnOrder.isTie
      ? `すばやさが おなじ(▲${p1Selected?.spd})！ ランダムで せんこうは ${turnOrder.first} の ${firstPokemon?.name} に きまった！`
      : `P1(▲${p1Selected?.spd}) vs P2(▲${p2Selected?.spd})！ せんこうは ${turnOrder.first} の ${firstPokemon?.name}！`;
  }

  useEffect(() => {
    let key = "";
    let text = "";
    if (turnPhase === PHASE_SELECT_P1) {
      key = `sel:P1:${turn}`;
      text = "プレイヤー1のターン！たたかうポケモンをタップしてね";
    } else if (turnPhase === PHASE_SELECT_P2) {
      key = `sel:P2:${turn}`;
      text = "プレイヤー2のターン！たたかうポケモンをタップしてね";
    } else if (
      turnPhase === PHASE_HANDOVER_TO_P2 ||
      turnPhase === PHASE_HANDOVER_REPLACE_P2
    ) {
      key = "handover";
      text = "プレイヤー2にわたしてね";
    } else if (
      turnPhase === PHASE_REPLACE_P1 ||
      turnPhase === PHASE_REPLACE_P2
    ) {
      key = `replace:${turnPhase}`;
      text = "つぎにだすポケモンをえらんでね";
    } else if (turnPhase === PHASE_RESULT && battleResult) {
      key = `result:${battleResult.winner}`;
      text =
        battleResult.winner === "P1"
          ? "プレイヤー1のかち！やったね！"
          : battleResult.winner === "P2"
            ? "プレイヤー2のかち！やったね！"
            : "ひきわけ！";
    }
    if (key && key !== lastSpokenKeyRef.current) {
      lastSpokenKeyRef.current = key;
      speak(text);
    }
  }, [turnPhase, battleResult, turn]);

  useEffect(() => {
    if (!pendingPokemon) return;
    unlockTts();
    speak(`${pendingPokemon.name}！これでよければオッケーをおしてね`);
  }, [pendingPokemon]);

  useEffect(() => {
    if (turnPhase === PHASE_RESULT && battleResult) {
      playBgm(battleResult.winner === "DRAW" ? "defeat" : "victory", {
        loop: false,
      });
    } else {
      playBgm("battle", { loop: true });
    }
  }, [turnPhase, battleResult]);

  return (
    <div className="battle-screen">
      <header className="battle-header">
        <span className="battle-turn">
          TURN {turn}/{MAX_TURNS}
        </span>
        <div className="battle-header-right">
          <span className="battle-score">
            P1 {p1KoCount} - {p2KoCount} P2
          </span>
          <span className="battle-bench-count" title="P1の控え残数">
            P1ひかえ: {p1Bench.length}
          </span>
          <span className="battle-bench-count" title="P2の控え残数">
            P2ひかえ: {p2Bench.length}
          </span>
          <BattleAudioControls
            sfxMuted={sfxMuted}
            ttsMuted={ttsMuted}
            bgmMuted={bgmMuted}
            onToggleSfx={toggleSfx}
            onToggleTts={toggleTts}
            onToggleBgm={toggleBgm}
          />
          <button
            className="battle-reset-hp"
            data-sfx="cancel"
            onClick={resetAll}
            disabled={isAnimating}
            title="テスト用：全HP回復して最初からやり直す"
          >
            HPリセット
          </button>
          <button
            className="battle-back"
            data-sfx="cancel"
            onClick={onBack}
            disabled={isAnimating}
          >
            もどる
          </button>
        </div>
      </header>

      <BattleStage
        topField={p2Field}
        bottomField={p1Field}
        animState={animState}
        pendingPokemon={pendingPokemon}
        pendingSide={
          pendingPokemon
            ? turnPhase === PHASE_SELECT_P2
              ? "enemy"
              : "player"
            : null
        }
        getTopCardProps={(p, i) => {
          const selectable =
            turnPhase === PHASE_SELECT_P2 &&
            !isAnimating &&
            !p.isFainted &&
            p.fatigueTurns === 0;
          const extraClassName =
            turnPhase === PHASE_SPEED_RESULT && i === p2SelectedIndex
              ? "battle-card-selected battle-card-selected-p2"
              : turnPhase === PHASE_SELECT_P2 && i === pendingIndex
                ? "battle-card-pending battle-card-pending-p2"
                : "";
          return {
            selectable,
            extraClassName,
            ariaPressed: turnPhase === PHASE_SELECT_P2 && i === pendingIndex,
            onSelect: setPendingIndex,
            orderBadge:
              turnPhase === PHASE_SPEED_RESULT && i === p2SelectedIndex && turnOrder
                ? { isFirst: turnOrder.first === "P2" }
                : null,
          };
        }}
        getBottomCardProps={(p, i) => {
          const selectable =
            turnPhase === PHASE_SELECT_P1 &&
            !isAnimating &&
            !p.isFainted &&
            p.fatigueTurns === 0;
          const extraClassName =
            turnPhase === PHASE_SPEED_RESULT && i === p1SelectedIndex
              ? "battle-card-selected battle-card-selected-p1"
              : turnPhase === PHASE_SELECT_P1 && i === pendingIndex
                ? "battle-card-pending battle-card-pending-p1"
                : "";
          return {
            selectable,
            extraClassName,
            ariaPressed: turnPhase === PHASE_SELECT_P1 && i === pendingIndex,
            onSelect: setPendingIndex,
            orderBadge:
              turnPhase === PHASE_SPEED_RESULT && i === p1SelectedIndex && turnOrder
                ? { isFirst: turnOrder.first === "P1" }
                : null,
          };
        }}
      />

      <div className="battle-message">
        {pendingPokemon ? (
          <BattleConfirmBox
            pokemon={pendingPokemon}
            onConfirm={confirmSelection}
            disabled={isAnimating}
          />
        ) : (
          <div className="battle-message-row">
            <p>{displayMessage}</p>
            {turnPhase === PHASE_SPEED_RESULT && (
              <button
                type="button"
                className="battle-message-reset"
                data-sfx="cancel"
                onClick={resetSelection}
                disabled={isAnimating}
              >
                もういちど えらぶ
              </button>
            )}
            {turnPhase === PHASE_TEST_END && (
              <button
                type="button"
                className="battle-message-reset"
                data-sfx="cancel"
                onClick={resetAll}
                disabled={isAnimating}
              >
                もういちど えらぶ（HPリセット）
              </button>
            )}
          </div>
        )}
      </div>

      {turnPhase === PHASE_HANDOVER_TO_P2 && (
        <div className="battle-handover">
          <div className="battle-handover-window">
            <div className="battle-handover-title">
              P2に スマホを わたしてね！
            </div>
            <p className="battle-handover-sub">
              P1の せんたくは かくされているよ
            </p>
            <button
              className="battle-handover-btn"
              data-sfx="confirm"
              onClick={() => {
                setPendingIndex(null);
                setTurnPhase(PHASE_SELECT_P2);
              }}
            >
              P2 じゅんび OK！
            </button>
          </div>
        </div>
      )}

      {turnPhase === PHASE_HANDOVER_REPLACE_P2 && (
        <div className="battle-handover">
          <div className="battle-handover-window">
            <div className="battle-handover-title">
              P2に スマホを わたしてね！
            </div>
            <p className="battle-handover-sub">
              P2の ポケモンが たおれたよ！ ひかえから えらんでね
            </p>
            <button
              className="battle-handover-btn"
              data-sfx="confirm"
              onClick={() => {
                setTurnPhase(PHASE_REPLACE_P2);
                setMessage(
                  "P2の ポケモンが たおれた！ つぎに だす ポケモンを えらんでね！",
                );
              }}
            >
              P2 こうたい じゅんび OK！
            </button>
          </div>
        </div>
      )}

      <BenchSelectModal
        isOpen={turnPhase === PHASE_REPLACE_P1}
        playerLabel="P1"
        benchPokemons={p1Bench}
        onSelect={(idx) => replaceFromBench("P1", idx)}
      />

      <BenchSelectModal
        isOpen={turnPhase === PHASE_REPLACE_P2}
        playerLabel="P2"
        benchPokemons={p2Bench}
        onSelect={(idx) => replaceFromBench("P2", idx)}
      />

      <ResultModal
        isOpen={turnPhase === PHASE_RESULT && battleResult !== null}
        winner={battleResult?.winner ?? "DRAW"}
        reason={battleResult?.reason ?? ""}
        p1Ko={battleResult?.p1Ko ?? 0}
        p2Ko={battleResult?.p2Ko ?? 0}
        p1RemainingHp={battleResult?.p1RemainingHp ?? 0}
        p2RemainingHp={battleResult?.p2RemainingHp ?? 0}
        onRematch={resetAll}
        onReturnTitle={onBack}
      />
    </div>
  );
}
