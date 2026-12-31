import { useCallback, useEffect, useRef, useState } from "react";
import { TEAM_SIZE, LEAD_COUNT } from "../data/pokemonMaster.js";
import CameraScanModal from "./CameraScanModal.jsx";
import { useI18n } from "../i18n/i18n.jsx";
import { loadPickDetectorModel, detectPickBack } from "../utils/pickDetector.js";
import { recognizePickImage } from "../utils/pickApi.js";
import { speakKey, stopSpeaking } from "../utils/battleTts.js";
import { resolvePickUrl } from "../utils/basePath.js";
import { loadPokemonMaster } from "../utils/pokemonApi.js";

// 6体エントリー画面（オンライン1人用チーム登録）
export default function EntryScreen({
  singlePlayerLabel,
  onSingleComplete,
  onCancel,
}) {
  const { t } = useI18n();
  const [team, setTeam] = useState([]);
  const [master, setMaster] = useState([]);
  const [isMasterLoading, setMasterLoading] = useState(true);

  const [isCameraOpen, setIsCameraOpen] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [scanStatusMessage, setScanStatusMessage] = useState("");
  const [isModelReady, setIsModelReady] = useState(false);
  const [entryNotice, setEntryNotice] = useState("");

  const isComplete = team.length === TEAM_SIZE;

  // 同一ポケモン（同ID/同名）は1体まで（スキャン・手動選択・おまかせ選出の共通判定）
  const isAlreadyInTeam = (team, candidate) =>
    team.some((p) =>
      p.id && candidate.id
        ? String(p.id) === String(candidate.id)
        : p.name === candidate.name,
    );

  // 最後に読み上げたモードのキー（重複読み上げ防止）
  const lastSpokenKeyRef = useRef("");
  // 6体達成を 1 回だけ読み上げるためのフラグ
  const wasCompleteRef = useRef(false);

  useEffect(() => {
    stopSpeaking(); // 直前の画面（ロビー等）の残響を止めてから案内
    const key = "entry:single";
    if (key !== lastSpokenKeyRef.current) {
      lastSpokenKeyRef.current = key;
      speakKey("entry_single");
    }
    return () => {
      stopSpeaking();
    };
  }, []);

  useEffect(() => {
    if (isComplete && !wasCompleteRef.current) {
      wasCompleteRef.current = true;
      speakKey("entry_complete");
    }
  }, [isComplete]);

  // マスタ・API 由来の sprites はルート相対パスなので、表示用 URL へ一括解決する
  useEffect(() => {
    let cancelled = false;
    loadPokemonMaster().then((rows) => {
      if (cancelled) return;
      setMaster(
        rows.map((p) => ({
          ...p,
          sprites: {
            front: resolvePickUrl(p.sprites?.front ?? ""),
            back: resolvePickUrl(p.sprites?.back ?? ""),
          },
        })),
      );
      setMasterLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const addPokemon = (pokemon) => {
    setTeam((t) =>
      t.length < TEAM_SIZE && !isAlreadyInTeam(t, pokemon)
        ? [...t, pokemon]
        : t,
    );
  };

  const removePokemon = (index) => {
    setTeam((t) => t.filter((_, i) => i !== index));
  };

  const randomSelect = () => {
    const shuffled = [...master].sort(() => Math.random() - 0.5);
    setTeam(shuffled.slice(0, Math.min(TEAM_SIZE, shuffled.length)));
  };

  const handleOpenCamera = async () => {
    setScanStatusMessage(t("camera.statusPrep"));
    setIsCameraOpen(true);
    try {
      await loadPickDetectorModel();
      setIsModelReady(true);
      setScanStatusMessage(""); // モダル標準の案内メッセージに戻す
    } catch (err) {
      console.error("ONNXモデルの読み込みが失敗しました", err);
      setIsModelReady(false);
      setScanStatusMessage(t("camera.statusManualOnly"));
    }
  };

  // useCallback でメモ化：EntryScreen の毎レンダでの再生成による
  // CameraScanModal 側 useEffect の不要な再実行を防ぐ
  const handleCameraFrame = useCallback(async (canvas224) => {
    try {
      return await detectPickBack(canvas224);
    } catch (err) {
      console.error(err);
      return false; // 例外でも画面を止めない
    }
  }, []);

  const handleCameraCapture = async (highResDataUrl) => {
    if (isSubmitting) return; // 多重送信防止
    setIsSubmitting(true);
    setScanStatusMessage(t("camera.statusRecognizing"));

    try {
      const result = await recognizePickImage(highResDataUrl);
      console.debug("[EntryScreen] recognize-pick result:", result);

      const matchedPokemon =
        master.find((p) => String(result.pokemonId) === String(p.id)) ??
        master.find((p) => result.name === p.name);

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
          sprites: {
            front: resolvePickUrl(p.sprites?.front ?? ""),
            back: resolvePickUrl(p.sprites?.back ?? ""),
          },
        };
      }

      if (!resolvedPokemon) {
        setScanStatusMessage(t("camera.statusNotFound"));
        return; // モダルは開いたまま
      }

      // 既にチームにいるポケモンの再スキャンは登録せず、モダル内に留まる
      if (isAlreadyInTeam(team, resolvedPokemon)) {
        setScanStatusMessage(t("camera.statusDuplicate"));
        return;
      }

      // 既存の手動選択と同じルール（6体枠の上限）に従う
      if (team.length >= TEAM_SIZE) {
        setScanStatusMessage(t("camera.statusFull"));
        return;
      }

      setTeam((t) => (t.length < TEAM_SIZE ? [...t, resolvedPokemon] : t));
      setEntryNotice(t("entry.scanNotice", { name: resolvedPokemon.name }));
      // 1体登録ごとにモーダルを閉じ、プレイヤーが枠を確認して次へ進む安全設計
      setIsCameraOpen(false);
    } catch (err) {
      console.error(err);
      setScanStatusMessage(t("camera.statusNetError"));
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleCloseCamera = () => {
    setIsCameraOpen(false);
    setIsSubmitting(false);
    setScanStatusMessage("");
  };

  return (
    <div className="window">
      <div className="window-title">
        {t("entry.titleSingle", { player: singlePlayerLabel })}
      </div>
      <p className="window-subtitle">
        {t("entry.subtitle")}
      </p>

      {entryNotice && <p className="entry-notice">{entryNotice}</p>}

      <div className="scan-bar">
        <button
          className="btn btn-scan"
          data-sfx="click"
          onClick={handleOpenCamera}
          disabled={isComplete}
          aria-label={t("entry.scanAria")}
        >
          {t("entry.scanBtn")}
        </button>
      </div>

      <div className="slot-grid">
        {Array.from({ length: TEAM_SIZE }).map((_, i) => {
          const slotPokemon = team[i];
          const label = i < LEAD_COUNT ? t("entry.slotLead") : t("entry.slotBench");
          return (
            <button
              key={slotPokemon ? `${slotPokemon.id}-${i}` : `empty-${i}`}
              className={`slot ${slotPokemon ? "slot-filled" : "slot-empty"}`}
              onClick={() => slotPokemon && removePokemon(i)}
              aria-label={
                slotPokemon
                  ? t("entry.slotRemoveAria", { name: slotPokemon.name })
                  : t("entry.slotEmptyAria")
              }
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
                <span className="slot-placeholder">{t("entry.slotEmpty")}</span>
              )}
            </button>
          );
        })}
      </div>

      <div className="pokemon-grid">
        {isMasterLoading ? (
          <p className="pokemon-grid-loading">{t("entry.loading")}</p>
        ) : master.length === 0 ? (
          <p className="pokemon-grid-empty">{t("entry.empty")}</p>
        ) : (
          master.map((p) => (
            <button
              key={p.id}
              className="pokemon-card"
              onClick={() => addPokemon(p)}
              disabled={isComplete || isAlreadyInTeam(team, p)}
              aria-label={t("entry.cardAddAria", { name: p.name })}
            >
              <img
                className="pixel-img pokemon-img"
                src={p.sprites.front}
                alt={p.name}
              />
              <span className="pokemon-name">{p.name}</span>
              <span className="pokemon-meta">
                HP {p.maxHp}{" "}
                <span className="speed-arrows" aria-label={t("entry.speedAria", { spd: p.spd })}>
                  {"▲".repeat(p.spd)}
                </span>
              </span>
            </button>
          ))
        )}
      </div>

      <div className="entry-footer">
        {onCancel && (
          <button className="btn" data-sfx="cancel" onClick={onCancel}>
            {t("entry.cancelBtn")}
          </button>
        )}
        <button
          className="btn"
          data-sfx="click"
          onClick={randomSelect}
          disabled={isComplete || isMasterLoading}
        >
          {t("entry.randomSixBtn")}
        </button>
        <button
          className="btn"
          data-sfx="click"
          onClick={randomSelect}
          disabled={isComplete || isMasterLoading}
        >
          {t("entry.randomBtn")}
        </button>
        <button
          className="btn btn-primary"
          data-sfx="confirm"
          onClick={() => onSingleComplete(team)}
          disabled={!isComplete}
        >
          {t("entry.confirmBtn")}
        </button>
      </div>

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
