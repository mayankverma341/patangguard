import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { authConfigured, signInWithGoogle, signOutUser, useAuth } from "../auth";

export function Header() {
  const { t, i18n } = useTranslation();
  const { user } = useAuth();
  const nextLang = i18n.language === "gu" ? "en" : "gu";

  return (
    <header className="app-header">
      <Link to="/" className="brand">
        🪁 {t("app.name")}
      </Link>
      <div className="header-actions">
        <button className="btn btn-small" onClick={() => void i18n.changeLanguage(nextLang)} lang={nextLang}>
          {t("lang.switchTo")}
        </button>
        {authConfigured &&
          (user ? (
            <button className="btn btn-small" onClick={() => void signOutUser()} title={user.email}>
              {t("auth.signOut")}
            </button>
          ) : (
            user === null && (
              <button className="btn btn-small btn-primary" onClick={() => void signInWithGoogle()}>
                {t("auth.signIn")}
              </button>
            )
          ))}
      </div>
    </header>
  );
}
