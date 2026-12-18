import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { hazardPhotoUrl, hazardReviews, pendingUsers, removeHazard, reviewHazard, verifyUser, type Hazard, type Me } from "../lib/api";
import { timeAgo } from "../lib/time";
import { useMe } from "../lib/useMe";
import { useCentres } from "../lib/useCentres";
import { displayName } from "../lib/centres";

/** Admin: phone each new volunteer's organization, then approve or reject. */
export function Admin() {
  const { t, i18n } = useTranslation();
  const { me } = useMe();
  const { byId } = useCentres();
  const [users, setUsers] = useState<Me[] | null>(null);
  const [reviews, setReviews] = useState<Hazard[] | null>(null);

  useEffect(() => {
    if (me?.role !== "admin") return;
    void pendingUsers().then((r) => setUsers(r.users)).catch(() => setUsers([]));
    void hazardReviews().then((r) => setReviews(r.hazards)).catch(() => setReviews([]));
  }, [me?.role]);

  async function decideHazard(h: Hazard, action: "clear" | "keep" | "remove") {
    if (action === "remove") await removeHazard(h.hazardId);
    else await reviewHazard(h.hazardId, action === "clear");
    setReviews((rs) => rs?.filter((x) => x.hazardId !== h.hazardId) ?? null);
  }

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

      <h2>{t("admin.hazardsTitle")}</h2>
      {reviews?.length === 0 && <p>{t("admin.empty")}</p>}
      {reviews?.map((h) => (
        <article key={h.hazardId} className="card">
          <p>
            🧵 {timeAgo(h.lastReportedAt, i18n.language)} · {h.lat.toFixed(5)}, {h.lng.toFixed(5)}
          </p>
          <div className="before-after">
            <figure>
              <img src={hazardPhotoUrl(h.hazardId, "before")} alt="" />
              <figcaption>{t("admin.before")}</figcaption>
            </figure>
            <figure>
              <img src={hazardPhotoUrl(h.hazardId, "after")} alt="" />
              <figcaption>{t("admin.after")}</figcaption>
            </figure>
          </div>
          <div className="button-row">
            <button className="btn btn-primary" onClick={() => void decideHazard(h, "clear")}>
              {t("admin.confirmClear")}
            </button>
            <button className="btn" onClick={() => void decideHazard(h, "keep")}>
              {t("admin.keepOnMap")}
            </button>
            <button className="btn" onClick={() => void decideHazard(h, "remove")}>
              {t("admin.removeReport")}
            </button>
          </div>
        </article>
      ))}
    </main>
  );
}
