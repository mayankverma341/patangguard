// PatangGuard authorization policies.
// Evaluated in-process with @cedar-policy/cedar-wasm (backend/server/src/authz/cedar.ts).
// The same file can be loaded into Amazon Verified Permissions unchanged.
//
// Entities
//   User  { uid: String, role: String, verified: Bool, isVet: Bool, centreId?: String }
//   Case  { status: String, offeredTo: Set<String>, assignee?: String, centreId?: String, hasVetSignoff: Bool }
// Cedar denies anything that no policy permits.

// ---------- Volunteers ----------

// Only verified volunteers can go on duty and receive offers.
permit (principal, action == Action::"GoOnDuty", resource)
when { principal.role == "volunteer" && principal.verified };

// Only a verified volunteer who was offered this case may accept it, and only while it is on offer.
permit (principal, action == Action::"AcceptCase", resource)
when {
  principal.role == "volunteer" && principal.verified &&
  (resource.status == "offered" || resource.status == "no_volunteer") &&
  resource.offeredTo.contains(principal.uid)
};

// Only the assigned volunteer moves the bird along or drops out.
permit (
  principal,
  action in [Action::"MarkPickedUp", Action::"MarkAtClinic", Action::"CantMakeIt", Action::"ViewFinderPhone"],
  resource
)
when { resource has assignee && resource.assignee == principal.uid };

// ---------- Clinic staff and vets ----------

// Clinic staff act only on cases routed to their own centre.
permit (principal, action in [Action::"MarkReceived", Action::"MarkTreated", Action::"MarkDied"], resource)
when {
  principal.role == "clinic_staff" && principal.verified &&
  principal has centreId && resource has centreId && resource.centreId == principal.centreId
};

// Only a verified vet at that centre can sign off a bird for release.
permit (principal, action == Action::"VetSignoff", resource)
when {
  principal.role == "clinic_staff" && principal.verified && principal.isVet &&
  principal has centreId && resource has centreId && resource.centreId == principal.centreId &&
  resource.status == "treated"
};

// Release needs a treated bird with a vet sign-off, released by staff at that centre.
permit (principal, action == Action::"ReleaseBird", resource)
when {
  principal.role == "clinic_staff" && principal.verified &&
  principal has centreId && resource has centreId && resource.centreId == principal.centreId &&
  resource.status == "treated" && resource.hasVetSignoff
};

// ---------- Road manja hazards ----------

// Any signed-in user can ask to clear a report (the server also checks they are within 50 m).
permit (principal, action == Action::"ClearHazard", resource)
when { principal.verified };

// ---------- Admin ----------

permit (principal, action in [Action::"VerifyUser", Action::"ListPendingUsers", Action::"ReviewHazard"], resource)
when { principal.role == "admin" };
