import { isAuthorized } from "@cedar-policy/cedar-wasm/nodejs";
import { readRepoFile } from "../lib/files.js";
import type { CaseRecord, UserRecord } from "../domain/types.js";

export type CaseAction =
  | "AcceptCase"
  | "MarkPickedUp"
  | "MarkAtClinic"
  | "CantMakeIt"
  | "ViewFinderPhone"
  | "MarkReceived"
  | "MarkTreated"
  | "MarkDied"
  | "VetSignoff"
  | "ReleaseBird";
export type UserAction = "GoOnDuty" | "VerifyUser" | "ListPendingUsers" | "ClearHazard" | "ReviewHazard";

const loadPolicies = () => readRepoFile("policies/patangguard.cedar");

export interface Authorizer {
  canOnCase(user: UserRecord, action: CaseAction, c: CaseRecord): boolean;
  canOnUser(user: UserRecord, action: UserAction, target?: UserRecord): boolean;
}

function userEntity(u: UserRecord) {
  return {
    uid: { type: "User", id: u.userId },
    attrs: {
      uid: u.userId,
      role: u.role,
      verified: u.verified,
      isVet: u.isVet ?? false,
      ...(u.centreId ? { centreId: u.centreId } : {}),
    },
    parents: [],
  };
}

function caseEntity(c: CaseRecord) {
  return {
    uid: { type: "Case", id: c.caseId },
    attrs: {
      status: c.status,
      offeredTo: c.offeredTo ?? [],
      hasVetSignoff: Boolean(c.vetSignoff),
      ...(c.assignee ? { assignee: c.assignee } : {}),
      ...(c.centreId ? { centreId: c.centreId } : {}),
    },
    parents: [],
  };
}

export class CedarAuthorizer implements Authorizer {
  constructor(
    private readonly policies: string = loadPolicies(),
    private readonly log: (msg: string) => void = (m) => console.error(m),
  ) {}

  private decide(principal: ReturnType<typeof userEntity>, action: string, resource: { uid: { type: string; id: string } }, entities: object[]): boolean {
    const answer = isAuthorized({
      principal: principal.uid,
      action: { type: "Action", id: action },
      resource: resource.uid,
      context: {},
      policies: { staticPolicies: this.policies },
      entities: entities as never,
    });
    if (answer.type === "failure") {
      this.log(`[cedar] ${action} evaluation failed: ${answer.errors.map((e) => e.message).join("; ")}`);
      return false; // fail closed
    }
    return answer.response.decision === "allow";
  }

  canOnCase(user: UserRecord, action: CaseAction, c: CaseRecord): boolean {
    const p = userEntity(user);
    const r = caseEntity(c);
    return this.decide(p, action, r, [p, r]);
  }

  canOnUser(user: UserRecord, action: UserAction, target?: UserRecord): boolean {
    const p = userEntity(user);
    const r = target ? userEntity(target) : p;
    return this.decide(p, action, r, target && target.userId !== user.userId ? [p, r] : [p]);
  }
}
