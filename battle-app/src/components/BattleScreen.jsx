import { useEffect, useRef, useState } from "react";
import { LEAD_COUNT, POKEMON_MASTER } from "../data/pokemonMaster.js";
import {
  getSfxMuted,
  playAttackSfx,
  playCutInSfx,
  playFaintSfx,
  playHitSfx,
  setSfxMuted,
} from "../utils/battleSfx.js";
import {
  getTtsMuted,
  setTtsMuted,
  speak,
  stopSpeaking,
  unlockTts,
} from "../utils/battleTts.js";
import {
  getBgmMuted,
  playBgm,
  setBgmMuted,
  stopBgm,
} from "../utils/battleBgm.js";
import AttackEffectOverlay from "./AttackEffectOverlay.jsx";
import "./BattleScreen.css";
import BenchSelectModal from "./BenchSelectModal.jsx";
import TypeBadge from "./TypeBadge.jsx";
import ResultModal from "./ResultModal.jsx";
import SpecialCutInOverlay from "./SpecialCutInOverlay.jsx";

// 開発中、props が未定義でもクラッシュしないためのダミーフォールバック
// (POKEMON_MASTER の先頭3体を先発3体として使う)
const FALLBACK_TEAM = POKEMON_MASTER.slice(0, LEAD_COUNT);

// props を受けて先発3体の配列に正規化（未定義・空配列はフォールバック）
function normalizeTeam(team) {
  if (!Array.isArray(team) || team.length === 0) return FALLBACK_TEAM;
  return team.slice(0, LEAD_COUNT);
}

// フィールド上の状態を初期化（Step 2-3b）
// 各ポケモンに currentHp / isFainted / fatigueTurns を付与した可変データとする
function makeField(team) {
  return team.map((p) => ({
    ...p,
    currentHp: p.maxHp,
    isFainted: false,
    fatigueTurns: 0, // 0 = 元気（選択可能）、1〜2 = 疲労状態（選択不可）
  }));
}

// ダメージ計算（純粋関数：Step 2-3b）
// 攻撃側1体 → 防御側1体のダメージを計算する
export function calculateDamage(attacker, defender) {
  const base = Math.floor(attacker.atk * 0.65 - defender.def * 0.25);
  const variance = 0.9 + Math.random() * 0.2; // 0.9〜1.1倍の乱数
  return Math.max(15, Math.floor(base * variance)); // 最低保証 15 ダメージ
}

// 全体攻撃の「結果だけ」を事前計算する（純粋関数：Step UI-1）
// 相手の生存ポケモン全員にダメージを計算し、HP反映後の新フィールドと総ダメージ量を返す。
// State（HP）への反映はフェーズ5（hp_drop）で行うため、ここでは計算のみ行う。
// 既存のダメージ計算（calculateDamage / 下限保証15 / 戦闘不能判定）を維持する。
export function computeDamageResult(attacker, defenderField) {
  let totalDamage = 0;
  const nextField = defenderField.map((p) => {
    if (p.isFainted) return p;
    const dmg = calculateDamage(attacker, p);
    const nextHp = Math.max(0, p.currentHp - dmg);
    totalDamage += dmg;
    return { ...p, currentHp: nextHp, isFainted: nextHp <= 0 };
  });
  return { nextField, totalDamage };
}

// 詰み防止ルール（Step 2-3c）：
// 生存ポケモンが1体以上いるのに、生存ポケモン全員が fatigueTurns > 0 なら、
// 生存ポケモンの中で最小の fatigueTurns (minFatigue) を全生存ポケモンに差し引き、
// 最も回復が近いポケモンを 0（選択可能）にする。
// 戦闘不能のポケモンは対象から除外する（除外しないと minFatigue=0 で効果がなくなる）。
export function preventSoftlock(field) {
  const survivors = field.filter((p) => !p.isFainted);
  if (survivors.length === 0) return field;
  if (!survivors.every((p) => p.fatigueTurns > 0)) return field;
  const minFatigue = Math.min(...survivors.map((p) => p.fatigueTurns));
  return field.map((p) =>
    p.isFainted
      ? p
      : { ...p, fatigueTurns: Math.max(0, p.fatigueTurns - minFatigue) },
  );
}

// 疲労状態の更新（Step 2-3c）：ターン終了時に呼ばれる
// field: フィールド配列, attacked: このターンに実際に攻撃したポケモンのインデックス集合
//   1. 攻撃していないポケモンの疲労を減らす（>0 のとき -1、下限0）
//   2. 攻撃したポケモンに疲労を付与（fatigueTurns = 2）
//   3. 詰み防止ルールを適用
export function updateFatigue(field, attacked) {
  const decremented = field.map((p, i) => {
    const wasAttacker = attacked.has(i);
    let fatigue = p.fatigueTurns;
    // 1. 攻撃していないポケモンだけ減らす
    if (!wasAttacker && fatigue > 0) fatigue = Math.max(0, fatigue - 1);
    // 2. 攻撃したポケモンは 2 にセット
    if (wasAttacker) fatigue = 2;
    return { ...p, fatigueTurns: fatigue };
  });
  // 3. 詰み防止
  return preventSoftlock(decremented);
}

// 演出状態（Step UI-1：攻撃シーケンスの単一 State。Step UI-2 / UI-3 が参照する）
// phase: 'idle' | 'announce' | 'cutin' | 'windup' | 'effect' | 'hit' | 'hp_drop'
// attackerSide / defenderSide: 'player'（P1・味方）| 'enemy'（P2・敵）| null
const INITIAL_ANIM_STATE = {
  phase: "idle",
  attackerSide: null,
  defenderSide: null,
  attackerIndex: null, // 攻撃する個体のインデックス（チームの描画ループで一意に判定）
  defenderIndex: null, // 被弾する個体のインデックス
  moveName: "",
  moveType: "", // 技タイプ（例: 'はがね'、未設定時は ''）
  moveCategory: "", // 技分類（'物理' | '特殊' | '変化' | ''）
  isSpecial: false, // 特殊技（Zワザ等）かどうか
  effectiveness: 1, // タイプ相性倍率（例: 2, 1, 0.5、未計算時は 1）
  damage: 0, // 今回のダメージ量
  gimmickType: "", // ギミック種別（例: 'Zワザ'、'テラスタル'、未設定時は ''）
  attackerName: "", // 攻撃側のポケモン名（カットインバナー用）
};

// 最大ターン数（Step 2-4b-2）
const MAX_TURNS = 6;

// 生存ポケモン数を数えるヘルパー（Step 2-4b-2：KO数の算出用）
const countAlive = (field, bench) => {
  const fieldAlive = field.filter((p) => !p.isFainted).length;
  return fieldAlive + bench.length;
};

// 残りHP合計を算出するヘルパー（Step 2-4b-3）：
// 場の生存ポケモンの currentHp 合計と、控えに残っているポケモンの maxHp 合計を足し合わせる
const calcTotalRemainingHp = (field, bench) => {
  const fieldHp = field.reduce(
    (sum, p) => sum + (p.isFainted ? 0 : Math.max(0, p.currentHp)),
    0,
  );
  const benchHp = bench.reduce((sum, p) => sum + p.maxHp, 0);
  return fieldHp + benchHp;
};

// ブラインド選択のターンフェーズ（Step 2-2）+ すばやさ判定結果（Step 2-3a）
// + 攻撃実行・テスト終了（Step 2-3b）
const PHASE_SELECT_P1 = "SELECT_P1";
const PHASE_HANDOVER_TO_P2 = "HANDOVER_TO_P2";
const PHASE_SELECT_P2 = "SELECT_P2";
const PHASE_SPEED_RESULT = "SPEED_RESULT";
const PHASE_EXEC_FIRST = "EXEC_FIRST";
const PHASE_EXEC_SECOND = "EXEC_SECOND";
const PHASE_REPLACE_P1 = "REPLACE_P1"; // P1の控え選択中（Step 2-4a-2）
const PHASE_HANDOVER_REPLACE_P2 = "HANDOVER_REPLACE_P2"; // P2交代前のスマホ受け渡し（目隠し）画面（Step 2-4a-3）
const PHASE_REPLACE_P2 = "REPLACE_P2"; // P2の控え選択中（Step 2-4a-3）
const PHASE_TEST_END = "TEST_END";
const PHASE_RESULT = "RESULT"; // 勝敗判定結果の表示（Step 2-4b-3）

// すばやさ比較による先攻・後攻の決定（純粋関数：Step 2-3a）
// 同速の場合はランダムで先攻を決め、isTie = true を返す。
function determineTurnOrder(p1Pokemon, p2Pokemon) {
  if (p1Pokemon.spd > p2Pokemon.spd) {
    return { first: "P1", second: "P2", isTie: false };
  }
  if (p2Pokemon.spd > p1Pokemon.spd) {
    return { first: "P2", second: "P1", isTie: false };
  }
  const first = Math.random() < 0.5 ? "P1" : "P2";
  return {
    first,
    second: first === "P1" ? "P2" : "P1",
    isTie: true,
  };
}

// HPバーの色（残りHP割合に応じて：>50%緑 / 21〜50%黄 / 20%以下赤）
function hpBarColor(p) {
  const ratio = p.currentHp / p.maxHp;
  if (ratio > 0.5) return "#30B830";
  if (ratio >= 0.21) return "#F8C028";
  return "#E83030";
}

// バトル画面（Step 2-1：見た目のUIレイアウト + Step 2-2：P1選択→目隠し→P2選択→確認の画面遷移
// + Step 2-3a：先攻・後攻の決定 + Step 2-3b：全体攻撃のダメージ計算・HPバー更新・戦闘不能判定）
// P1 / P2 の先発3体が上下で向かい合う、ポケモン金銀風の画面。
export default function BattleScreen({ p1Team, p2Team, onBack }) {
  const p1 = normalizeTeam(p1Team);
  const p2 = normalizeTeam(p2Team);
  // フィールド上のHP状態（バトル中に更新される：Step 2-3b）
  const [p1Field, setP1Field] = useState(() => makeField(p1));
  const [p2Field, setP2Field] = useState(() => makeField(p2));
  // P1の控え（p1Teamの後半3体：Step 2-4a-2）。propsが未定義でもクラッシュしないよう安全に取得
  const [p1Bench, setP1Bench] = useState(() => (p1Team || []).slice(3, 6));
  // P2の控え（p2Teamの後半3体：Step 2-4a-3）
  const [p2Bench, setP2Bench] = useState(() => (p2Team || []).slice(3, 6));
  const [turnPhase, setTurnPhase] = useState(PHASE_SELECT_P1);
  // 仮選択（Step UI-8）：タップで選択状態（確定していない）のポケモンインデックス
  const [pendingIndex, setPendingIndex] = useState(null);
  // 現在ターン数（Step 2-4b-2：1ターン完了時に+1）
  const [turn, setTurn] = useState(1);
  const [p1SelectedIndex, setP1SelectedIndex] = useState(null);
  const [p2SelectedIndex, setP2SelectedIndex] = useState(null);
  // 先攻・後攻の判定結果（Step 2-3a：P2選択後に決定）
  const [turnOrder, setTurnOrder] = useState(null);
  // 攻撃実行・テスト終了フェーズのメッセージ（Step 2-3b）
  const [message, setMessage] = useState("");
  // 勝敗判定結果（Step 2-4b-3：バトル終了時だけ保持）
  const [battleResult, setBattleResult] = useState(null);

  // 演出状態（Step UI-1：単一 State。Step UI-2 の CSS モーション / UI-3 のエフェクトが参照する）
  const [animState, setAnimState] = useState(INITIAL_ANIM_STATE);
  // 演出実行中フラグ（true の間、ボタン類を disabled にして二重実行を防止）
  const [isAnimating, setIsAnimating] = useState(false);
  // 効果音ミュート状態（Step UI-4：初回 getSfxMuted で localStorage を復元）
  const [sfxMuted, setSfxMutedState] = useState(getSfxMuted);
  // ミュート切替：setSfxMuted（モジュール内 State + localStorage）とローカル State を同期
  const toggleSfx = () => {
    const next = !sfxMuted;
    setSfxMuted(next);
    setSfxMutedState(next);
  };
  // 音声ガイドミュート状態（Step TTS-1：初回 getTtsMuted で localStorage を復元）
  const [ttsMuted, setTtsMutedState] = useState(getTtsMuted);
  // 音声ガイドミュート切替：setTtsMuted（モジュール内 State + localStorage）とローカル State を同期
  const toggleTts = () => {
    const next = !ttsMuted;
    setTtsMuted(next);
    setTtsMutedState(next);
  };
  // BGMミュート状態（Step BGM-1：初回 getBgmMuted で localStorage を復元）
  const [bgmMuted, setBgmMutedState] = useState(getBgmMuted);
  // BGMミュート切替：setBgmMuted（モジュール内 State + localStorage）とローカル State を同期
  const toggleBgm = () => {
    const next = !bgmMuted;
    setBgmMuted(next);
    setBgmMutedState(next);
  };
  // 音声ガイド：最後に読み上げたフェーズのキー（重複読み上げ防止）
  const lastSpokenKeyRef = useRef("");
  // シーケンス世代ID（アンマウント・リセット時に ++ して、古い setTimeout の State 書き換えを無効化）
  const sequenceIdRef = useRef(0);

  // アンマウント時の安全なキャンセル：世代IDを bump して進行中の演出を中断
  // （Step TTS-1：再生中の音声ガイドも停止する）
  useEffect(() => {
    return () => {
      sequenceIdRef.current += 1;
      stopSpeaking();
    };
  }, []);

  // キャンセル可能な待機関数（Step UI-1：シーケンス世代ID管理）
  // resolve される値は「まだ有効（true）/ キャンセル済み（false）」を意味する。
  const waitStep = (ms, seqId) =>
    new Promise((resolve) => {
      window.setTimeout(() => {
        resolve(sequenceIdRef.current === seqId);
      }, ms);
    });

  // P1が選んだ：インデックス保存 → 即座に目隠し画面へ
  const selectP1 = (i) => {
    setP1SelectedIndex(i);
    setTurnPhase(PHASE_HANDOVER_TO_P2);
  };

  // P2が選んだ：インデックス保存 → すばやさ比較で先攻・後攻を決定 → 結果表示 → 攻撃フロー開始
  const selectP2 = (i) => {
    setP2SelectedIndex(i);
    const result = determineTurnOrder(p1Field[p1SelectedIndex], p2Field[i]);
    setTurnOrder(result);
    setTurnPhase(PHASE_SPEED_RESULT);
    runTurnFlow(result, p1Field, p2Field, p1SelectedIndex, i);
  };

  // 仮選択の確認（Step UI-8）：メッセージウィンドウ内の OK ボタンで確定
  // pendingIndex を先にクリアしてから、従来の selectP1 / selectP2 フローを実行する。
  const confirmSelection = () => {
    if (pendingIndex === null) return;
    const chosen = pendingIndex;
    setPendingIndex(null);
    if (turnPhase === PHASE_SELECT_P1) selectP1(chosen);
    else if (turnPhase === PHASE_SELECT_P2) selectP2(chosen);
  };

  // 1回の攻撃シーケンス（独立した非同期関数：Step UI-1）
  // 5 フェーズ：announce → windup → effect → hit → hp_drop を順番に実行する。
  // ダメージ結果はフェーズ1の前に「結果だけ」を事前計算し、State（HP）への反映は
  // フェーズ5（hp_drop）で行うことで、「メッセージ → 溜め → エフェクト → 被弾 → HPバー減少」
  // という自然な流れを実現する。
  // 戻り値: { canceled, nextDefenderField }
  //   canceled=true ならアンマウント/リセットで中断された（呼び出し側は後続処理を中断）
  //   nextDefenderField はダメージ反映後の新フィールド（ひんしチェック用）
  const executeSingleAttack = async ({
    seqId,
    attackerSide,
    defenderSide,
    attackerIndex,
    defenderIndex,
    attacker,
    defenderField,
  }) => {
    // フェーズ1の前に結果だけ計算（State 反映はフェーズ5で行う）
    const { nextField, totalDamage } = computeDamageResult(
      attacker,
      defenderField,
    );

    // 演出状態のベース（phase を除く。各フェーズで phase を上書きして set する）
    const baseAnim = {
      attackerSide,
      defenderSide,
      attackerIndex,
      defenderIndex,
      moveName: attacker.moveName || "",
      moveType: attacker.moveType || "",
      moveCategory: attacker.moveCategory || "",
      isSpecial: !!attacker.isSpecial,
      effectiveness: 1, // タイプ相性は本ステップでは未実装（既定値 1）
      damage: totalDamage,
      gimmickType: attacker.gimmickType || "", // ギミック種別（Zワザ等）
      attackerName: attacker.name || "", // カットインバナー用の攻撃側ポケモン名
    };

    const cancel = () => ({ canceled: true, nextDefenderField: defenderField });

    // フェーズ1: announce（攻撃メッセージ表示。この時点では相手のHPを減らさない）
    setAnimState({ ...baseAnim, phase: "announce" });
    setMessage(
      `P${attackerSide === "player" ? "1" : "2"} の ${attacker.name} の ${attacker.moveName}！`,
    );
    // 音声ガイド（Step TTS-1）：攻撃発動時
    speak(`${attacker.name}の${attacker.moveName}！`);
    if (!(await waitStep(450, seqId))) return cancel();

    // フェーズ1.5: cutin（特殊技カットイン：isSpecial が true のときのみ。Step UI-4）
    // announce と windup の間に挟む。SpecialCutInOverlay が phase==='cutin' を検出して描画。
    if (baseAnim.isSpecial) {
      setAnimState({ ...baseAnim, phase: "cutin" });
      playCutInSfx(); // 金銀風 8bit カットイン音
      if (!(await waitStep(750, seqId))) return cancel();
    }

    // フェーズ2: windup（攻撃側の予備動作：Step UI-2 で突進・発光モーションを接続する枠）
    setAnimState({ ...baseAnim, phase: "windup" });
    if (!(await waitStep(220, seqId))) return cancel();

    // フェーズ3: effect（攻撃エフェクト再生：Step UI-3 でタイプ別エフェクトを接続する枠）
    setAnimState({ ...baseAnim, phase: "effect" });
    playAttackSfx(baseAnim.moveCategory); // 金銀風 8bit 攻撃発動音（技分類別）
    if (!(await waitStep(450, seqId))) return cancel();

    // フェーズ4: hit（被弾リアクション：Step UI-2 で点滅・シェイクを接続する枠）
    setAnimState({ ...baseAnim, phase: "hit" });
    playHitSfx(baseAnim.effectiveness); // 金銀風 8bit 被弾音（相性倍率別）
    if (!(await waitStep(350, seqId))) return cancel();

    // フェーズ5: hp_drop（ここで初めて相手の HP State を更新し、HPバーが滑らかに減るのを待つ。
    // あわせて相性メッセージ・ダメージ結果を表示）
    setAnimState({ ...baseAnim, phase: "hp_drop" });
    setMessage("あいての ポケモンたちに ダメージ！");
    if (defenderSide === "player") setP1Field(nextField);
    else setP2Field(nextField);
    // ひんし（HP 0）確定時：レトロなダウン音（金銀風 8bit）＋音声ガイド。
    // nextField で isFainted が立つポケモンがいれば鳴らし、名前を読み上げる。
    const faintedNow = nextField.filter((p) => p.isFainted);
    if (faintedNow.length > 0) {
      playFaintSfx();
      speak(`${faintedNow.map((p) => p.name).join("と")}はたおれた！`);
    }
    if (!(await waitStep(550, seqId))) return cancel();

    return { canceled: false, nextDefenderField: nextField };
  };

  // 攻撃実行フロー（Step 2-3b：自動進行 + Step UI-1：フェーズ別非同期シーケンス）
  // SPEED_RESULT → 先攻攻撃 → 後攻攻撃（ひんしチェック）→ ターン終了（選択リセット/TEST_END）
  const runTurnFlow = async (order, p1F0, p2F0, p1Sel, p2Sel) => {
    // 非同期処理中に stale state の HP を読んでしまうのを防ぐため、ローカルコピーを管理
    let p1F = p1F0;
    let p2F = p2F0;
    // このターンに実際に攻撃を実行したポケモンのインデックス（P1側 / P2側）
    const p1Attacked = new Set();
    const p2Attacked = new Set();

    // シーケンス世代ID（実行開始時点で確定。キャンセル判定に使用）
    const seqId = sequenceIdRef.current;

    try {
      // 1. SPEED_RESULT：判定メッセージを表示中（約1200ms待機）
      if (!(await waitStep(1200, seqId))) return;

      // 演出実行中フラグを true に（攻撃ボタン・交代ボタン・次へボタン等を disabled にして二重実行を防止）
      setIsAnimating(true);

      const firstPlayer = order.first;
      const secondPlayer = order.second;
      const firstPokemon = firstPlayer === "P1" ? p1F[p1Sel] : p2F[p2Sel];
      const firstSide = firstPlayer === "P1" ? "player" : "enemy";
      const secondSide = secondPlayer === "P1" ? "player" : "enemy";

      // 先攻は必ず攻撃を実行する
      if (firstPlayer === "P1") p1Attacked.add(p1Sel);
      else p2Attacked.add(p2Sel);

      // 2. 先攻の攻撃実行（EXEC_FIRST）
      setTurnPhase(PHASE_EXEC_FIRST);
      // 被弾対象フィールド（先攻の相手側）
      const firstDefenderField = secondPlayer === "P1" ? p1F : p2F;
      const firstResult = await executeSingleAttack({
        seqId,
        attackerSide: firstSide,
        defenderSide: secondSide,
        attackerIndex: firstPlayer === "P1" ? p1Sel : p2Sel,
        defenderIndex: secondPlayer === "P1" ? p1Sel : p2Sel,
        attacker: firstPokemon,
        defenderField: firstDefenderField,
      });
      if (firstResult.canceled) return;
      // ローカルフィールドを最新に（ひんしチェック・ターン終了処理用）
      if (secondPlayer === "P1") p1F = firstResult.nextDefenderField;
      else p2F = firstResult.nextDefenderField;

      // 3. 後攻の攻撃実行（EXEC_SECOND）：先攻の攻撃による最新HP状態に基づいてひんしチェック
      const secondPokemon = secondPlayer === "P1" ? p1F[p1Sel] : p2F[p2Sel];

      if (secondPokemon.isFainted || secondPokemon.currentHp <= 0) {
        // たおれている：後攻の攻撃をスキップし、ひんしメッセージを表示
        setMessage(`${secondPokemon.name} は たおれた！`);
        // 音声ガイド（Step TTS-1）：ひんし確定
        speak(`${secondPokemon.name}はたおれた！`);
        if (!(await waitStep(1200, seqId))) return;
      } else {
        // 後攻は実際にかける（攻撃実行のポケモンにマークする）
        if (secondPlayer === "P1") p1Attacked.add(p1Sel);
        else p2Attacked.add(p2Sel);
        setTurnPhase(PHASE_EXEC_SECOND);
        // 被弾対象フィールド（後攻の相手側＝先攻のフィールド）
        const secondDefenderField = firstPlayer === "P1" ? p1F : p2F;
        const secondResult = await executeSingleAttack({
          seqId,
          attackerSide: secondSide,
          defenderSide: firstSide,
          attackerIndex: secondPlayer === "P1" ? p1Sel : p2Sel,
          defenderIndex: firstPlayer === "P1" ? p1Sel : p2Sel,
          attacker: secondPokemon,
          defenderField: secondDefenderField,
        });
        if (secondResult.canceled) return;
        // ローカルフィールドを最新に（ターン終了処理用）
        if (firstPlayer === "P1") p1F = secondResult.nextDefenderField;
        else p2F = secondResult.nextDefenderField;
      }

      // 4. ターン終了・次の選択へ
      // 疲労状態の更新（Step 2-3c）：減算 → 攻撃者に付与 → 詰み防止
      p1F = updateFatigue(p1F, p1Attacked);
      p2F = updateFatigue(p2F, p2Attacked);
      setP1Field(p1F);
      setP2Field(p2F);

      setP1SelectedIndex(null);
      setP2SelectedIndex(null);
      setTurnOrder(null);
      setPendingIndex(null); // 仮選択のリセット漏れ防止（Step UI-8：ターン終了時）

      // バトル終了判定（Step 2-4b-3）：攻撃計算・疲労更新直後、P1交代チェックに入る直前
      // ReactのState更新遅延を防ぐため、攻撃計算直後の最新配列（p1F/p2F）と現在の控え・ターンを使う
      const p1AliveAfterAttack = countAlive(p1F, p1Bench);
      const p2AliveAfterAttack = countAlive(p2F, p2Bench);
      const isBattleOver =
        p1AliveAfterAttack === 0 ||
        p2AliveAfterAttack === 0 ||
        turn >= MAX_TURNS;

      if (isBattleOver) {
        const result = judgeBattleResult(p1F, p1Bench, p2F, p2Bench);
        setBattleResult(result);
        setTurnPhase(PHASE_RESULT);
        return; // 交代モーダルや次ターン遷移には進まず、ここで終了する
      }

      // P1交代チェック（Step 2-4a-2）：攻撃計算直後の最新状態（p1F）で判定する
      if (p1F.some((p) => p.isFainted) && p1Bench.length > 0) {
        setTurnPhase(PHASE_REPLACE_P1);
        setMessage(
          "P1の ポケモンが たおれた！ つぎに だす ポケモンを えらんでね！",
        );
      } else {
        // P1交代が不要だったとき：P2交代チェックへ（Step 2-4a-3 ティング①）
        // 攻撃計算直後の最新配列（p1F/p2F）を渡して stale state を避ける
        proceedAfterP1Replace(p1F, p2F, p2Bench);
      }
    } finally {
      // 演出終了・キャンセル・エラー時：演出状態とアニメーションフラグを必ずリセット
      setAnimState(INITIAL_ANIM_STATE);
      setIsAnimating(false);
    }
  };

  // P2交代チェックのヘルパー（Step 2-4a-3）：
  // P1交代完了後にP2の控え交代が必要か、そうでなければ次のターンへ進む。
  // ReactのState更新遅延によるバグを防ぐため、最新フィールド/控え配列を引数で渡す。
  const proceedAfterP1Replace = (
    latestP1Field,
    latestP2Field,
    latestP2Bench,
  ) => {
    // P2に戦闘不能ポケモンがおり、控えが残っていれば目隠し画面から（モーダルは後で）
    if (latestP2Field.some((p) => p.isFainted) && latestP2Bench.length > 0) {
      setTurnPhase(PHASE_HANDOVER_REPLACE_P2);
      setMessage(
        "P2の ポケモンが たおれた！ つぎに だす ポケモンを えらんでね！",
      );
      return;
    }
    // どちらかの先発3体が全員戦闘不能ならテスト終了
    if (
      latestP1Field.every((p) => p.isFainted) ||
      latestP2Field.every((p) => p.isFainted)
    ) {
      setTurnPhase(PHASE_TEST_END);
      setMessage("せんぱつ 3たいが ぜんめつした！ リセットしてね");
      return;
    }
    // それ以外：選択状態は既にリセット済み、次のターンへ
    // （交代あり・なしいずれのルートもここで収束するため、ここで1回だけ+1）
    setTurn((prev) => prev + 1);
    setTurnPhase(PHASE_SELECT_P1);
  };

  // P1控えの選択（Step 2-4a-2）：倒れた枠に控えを打ち替え、控えリストから削除
  const handleSelectP1Bench = (benchIndex) => {
    // 1. 交代先スロットの特定：最初の戦闘不能枠をを探す
    const faintedIndex = p1Field.findIndex((p) => p.isFainted);
    if (faintedIndex === -1) return;

    // 2. フィールドの入れ替え：控えから元気なバトル用ポケモンを生成
    const benchPokemon = p1Bench[benchIndex];
    const freshPokemon = {
      ...benchPokemon,
      currentHp: benchPokemon.maxHp,
      isFainted: false,
      fatigueTurns: 0,
    };
    const nextP1Field = p1Field.map((p, i) =>
      i === faintedIndex ? freshPokemon : p,
    );

    // 3. 控えリストからの削除
    const nextP1Bench = p1Bench.filter((_, i) => i !== benchIndex);

    // 4. State更新とメッセージ表示
    setP1Field(nextP1Field);
    setP1Bench(nextP1Bench);
    setMessage(`P1 は ${benchPokemon.name} を くりだした！`);

    // 5. 複数体同時ダウンの継続判定
    if (nextP1Field.some((p) => p.isFainted) && nextP1Bench.length > 0) {
      // 交代が完了していない：次の交代モーダルを表示し続ける
      setTurnPhase(PHASE_REPLACE_P1);
    } else {
      // P1の交代がすべて完了：選択状態をリセットし、P2交代チェックへ（Step 2-4a-3 ティング②）
      setP1SelectedIndex(null);
      setP2SelectedIndex(null);
      setTurnOrder(null);
      proceedAfterP1Replace(nextP1Field, p2Field, p2Bench);
    }
  };

  // P2控えの選択（Step 2-4a-3）：倒れた枠に控えを打ち替え、控えリストから削除
  const handleSelectP2Bench = (benchIndex) => {
    // 1. 交代先スロットの特定：最初の戦闘不能枠をを探す
    const faintedIndex = p2Field.findIndex((p) => p.isFainted);
    if (faintedIndex === -1) return;

    // 2. フィールドの入れ替え：控えから元気なバトル用ポケモンを生成
    const benchPokemon = p2Bench[benchIndex];
    const freshPokemon = {
      ...benchPokemon,
      currentHp: benchPokemon.maxHp,
      isFainted: false,
      fatigueTurns: 0,
    };
    const nextP2Field = p2Field.map((p, i) =>
      i === faintedIndex ? freshPokemon : p,
    );

    // 3. 控えリストからの削除
    const nextP2Bench = p2Bench.filter((_, i) => i !== benchIndex);

    // 4. State更新とメッセージ表示
    setP2Field(nextP2Field);
    setP2Bench(nextP2Bench);
    setMessage(`P2 は ${benchPokemon.name} を くりだした！`);

    // 5. 複数体同時ダウンの継続判定
    if (nextP2Field.some((p) => p.isFainted) && nextP2Bench.length > 0) {
      // 交代が完了していない：次の交代モーダルを表示し続ける（目隠し画面は挟まない）
      setTurnPhase(PHASE_REPLACE_P2);
    } else {
      // P2の交代がすべて完了：選択状態をリセットし、テスト終了/次のターンへ
      setP1SelectedIndex(null);
      setP2SelectedIndex(null);
      setTurnOrder(null);
      proceedAfterP1Replace(p1Field, nextP2Field, nextP2Bench);
    }
  };

  // リセット：両選択と判定結果を null に戻し、P1選択から再開
  // （Step UI-1：進行中の演出を世代ID bump でキャンセルし、演出状態をリセット）
  const resetSelection = () => {
    sequenceIdRef.current += 1;
    setAnimState(INITIAL_ANIM_STATE);
    setIsAnimating(false);
    setP1SelectedIndex(null);
    setP2SelectedIndex(null);
    setTurnOrder(null);
    setPendingIndex(null); // 仮選択のリセット（Step UI-8）
    setTurnPhase(PHASE_SELECT_P1);
  };

  // HPリセット（テスト用）：全員のHPを全回復し、最初からやり直す
  // （Step UI-1：進行中の演出を世代ID bump でキャンセルし、演出状態をリセット）
  const resetAll = () => {
    sequenceIdRef.current += 1;
    setAnimState(INITIAL_ANIM_STATE);
    setIsAnimating(false);
    setP1Field(makeField(p1));
    setP2Field(makeField(p2));
    setP1Bench((p1Team || []).slice(3, 6));
    setP2Bench((p2Team || []).slice(3, 6));
    setTurn(1); // KO数はフィールド/控えが初期化されるため自動で 0-0 に戻る
    setP1SelectedIndex(null);
    setP2SelectedIndex(null);
    setTurnOrder(null);
    setPendingIndex(null); // 仮選択のリセット（Step UI-8）
    setTurnPhase(PHASE_SELECT_P1);
    setBattleResult(null); // リザルト画面を閉じる（Step 2-4b-3）
  };

  const p1Selected = p1SelectedIndex !== null ? p1Field[p1SelectedIndex] : null;
  const p2Selected = p2SelectedIndex !== null ? p2Field[p2SelectedIndex] : null;

  // 初期チーム総数（フィールド3 + 控え3、初期化時の長さと同じ値。
  // フォールバック時でもズレないよう、初期化と同一式で取得）
  const p1InitialTotal = p1.length + (p1Team || []).slice(3, 6).length;
  const p2InitialTotal = p2.length + (p2Team || []).slice(3, 6).length;

  // KO数（倒した数）：現在と初期の生存ポケモン数の差分（Step 2-4b-2：導出状態）
  const p1KoCount = Math.max(0, p2InitialTotal - countAlive(p2Field, p2Bench));
  const p2KoCount = Math.max(0, p1InitialTotal - countAlive(p1Field, p1Bench));

  // 勝敗判定（純粋関数：Step 2-4b-3）：
  // 最新フィールド・控えを受け取り、優先順位（KO数 → 残りHP合計 → 引き分け）で勝敗オブジェクトを返す
  const judgeBattleResult = (p1Field, p1Bench, p2Field, p2Bench) => {
    const p1Alive = countAlive(p1Field, p1Bench);
    const p2Alive = countAlive(p2Field, p2Bench);
    const p1Ko = Math.max(0, p2InitialTotal - p2Alive);
    const p2Ko = Math.max(0, p1InitialTotal - p1Alive);
    const p1RemainingHp = calcTotalRemainingHp(p1Field, p1Bench);
    const p2RemainingHp = calcTotalRemainingHp(p2Field, p2Bench);

    let winner;
    let reason;
    // 第1基準（KO数）
    if (p1Ko > p2Ko) {
      winner = "P1";
      reason =
        p2Alive === 0
          ? "あいてを ぜんめつさせて しょうり！"
          : "たおした かずで しょうり！";
    } else if (p2Ko > p1Ko) {
      winner = "P2";
      reason =
        p1Alive === 0
          ? "あいてを ぜんめつさせて しょうり！"
          : "たおした かずで しょうり！";
    } else if (p1RemainingHp > p2RemainingHp) {
      // 第2基準（KO数が同点 → 残りHP合計）
      winner = "P1";
      reason = "のこりHP ごうけいで はんていがち！";
    } else if (p2RemainingHp > p1RemainingHp) {
      winner = "P2";
      reason = "のこりHP ごうけいで はんていがち！";
    } else {
      // 第3基準（KO数も残りHP合計も同点）
      winner = "DRAW";
      reason = "たおした かずも HPも おなじ！";
    }

    return { winner, reason, p1Ko, p2Ko, p1RemainingHp, p2RemainingHp };
  };

  // メッセージウィンドウのテキスト（フェーズごとに切替）
  let displayMessage;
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
    if (turnOrder.isTie) {
      displayMessage = `すばやさが おなじ(▲${p1Selected?.spd})！ ランダムで せんこうは ${turnOrder.first} の ${firstPokemon?.name} に きまった！`;
    } else {
      displayMessage = `P1(▲${p1Selected?.spd}) vs P2(▲${p2Selected?.spd})！ せんこうは ${turnOrder.first} の ${firstPokemon?.name}！`;
    }
  } else {
    displayMessage = "";
  }

  // 仮選択（Step UI-8 → Step UI-9：フィールド直接タップ）で選択中のポケモン
  // （現在選択フェーズかどうか＋そのプレイヤー側のフィールドから取得）
  const isSelectingPhase =
    turnPhase === PHASE_SELECT_P1 || turnPhase === PHASE_SELECT_P2;
  const activeTeam = turnPhase === PHASE_SELECT_P1 ? p1Field : p2Field;
  const pendingPokemon =
    isSelectingPhase && pendingIndex !== null ? activeTeam[pendingIndex] : null;

  // ===== 音声ガイド（Step TTS-1）：フェーズ状態が変化した瞬間だけ 1 回読み上げ =====
  // lastSpokenKeyRef でキー管理し、再描画・ポーリングの繰り返しでは繰り返し喋らない。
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

  // ポケモン仮選択時（pendingIndex が変わったとき）：タップごとに 1 回だけ読み上げ
  // （同時に unlockTts() で iOS/Safari の音声エンジンを起こす）
  useEffect(() => {
    if (!pendingPokemon) return;
    unlockTts();
    speak(`${pendingPokemon.name}！これでよければオッケーをおしてね`);
  }, [pendingPokemon]);

  // ===== BGM（Step BGM-1）：フェーズ連動再生 =====
  // 通常バトル中：'battle'（ループ）
  // リザルト表示時：winner === 'DRAW' → 'defeat' / それ以外 → 'victory'（ループなし）
  // 再戦（resetAll）で PHASE_SELECT_P1 に戻ったら自動的に 'battle' に切り替わる
  useEffect(() => {
    if (turnPhase === PHASE_RESULT && battleResult) {
      if (battleResult.winner === "DRAW") {
        playBgm("defeat", { loop: false });
      } else {
        playBgm("victory", { loop: false });
      }
    } else {
      playBgm("battle", { loop: true });
    }
  }, [turnPhase, battleResult]);

  // アンマウント時のクリーンアップ：BGM も停止
  useEffect(() => {
    return () => {
      stopBgm();
    };
  }, []);

  return (
    <div className="battle-screen">
      {/* ① ヘッダーバー */}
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
          {/* 効果音ミュート切替（Step UI-4：操作の邪魔にならないヘッダー隅に配置） */}
          <button
            className="battle-sfx-toggle"
            data-sfx="click"
            onClick={toggleSfx}
            aria-pressed={sfxMuted}
            title="効果音 ON/OFF"
            style={{
              fontFamily: "inherit",
              fontSize: "11px",
              fontWeight: "bold",
              color: "var(--ink)",
              background: sfxMuted ? "#fff" : "#7ad7f0",
              border: "2px solid var(--ink)",
              boxShadow: "2px 2px 0 var(--ink)",
              padding: "2px 8px",
              cursor: "pointer",
              lineHeight: 1.2,
            }}
          >
            {sfxMuted ? "🔇 SE: OFF" : "🔊 SE: ON"}
          </button>
          {/* 音声ガイドミュート切替（Step TTS-1：SEボタンの隣に同じデザインで配置） */}
          <button
            className="battle-sfx-toggle"
            data-sfx="click"
            onClick={toggleTts}
            aria-pressed={ttsMuted}
            title="音声ガイド ON/OFF"
            style={{
              fontFamily: "inherit",
              fontSize: "11px",
              fontWeight: "bold",
              color: "var(--ink)",
              background: ttsMuted ? "#fff" : "#a7e6a0",
              border: "2px solid var(--ink)",
              boxShadow: "2px 2px 0 var(--ink)",
              padding: "2px 8px",
              cursor: "pointer",
              lineHeight: 1.2,
            }}
          >
            {ttsMuted ? "🔇 こえ: OFF" : "🗣️ こえ: ON"}
          </button>
          {/* BGMミュート切替（Step BGM-1：こえボタンの隣に同じデザインで配置） */}
          <button
            className="battle-sfx-toggle"
            data-sfx="click"
            onClick={toggleBgm}
            aria-pressed={bgmMuted}
            title="BGM ON/OFF"
            style={{
              fontFamily: "inherit",
              fontSize: "11px",
              fontWeight: "bold",
              color: "var(--ink)",
              background: bgmMuted ? "#fff" : "#f0c87a",
              border: "2px solid var(--ink)",
              boxShadow: "2px 2px 0 var(--ink)",
              padding: "2px 8px",
              cursor: "pointer",
              lineHeight: 1.2,
            }}
          >
            {bgmMuted ? "🔇 BGM: OFF" : "🎵 BGM: ON"}
          </button>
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

      {/* ② バトルフィールド（P2 上段 / P1 下段） */}
      {/* Step UI-1: ステージに data-battle-phase を付与（Step UI-2 の CSS セレクタ用） */}
      {/* Step UI-2: data-hit-intensity を付与（強ヒット/いまひとつ時の画面揺れ切替用） */}
      <section
        className="battle-field"
        data-battle-phase={animState.phase}
        data-hit-intensity={
          animState.isSpecial || animState.effectiveness > 1
            ? "strong"
            : animState.effectiveness < 1
              ? "weak"
              : "normal"
        }
      >
        {/* Layer 1：空とスタジアム遠景（上部 約34%：地平線は 32%〜36% 付近）
            観客席シルエット・ライトポール・白いフェンスは軽量なインライン SVG で描画。
            地平線付近の薄い白のもやは .battle-sky::after の linear-gradient（空気遠近法） */}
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
                <circle
                  cx="10"
                  cy="7"
                  r="1.4"
                  fill="rgba(255, 255, 255, 0.26)"
                />
              </pattern>
            </defs>
            {/* 観客席：上段（カーブしたスタンド）＋ 観客の点描 */}
            <path d="M0 36 Q210 12 420 36 L420 60 L0 60 Z" fill="#46688f" />
            <path
              d="M0 36 Q210 12 420 36 L420 60 L0 60 Z"
              fill="url(#battle-crowd-dots)"
            />
            {/* 観客席：下段＋ 観客の点描 */}
            <path d="M0 60 L420 60 L420 88 L0 88 Z" fill="#365578" />
            <path
              d="M0 60 L420 60 L420 88 L0 88 Z"
              fill="url(#battle-crowd-dots)"
            />
            {/* ライトポール（4本） */}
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
            {/* 白いフェンス（地平線沿い：横枠＋支柱） */}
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

        {/* Layer 2：2D パース芝生フィールド（CSS 3D を使わず、ハの字芝生＋横長楕円で確実に遠近感を出す） */}
        <div className="battle-ground-2d" aria-hidden="true">
          <svg
            className="battle-ground-svg"
            viewBox="0 0 420 360"
            preserveAspectRatio="none"
          >
            <defs>
              {/* 奥（明るく淡い緑）→ 手前（濃く鮮やかな緑）の芝生グラデーション */}
              <linearGradient id="grass-base" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#5cb862" />
                <stop offset="45%" stopColor="#419449" />
                <stop offset="100%" stopColor="#2e7336" />
              </linearGradient>
            </defs>

            {/* 芝生ベース */}
            <rect
              x="0"
              y="0"
              width="420"
              height="360"
              fill="url(#grass-base)"
            />

            {/* 奥に向かってすぼまる芝刈り縦ストライプ（ハの字パース） */}
            <g fill="rgba(255, 255, 255, 0.06)">
              <polygon points="175,0 245,0 290,360 130,360" />
              <polygon points="35,0 105,0 -30,360 -190,360" />
              <polygon points="315,0 385,0 610,360 450,360" />
            </g>

            {/* 手前に来るほど間隔が広がる横の芝刈り帯 */}
            <g fill="rgba(10, 40, 14, 0.07)">
              <rect x="0" y="18" width="420" height="22" />
              <rect x="0" y="68" width="420" height="36" />
              <rect x="0" y="148" width="420" height="54" />
              <rect x="0" y="264" width="420" height="76" />
            </g>

            {/* フィールド外周の台形白線（奥は細く、手前へ広がる） */}
            <g fill="none" stroke="rgba(255, 255, 255, 0.55)">
              <line x1="56" y1="16" x2="364" y2="16" strokeWidth="2" />
              <line x1="56" y1="16" x2="-8" y2="360" strokeWidth="3.5" />
              <line x1="364" y1="16" x2="428" y2="360" strokeWidth="3.5" />
            </g>

            {/* 中央白線＋モンスターボール風センターサークル（横長楕円で斜め視点を表現） */}
            <g
              fill="none"
              stroke="rgba(255, 255, 255, 0.9)"
              strokeWidth="4.5"
              filter="drop-shadow(0 1px 1px rgba(0, 0, 0, 0.3))"
            >
              {/* 中央ライン（サイドライン〜内円まで） */}
              <line x1="27" y1="175" x2="182" y2="175" />
              <line x1="238" y1="175" x2="393" y2="175" />
              {/* 外側の楕円 */}
              <ellipse cx="210" cy="175" rx="102" ry="34" />
            </g>

            {/* 中央ボタン（内側の楕円） */}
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
        </div>

        {/* Layer 3：ポケモン配置レイヤー（3D パースの外・2D 通常空間：文字・スプライトが歪まない）
            奥（敵チーム・前姿・小さめ）：地平線より少し手前 */}
        <div className="battle-row battle-row-p2">
          {p2Field.map((p, i) => {
            // Step UI-5: 演出は「攻撃/被弾の該当 1 体」のみに適用（side + 個体インデックスで判定）
            const isAttacker =
              animState.attackerSide === "enemy" &&
              animState.attackerIndex === i;
            const isDefender =
              animState.defenderSide === "enemy" &&
              animState.defenderIndex === i;
            // タップ選択条件（Step UI-9）：P2選択中・演出中でない・ひんしでない・疲労中でない
            const canSelectP2 =
              turnPhase === PHASE_SELECT_P2 &&
              !isAnimating &&
              !p.isFainted &&
              p.fatigueTurns === 0;
            return (
              <div
                key={`${p.id}-${i}`}
                className={`battle-card ${
                  turnPhase === PHASE_SPEED_RESULT && i === p2SelectedIndex
                    ? "battle-card-selected battle-card-selected-p2"
                    : turnPhase === PHASE_SELECT_P2 && i === pendingIndex
                      ? "battle-card-pending battle-card-pending-p2"
                      : ""
                } ${canSelectP2 ? "battle-card-selectable" : ""}`}
                onClick={() => {
                  if (canSelectP2) setPendingIndex(i);
                }}
                role={canSelectP2 ? "button" : undefined}
                tabIndex={canSelectP2 ? 0 : undefined}
                onKeyDown={(e) => {
                  if (
                    canSelectP2 &&
                    (e.key === "Enter" ||
                      e.key === " " ||
                      e.key === "Spacebar")
                  ) {
                    e.preventDefault();
                    setPendingIndex(i);
                  }
                }}
                aria-pressed={turnPhase === PHASE_SELECT_P2 && i === pendingIndex}
                // Step UI-1: 演出状態の data 属性（side='enemy'）。Step UI-2 の CSS セレクタ用
                // Step UI-2: data-side を付与（突進方向の CSS 分岐用）
                // Step UI-5: 該当個体のみに role/phase を付与（他は 'idle'）
                data-side="enemy"
                data-anim-role={
                  isAttacker ? "attacker" : isDefender ? "defender" : "idle"
                }
                data-anim-phase={
                  isAttacker || isDefender ? animState.phase : "idle"
                }
                data-move-category={animState.moveCategory || "物理"}
              >
                <div className="battle-status">
                  {(p.type1 || p.type || p.type2) && (
                    <div className="battle-types">
                      {(p.type1 || p.type) && <TypeBadge type={p.type1 || p.type} showLabel={false} size="sm" />}
                      {p.type2 && <TypeBadge type={p.type2} showLabel={false} size="sm" />}
                    </div>
                  )}
                  <span className="battle-name">{p.name}</span>
                  <div className="hp-bar">
                    <div
                      className="hp-fill"
                      style={{
                        width: `${Math.round((p.currentHp / p.maxHp) * 100)}%`,
                        background: hpBarColor(p),
                      }}
                    />
                  </div>
                </div>
                {/* 疲労状態：立ち絵コンテナ（position:relative）の左上に 💦 マークをオーバーレイ表示（Step 2-3c） */}
                <div className="battle-sprite-wrap">
                  <img
                    className={`pixel-img battle-sprite battle-sprite-front ${
                      p.isFainted
                        ? "battle-sprite-fainted"
                        : p.fatigueTurns > 0
                          ? "battle-sprite-fatigued"
                          : ""
                    }`}
                    src={p.sprites.front}
                    alt={p.name}
                  />
                  {p.fatigueTurns > 0 && !p.isFainted && (
                    <span
                      className="battle-fatigue-badge"
                      title={`疲労中（あと${p.fatigueTurns}ターン）`}
                    >
                      💦{p.fatigueTurns}
                    </span>
                  )}
                </div>
                {/* すばやさ判定結果バッジ：先攻「1st せんこう」/ 後攻「2nd こうこう」 */}
                {turnPhase === PHASE_SPEED_RESULT && i === p2SelectedIndex && (
                  <span
                    className={`battle-order-badge ${
                      turnOrder.first === "P2"
                        ? "battle-order-badge-first"
                        : "battle-order-badge-second"
                    }`}
                  >
                    {turnOrder.first === "P2" ? "1st せんこう" : "2nd こうこう"}
                  </span>
                )}
              </div>
            );
          })}
        </div>

        {/* Layer 3（つづき）：手前（味方チーム・後ろ姿・大きめ）：手前の芝生上 */}
        {/* 下段：自分（P1） */}
        <div className="battle-row battle-row-p1">
          {p1Field.map((p, i) => {
            // Step UI-5: 演出は「攻撃/被弾の該当 1 体」のみに適用（side + 個体インデックスで判定）
            const isAttacker =
              animState.attackerSide === "player" &&
              animState.attackerIndex === i;
            const isDefender =
              animState.defenderSide === "player" &&
              animState.defenderIndex === i;
            // タップ選択条件（Step UI-9）：P1選択中・演出中でない・ひんしでない・疲労中でない
            const canSelectP1 =
              turnPhase === PHASE_SELECT_P1 &&
              !isAnimating &&
              !p.isFainted &&
              p.fatigueTurns === 0;
            return (
              <div
                key={`${p.id}-${i}`}
                className={`battle-card ${
                  turnPhase === PHASE_SPEED_RESULT && i === p1SelectedIndex
                    ? "battle-card-selected battle-card-selected-p1"
                    : turnPhase === PHASE_SELECT_P1 && i === pendingIndex
                      ? "battle-card-pending battle-card-pending-p1"
                      : ""
                } ${canSelectP1 ? "battle-card-selectable" : ""}`}
                onClick={() => {
                  if (canSelectP1) setPendingIndex(i);
                }}
                role={canSelectP1 ? "button" : undefined}
                tabIndex={canSelectP1 ? 0 : undefined}
                onKeyDown={(e) => {
                  if (
                    canSelectP1 &&
                    (e.key === "Enter" ||
                      e.key === " " ||
                      e.key === "Spacebar")
                  ) {
                    e.preventDefault();
                    setPendingIndex(i);
                  }
                }}
                aria-pressed={turnPhase === PHASE_SELECT_P1 && i === pendingIndex}
                // Step UI-1: 演出状態の data 属性（side='player'）。Step UI-2 の CSS セレクタ用
                // Step UI-2: data-side を付与（突進方向の CSS 分岐用）
                // Step UI-5: 該当個体のみに role/phase を付与（他は 'idle'）
                data-side="player"
                data-anim-role={
                  isAttacker ? "attacker" : isDefender ? "defender" : "idle"
                }
                data-anim-phase={
                  isAttacker || isDefender ? animState.phase : "idle"
                }
                data-move-category={animState.moveCategory || "物理"}
              >
                {/* 疲労状態：立ち絵コンテナ（position:relative）の左上に 💦 マークをオーバーレイ表示（Step 2-3c） */}
                <div className="battle-sprite-wrap">
                  <img
                    className={`pixel-img battle-sprite battle-sprite-back ${
                      p.isFainted
                        ? "battle-sprite-fainted"
                        : p.fatigueTurns > 0
                          ? "battle-sprite-fatigued"
                          : ""
                    }`}
                    src={p.sprites.back}
                    alt={p.name}
                  />
                  {p.fatigueTurns > 0 && !p.isFainted && (
                    <span
                      className="battle-fatigue-badge"
                      title={`疲労中（あと${p.fatigueTurns}ターン）`}
                    >
                      💦{p.fatigueTurns}
                    </span>
                  )}
                </div>
                <div className="battle-status">
                  {(p.type1 || p.type || p.type2) && (
                    <div className="battle-types">
                      {(p.type1 || p.type) && <TypeBadge type={p.type1 || p.type} showLabel={false} size="sm" />}
                      {p.type2 && <TypeBadge type={p.type2} showLabel={false} size="sm" />}
                    </div>
                  )}
                  <span className="battle-name">{p.name}</span>
                  <div className="hp-bar">
                    <div
                      className="hp-fill"
                      style={{
                        width: `${Math.round((p.currentHp / p.maxHp) * 100)}%`,
                        background: hpBarColor(p),
                      }}
                    />
                  </div>
                  <span className="battle-hp">
                    {p.currentHp}/{p.maxHp}
                  </span>
                </div>
                {/* すばやさ判定結果バッジ：先攻「1st せんこう」/ 後攻「2nd こうこう」 */}
                {turnPhase === PHASE_SPEED_RESULT && i === p1SelectedIndex && (
                  <span
                    className={`battle-order-badge ${
                      turnOrder.first === "P1"
                        ? "battle-order-badge-first"
                        : "battle-order-badge-second"
                    }`}
                  >
                    {turnOrder.first === "P1" ? "1st せんこう" : "2nd こうこう"}
                  </span>
                )}
              </div>
            );
          })}
        </div>

        {/* Layer 4：エフェクト＆カットイン（Step UI-3 / UI-4：z-index: 15 / 25。既存のオーバーレイをそのまま維持） */}
        <div
          className="battle-effect-layer"
          data-phase={animState.phase}
          data-move-type={animState.moveType}
          data-move-category={animState.moveCategory}
          aria-hidden="true"
        >
          <AttackEffectOverlay animState={animState} />
          {/* Step UI-4: 特殊技カットイン演出（isSpecial かつ phase==='cutin' のときだけ描画） */}
          <SpecialCutInOverlay animState={animState} />
        </div>
      </section>

      {/* ③ メッセージウィンドウ（Step UI-8：仮選択中は詳細確認＋OKボタンを表示）
          Step UI-9：コマンドパネル廃止に伴い、リセット系ボタンをこのウィンドウ右端へ退避 */}
      <div className="battle-message">
        {pendingPokemon ? (
          <div className="battle-confirm-box">
            <div className="battle-confirm-info">
              <div className="battle-confirm-meta">
                <span className="battle-confirm-move">
                  わざ: {pendingPokemon.moveName || "たいあたり"}
                </span>
                <TypeBadge
                  type={pendingPokemon.moveType || "ノーマル"}
                  showLabel={true}
                  size="sm"
                />
                <span className="battle-confirm-spd">
                  すばやさ: {pendingPokemon.spd}
                </span>
              </div>
              <p className="battle-confirm-prompt">
                {pendingPokemon.name} を つかう？
              </p>
            </div>
            <button
              type="button"
              className="battle-confirm-ok"
              data-sfx="confirm"
              onClick={confirmSelection}
              disabled={isAnimating}
            >
              OK
            </button>
          </div>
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

      {/* ④ コマンド・選択パネル：Step UI-9 で廃止。
          フィールド上のポケモンを直接タップする方式に変更。
          リセット系ボタンは ③ のメッセージウィンドウ右端へ退避した。 */}

      {/* ⑤ 目隠し（手渡し）オーバーレイ：P1の選択を隠してP2へ */}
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
                setPendingIndex(null); // 仮選択のリセット（Step UI-8：目隠しからP2へ進むとき）
                setTurnPhase(PHASE_SELECT_P2);
              }}
            >
              P2 じゅんび OK！
            </button>
          </div>
        </div>
      )}

      {/* ⑤' 目隠し（手渡し）オーバーレイ：P2の控え交代前にスマホを渡す（Step 2-4a-3） */}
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

      {/* ⑥ P1控え選択モーダル（Step 2-4a-2） */}
      <BenchSelectModal
        isOpen={turnPhase === PHASE_REPLACE_P1}
        playerLabel="P1"
        benchPokemons={p1Bench}
        onSelect={handleSelectP1Bench}
      />

      {/* ⑦ P2控え選択モーダル（Step 2-4a-3） */}
      <BenchSelectModal
        isOpen={turnPhase === PHASE_REPLACE_P2}
        playerLabel="P2"
        benchPokemons={p2Bench}
        onSelect={handleSelectP2Bench}
      />

      {/* ⑧ リザルトモーダル（Step 2-4b-3：6ターン終了または全滅時の勝敗表示） */}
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
