import { useEffect } from "react";
import { useI18n } from "../i18n/i18n.jsx";

export default function HandoverScreen({ onContinue }) {
  const { t } = useI18n();
  const delayMs = 2500;

  useEffect(() => {
    const timer = setTimeout(() => onContinue(), delayMs);
    return () => clearTimeout(timer);
  }, [onContinue]);

  return (
    <div className="window">
      <div className="window-title">{t("handover.windowTitle")}</div>
      <p className="handover-message">
        {t("handover.screenLine1")}
        <br />
        {t("handover.screenLine2")}
        <br />
        {t("handover.screenLine3")}
      </p>
    </div>
  );
}
