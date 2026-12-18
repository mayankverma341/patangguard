import { z } from "zod";
import type { Authorizer } from "../authz/cedar.js";
import { dutyCell, inGujarat } from "../lib/geo.js";
import type { UserStore } from "../store/types.js";
import type { Centre } from "./centres.js";
import { badRequest, forbidden, notFound } from "./errors.js";
import type { UserRecord } from "./types.js";

export const DISTRICTS = [
  "Ahmedabad", "Amreli", "Anand", "Arvalli", "Banaskantha", "Bharuch", "Bhavnagar", "Botad", "Chhota Udepur",
  "Dahod", "Dang", "Devbhumi Dwarka", "Gandhinagar", "Gir Somnath", "Jamnagar", "Junagadh", "Kachchh", "Kheda",
  "Mahesana", "Mahisagar", "Morbi", "Narmada", "Navsari", "Panchmahal", "Patan", "Porbandar", "Rajkot",
  "Sabarkantha", "Surat", "Surendranagar", "Tapi", "Vadodara", "Valsad",
] as const;

export const indianMobile = z
  .string()
  .transform((s) => s.replace(/[\s-]/g, "").replace(/^(\+?91)(?=\d{10}$)/, ""))
  .pipe(z.string().regex(/^[6-9]\d{9}$/, "Enter a 10-digit Indian mobile number"));

export const ProfileInput = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("citizen"), name: z.string().trim().min(1).max(80), phone: indianMobile }),
  z.object({
    kind: z.enum(["volunteer", "clinic_staff"]),
    name: z.string().trim().min(2).max(80),
    phone: indianMobile,
    district: z.enum(DISTRICTS),
    orgType: z.enum(["NGO", "Forest", "Other"]),
    orgName: z.string().trim().min(2).max(160),
    orgListed: z.boolean(),
    roleTitle: z.string().trim().max(80).optional(),
    photoKey: z.string().regex(/^profiles\/[0-9a-f-]{36}\.(jpg|png|webp)$/).optional(),
    /** Clinic staff only: the centre they work at. */
    centreId: z.string().optional(),
    /** Clinic staff only: claims to be a vet; checked by the admin's phone call. */
    isVet: z.boolean().optional(),
  }),
]);
export type ProfileInput = z.infer<typeof ProfileInput>;

/** What a user may see about themselves. */
export function selfView(u: UserRecord) {
  const { fcmTokens: _t, ...rest } = u;
  return { ...rest, devices: u.fcmTokens?.length ?? 0 };
}

export class UserService {
  constructor(
    private readonly users: UserStore,
    private readonly authz: Authorizer,
    private readonly centres: Centre[],
    private readonly adminIds: string[],
  ) {}

  async me(userId: string) {
    const u = await this.users.get(userId);
    return u ? selfView(u) : null;
  }

  async saveProfile(userId: string, email: string | undefined, raw: z.input<typeof ProfileInput>) {
    const input = ProfileInput.parse(raw); // also normalises the phone number
    const existing = await this.users.get(userId);
    const at = new Date().toISOString();
    const isAdmin = this.adminIds.includes(userId);

    if (input.kind === "clinic_staff") {
      if (!input.centreId || !this.centres.some((c) => c.id === input.centreId && c.kind !== "control_room")) {
        throw badRequest("choose_your_centre");
      }
    }
    // Changing role or organisation needs a fresh check by the admin. Name/phone edits don't.
    const wantsRole = input.kind;
    const sameRole = existing && existing.role === wantsRole && existing.verified;
    const sameOrg =
      existing && input.kind !== "citizen" && existing.orgName === input.orgName && existing.centreId === input.centreId;

    const base: UserRecord = {
      ...(existing ?? { createdAt: at }),
      userId,
      email: email ?? existing?.email,
      name: input.name,
      phone: input.phone,
      updatedAt: at,
      role: existing?.role ?? "citizen",
      verified: existing?.verified ?? true,
    } as UserRecord;

    let u: UserRecord;
    if (isAdmin) {
      u = { ...base, role: "admin", verified: true };
    } else if (input.kind === "citizen") {
      u = { ...base, role: "citizen", verified: true, isVet: false };
      delete u.requestedRole;
      delete u.centreId;
      delete u.dutyCell;
      u.onDuty = false;
    } else {
      const { kind: _k, ...fields } = input;
      u = { ...base, ...fields, isVet: input.kind === "clinic_staff" ? Boolean(input.isVet) : false };
      if (!(sameRole && sameOrg)) {
        // Stay a citizen until the admin confirms by phone.
        u.role = "citizen";
        u.verified = false;
        u.requestedRole = wantsRole;
        u.onDuty = false;
        delete u.dutyCell;
      }
    }
    await this.users.put(u);
    return selfView(u);
  }

  async setDuty(userId: string, onDuty: boolean, pos?: { lat: number; lng: number }) {
    const u = await this.mustGet(userId);
    if (!onDuty) {
      await this.users.setDuty(userId, { onDuty: false });
      return { onDuty: false };
    }
    if (!this.authz.canOnUser(u, "GoOnDuty")) throw forbidden();
    if (!pos || !inGujarat(pos)) throw badRequest("location_needed", "Turn on location to go on duty in Gujarat.");
    await this.users.setDuty(userId, { onDuty: true, lat: pos.lat, lng: pos.lng, cell: dutyCell(pos) });
    return { onDuty: true };
  }

  async addFcmToken(userId: string, token: string) {
    await this.mustGet(userId);
    await this.users.addFcmToken(userId, token);
  }

  async pending(adminId: string) {
    const admin = await this.mustGet(adminId);
    if (!this.authz.canOnUser(admin, "ListPendingUsers")) throw forbidden();
    return (await this.users.listPending()).map(selfView);
  }

  async verify(adminId: string, userId: string, approve: boolean) {
    const admin = await this.mustGet(adminId);
    const target = await this.mustGet(userId);
    if (!this.authz.canOnUser(admin, "VerifyUser", target)) throw forbidden();
    if (!target.requestedRole) throw badRequest("nothing_to_verify");
    if (!approve) {
      const u: UserRecord = { ...target, updatedAt: new Date().toISOString() };
      delete u.requestedRole;
      await this.users.put(u);
      return selfView(u);
    }
    const u = await this.users.verify(userId, target.requestedRole, Boolean(target.isVet) && target.requestedRole === "clinic_staff");
    return u ? selfView(u) : null;
  }

  private async mustGet(userId: string) {
    const u = await this.users.get(userId);
    if (!u) throw notFound();
    return u;
  }
}
