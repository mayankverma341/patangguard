# PatangGuard API and worker

One TypeScript (Node 24) image with two roles:

- `api`: Fastify HTTP API behind the ALB.
- `worker`: long-polls the offer queue and runs the steps the case state machine hands it (offer rounds, waiting steps, releasing a volunteer).

## Run locally without AWS

```powershell
npm ci
npm run dev:local          # http://localhost:8080, in-memory, timers ÷10, push notifications logged
```

Sign in by sending `Authorization: Bearer dev:<any-id>`. The id `dev:admin` is an admin.
Set `$env:PORT` to use another port.

## Tests

```powershell
npm run typecheck
npm test
```

They cover the full rescue flow on in-memory stores (two volunteers racing to accept, dropout and reassignment, no volunteer and a late accept, the clinic steps, release blocked without a vet sign-off), the Cedar policies, the HTTP layer (validation, finder token, 401/409, rate limits), the DynamoDB transaction conditions and the state machine definition.

## Endpoints

| Who | Method and path | What it does |
|---|---|---|
| Anyone | `POST /v1/uploads` | Presigned S3 POST for one photo (JPEG/PNG/WebP, ≤ 8 MB) |
| Anyone | `POST /v1/cases/prefill` | AI suggestions for the checklist (`null` when AI is off) |
| Anyone | `POST /v1/cases` | Report a bird. Phone required. Returns `caseId`, `code`, finder `token`, `severity`, `photoUrl` |
| Finder | `GET /v1/cases/:id/finder` | Status for the finder (`X-Case-Token` header) |
| Finder | `POST /v1/cases/:id/cancel` | "The bird flew away" |
| Anyone | `GET /p/:shortId` | Redirect to a 5-minute photo URL (for WhatsApp messages) |
| Signed in | `GET /v1/me`, `PUT /v1/me/profile`, `POST /v1/me/duty`, `POST /v1/me/fcm-token` | Profile, on/off duty, push token |
| Volunteer | `GET /v1/cases/:id`, `POST /v1/cases/:id/{accept, picked-up, destination, at-clinic, cant-make-it}` | Rescue steps |
| Clinic | `GET /v1/clinic/inbox`, `POST /v1/cases/:id/{received, treated, died, vet-signoff, release}` | Clinic steps |
| Admin | `GET /v1/admin/pending`, `POST /v1/admin/users/:userId/verify` | Approve or reject volunteers and clinic staff |

Every case action is checked by Cedar (`policies/patangguard.cedar`) and written with a DynamoDB condition on the current status.

## Environment

See `src/config.ts`. Required: `USERS_TABLE`, `CASES_TABLE`, `CASE_EVENTS_TABLE`, `HAZARDS_TABLE`, `SHORT_LINKS_TABLE`, `PHOTO_BUCKET`, `OFFER_QUEUE_URL`, `COGNITO_USER_POOL_ID`, `COGNITO_CLIENT_ID`. The infra PR sets them in the Kubernetes manifests.
