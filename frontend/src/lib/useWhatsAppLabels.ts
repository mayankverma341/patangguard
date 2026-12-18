import { useTranslation } from "react-i18next";
import type { WhatsAppLabels } from "./whatsapp";

/** WhatsApp message labels in the current UI language. */
export function useWhatsAppLabels(): WhatsAppLabels {
  const { t } = useTranslation();
  return {
    found: t("whatsapp.found"),
    location: t("whatsapp.location"),
    severity: t("whatsapp.severity"),
    photo: t("whatsapp.photo"),
    case: t("whatsapp.case"),
    finder: t("whatsapp.finder"),
    sentFrom: t("whatsapp.sentFrom"),
    severityNames: { red: t("severity.red"), yellow: t("severity.yellow"), green: t("severity.green") },
  };
}
