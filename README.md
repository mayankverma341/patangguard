# PatangGuard

Kite-string (manja) bird rescue and road hazard app for Gujarat's Uttarayan season.
Built for AWS Winter Hacks 2026 (WeMakeDevs × AWS).

- **Bird rescue:** a finder reports an injured bird, the nearest verified volunteer accepts it and is routed to a Karuna Abhiyan centre that matches the injury.
- **Road manja hazards:** people report string across a road; routes avoid it until someone clears it with an after-photo.

The full design is in [docs/SPEC.md](docs/SPEC.md). Deployment steps are in [docs/DEPLOY.md](docs/DEPLOY.md).

## Repository layout

| Folder | Contents |
|---|---|
| `data/` | Cleaned map data (`centres.geojson`, `orgs.json`, `gujarat_districts.geojson`), Do's/Don'ts text, cleaning report |
| `scripts/` | Python (uv) data scripts |
| `contracts/` | JSON Schemas shared by frontend and backend |
| `infra/cloudformation/` | CloudFormation: core (data, auth, maps key), app (state machine, ECR, pod IAM roles), cdn (CloudFront) |
| `infra/eks/`, `infra/k8s/` | EKS Auto Mode cluster (eksctl) and Kustomize manifests for the API and worker |
| `backend/server/` | TypeScript (Node 24) API and worker: Fastify, DynamoDB, Step Functions task tokens, Cedar, FCM, AI provider switch ([README](backend/server/README.md)) |
| `policies/` | Cedar authorization policies |
| `infra/statemachine/` | Step Functions definition for a rescue case |
| `frontend/` | Web app: React 19 + Vite + MapLibre, English and Gujarati, Google sign-in through Cognito |
| `apps/android-tauri/` | Android app: Tauri 2 shell around the web app, Kotlin plugin for FCM push and notification taps, system-browser Google sign-in via deep link |
| `tests/` | Data checks (`uv run --group dev pytest`) |
| `docs/frontier-tasks.md` | One-time translation and review jobs for a chat model |

## Data sources

| Data | Source | Notes |
|---|---|---|
| 930 bird care centres, control rooms and their phone numbers | Karuna Abhiyan "(10–20 Jan) Bird care centers" map, Gujarat Forest Department ([Google Sheet](https://docs.google.com/spreadsheets/d/1YnkssVE9wXM1qFdnOT07o9-9dCPkTs6cYiWLs4q-qCA/edit#gid=987877805), tab `For_map`) | **Previous season's list.** Call a centre before going. Cleaning steps and counts: [data/centres_report.md](data/centres_report.md). The sheet has no centres for Surendranagar district. |
| Organization names for registration | Karuna Abhiyan supporters list (NGO names only) and Forest offices from the centre sheet | The supporters list contains personal phone numbers and is **not** in this repo. |
| District boundaries (33) | [geoBoundaries](https://www.geoboundaries.org/) gbOpen IND ADM2, 2021 | ODbL 1.0 |
| Do's and Don'ts | Official Karuna Abhiyan guidance | |
| Helplines 1926, 1962, 8320002000 | Official Gujarat government sites | |

## AI

Photo checks (checklist pre-fill, "string removed" check) and the one-time English transliteration of centre names go through a single provider switch, `AI_PROVIDER = gemini | bedrock | off`. We built for Amazon Bedrock (Nova Lite), but our AWS account's Bedrock on-demand quotas are 0, so the deployed app uses the Gemini API. Switching back is one setting. AI only suggests: severity comes from fixed rules on answers the finder confirms, and any AI failure falls back to the manual path. Only bird photos and face-blurred road photos are sent to the provider.

## What's real and what's demo

| Real | Demo (labelled on screen) |
|---|---|
| Centre data, helplines, Do's/Don'ts | Volunteer and clinic accounts are team test logins marked "Demo account" |
| The full pipeline: push alerts, conditional accept, Step Functions reassignment, Cedar checks, face blur, AI photo checks, routing around hazards | Hazard reports in the video are staged by the team |
| Bird photos taken live on a phone | Timers run 10× faster in demo mode |

Centre capacity, vet duty status and opening hours are **not** shown or simulated, because that data doesn't exist. The app asks people to call first.
