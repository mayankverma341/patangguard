import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { pendingUsers, verifyUser, type Me } from "../lib/api";
import { useMe } from "../lib/useMe";
import { useCentres } from "../lib/useCentres";
import { displayName } from "../lib/centres";

/** Admin: phone each new volunteer's organization, then approve or reject. */
export function Admin() {
  const { t, i18n } = useTranslation();
  const { me } = useMe();
  const { byId } = useCentres();
  const [users, setUsers] = useState<Me[] | null>(null);

  useEffect(() => {
    if (me?.role === "admin") void pendingUsers().then((r) => setUsers(r.users)).catch(() => setUsers([]));
  }, [me?.role]);

  async function decide(u: Me, approve: boolean) {
    await verifyUser(u.userId, approve);
    setUsers((us) => us?.filter((x) => x.userId !== u.userId) ?? null);
  }

  if (me === undefined) return <main className="center">…</main>;
  if (me?.role !== "admin") return <main><p className="status warn">{t("clinic.notAllowed")}</p></main>;

  return (
    <main>
      <h1>{t("admin.title")}</h1>
      {users?.length === 0 && <p>{t("admin.empty")}</p>}
      {users?.map((u) => {
        const centre = u.centreId ? byId.get(u.centreId) : undefined;
        return (
          <article key={u.userId} className="card">
            <h3>{u.name}</h3>
            <p>
              {t("admin.wantsRole", { role: t(`roles.${u.requestedRole}`) })}
              {u.isVet ? ` · 🩺 ${t("profile.isVet")}` : ""}
            </p>
            <dl>
              <dt>{t("profile.org")}</dt>
              <dd>
                {u.orgName} ({u.orgType}){!u.orgListed && <span className="badge badge-novet"> {t("admin.notListed")}</span>}
              </dd>
              <dt>{t("profile.district")}</dt>
              <dd>{u.district}</dd>
              {u.roleTitle && (
                <>
                  <dt>{t("profile.roleTitle")}</dt>
                  <dd>{u.roleTitle}</dd>
                </>
              )}
              {centre && (
                <>
                  <dt>{t("profile.centre")}</dt>
                  <dd>{displayName(centre, i18n.language)}</dd>
                </>
              )}
              <dt>Email</dt>
              <dd>{u.email}</dd>
            </dl>
            <div className="button-row">
              {u.phone && (
                <a className="btn btn-call" href={`tel:${u.phone}`}>
                  📞 {t("admin.call", { number: u.phone })}
                </a>
              )}
              <button className="btn btn-primary" onClick={() => void decide(u, true)}>
                {t("admin.approve")}
              </button>
              <button className="btn" onClick={() => void decide(u, false)}>
                {t("admin.reject")}
              </button>
            </div>
          </article>
        );
      })}
    </main>
  );
}
