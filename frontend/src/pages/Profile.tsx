import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { signInWithGoogle } from "../auth";
import { ApiError, saveProfile, uploadPhoto, type ProfileBody } from "../lib/api";
import { displayName } from "../lib/centres";
import { compressImage } from "../lib/photos";
import { useCentres } from "../lib/useCentres";
import { useMe } from "../lib/useMe";

export const DISTRICTS = [
  "Ahmedabad", "Amreli", "Anand", "Arvalli", "Banaskantha", "Bharuch", "Bhavnagar", "Botad", "Chhota Udepur",
  "Dahod", "Dang", "Devbhumi Dwarka", "Gandhinagar", "Gir Somnath", "Jamnagar", "Junagadh", "Kachchh", "Kheda",
  "Mahesana", "Mahisagar", "Morbi", "Narmada", "Navsari", "Panchmahal", "Patan", "Porbandar", "Rajkot",
  "Sabarkantha", "Surat", "Surendranagar", "Tapi", "Vadodara", "Valsad",
];

type Kind = ProfileBody["kind"];
interface Org {
  name: string;
  type: "NGO" | "Forest";
  district: string | null;
}

/** Registration after Google sign-in. Volunteers and centre staff are confirmed by the admin by phone. */
export function Profile() {
  const { t, i18n } = useTranslation();
  const { me, signedIn, authLoading, setMe } = useMe();
  const { centres } = useCentres();
  const [orgs, setOrgs] = useState<Org[]>([]);
  const [kind, setKind] = useState<Kind>("citizen");
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [district, setDistrict] = useState("");
  const [orgType, setOrgType] = useState<"NGO" | "Forest" | "Other">("NGO");
  const [orgName, setOrgName] = useState("");
  const [notListed, setNotListed] = useState(false);
  const [roleTitle, setRoleTitle] = useState("");
  const [centreId, setCentreId] = useState("");
  const [isVet, setIsVet] = useState(false);
  const [photo, setPhoto] = useState<Blob | null>(null);
  const [state, setState] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void fetch("/data/orgs.json").then((r) => r.json()).then(setOrgs).catch(() => {});
  }, []);

  useEffect(() => {
    if (!me) return;
    setKind(me.requestedRole === "volunteer" || me.role === "volunteer" ? "volunteer" : me.requestedRole === "clinic_staff" || me.role === "clinic_staff" ? "clinic_staff" : "citizen");
    setName(me.name ?? "");
    setPhone(me.phone ?? "");
    setDistrict(me.district ?? "");
    setOrgType(me.orgType ?? "NGO");
    setOrgName(me.orgName ?? "");
    setNotListed(me.orgListed === false);
    setRoleTitle(me.roleTitle ?? "");
    setCentreId(me.centreId ?? "");
    setIsVet(Boolean(me.isVet));
  }, [me]);

  const orgOptions = useMemo(
    () => orgs.filter((o) => (orgType === "Other" ? false : o.type === orgType) && (!district || !o.district || o.district === district)),
    [orgs, orgType, district],
  );
  const centreOptions = useMemo(
    () =>
      centres
        .filter((c) => c.kind !== "control_room" && (!district || c.district === district))
        .sort((a, b) => displayName(a, i18n.language).localeCompare(displayName(b, i18n.language))),
    [centres, district, i18n.language],
  );

  const phoneOk = /^[6-9]\d{9}$/.test(phone.replace(/[\s-]/g, "").replace(/^\+?91(?=\d{10}$)/, ""));

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!phoneOk) return;
    setState("saving");
    setError(null);
    try {
      let body: ProfileBody;
      if (kind === "citizen") body = { kind, name, phone };
      else {
        const photoKey = photo ? await uploadPhoto(await compressImage(photo, 800), "profile") : undefined;
        const listed = !notListed && orgType !== "Other" && orgOptions.some((o) => o.name === orgName);
        body = {
          kind,
          name,
          phone,
          district,
          orgType,
          orgName,
          orgListed: listed,
          ...(roleTitle ? { roleTitle } : {}),
          ...(photoKey ? { photoKey } : {}),
          ...(kind === "clinic_staff" ? { centreId, isVet } : {}),
        };
      }
      const r = await saveProfile(body);
      setMe(r.user);
      setState("saved");
    } catch (err) {
      setState("error");
      setError(err instanceof ApiError && err.code === "choose_your_centre" ? t("profile.chooseCentre") : t("profile.invalid"));
    }
  }

  if (authLoading) return <main className="center">…</main>;
  if (!signedIn) {
    return (
      <main>
        <p>{t("profile.signInFirst")}</p>
        <button className="btn btn-primary" onClick={() => void signInWithGoogle()}>
          {t("auth.signIn")}
        </button>
      </main>
    );
  }

  const pending = me && !me.verified && me.requestedRole;
  return (
    <main className="profile">
      <h1>{t("profile.title")}</h1>
      {pending && <p className="status">{t("vol.pending")}</p>}
      <form className="card" onSubmit={(e) => void submit(e)}>
        <fieldset className="field">
          <legend>{t("profile.kind")}</legend>
          {(["citizen", "volunteer", "clinic_staff"] as const).map((k) => (
            <label key={k} className="radio">
              <input type="radio" name="kind" checked={kind === k} onChange={() => setKind(k)} />
              {t(k === "citizen" ? "profile.kindCitizen" : k === "volunteer" ? "profile.kindVolunteer" : "profile.kindClinic")}
            </label>
          ))}
        </fieldset>

        {kind !== "citizen" && (
          <label className="field">
            <span>{t("profile.photo")}</span>
            <input type="file" accept="image/*" onChange={(e) => setPhoto(e.target.files?.[0] ?? null)} />
            <small className="note">{t("profile.photoNote")}</small>
          </label>
        )}
        <label className="field">
          <span>{t("profile.name")} *</span>
          <input value={name} onChange={(e) => setName(e.target.value)} required minLength={2} maxLength={80} autoComplete="name" />
        </label>
        <label className="field">
          <span>{t("profile.phone")} *</span>
          <input
            type="tel"
            inputMode="numeric"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            required
            autoComplete="tel"
            aria-invalid={phone !== "" && !phoneOk}
          />
          {phone !== "" && !phoneOk && <small className="error-text">{t("report.phoneInvalid")}</small>}
        </label>

        {kind !== "citizen" && (
          <>
            <label className="field">
              <span>{t("profile.district")} *</span>
              <select value={district} onChange={(e) => setDistrict(e.target.value)} required>
                <option value="" />
                {DISTRICTS.map((d) => (
                  <option key={d}>{d}</option>
                ))}
              </select>
            </label>
            <fieldset className="field">
              <legend>{t("profile.orgType")} *</legend>
              {(["NGO", "Forest", "Other"] as const).map((o) => (
                <label key={o} className="radio">
                  <input type="radio" name="orgType" checked={orgType === o} onChange={() => setOrgType(o)} />
                  {t(o === "NGO" ? "profile.orgNGO" : o === "Forest" ? "profile.orgForest" : "profile.orgOther")}
                </label>
              ))}
            </fieldset>
            <label className="field">
              <span>{t(notListed || orgType === "Other" ? "profile.orgTyped" : "profile.org")} *</span>
              <input
                list={notListed || orgType === "Other" ? undefined : "org-list"}
                value={orgName}
                onChange={(e) => setOrgName(e.target.value)}
                required
                minLength={2}
                maxLength={160}
              />
              <datalist id="org-list">
                {orgOptions.map((o) => (
                  <option key={o.name} value={o.name} />
                ))}
              </datalist>
            </label>
            {orgType !== "Other" && (
              <label className="radio">
                <input type="checkbox" checked={notListed} onChange={(e) => setNotListed(e.target.checked)} />
                {t("profile.orgNotListed")}
              </label>
            )}
            <p className="note">{t("profile.confirmNote")}</p>
            <label className="field">
              <span>{t("profile.roleTitle")}</span>
              <input value={roleTitle} onChange={(e) => setRoleTitle(e.target.value)} maxLength={80} />
            </label>
          </>
        )}

        {kind === "clinic_staff" && (
          <>
            <label className="field">
              <span>{t("profile.centre")} *</span>
              <select value={centreId} onChange={(e) => setCentreId(e.target.value)} required>
                <option value="" />
                {centreOptions.map((c) => (
                  <option key={c.id} value={c.id}>
                    {displayName(c, i18n.language)}
                    {c.taluka ? ` (${c.taluka})` : ""}
                  </option>
                ))}
              </select>
            </label>
            <label className="radio">
              <input type="checkbox" checked={isVet} onChange={(e) => setIsVet(e.target.checked)} />
              {t("profile.isVet")}
            </label>
          </>
        )}

        {error && <p className="status warn">{error}</p>}
        {state === "saved" && <p className="status">{t("profile.saved")}</p>}
        <button className="btn btn-big btn-primary" disabled={state === "saving"}>
          {t("profile.save")}
        </button>
      </form>
    </main>
  );
}
