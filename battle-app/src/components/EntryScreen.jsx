import { useCallback, useEffect, useRef, useState } from "react";
import { POKEMON_MASTER, TEAM_SIZE, LEAD_COUNT } from "../data/pokemonMaster.js";
import CameraScanModal from "./CameraScanModal.jsx";
import { loadPickDetectorModel, detectPickBack } from "../utils/pickDetector.js";
import { recognizePickImage } from "../utils/pickApi.js";
import { speak, stopSpeaking, unlockTts } from "../utils/battleTts.js";

// 6体エントリー画面（P1 / P2 共用）
// 将来、ステップB（カメラOCR読み取り）に差し替えやすいよう独立コンポーネント。
// Step Net-2：オプショナルな 1プレイヤー専用モード（singlePlayerLabel 指定時）。
// 未指定時は従来通り、オフライン 2人登録モードで動作する。
export default function EntryScreen({
  player,
  playerColor,
  selected,
  onConfirm,
  singlePlayerLabel,
  onSingleComplete,
  onCancel,
}) {
  const [team, setTeam] = useState(selected ?? []);
  const isSingleMode = singlePlayerLabel !== undefined && singlePlayerLabel !== null;

  // カメラスキャン関連State（Step B-3）
  const [isCameraOpen, setIsCameraOpen] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [scanStatusMessage, setScanStatusMessage] = useState("");
  const [isModelReady, setIsModelReady] = useState(false);
  const [entryNotice, setEntryNotice] = useState("");

  const isComplete = team.length === TEAM_SIZE;

  // ===== 音声ガイド（Step TTS-1）=====
  // 最後に読み上げたモードのキー（重複読み上げ防止）
  const lastSpokenKeyRef = useRef("");
  // 6体達成を 1 回だけ読み上げるためのフラグ
  const wasCompleteRef = useRef(false);

  // 画面表示時（初回マウント時）の案内：
  // 1 プレイヤーモード（オンライン）／オフライン 2 人モード
  useEffect(() => {
    stopSpeaking(); // 直前の画面（ロビー等）の残響を止めてから案内
    const key = isSingleMode ? "entry:single" : `entry:${player}`;
    if (key !== lastSpokenKeyRef.current) {
      lastSpokenKeyRef.current = key;
      speak(
        isSingleMode
          ? "たたかうポケモンを6たいえらんでね"
          : "プレイヤー1とプレイヤー2のポケモンをえらんでね"
      );
    }
    return () => {
      stopSpeaking(); // アンマウント時クリーンアップ
    };
  }, [isSingleMode, player]);

  // 6体揃った瞬間（未達成 → 達成に変わった 1 回のみ）
  useEffect(() => {
    if (isComplete && !wasCompleteRef.current) {
      wasCompleteRef.current = true;
      speak("6たいそろったよ！けっていをおしてね");
    }
  }, [isComplete]);

  const addPokemon = (pokemon) => {
    unlockTts();
    setTeam((t) => (t.length < TEAM_SIZE ? [...t, pokemon] : t));
  };

  const removePokemon = (index) => {
    setTeam((t) => t.filter((_, i) => i !== index));
  };

  const randomSelect = () => {
    unlockTts();
    const shuffled = [...POKEMON_MASTER].sort(() => Math.random() - 0.5);
    setTeam(shuffled.slice(0, TEAM_SIZE));
  };

  // ===== 「🎲 おまかせ6たい」（1プレイヤー専用モードのみ） =====
  // POKEMON_MASTER（SQLite一覧のフォールバック）からランダムに6体を選び、
  // 先発3＋控え3の6枠を一括で埋める。候補が6体未満のときは
  // 重複を許可して6枠を埋める。
  const randomSix = () => {
    unlockTts();
    if (POKEMON_MASTER.length >= TEAM_SIZE) {
      const shuffled = [...POKEMON_MASTER].sort(() => Math.random() - 0.5);
      setTeam(shuffled.slice(0, TEAM_SIZE));
    } else {
      setTeam(
        Array.from({ length: TEAM_SIZE }, () =>
          POKEMON_MASTER[
            Math.floor(Math.random() * POKEMON_MASTER.length)
          ]
        )
      );
    }
  };

  // ===== カメラスキャン関連（Step B-3） =====

  // 「📷 ピックを スキャン」ボタン押下：モーダルを開き、ONNXモデルを読み込む
  const handleOpenCamera = async () => {
    unlockTts();
    setScanStatusMessage("モデルを じゅんびちゅう...");
    setIsCameraOpen(true);
    try {
      await loadPickDetectorModel();
      setIsModelReady(true);
      setScanStatusMessage(""); // モダル標準の案内メッセージに戻す
    } catch (err) {
      console.error("ONNXモデルの読み込みが失敗しました", err);
      setIsModelReady(false);
      setScanStatusMessage("じどうけんしゅつ オフ。しゅどうボタンで とってね！");
    }
  };

  // 定期フレームでのONNX自動検出（canvas224：224×224に描画済み）
  // useCallback でメモ化：EntryScreen の毎レンダでの再生成を防ぎ、
  // CameraScanModal 側の自動推論ループ useEffect が不要に再実行されないようにする。
  // 戻り値は { isDetected, score } オブジェクトそのもの（score を保持するため）。
  const handleCameraFrame = useCallback(async (canvas224) => {
    try {
      return await detectPickBack(canvas224);
    } catch (err) {
      console.error(err);
      return false; // 例外でも画面を止めない
    }
  }, []);

  // 手動・自動キャプチャ時のサーバー送信 → チーム登録
  const handleCameraCapture = async (highResDataUrl) => {
    if (isSubmitting) return; // 多重送信防止
    setIsSubmitting(true);
    setScanStatusMessage("ピックを にんしき ちゅう...");

    try {
      const result = await recognizePickImage(highResDataUrl);
      console.debug("[EntryScreen] recognize-pick result:", result);

      // アプリ内マスターデータとの照合（id → name の優先順）
      const matchedPokemon =
        POKEMON_MASTER.find(
          (p) => String(result.pokemonId) === String(p.id)
        ) ??
        POKEMON_MASTER.find((p) => result.name === p.name);

      // マスタデータにないポケモン（管理者コンソールで DB に新規登録した場合等）は、
      // API レスポンスの result.pokemon / pokemonId / name をそのまま採用し、
      // バトル画面でクラッシュしないよう不足フィールドに安全なデフォルトを補完する。
      let resolvedPokemon = matchedPokemon;
      if (!resolvedPokemon && (result.pokemon || result.pokemonId)) {
        const p = result.pokemon || {};
        resolvedPokemon = {
          id: p.id ?? result.pokemonId,
          name: p.name ?? result.name,
          type: p.type || "いけい",
          maxHp: Number(p.maxHp) || 100,
          atk: Number(p.atk) || 100,
          def: Number(p.def) || 50,
          spd: Number(p.spd) || 3,
          moveName: p.moveName || "たいあたり",
          sprites: p.sprites || { front: "", back: "" },
        };
      }

      if (!resolvedPokemon) {
        setScanStatusMessage(
          "ポケモンが みつかりませんでした。もういちど ためしてね！"
        );
        return; // モダルは開いたまま
      }

      // 既存の手動選択と同じルール（6体枠の上限）に従う
      if (team.length >= TEAM_SIZE) {
        setScanStatusMessage("すでに えらばれている ポケモンだよ！");
        return;
      }

      // 登録成功：手動選択と同じロジックでチーム配列に追加
      setTeam((t) => (t.length < TEAM_SIZE ? [...t, resolvedPokemon] : t));
      setEntryNotice(`${resolvedPokemon.name} を スキャンで とうろくした！`);
      // 1体登録ごとにモーダルを閉じ、プレイヤーが枠を確認して次へ進む安全設計
      setIsCameraOpen(false);
    } catch (err) {
      console.error(err);
      setScanStatusMessage("つうしんエラー。もういちど ためしてね！");
    } finally {
      setIsSubmitting(false);
    }
  };

  // モダルを閉じる
  const handleCloseCamera = () => {
    setIsCameraOpen(false);
    setIsSubmitting(false);
    setScanStatusMessage("");
  };

  return (
    <div className="window">
      <div className="window-title">
        {isSingleMode
          ? `${singlePlayerLabel} の パーティとうろく（つうしんたいせん）`
          : `プレイヤー{player} の選び方`}
      </div>
      <p className="window-subtitle">
        ポケモンのカードをタップして追加する（重複もOK）
      </p>

      {entryNotice && <p className="entry-notice">{entryNotice}</p>}

      {/* 上部：カメラスキャンボタン（6体未満のみ有効） */}
      <div className="scan-bar">
        <button
          className="btn btn-scan"
          data-sfx="click"
          onClick={handleOpenCamera}
          disabled={isComplete}
          aria-label="カメラでピックをスキャン"
        >
          📷 ピックを スキャン
        </button>
      </div>

      {/* 上部：選出スロット（6枠） */}
      <div className="slot-grid">
        {Array.from({ length: TEAM_SIZE }).map((_, i) => {
          const slotPokemon = team[i];
          const label = i < LEAD_COUNT ? "先発" : "控え";
          return (
            <button
              key={slotPokemon ? `${slotPokemon.id}-${i}` : `empty-${i}`}
              className={`slot ${slotPokemon ? "slot-filled" : "slot-empty"}`}
              onClick={() => slotPokemon && removePokemon(i)}
              aria-label={slotPokemon ? `${slotPokemon.name} を削除` : "空枠"}
            >
              <span className="slot-label">{label}</span>
              {slotPokemon ? (
                <>
                  <img
                    className="pixel-img slot-img"
                    src={slotPokemon.sprites.front}
                    alt={slotPokemon.name}
                  />
                  <span className="slot-name">{slotPokemon.name}</span>
                </>
              ) : (
                <span className="slot-placeholder">空</span>
              )}
            </button>
          );
        })}
      </div>

      {/* 中部：テスト用ポケモン一覧（タップで追加） */}
      <div className="pokemon-grid">
        {POKEMON_MASTER.map((p) => (
          <button
            key={p.id}
            className="pokemon-card"
            onClick={() => addPokemon(p)}
            disabled={isComplete}
            aria-label={`${p.name} を追加`}
          >
            <img
              className="pixel-img pokemon-img"
              src={p.sprites.front}
              alt={p.name}
            />
            <span className="pokemon-name">{p.name}</span>
            <span className="pokemon-meta">
              HP {p.maxHp}{" "}
              <span className="speed-arrows" aria-label={`すばやさ${p.spd}段階`}>
                {"▲".repeat(p.spd)}
              </span>
            </span>
          </button>
        ))}
      </div>

      {/* 下部：決定ボタン */}
      <div className="entry-footer">
        {isSingleMode && onCancel && (
          <button className="btn" data-sfx="cancel" onClick={onCancel}>
            やめる（ロビーへ もどる）
          </button>
        )}
        {isSingleMode && (
          <button
            className="btn"
            data-sfx="click"
            onClick={randomSix}
            disabled={isComplete}
          >
            🎲 おまかせ6たい セット
          </button>
        )}
        <button
          className="btn"
          data-sfx="click"
          onClick={randomSelect}
          disabled={isComplete}
        >
          ランダムで6たい えらぶ
        </button>
        <button
          className="btn btn-primary"
          data-sfx="confirm"
          onClick={() => {
            unlockTts();
            isSingleMode ? onSingleComplete(team) : onConfirm(team);
          }}
          disabled={!isComplete}
        >
          これで けつい！
        </button>
      </div>

      {/* カメラスキャンモーダル（Step B-3） */}
      <CameraScanModal
        isOpen={isCameraOpen}
        isSubmitting={isSubmitting}
        statusMessage={scanStatusMessage}
        onFrame={isModelReady ? handleCameraFrame : undefined}
        onCapture={handleCameraCapture}
        onClose={handleCloseCamera}
      />
    </div>
  );
}
