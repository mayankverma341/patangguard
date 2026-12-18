# PatangGuard: build spec

AWS Winter Hacks 2026 (WeMakeDevs × AWS). Submission closes at midnight IST on Sun 20 Dec 2026.
Deliverables: a public repo, a write-up and a YouTube demo under 3 minutes.

PatangGuard is a Gujarat-only web and Android app for the Uttarayan season. It does two jobs:

1. **Bird rescue.** A person who finds a bird cut by kite string (manja) reports it. The nearest verified volunteer is alerted, accepts the case, picks up the bird and is routed to the right Karuna Abhiyan centre.
2. **Road manja hazards.** People report string hanging across a road with a photo. The spot shows on the map, and in-app routes avoid it until someone clears it with an after-photo.

---

## 1. Roles

| Role | Login | How they get it | What they can do |
|---|---|---|---|
| Finder | None | Anyone | Report a bird (phone number required), report a hazard, view the map, call the helplines |
| Citizen | Google | Short profile | Same as Finder, plus case history and clearing hazards |
| Volunteer | Google | Full profile, then an admin phones the organization to confirm | Go on duty, receive offers, accept, mark picked up and at clinic |
| Clinic staff | Google | Full profile linked to a centre, verified by hand | Mark a case received, treated or died at their own centre |
| Vet | Google | Clinic staff with `isVet = true`, verified by hand | Everything clinic staff can do, plus sign off a release |
| Admin | Google | Seeded | Verify users, remove bad hazard reports |

### Registration (Google login, then a profile form)

- **Citizen profile:** name and +91 mobile.
- **Volunteer, clinic staff and vet profile:**
  - photo (used on the ID card; optional unless ID cards are printed)
  - full name and +91 mobile (required)
  - district (one of the 33)
  - org type: NGO, Forest Department or Other organization
  - organization (see below)
  - role (optional)
  - The form shows: "Our team will phone this organization to confirm you."
- **Organization picker:** searchable list of the 273 NGO names from the Karuna directory plus the Forest range offices from the centres file. A **"My organization isn't listed"** option opens a free-text field. Free-text entries are saved on the user record and flagged for the admin.
- Clinic staff also pick their centre from the centres list.
- Status stays `pending` until an admin verifies the account. Pending users have Citizen rights only.

---

## 2. Bird rescue flow

1. The finder taps **Found a bird**. The app takes GPS and shows the **Do's and Don'ts card** straight away. The text is the official guidance, stored in `data/content/dos_donts.json`. If the network is down, the report is saved in an IndexedDB queue (`idb`, as in JunkSnap) and sent when the connection returns.
2. The finder enters a mobile number (**required**, 10-digit check, not OTP-verified). Only the volunteer who accepts the case ever sees it.
3. **Optional:** 2–3 photos and the checklist. The AI provider (section 9.1) looks at the photos and **pre-fills** the checklist answers, and the finder confirms or changes them. **Severity comes only from the fixed rules below**, never from the AI directly.
4. The case is created and the Step Functions workflow starts. Nearby on-duty volunteers get a push notification showing the severity and distance.
5. The **helpline card** is visible at every step. If nobody accepts within the time limit, the finder gets a "No volunteer yet, call now" prompt (see 2.3).
6. A volunteer accepts. Only the first acceptance succeeds (conditional write). The finder sees "Volunteer on the way" with the volunteer's first name.
7. The volunteer navigates to the bird, marks it **Picked up**, and is then routed to a centre that matches the severity (section 3.3).
8. Clinic staff at that centre mark it **Received**, which ends the workflow. They then mark it **Treated** and finally **Released** (vet sign-off required) or **Died**.

### 2.1 Severity rules (fixed)

| Severity | Any one of these |
|---|---|
| **Red** | Bleeding; wing hanging or cut; string cutting into the body or neck; can't stand; eyes closed or not responding |
| **Yellow** | String wrapped on a wing or leg with no bleeding; can stand but can't fly |
| **Green** | Stunned but alert, no visible injury, string already off |

If the finder skips the checklist, the case is treated as **Yellow** (unknown).

These rules are PatangGuard's own, because the official site gives care advice but no triage scale. They only choose which kind of centre to route to. The app labels the result "Routing priority, not a diagnosis".

### 2.2 Case states

```
reported → offered → accepted → picked_up → at_clinic → treated → released
                ↑         │                                     └→ died
                └─────────┘ (volunteer drops out: back to offered, that volunteer excluded)
offered → no_volunteer (all rounds done; helpline pushed; case stays open for late accepts)
reported/offered → cancelled (finder: "bird flew away")
```

### 2.3 Step Functions workflow (Standard)

The workflow has no Lambdas. Each waiting step uses the Step Functions **SQS `sendMessage.waitForTaskToken`** integration. The **worker** on EKS (section 9) reads the message, does the work and stores the task token on the case. The API calls `SendTaskSuccess` when the matching user action arrives. Step Functions owns every timeout.

1. **Offer round** (SQS task, `TimeoutSeconds = 300`). The worker:
   - queries on-duty volunteers in the geohash cells around the bird (`ngeohash`)
   - ranks them by straight-line distance (Turf.js), takes the top 10 and re-ranks them by travel time with Amazon Location `CalculateRouteMatrix`
   - sends FCM offers to the top 5, sets `status = offered` and saves `offeredTo` on the case
2. **Accepted:** the accept API calls `SendTaskSuccess` and the workflow moves on.
3. **On timeout** (`States.Timeout` catch): run the next round with a wider radius (3 km, then 7 km, then 15 km). After round 3, set `no_volunteer`, push the helpline prompt to the finder and keep waiting up to 2 hours for a late accept.
4. **Pickup and delivery:** wait for `picked_up` (timeout 30 minutes), then for `received` (timeout 3 hours). If the volunteer taps "Can't make it" or a timeout fires, return the case to `offered`, exclude that volunteer and go back to step 1.
5. **Received:** the workflow ends. Treated, released and died are plain API writes checked by Cedar.

Demo mode (a banner says so on screen) divides every timer by 10.

---

## 3. Map data: Karuna Abhiyan centres (last season)

**Source:** the public Karuna Abhiyan "(10–20 Jan) Bird care centers" map (Apps Script web app) and its Google Sheet, tab `For_map`.
The README states that this is last season's list and credits Karuna Abhiyan and the Gujarat Forest Department. The app itself does not show a season label.

### 3.1 Cleaning script (`scripts/clean_centres.py`, Python with `uv` as in JunkSnap, run once, output committed)

| Step | Result |
|---|---|
| Start | 1,047 rows |
| Drop rows without a coordinate pair | −86 |
| Drop the Daskroi row with latitude typed in both columns (its longitude is unknown) | −1 |
| Drop rows with a blank `Type` (`#N/A` colour) | −3 |
| Merge rows with the same coordinate, name and type | −25 |
| Drop points outside every district (2 Vapi rows in the sea) | −2 |
| **Result** | **930 centres** |

Further steps:

- Map the 7 Gujarati type labels to `kind` (`treatment`, `collection`, `control_room`) and `owner` (`AH`, `Forest`, `NGO`).
- Read the vet count (`વેટરીનરી ડોકટરો ની સંખ્યા`) as an integer. **Blank counts as 0**, because a vet that isn't listed can't be assumed.
- Assign each taluka to one of the 33 districts. The default is a point-in-polygon check against a 33-district boundary file, if one with a usable licence is found. The fallback is a hand-made `taluka_district.csv` (227 rows; case is normalised, so `BHUJ` = `Bhuj`).
- Keep the Gujarati `nameGu`. Add `nameEn`, a transliteration made once at build time by the AI provider and spot-checked with a frontier model (`docs/frontier-tasks.md`).
- Don't parse the `Desc` HTML; it only repeats the other columns.
- **Output:** `data/centres.geojson`, validated against a JSON Schema in `contracts/` (as in JunkSnap). It is copied into the frontend build and into the backend image. There is no database table, because the data is static.
- `data/orgs.json`: the 273 NGO names plus the Forest range office names.

Result: 328 treatment centres with ≥1 vet, 97 with 0 vets, 423 collection centres and 82 control rooms across 32 districts. The sheet has no centres in Surendranagar. Districts come from point-in-polygon against geoBoundaries (ODbL), not a hand-made taluka table.

### 3.2 Map layers

| Layer | Contents | Style |
|---|---|---|
| Treatment, vet listed | `treatment` with vets ≥ 1 | Red cross pin |
| Treatment, no vet listed | `treatment` with vets = 0 | Orange pin |
| Collection centres | `collection` | Blue pin |
| Control rooms | `control_room` | Phone pin; also listed per district in the helpline card |
| Manja reports | Active hazards (section 5) | Red string icon with a 30 m circle |
| Flyovers | OSM `bridge=yes` on main roads, static | Thin dashed line with the label "Kite string is common on flyovers". This is general caution, not data. |
| My position | GPS | Blue dot |

### 3.3 Where each severity is routed

| Severity | Eligible centres |
|---|---|
| Red | Treatment centres with ≥1 vet listed |
| Yellow or Green | Any treatment centre (with or without a vet) and any collection centre |

The API takes the 10 nearest eligible centres in a straight line, ranks them by travel time (`CalculateRouteMatrix`) and offers the top 3 to the volunteer. Each option has a Call button. The route uses Routes v2 `CalculateRoutes` with active hazards as avoid areas.

**No live data is simulated.** Live vet duty, capacity and opening hours are not available anywhere, so the app doesn't show them. Instead, every centre card and route screen says: **"Call before you go. If a centre doesn't answer, call 1926."** The source map gives the same advice.

### 3.4 Centre card (same content as the source popup, plus actions)

```
પશુ સારવાર કેન્દ્ર - વિંછીયા, અજમેરા હાઈ સ્કૂલ સામે      ← nameGu (nameEn in the English UI)
[Treatment · Animal Husbandry]  [1 vet listed]
Taluka: Vinchhiya · District: Rajkot
Contact person: ડૉ. વાળાણી
[Call 9510418230] [WhatsApp] [Navigate (avoids manja)] [Open in Google Maps]
Call before you go. If a centre doesn't answer, call 1926.
```

---

## 4. Helplines and the WhatsApp message

**Helpline card buttons:**

- `tel:1926`
- `tel:1962`
- WhatsApp 8320002000, which opens `https://wa.me/918320002000?text=<encoded message>`
- The district's control rooms

Each centre's WhatsApp button uses the same message with the centre's number.

A `wa.me` link can only prefill text. It cannot attach a photo, so the photo is sent as a link:

```
Injured bird – PatangGuard case PG-4821
Severity: Red (bleeding, can't stand)
Location: https://maps.google.com/?q=23.04307,72.66958
Photo: https://api.patangguard.in/p/8f3k2   (opens the photo)
Finder: +91 98XXXXXX12
```

`/p/{shortId}` is an API route that returns a fresh 5-minute presigned S3 URL on every visit. Links never go stale, and the bucket stays private. The finder's own phone number is included only because the finder is the one sending the message.

---

## 5. Road manja hazards

1. **Report.** Anyone (a finder gives a phone number) sends a photo and GPS position. The photo goes to S3 under `raw/` (KMS-encrypted), and a message goes on the image queue.
2. **Blur.** The worker calls Rekognition `DetectFaces` and blurs each face box with `sharp`, the same approach as JunkSnap. Only the blurred copy (`public/`) is ever served. `raw/` is deleted after processing (S3 lifecycle as a backstop).
3. **Show.** The map shows the report with "Manja reported 25 min ago". Map wording says "no manja reported", never "safe".
4. **Avoid.** Active hazards along a route are sent as about 30 m avoid polygons to `CalculateRoutes`. Check the per-request avoid-area limit on day 1.
5. **Expire.** Reports expire after 24 hours. `expiresAt` is a DynamoDB TTL attribute, and reads also filter `expiresAt > now` because TTL deletion is delayed. A second report within 30 m extends the existing report instead of creating a new one.
6. **Clear.** A logged-in user who is **within 50 m** (GPS check on the server) takes an after-photo. The AI provider gets the before and after photos and must answer in JSON: `samePlace`, `stringVisible`, `confidence`.
   - Same place, no string, confidence ≥ 0.7: cleared.
   - Otherwise: `clear_pending`, so the report stays on the map and the admin sees it.
   - The after-photo is blurred the same way.

---

## 6. Authentication and notifications

### 6.1 Login (Amazon Cognito, same as JunkSnap)

- A Cognito user pool with **Google as the identity provider**, using the Hosted UI.
- **Web:** Amplify Auth `signInWithRedirect({ provider: 'Google' })`.
- **Android:** Google blocks OAuth inside embedded webviews. The app opens the Hosted UI in the system browser (`tauri-plugin-opener`), and the redirect comes back through an **App Link** to `com.patangguard.app`. JunkSnap's Kotlin already handles App Links.
- **API:** Fastify checks the Cognito access token with `aws-jwt-verify`. Role and verified status come from the `Users` table, not from token claims, so an admin's verification takes effect at once.
- **Finder endpoints** need no login. They are rate-limited per IP and per phone number.

Firebase is used **only for push**, not for login.

### 6.2 Push (Firebase Cloud Messaging), project `patangguard-63bf2`

- **Web:** Firebase JS SDK with `firebase-messaging-sw.js`. The config and VAPID key are saved in `config/firebase.web.json` and are passed to the build as `VITE_FIREBASE_*` variables in Amplify.
- **Android (Tauri 2):** a custom Kotlin plugin `tauri-plugin-fcm`.
  - Gradle adds `firebase-messaging` and the `google-services` plugin, with `config/google-services.json` (package `com.patangguard.app`).
  - It requests `POST_NOTIFICATIONS` on Android 13+, passes the FCM token to JS and opens the case screen when a notification is tapped.
  - In CI, `google-services.json` comes from a GitHub Actions secret instead of the repo.
- **Sender:** the worker uses `firebase-admin`.
  - The service account is read at startup from Secrets Manager: `arn:aws:secretsmanager:ap-south-1:632948245408:secret:patangguard/dev/firebase-service-account-Q2vB94`.
  - The worker pod's role (EKS Pod Identity) gets `secretsmanager:GetSecretValue` on that ARN only.
  - Messages carry `notification` and `data` with high priority, so they show even when the app is closed.
  - Dead tokens are removed from the user record.
  - Failed sends retry through SQS and then go to the DLQ.
- **API key restrictions (do this before the repo goes public):** Firebase client keys are not secrets, but a public repo gets them scraped. In Google Cloud Console:
  - Limit the web key to the Amplify domain and `localhost`.
  - Limit the Android key to `com.patangguard.app` and the release SHA-1.
  - Limit both keys to the Firebase APIs they need.

---

## 7. Authorization (Cedar on Amazon Verified Permissions)

The policies live in `policies/*.cedar` in the repo and are tested in CI (GitHub Actions) with the Cedar CLI. The Fastify API calls Verified Permissions `IsAuthorized` through AWS SDK v3. If Verified Permissions setup takes too long, evaluate the same policy files in-process with `@cedar-policy/cedar-wasm`.

```cedar
// Only verified volunteers who were offered the case may accept it
permit (principal, action == Action::"AcceptCase", resource)
when { principal.role == "volunteer" && principal.verified
       && resource.status == "offered" && resource.offeredTo.contains(principal.id) };

// Only the assigned volunteer moves the case to picked_up or at_clinic
permit (principal, action in [Action::"MarkPickedUp", Action::"MarkAtClinic"], resource)
when { resource has assignee && resource.assignee == principal.id };

// Clinic staff act only on cases routed to their own centre
permit (principal, action in [Action::"MarkReceived", Action::"MarkTreated", Action::"MarkDied"], resource)
when { principal.role == "clinic_staff" && principal.verified
       && resource has centreId && resource.centreId == principal.centreId };

// Release requires a vet at that centre and a vet sign-off on the case
permit (principal, action == Action::"ReleaseBird", resource)
when { principal.role == "clinic_staff" && principal.isVet && principal.verified
       && resource.centreId == principal.centreId
       && resource.status == "treated" && resource has vetSignoff };

// Only a vet can sign off
permit (principal, action == Action::"VetSignoff", resource)
when { principal.isVet && principal.verified && resource.centreId == principal.centreId };

permit (principal, action == Action::"VerifyUser", resource) when { principal.role == "admin" };
```

Cedar denies anything not explicitly permitted. The demo shows a non-vet tapping Release and getting the Cedar deny.

---

## 8. DynamoDB tables (on-demand)

| Table | Keys | Main attributes | Notes |
|---|---|---|---|
| `Users` | PK `userId` | role, verified, isVet, centreId, district, orgName, orgListed, phone, photoKey, fcmTokens, onDuty, dutyGeohash, lastSeen, activeCaseId | GSI `OnDuty`: PK `dutyCell` (geohash-5, present only when on duty), SK `userId` |
| `Cases` | PK `caseId` | status, version, lat, lng, geohash, severity, checklist, aiPrefill, photoKeys, finderPhone, offeredTo, excluded, assignee, centreId, taskToken, vetSignoff, timestamps | GSI `ByCentre`: PK `centreId`, SK `updatedAt` (clinic inbox) |
| `CaseEvents` | PK `caseId`, SK `ts#event` | actor, from, to | Timeline and audit log |
| `Hazards` | PK `hazardId` | lat, lng, geohash, status, photoKey, clearPhotoKey, reporter, expiresAt (TTL), aiResult | GSI `ByCell`: PK geohash-5 |
| `ShortLinks` | PK `shortId` | s3Key, expiresAt (TTL) | Photo links for WhatsApp messages |

**Accepting a case** uses `TransactWriteItems`:

- **Cases:** set `status = accepted, assignee = me, version + 1`. Condition: `status = offered AND contains(offeredTo, me)`.
- **Users (me):** set `activeCaseId = caseId`. Condition: `attribute_not_exists(activeCaseId)`, so one volunteer can't hold two birds.

If either condition fails, the API returns "Already taken" to the slower volunteer. The demo shows two phones tapping Accept at the same moment.

**Finder phone:** stored on the case and returned only when the caller is the assignee (checked by Cedar). It is deleted 30 days after the case closes.

---

## 9. Architecture (same layout as JunkSnap)

```
frontend/            React 19 + Vite 8 + React Router + MapLibre GL + i18next (EN / ગુજરાતી)
                     + idb offline queue + Amplify Auth + Firebase Messaging      → Amplify Hosting
apps/android-tauri/  Tauri 2 wrapper + Kotlin (FCM plugin, App Links, permissions)
                     + tauri-plugin-opener, tauri-plugin-sharekit                 → APK via GitHub Actions → GitHub Releases
        │ HTTPS + Cognito JWT
CloudFront → ALB → EKS Auto Mode (images in ECR)
   ├─ api     Fastify 5 (TypeScript, Node 24), Zod, aws-jwt-verify, Pino, Turf.js, ngeohash
   └─ worker  same image, SQS consumer: offer rounds + FCM, face blur (sharp), AI checks
backend AWS services:
   DynamoDB · S3 + KMS · SQS (offer-queue, image-queue, each with a DLQ) · Step Functions
   Verified Permissions (Cedar) · Cognito · Secrets Manager · Rekognition · AI provider: Gemini now, Bedrock Nova Lite when unblocked
   Amazon Location: Maps (MapLibre tiles), Routes v2 (CalculateRouteMatrix, CalculateRoutes with avoid areas),
                    Places v2 reverse geocoding (the address in an offer, e.g. "near Nikol Gam Road")
data/, scripts/, contracts/   Python + uv: centre cleaning, orgs.json, JSON Schemas shared by frontend and backend
infra/                        CloudFormation, eksctl, Kustomize, Dockerfile
```

- **Region:** ap-south-1 (Mumbai). On day 1, confirm that Routes v2 works there. If not, call it from us-east-1.
- **EKS + ALB are used.** The infra matches JunkSnap, so its CloudFormation, eksctl and Kustomize files can be reused instead of written from scratch. The worker is a long-running SQS consumer, which fits a pod. One image serves both the API and the worker.
  - Cost: about US$0.10/hour for the EKS control plane plus the Auto Mode nodes. Delete the cluster after judging.
- **SQS is used** to take offer rounds, FCM calls and image work out of the API's request time, with retries and a DLQ. It also carries the Step Functions task tokens.
- **Not carried over from JunkSnap:**
  - onnxruntime-web and YOLO, and the `backend/ml` FastAPI service. The AI provider does the image checks.
  - The ward crawler.
  - The OpenAI and OpenRouter fallbacks.
  - The print bridge, unless you decide to print ID cards.
- **Testing:** Vitest, ESLint, pytest and Ruff, as in JunkSnap, plus Cedar policy tests.
- **Licence:** JunkSnap is AGPL-3.0. Copying its code or infra files makes PatangGuard AGPL-3.0 with credit to JunkSnap.
- **Clean-up before starting:** remove the leftover JunkSnap URL and APK notes from your flow document.

### 9.1 AI provider

Bedrock is blocked on this AWS account: the on-demand Nova Lite quotas are 0 and not adjustable in both ap-south-1 and us-east-1. Only AWS Support can lift that. The worker therefore talks to AI through one interface, `VisionChecker` (`backend/server/src/ai/`), switched by `AI_PROVIDER`:

| `AI_PROVIDER` | Provider |
|---|---|
| `gemini` (current) | Gemini API (`gemini-3.8-flash`), key read from Secrets Manager |
| `bedrock` | Bedrock Converse with Nova Lite (`apac.amazon.nova-lite-v1:0`) |
| `off` | No AI. The finder fills the checklist; a hazard clear waits for an admin |

- Every AI call returns `null` on any failure (timeout, 429, bad JSON), and the caller takes the `off` path. AI never blocks a rescue.
- Severity is always computed by `severityFrom()` from answers the finder confirmed. The hazard clear decision is a fixed rule on top of the model answer (`decideHazardClear`: same place, no string, confidence ≥ 0.7).
- Only bird photos and face-blurred road photos are sent. Phone numbers and locations never are.
- The README states that Gemini is used because Bedrock was blocked at account level, and that switching back is one setting.

---

## 10. What's real and what isn't (README section)

| Real | Demo / staged (labelled on screen) |
|---|---|
| About 930 Karuna Abhiyan centres from last season's public sheet: names, types, vet counts, phones, coordinates | Volunteer and clinic accounts are team members' test logins, each marked "Demo account" |
| Helplines 1926, 1962 and 8320002000 (checked on official sites) | Hazard reports in the video are staged by the team |
| Do's and Don'ts text from the official Karuna Abhiyan website | Timers run 10× faster in demo mode (banner) |
| Bird photos are your own, taken on the phone during the demo | |
| Full pipeline: push, conditional accept, Step Functions reassignment, Cedar deny, blur, AI checks, routing that avoids hazards | |
| OSM flyover layer | |

**Not simulated:** centre capacity, vet on-duty status and opening hours. The app tells people to call instead.

**Private, not in the repo:** `karuna_directory.csv` (6,507 people, 1,734 personal mobiles) goes in `.gitignore`. Only the 273 NGO names are committed (`data/orgs.json`). Directory-based verification is out of scope.

---

## 11. Build plan

**Fri 18 Dec**
- Start the EKS Auto Mode cluster first; it takes a while to create.
- Copy JunkSnap's `infra/` and strip out the parts we don't use. Deploy the CloudFormation stacks: DynamoDB, S3 + KMS, SQS, Cognito with Google, Verified Permissions.
- Cleaning script, `centres.geojson`, `orgs.json`, JSON Schemas.
- Frontend:
  - map with every layer and the centre card
  - helpline card with the WhatsApp prefill
  - report-bird form with the Do's/Don'ts card, checklist and offline queue
  - EN/GU strings

**Sat 19 Dec**
- Fastify API and worker images in ECR, deployed with Kustomize behind the ALB and CloudFront.
- Step Functions workflow with SQS task tokens; offer rounds.
- FCM on web and in the Tauri Kotlin plugin; App Link login on Android.
- Accept transaction.
- Severity-based centre routing with travel-time ranking.
- Cedar policies.
- Clinic inbox and the received / treated / released / died actions; admin verify screen.

**Sun 20 Dec**
- Hazard report: blur, expiry, avoid areas, 50 m + AI clear check.
- AI checklist pre-fill.
- APK built by GitHub Actions and published on GitHub Releases.
- README: sources, real versus demo, architecture.
- Record the video and **submit by 20:00 IST**, leaving a 4-hour buffer.

**Cut order if behind:**
1. Flyover layer
2. Places reverse geocoding (show coordinates instead)
3. AI clear check (replace with admin clears the report)
4. Android push (the APK polls every 30 s; web push stays)

---

## 12. Deployment

See [DEPLOY.md](DEPLOY.md). The project owner deploys from their own machine.
