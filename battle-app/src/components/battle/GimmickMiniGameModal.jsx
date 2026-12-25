import GimmickTimingModal from "./GimmickTimingModal.jsx";

// ギミック種別 → ミニゲームコンポーネントのディスパッチテーブル。
// 今後個別のミニゲーム（メガシンカ用・ダイマックス用・テラスタル用）を実装する際は、
// 独立コンポーネントを作成し、該当エントリを差し替えるだけで対応できる。
// 共通 Props 契約: isOpen / gimmickType / onComplete。
const GIMMICK_MINIGAME_MAP = {
  メガシンカ: GimmickTimingModal,
  ダイマックス: GimmickTimingModal,
  テラスタル: GimmickTimingModal,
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
