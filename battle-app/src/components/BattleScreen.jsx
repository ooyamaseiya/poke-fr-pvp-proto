import { useEffect, useRef, useState } from "react";
import { useBattleAudio } from "../hooks/useBattleAudio.js";
import { playAttackSequence } from "../utils/battleAnimation.js";
import { playBgm, stopBgm } from "../utils/battleBgm.js";
import {
  GIMMICK_TIMING_RESULTS,
  INITIAL_ANIM_STATE,
  MAX_TURNS,
  applyMegaEvolution,
  calcTotalRemainingHp,
  calculateDamage,
  canUseGimmick,
  computeDamageResult,
  countAlive,
  determineTurnOrder,
  evaluateGimmickTiming,
  getEffectiveAttacker,
  hasMegaForm,
  hasValidGimmick,
  judgeBattleResult,
  makeField,
  normalizeTeam,
  preventSoftlock,
  updateFatigue,
} from "../utils/battleLogic.js";
import { speakKey, stopSpeaking } from "../utils/battleTts.js";
import { getMoveRecipe, loadMoveMaster } from "../utils/moveApi.js";
import { useI18n } from "../i18n/i18n.jsx";
import BattleAudioControls from "./battle/BattleAudioControls.jsx";
import BattleConfirmBox from "./battle/BattleConfirmBox.jsx";
import BattleStage from "./battle/BattleStage.jsx";
import GimmickTimingModal from "./battle/GimmickTimingModal.jsx";
import PhaseSplashOverlay from "./battle/PhaseSplashOverlay.jsx";
import "./BattleScreen.css";
import BenchSelectModal from "./BenchSelectModal.jsx";
import ResultModal from "./ResultModal.jsx";

// 既存単体テスト（test-fatigue.mjs / verify-unit.mjs）互換のための re-export
export {
  GIMMICK_TIMING_RESULTS,
  MAX_TURNS,
  applyMegaEvolution,
  calcTotalRemainingHp,
  calculateDamage,
  computeDamageResult,
  countAlive,
  determineTurnOrder,
  evaluateGimmickTiming,
  getEffectiveAttacker,
  hasMegaForm,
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

export default function BattleScreen({ p1Team, p2Team, onBack }) {
  const { t } = useI18n();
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
  const [p1GimmickUses, setP1GimmickUses] = useState(2);
  const [p2GimmickUses, setP2GimmickUses] = useState(2);
  const [selectedMoveKind, setSelectedMoveKind] = useState("normal");
  const [timingTarget, setTimingTarget] = useState(null);
  const [splash, setSplash] = useState(null);
  const p1UseGimmickRef = useRef(false);
  const p1GimmickResultRef = useRef(null);
  const p2GimmickResultRef = useRef(null);

  const useGimmick = selectedMoveKind === "gimmick";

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
  const lastSplashKeyRef = useRef("");

  useEffect(() => {
    return () => {
      sequenceIdRef.current += 1;
      stopSpeaking();
      stopBgm();
    };
  }, []);

  useEffect(() => {
    loadMoveMaster();
  }, []);

  // mega_evolve フェーズで画像を差し替える直前に空白が出るのを防ぎ、
  // 先発・控えのメガ front/back をマウント時点でウォームアップする
  useEffect(() => {
    const urls = [];
    for (const p of [...(p1Team || []), ...(p2Team || [])]) {
      const front = p.megaForm?.sprites?.front;
      const back = p.megaForm?.sprites?.back;
      if (front) urls.push(front);
      if (back) urls.push(back);
    }
    for (const url of urls) {
      const img = new Image();
      img.src = url;
    }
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
    p1UseGimmickRef.current = useGimmick;
    setSelectedMoveKind("normal");
    setTurnPhase(PHASE_HANDOVER_TO_P2);
  };

  const selectP2 = (i) => {
    setP2SelectedIndex(i);
    setSelectedMoveKind("normal");
    // 発動ターンからメガ後 spd で行動順を決めるため、getEffectiveAttacker で参照する
    const result = determineTurnOrder(
      getEffectiveAttacker(p1Field[p1SelectedIndex], p1UseGimmickRef.current),
      getEffectiveAttacker(p2Field[i], useGimmick),
    );
    setTurnOrder(result);
    setTurnPhase(PHASE_SPEED_RESULT);
    runTurnFlow(result, p1Field, p2Field, p1SelectedIndex, i);
  };

  const confirmSelection = (kind) => {
    if (pendingIndex === null) return;
    const chosen = pendingIndex;
    setPendingIndex(null);
    // ギミック技：即座にフェーズを進めず、目押しミニゲームを先に判定する
    if (kind === "gimmick") {
      setTimingTarget({
        player: turnPhase === PHASE_SELECT_P1 ? "P1" : "P2",
        index: chosen,
      });
      return;
    }
    setSelectedMoveKind("normal");
    if (turnPhase === PHASE_SELECT_P1) selectP1(chosen);
    else if (turnPhase === PHASE_SELECT_P2) selectP2(chosen);
  };

  const handleTimingComplete = (result) => {
    const target = timingTarget;
    setTimingTarget(null);
    if (!target) return;
    setSelectedMoveKind("normal");
    if (target.player === "P1") {
      p1UseGimmickRef.current = true;
      p1GimmickResultRef.current = result;
      setP1SelectedIndex(target.index);
      setTurnPhase(PHASE_HANDOVER_TO_P2);
    } else {
      // P2：既存の selectP2 経路（useGimmick はこの closure で true）
      p2GimmickResultRef.current = result;
      selectP2(target.index);
    }
  };

  const executeSingleAttack = async ({
    seqId,
    attackerSide,
    defenderSide,
    attackerIndex,
    defenderIndex,
    attacker,
    defenderField,
    useGimmick: atkUseGimmick = false,
    gimmickChargeMult = 1.0,
    gimmickRank = "",
  }) => {
    const didUseGimmick =
      atkUseGimmick &&
      hasValidGimmick(attacker) &&
      !attacker?.hasUsedGimmick;
    // メガシンカはダメージ計算前に変身後のステータスで計算する（gimmickAtkBonus の二重加算は calculateBaseDamage 側で防止）
    const didMegaEvolve =
      didUseGimmick && hasMegaForm(attacker) && !attacker?.isMegaEvolved;
    const evolvedAttacker = didMegaEvolve ? applyMegaEvolution(attacker) : attacker;
    const { nextField, totalDamage, effectiveness } = computeDamageResult(
      evolvedAttacker,
      defenderField,
      {
        useGimmick: didUseGimmick,
        gimmickChargeMult: didUseGimmick ? gimmickChargeMult : 1.0,
      },
    );
    const targetIndices = defenderField
      .map((p, i) => (p.isFainted ? null : i))
      .filter((i) => i !== null);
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
      isSpecial: !!didUseGimmick,
      didMegaEvolve,
      effectiveness,
      damage: totalDamage,
      gimmickType: attacker.gimmickType || "",
      gimmickRank: didUseGimmick ? gimmickRank : "",
      attackerName: attacker.name || "",
      fxColorType: recipe ? recipe.fxColorType : "",
      fxLayers: recipe ? recipe.fxLayers : [],
      fxDurationMs: recipe ? recipe.fxDurationMs : 450,
      fxIntervalMs: recipe ? recipe.fxIntervalMs : 350,
      fxScale: recipe ? recipe.fxScale : 0.7,
      fxShake: recipe ? recipe.fxShake : "normal",
      sfxAttackId: recipe ? recipe.sfxAttackId : "",
      sfxHitId: recipe ? recipe.sfxHitId : "",
    };
    const hasFainted = nextField.some((p) => p.isFainted);
    const completed = await playAttackSequence({
      baseAnim,
      announceMessage: t("battle.attackAnnounce", {
        player: attackerSide === "player" ? "P1" : "P2",
        name: attacker.name,
        move: attacker.moveName,
      }),
      damageMessage: t("battle.damageDealt"),
      waitStep: (ms) => waitStep(ms, seqId),
      setAnimState,
      setMessage,
      // mega_evolve フェーズで攻撃側フィールドの画像・ステータスを即差し替えする
      onTransform: () => {
        if (!didMegaEvolve) return;
        const evolved = { ...evolvedAttacker, hasUsedGimmick: true };
        if (attackerSide === "player") {
          setP1Field((f) => f.map((p, i) => (i === attackerIndex ? evolved : p)));
        } else {
          setP2Field((f) => f.map((p, i) => (i === attackerIndex ? evolved : p)));
        }
      },
      onHpDrop: () => {
        if (defenderSide === "player") setP1Field(nextField);
        else setP2Field(nextField);
      },
      hasFainted,
    });

    if (!completed) {
      return { canceled: true, nextDefenderField: defenderField };
    }
    return {
      canceled: false,
      nextDefenderField: nextField,
      didUseGimmick,
      didMegaEvolve,
      evolvedAttacker,
    };
  };

  const proceedAfterP1Replace = (latestP1Field, latestP2Field, latestP2Bench) => {
    if (latestP2Field.some((p) => p.isFainted) && latestP2Bench.length > 0) {
      setTurnPhase(PHASE_HANDOVER_REPLACE_P2);
      setMessage(t("battle.replaceP2Msg"));
      return;
    }
    if (
      latestP1Field.every((p) => p.isFainted) ||
      latestP2Field.every((p) => p.isFainted)
    ) {
      setTurnPhase(PHASE_TEST_END);
      setMessage(t("battle.leadAllFainted"));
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
    const firstUseGimmick =
      order.first === "P1" ? p1UseGimmickRef.current : useGimmick;
    const secondUseGimmick =
      order.second === "P1" ? p1UseGimmickRef.current : useGimmick;
    const firstGimmickResult =
      order.first === "P1" ? p1GimmickResultRef.current : p2GimmickResultRef.current;
    const secondGimmickResult =
      order.second === "P1" ? p1GimmickResultRef.current : p2GimmickResultRef.current;

    try {
      if (!(await waitStep(3000, seqId))) return;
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
        useGimmick: firstUseGimmick,
        gimmickChargeMult: firstGimmickResult?.multiplier ?? 1.0,
        gimmickRank: firstGimmickResult?.rank ?? "",
      });
      if (firstResult.canceled) return;
      if (secondPlayer === "P1") p1F = firstResult.nextDefenderField;
      else p2F = firstResult.nextDefenderField;

      // メガシンカした場合は変身後のステータスをローカルフィールドに即反映し、
      // 後攻の計算・疲労更新・次ターン以降も変身後の def/type/spd を対したままにする
      if (firstResult.didMegaEvolve) {
        const atkField = firstPlayer === "P1" ? p1F : p2F;
        atkField[firstPlayer === "P1" ? p1Sel : p2Sel] = {
          ...firstResult.evolvedAttacker,
          hasUsedGimmick: true,
        };
      }

      // ギミック消費（先攻が実際に発動した場合）
      if (firstResult.didUseGimmick) {
        if (firstPlayer === "P1") {
          p1F[p1Sel] = { ...p1F[p1Sel], hasUsedGimmick: true };
          setP1GimmickUses((u) => Math.max(0, u - 1));
        } else {
          p2F[p2Sel] = { ...p2F[p2Sel], hasUsedGimmick: true };
          setP2GimmickUses((u) => Math.max(0, u - 1));
        }
      }

      const secondPokemon = secondPlayer === "P1" ? p1F[p1Sel] : p2F[p2Sel];
      if (secondPokemon.isFainted || secondPokemon.currentHp <= 0) {
        setMessage(t("battle.faintedMsg", { name: secondPokemon.name }));
        if (!(await waitStep(3000, seqId))) return;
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
          useGimmick: secondUseGimmick,
          gimmickChargeMult: secondGimmickResult?.multiplier ?? 1.0,
          gimmickRank: secondGimmickResult?.rank ?? "",
        });
        if (secondResult.canceled) return;
        if (firstPlayer === "P1") p1F = secondResult.nextDefenderField;
        else p2F = secondResult.nextDefenderField;

        if (secondResult.didMegaEvolve) {
          const atkField = secondPlayer === "P1" ? p1F : p2F;
          atkField[secondPlayer === "P1" ? p1Sel : p2Sel] = {
            ...secondResult.evolvedAttacker,
            hasUsedGimmick: true,
          };
        }

        // ギミック消費（後攻が実際に発動した場合）
        if (secondResult.didUseGimmick) {
          if (secondPlayer === "P1") {
            p1F[p1Sel] = { ...p1F[p1Sel], hasUsedGimmick: true };
            setP1GimmickUses((u) => Math.max(0, u - 1));
          } else {
            p2F[p2Sel] = { ...p2F[p2Sel], hasUsedGimmick: true };
            setP2GimmickUses((u) => Math.max(0, u - 1));
          }
        }
      }

      p1F = updateFatigue(p1F, p1Attacked);
      p2F = updateFatigue(p2F, p2Attacked);
      setP1Field(p1F);
      setP2Field(p2F);

      setP1SelectedIndex(null);
      setP2SelectedIndex(null);
      setTurnOrder(null);
      setPendingIndex(null);
      setSelectedMoveKind("normal");
      setTimingTarget(null);
      p1UseGimmickRef.current = false;
      p1GimmickResultRef.current = null;
      p2GimmickResultRef.current = null;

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
        setMessage(t("battle.replaceP1Msg"));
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
      // 控えから出たポケモンの初回被弾は軽減される（被弾後に消費）
      hasSwitchInGuard: true,
      hasUsedGimmick: false,
      isMegaEvolved: false,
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
    setTimingTarget(null);
    setSelectedMoveKind("normal");
    p1GimmickResultRef.current = null;
    p2GimmickResultRef.current = null;
    setTurnPhase(PHASE_SELECT_P1);
  };

  const resetAll = () => {
    sequenceIdRef.current += 1;
    setAnimState(INITIAL_ANIM_STATE);
    setIsAnimating(false);
    // 再戦時に 1 ターン目のスプラッシュが再発火するよう、キー履歴をリセット
    lastSplashKeyRef.current = "";
    setSplash(null);
    setP1Field(makeField(p1));
    setP2Field(makeField(p2));
    setP1Bench((p1Team || []).slice(3, 6));
    setP2Bench((p2Team || []).slice(3, 6));
    setTurn(1);
    setP1SelectedIndex(null);
    setP2SelectedIndex(null);
    setTurnOrder(null);
    setPendingIndex(null);
    setTimingTarget(null);
    setTurnPhase(PHASE_SELECT_P1);
    setBattleResult(null);
    setP1GimmickUses(2);
    setP2GimmickUses(2);
    setSelectedMoveKind("normal");
    p1UseGimmickRef.current = false;
    p1GimmickResultRef.current = null;
    p2GimmickResultRef.current = null;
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
    displayMessage = t("battle.selectP1");
  } else if (turnPhase === PHASE_SELECT_P2) {
    displayMessage = t("battle.selectP2");
  } else if (turnPhase === PHASE_SPEED_RESULT && turnOrder) {
    const firstPokemon = turnOrder.first === "P1" ? p1Selected : p2Selected;
    displayMessage = turnOrder.isTie
      ? t("battle.speedTieOffline", {
          spd: p1Selected?.spd,
          first: turnOrder.first,
          name: firstPokemon?.name,
        })
      : t("battle.speedDiffOffline", {
          p1Spd: p1Selected?.spd,
          p2Spd: p2Selected?.spd,
          first: turnOrder.first,
          name: firstPokemon?.name,
        });
  }

  // 状態キーが変化した瞬間だけ 1 回 speakKey を発火させる。
  // キーには turn / pendingIndex のプリミティブ値を使う（オブジェクト参照を避ける）。
  // 技が 1 つしかないポケモン選択時は空キーで、lastSpokenKeyRef を上書きしないことで
  // キャンセル時の再選択で turn_p1 / turn_p2 が再発火しないよう抑止する。
  useEffect(() => {
    let key = "";
    let voiceKey = "";
    if (turnPhase === PHASE_SELECT_P1) {
      if (pendingPokemon) {
        if (canUseGimmick(pendingPokemon, p1GimmickUses)) {
          key = `move-choice:P1:${turn}:${pendingIndex}`;
          voiceKey = "select_move_choice";
        }
      } else {
        key = `sel:P1:${turn}`;
        voiceKey = "turn_p1";
      }
    } else if (turnPhase === PHASE_SELECT_P2) {
      if (pendingPokemon) {
        if (canUseGimmick(pendingPokemon, p2GimmickUses)) {
          key = `move-choice:P2:${turn}:${pendingIndex}`;
          voiceKey = "select_move_choice";
        }
      } else {
        key = `sel:P2:${turn}`;
        voiceKey = "turn_p2";
      }
    } else if (
      turnPhase === PHASE_HANDOVER_TO_P2 ||
      turnPhase === PHASE_HANDOVER_REPLACE_P2
    ) {
      key = "handover";
      voiceKey = "handover_p2";
    } else if (
      turnPhase === PHASE_REPLACE_P1 ||
      turnPhase === PHASE_REPLACE_P2
    ) {
      key = `replace:${turnPhase}`;
      voiceKey = "replace_my";
    } else if (turnPhase === PHASE_RESULT && battleResult) {
      key = `result:${battleResult.winner}`;
      voiceKey =
        battleResult.winner === "P1"
          ? "win_p1"
          : battleResult.winner === "P2"
            ? "win_p2"
            : "draw";
    }
    if (key && key !== lastSpokenKeyRef.current) {
      lastSpokenKeyRef.current = key;
      speakKey(voiceKey);
    }
  }, [
    turnPhase,
    battleResult,
    turn,
    pendingPokemon,
    pendingIndex,
    p1GimmickUses,
    p2GimmickUses,
  ]);

  // フェーズ遷移スプラッシュ：キーが変化しただけで発火（キャンセル・選び直し・ポーリング再描画では出ない）。
  // pendingIndex には依存させないことで、ポケモン選択中・キャンセル時の誤爆を防ぐ。
  useEffect(() => {
    let next = null;
    if (turnPhase === PHASE_SELECT_P1) {
      next = {
        key: "p1-select:" + turn,
        title: t("splash.turnPlayer", { player: "P1" }),
        subtitle: t("splash.turnSub", { turn, maxTurns: MAX_TURNS }),
        variant: "p1",
      };
    } else if (turnPhase === PHASE_SELECT_P2) {
      next = {
        key: "p2-select:" + turn,
        title: t("splash.turnPlayer", { player: "P2" }),
        subtitle: t("splash.turnSub", { turn, maxTurns: MAX_TURNS }),
        variant: "p2",
      };
    } else if (turnPhase === PHASE_REPLACE_P1) {
      next = {
        key: "p1-replace:" + turn,
        title: t("splash.replacePlayer", { player: "P1" }),
        subtitle: t("splash.replaceSub"),
        variant: "p1",
      };
    } else if (turnPhase === PHASE_REPLACE_P2) {
      next = {
        key: "p2-replace:" + turn,
        title: t("splash.replacePlayer", { player: "P2" }),
        subtitle: t("splash.replaceSub"),
        variant: "p2",
      };
    } else if (turnPhase === PHASE_RESULT && battleResult) {
      next = {
        key: "result:" + battleResult.winner,
        title: t("splash.battleFinish"),
        subtitle: "",
        variant: "gold",
      };
    }
    if (next && next.key !== lastSplashKeyRef.current) {
      lastSplashKeyRef.current = next.key;
      setSplash(next);
    }
  }, [turnPhase, turn, battleResult, t]);

  useEffect(() => {
    if (!splash) return;
    const id = window.setTimeout(() => setSplash(null), 3000);
    return () => window.clearTimeout(id);
  }, [splash]);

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
            {t("battle.benchP1", { count: p1Bench.length })}
          </span>
          <span className="battle-bench-count" title="P2の控え残数">
            {t("battle.benchP2", { count: p2Bench.length })}
          </span>
          <span className="battle-gimmick-uses-header">
            {t("battle.gimmickUsesLabel", { count: p1GimmickUses })}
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
            title={t("battle.resetHpTitle")}
          >
            {t("battle.resetHpBtn")}
          </button>
          <button
            className="battle-back"
            data-sfx="cancel"
            onClick={onBack}
            disabled={isAnimating}
          >
            {t("battle.backBtn")}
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
        useGimmick={useGimmick}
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
            onSelect: (idx) => {
              setPendingIndex(idx);
              setSelectedMoveKind("normal");
            },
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
            onSelect: (idx) => {
              setPendingIndex(idx);
              setSelectedMoveKind("normal");
            },
            orderBadge:
              turnPhase === PHASE_SPEED_RESULT && i === p1SelectedIndex && turnOrder
                ? { isFirst: turnOrder.first === "P1" }
                : null,
          };
        }}
      />

      <PhaseSplashOverlay splash={splash} />

      <div className="battle-message">
        {pendingPokemon ? (
          <BattleConfirmBox
            pokemon={pendingPokemon}
            onConfirm={confirmSelection}
            onSelectMove={setSelectedMoveKind}
            disabled={isAnimating}
            remainingGimmickUses={
              turnPhase === PHASE_SELECT_P1 ? p1GimmickUses : p2GimmickUses
            }
            selectedMoveKind={selectedMoveKind}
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
                {t("battle.reselectBtn")}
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
                {t("battle.reselectResetBtn")}
              </button>
            )}
          </div>
        )}
      </div>

      {turnPhase === PHASE_HANDOVER_TO_P2 && (
        <div className="battle-handover">
          <div className="battle-handover-window">
            <div className="battle-handover-title">
              {t("handover.battleTitle")}
            </div>
            <p className="battle-handover-sub">
              {t("handover.battleSubSelect")}
            </p>
            <button
              className="battle-handover-btn"
              data-sfx="confirm"
              onClick={() => {
                setPendingIndex(null);
                setTurnPhase(PHASE_SELECT_P2);
              }}
            >
              {t("handover.battleBtnSelect")}
            </button>
          </div>
        </div>
      )}

      {turnPhase === PHASE_HANDOVER_REPLACE_P2 && (
        <div className="battle-handover">
          <div className="battle-handover-window">
            <div className="battle-handover-title">
              {t("handover.battleTitle")}
            </div>
            <p className="battle-handover-sub">
              {t("handover.battleSubReplace")}
            </p>
            <button
              className="battle-handover-btn"
              data-sfx="confirm"
              onClick={() => {
                setTurnPhase(PHASE_REPLACE_P2);
                setMessage(t("battle.replaceP2Msg"));
              }}
            >
              {t("handover.battleBtnReplace")}
            </button>
          </div>
        </div>
      )}

      <GimmickTimingModal
        isOpen={timingTarget !== null}
        onComplete={handleTimingComplete}
      />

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
