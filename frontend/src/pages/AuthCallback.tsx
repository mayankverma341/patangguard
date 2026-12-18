import { useEffect } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router";
import { useAuth } from "../auth";

/** Cognito redirects here after Google sign-in. Amplify finishes the code exchange on load. */
export function AuthCallback() {
  const { t } = useTranslation();
  const { user, error } = useAuth();
  const navigate = useNavigate();

  useEffect(() => {
    if (user) void navigate("/", { replace: true });
  }, [user, navigate]);

  return <main className="center">{error ? <p className="status warn">{t("auth.failed")}</p> : <p>{t("auth.signingIn")}</p>}</main>;
}
