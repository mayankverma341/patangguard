import { useTranslation } from "react-i18next";
import { Link, NavLink } from "react-router";
import { authConfigured, signInWithGoogle, signOutUser, useAuth } from "../auth";
import { useMe } from "../lib/useMe";

export function Header() {
  const { t, i18n } = useTranslation();
  const { user } = useAuth();
  const { me } = useMe();
  const nextLang = i18n.language === "gu" ? "en" : "gu";
  const role = me?.verified ? me.role : "citizen";

  return (
    <header className="app-header">
      <Link to="/" className="brand">
        🪁 {t("app.name")}
      </Link>
      <nav className="header-actions">
        {user && (
          <>
            {(role === "volunteer" || me?.requestedRole === "volunteer") && <NavLink to="/volunteer">{t("nav.volunteer")}</NavLink>}
            {role === "clinic_staff" && <NavLink to="/clinic">{t("nav.clinic")}</NavLink>}
            {role === "admin" && <NavLink to="/admin">{t("nav.admin")}</NavLink>}
            <NavLink to="/profile">{t("nav.profile")}</NavLink>
          </>
        )}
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
      </nav>
    </header>
  );
}
