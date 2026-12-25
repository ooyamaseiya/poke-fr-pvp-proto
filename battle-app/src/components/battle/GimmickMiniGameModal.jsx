import GimmickTimingModal from "./GimmickTimingModal.jsx";
import MegaShootModal from "./MegaShootModal.jsx";
import DmaxGaugeModal from "./DmaxGaugeModal.jsx";
import TeraPatternModal from "./TeraPatternModal.jsx";

// ギミック種別 → ミニゲームコンポーネントのディスパッチテーブル。
// 共通 Props 契約: isOpen / gimmickType / onComplete。
const GIMMICK_MINIGAME_MAP = {
  メガシンカ: MegaShootModal,
  ダイマックス: DmaxGaugeModal,
  テラスタル: TeraPatternModal,
  Zワザ: GimmickTimingModal,
};

export default function GimmickMiniGameModal({ isOpen, gimmickType, onComplete }) {
  if (!isOpen) return null;
  const MiniGameComponent =
    GIMMICK_MINIGAME_MAP[gimmickType] || GimmickTimingModal;
  return (
    <MiniGameComponent
      isOpen={isOpen}
      gimmickType={gimmickType}
      onComplete={onComplete}
    />
  );
}
