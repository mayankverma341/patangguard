import i18n from "i18next";
import { initReactI18next } from "react-i18next";
import en from "./locales/en/translation.json";
import gu from "./locales/gu/translation.json";

const STORAGE_KEY = "pg.lang";

function initialLanguage(): "en" | "gu" {
  const saved = localStorage.getItem(STORAGE_KEY);
  if (saved === "en" || saved === "gu") return saved;
  return navigator.language.toLowerCase().startsWith("gu") ? "gu" : "en";
}

void i18n.use(initReactI18next).init({
  resources: { en: { translation: en }, gu: { translation: gu } },
  lng: initialLanguage(),
  fallbackLng: "en",
  interpolation: { escapeValue: false }, // React escapes already
});

i18n.on("languageChanged", (lng) => {
  localStorage.setItem(STORAGE_KEY, lng);
  document.documentElement.lang = lng;
});
document.documentElement.lang = i18n.language;

export default i18n;
