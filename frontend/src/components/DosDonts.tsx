import { useTranslation } from "react-i18next";
import content from "../../../data/content/dos_donts.json";

type Lists = { do: string[]; dont: string[] };

export function DosDonts() {
  const { t, i18n } = useTranslation();
  const lists: Lists = (i18n.language === "gu" && content.gu) || content.en;
  return (
    <section className="card dos" aria-label={`${t("dos.title")} / ${t("dos.dontTitle")}`}>
      <h3 className="do-title">✓ {t("dos.title")}</h3>
      <ul className="do-list">
        {lists.do.map((s) => (
          <li key={s}>{s}</li>
        ))}
      </ul>
      <h3 className="dont-title">✕ {t("dos.dontTitle")}</h3>
      <ul className="dont-list">
        {lists.dont.map((s) => (
          <li key={s}>{s}</li>
        ))}
      </ul>
    </section>
  );
}
