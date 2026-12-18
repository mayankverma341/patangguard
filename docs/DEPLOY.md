# Deploying PatangGuard (from your machine)

Region: `ap-south-1`. Commands are for **PowerShell** on Windows and run from the repo root.
PowerShell continues a line with a backtick (`` ` ``), not `\`.

## 0. Tools

- AWS CLI v2, logged in to account `632948245408` (`aws sts get-caller-identity` should show it)
- [uv](https://docs.astral.sh/uv/) for the Python data scripts
- Node.js 24 for the backend

## 1. Check the Google client secret format

The template reads the secret as a **plain string** (the `GOCSPX-…` value), not JSON. This prints only the format, not the secret:

```powershell
$s = aws secretsmanager get-secret-value --region ap-south-1 `
  --secret-id arn:aws:secretsmanager:ap-south-1:632948245408:secret:google-oauth-client-secret-l5MUO8 `
  --query SecretString --output text
if ($s.Trim().StartsWith("{")) { "JSON - tell Kiro the key name" } else { "plain string - OK" }
Remove-Variable s
```

## 2. Deploy the core stack

```powershell
aws cloudformation deploy --region ap-south-1 `
  --stack-name patangguard-dev-core `
  --template-file infra/cloudformation/core.yaml `
  --parameter-overrides `
    Stage=dev `
    GoogleClientId=276061055190-s8ipt8e211ckptqfbm84mrfcurfirplu.apps.googleusercontent.com `
    GoogleClientSecretArn=arn:aws:secretsmanager:ap-south-1:632948245408:secret:google-oauth-client-secret-l5MUO8 `
    CognitoDomainPrefix=patangguard-dev
```

If the domain prefix is taken, pick another (lowercase, no "aws", "amazon" or "cognito").

Print the outputs and paste them to Kiro:

```powershell
aws cloudformation describe-stacks --region ap-south-1 --stack-name patangguard-dev-core `
  --query "Stacks[0].Outputs[].[OutputKey,OutputValue]" --output table
```

## 3. Finish the Google OAuth client

Google Cloud Console → APIs & Services → Credentials → the OAuth client above:

- **Authorised redirect URIs:** add the `GoogleRedirectUri` output, `https://patangguard-dev.auth.ap-south-1.amazoncognito.com/oauth2/idpresponse`.
- **OAuth consent screen:** while the app is in "Testing", add your testers' Gmail addresses.

## 4. Restrict the API keys (the repo is public)

Google Cloud Console → APIs & Services → Credentials, project `patangguard-63bf2`:

- **Firebase browser key** (`AIzaSyAW…`): Application restriction "Websites": `http://localhost:5173/*` and the Amplify domain once it exists.
- **Firebase Android key** (`AIzaSyC0…`): Application restriction "Android apps": package `com.patangguard.app`, SHA-1 `1A:26:12:E7:2E:86:D4:B2:BB:65:C0:E8:AF:8F:46:B2:AA:DD:36:98`.
- **Gemini key:** API restriction "Generative Language API" only. It is only used server-side, from Secrets Manager.

## 5. AI provider

Bedrock is blocked on this account (Nova Lite on-demand quotas are 0 and not adjustable; only AWS Support can lift that).
The app uses Gemini until that changes. The worker reads one setting:

| `AI_PROVIDER` | What happens |
|---|---|
| `gemini` | Gemini API, key from `GEMINI_API_KEY_SECRET_ARN` |
| `bedrock` | Amazon Bedrock Nova Lite (`BEDROCK_MODEL_ID`, default `apac.amazon.nova-lite-v1:0`) |
| `off` | No AI: the finder fills the checklist; a hazard clear waits for an admin |

Gemini secret: `arn:aws:secretsmanager:ap-south-1:632948245408:secret:patangguard/dev/gemini-api-key-hYDf4P`.
The default model is `gemini-3.8-flash`; set `GEMINI_MODEL` to override.

## 6. English centre names

Preferred: the frontier-model route in `docs/frontier-tasks.md` (Task 3), merged with `uv run scripts/merge_translit.py`.

Alternative with Gemini (a few minutes):

```powershell
$env:AWS_REGION = "ap-south-1"
$env:AI_PROVIDER = "gemini"
$env:GEMINI_API_KEY_SECRET_ARN = "arn:aws:secretsmanager:ap-south-1:632948245408:secret:patangguard/dev/gemini-api-key-hYDf4P"
uv run scripts/transliterate_names.py
uv run --group dev pytest -q
git checkout -b data/english-names
git add data/centres.geojson data/name_translit.json
git commit -m "data: add English centre names"
git push -u origin data/english-names
```

Then tell Kiro to open the PR, or open it on GitHub. If a batch is skipped, run the script again; it only sends the missing names.

## 7. Map tiles key and running the web app locally

The core stack now also creates a browser API key for Amazon Location map tiles. It can only fetch map tiles and
only from the pages listed in `MapReferers`. Update the stack (same command as step 2 plus `MapReferers`):

```powershell
aws cloudformation deploy --region ap-south-1 `
  --stack-name patangguard-dev-core `
  --template-file infra/cloudformation/core.yaml `
  --parameter-overrides `
    Stage=dev `
    GoogleClientId=276061055190-s8ipt8e211ckptqfbm84mrfcurfirplu.apps.googleusercontent.com `
    GoogleClientSecretArn=arn:aws:secretsmanager:ap-south-1:632948245408:secret:google-oauth-client-secret-l5MUO8 `
    CognitoDomainPrefix=patangguard-dev `
    "MapReferers=http://localhost:5173/*"
```

Then create `frontend/.env.local` from the example and add the key:

```powershell
cd frontend
Copy-Item .env.example .env.local
$key = aws location describe-key --region ap-south-1 --key-name patangguard-dev-maps --query Key --output text
Add-Content .env.local "VITE_LOCATION_API_KEY=$key"
npm ci
npm run dev
```

Open http://localhost:5173. Without the key the map falls back to OpenStreetMap tiles, which is fine for development
only. `.env.local` is git-ignored. The maps key is meant to sit in the browser, but keep it out of the repo anyway.

When the Amplify domain exists, add it to `MapReferers` (comma-separated) and to `CallbackUrls`/`LogoutUrls`.

## 7b. Update the core stack (photo uploads)

The app uploads photos straight to S3 with a presigned POST, so the bucket's CORS rule now allows POST. Re-run the
step 7 deploy command once (same parameters). When the Amplify domain exists, add it to `WebOrigins` too.

## 8. Backend on EKS Auto Mode

**What gets created:**

```
browser / Android app ──HTTPS──► CloudFront ──HTTP + X-Origin-Verify──► ALB ──► api pods (×2)
Step Functions ──SQS offer queue──► worker pod ──► FCM, DynamoDB, Step Functions task tokens
```

**Cost while running:** about US$0.10/h for the EKS control plane, about US$0.045/h for the NAT gateway, plus
the Auto Mode nodes (two small instances), the ALB and low CloudFront/Step Functions usage. Roughly US$7–9 per day.
Tear down after judging (step 9).

**Tools:** Docker Desktop (running), [eksctl](https://eksctl.io/installation/) and kubectl
(`winget install -e --id Kubernetes.kubectl`), all on your PATH.

### 8.1 Create the cluster (15–20 minutes)

```powershell
eksctl create cluster -f infra/eks/cluster.yaml
kubectl get nodes    # may say "No resources found" until the first pod is scheduled; that's normal for Auto Mode
```

### 8.2 App stack: state machine, ECR repository, pod IAM roles

```powershell
$acct = "632948245408"
$bucket = "patangguard-dev-artifacts-$acct"
aws s3 mb "s3://$bucket" --region ap-south-1
aws cloudformation package --region ap-south-1 `
  --template-file infra/cloudformation/app.yaml `
  --s3-bucket $bucket --output-template-file app.packaged.yaml
aws cloudformation deploy --region ap-south-1 `
  --stack-name patangguard-dev-app `
  --template-file app.packaged.yaml `
  --capabilities CAPABILITY_NAMED_IAM `
  --parameter-overrides `
    FirebaseSecretArn=arn:aws:secretsmanager:ap-south-1:632948245408:secret:patangguard/dev/firebase-service-account-Q2vB94 `
    GeminiSecretArn=arn:aws:secretsmanager:ap-south-1:632948245408:secret:patangguard/dev/gemini-api-key-hYDf4P
Remove-Item app.packaged.yaml
```

### 8.3 Build and push the server image

```powershell
$registry = "$acct.dkr.ecr.ap-south-1.amazonaws.com"
$repo = "$registry/patangguard-dev-server"
$tag = git rev-parse --short HEAD
aws ecr get-login-password --region ap-south-1 | docker login --username AWS --password-stdin $registry
docker build --platform linux/amd64 -f backend/server/Dockerfile -t "${repo}:$tag" .
docker push "${repo}:$tag"
```

The repository is immutable: each push needs a new tag (a new commit). For a rebuild of the same commit use
`$tag = "$(git rev-parse --short HEAD)-2"`.

### 8.4 Deploy to the cluster

```powershell
kubectl apply -f infra/k8s/cluster/
kubectl apply -f infra/k8s/namespace.yaml

# Shared secret between CloudFront and the API (keep this PowerShell window open for step 8.5).
$bytes = New-Object byte[] 36
[Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
$originSecret = [Convert]::ToBase64String($bytes) -replace '[+/=]', 'x'
kubectl -n patangguard create secret generic origin-verify --from-literal=value=$originSecret

(Get-Content infra/k8s/kustomization.yaml) -replace 'newTag: .*', "newTag: $tag" | Set-Content infra/k8s/kustomization.yaml
kubectl apply -k infra/k8s
kubectl -n patangguard rollout status deployment/api
kubectl -n patangguard rollout status deployment/worker
kubectl -n patangguard logs deployment/worker      # should print "[worker] polling … (AI: gemini, push: FcmPush)"
kubectl -n patangguard get ingress api -w         # wait until ADDRESS shows the ALB name (2–4 minutes), then Ctrl+C
```

### 8.5 CloudFront in front of the ALB

```powershell
$alb = kubectl -n patangguard get ingress api -o jsonpath='{.status.loadBalancer.ingress[0].hostname}'
aws cloudformation deploy --region ap-south-1 `
  --stack-name patangguard-dev-cdn `
  --template-file infra/cloudformation/cdn.yaml `
  --parameter-overrides AlbDnsName=$alb "OriginVerifySecret=$originSecret"
$api = aws cloudformation describe-stacks --region ap-south-1 --stack-name patangguard-dev-cdn `
  --query "Stacks[0].Outputs[?OutputKey=='ApiUrl'].OutputValue" --output text
$api
```

CloudFront takes about 5 minutes to deploy. Then check:

```powershell
curl.exe -s "$api/health"                       # {"ok":true}
curl.exe -s -o NUL -w "%{http_code}`n" "http://$alb/v1/me"   # 403: the ALB refuses requests that skip CloudFront
```

### 8.6 Final settings

1. Find your own Cognito user id (sign in once on the web app first):

   ```powershell
   aws cognito-idp list-users --region ap-south-1 --user-pool-id ap-south-1_Fp4EN8yWB `
     --query "Users[].[Attributes[?Name=='email']|[0].Value, Attributes[?Name=='sub']|[0].Value]" --output table
   ```

2. In `infra/k8s/config.env` set `PUBLIC_API_URL` to `$api` and `ADMIN_USER_IDS` to your `sub`, then re-apply.
   The config map name changes with its content, so both deployments restart on their own:

   ```powershell
   kubectl apply -k infra/k8s
   ```

3. In `frontend/.env.local` add `VITE_API_URL=<the $api value>`.

Send Kiro the `$api` URL. Never paste `$originSecret` anywhere.

## 8.7 Updating after a new PR

When a PR changes the backend or `infra/cloudformation/app.yaml` (for example the manja hazards PR, which adds
Rekognition, S3 and routing permissions):

```powershell
git pull
# IAM changes: re-run 8.2 (package + deploy app stack)
# New code: build and push a new image (8.3), then:
(Get-Content infra/k8s/kustomization.yaml) -replace 'newTag: .*', "newTag: $tag" | Set-Content infra/k8s/kustomization.yaml
kubectl apply -k infra/k8s
kubectl -n patangguard rollout status deployment/api
kubectl -n patangguard logs deployment/worker   # "[worker] polling offer and image queues …"
```

## 10. Android app

The app is the same web UI inside Tauri 2, with Kotlin for push notifications. Sign-in opens Google in the
system browser and comes back to the app through the `patangguard://auth/callback` deep link.

### 10.1 Allow the app's origins (once)

The Android WebView's origin is `http://tauri.localhost`. Re-deploy the core stack with the app added to the
sign-in redirects, photo-upload origins and maps-key pages:

```powershell
aws cloudformation deploy --region ap-south-1 `
  --stack-name patangguard-dev-core `
  --template-file infra/cloudformation/core.yaml `
  --parameter-overrides `
    Stage=dev `
    GoogleClientId=276061055190-s8ipt8e211ckptqfbm84mrfcurfirplu.apps.googleusercontent.com `
    GoogleClientSecretArn=arn:aws:secretsmanager:ap-south-1:632948245408:secret:google-oauth-client-secret-l5MUO8 `
    CognitoDomainPrefix=patangguard-dev `
    "CallbackUrls=http://localhost:5173/auth/callback,patangguard://auth/callback" `
    "LogoutUrls=http://localhost:5173/,patangguard://signed-out" `
    "WebOrigins=http://localhost:5173,http://tauri.localhost" `
    "MapReferers=http://localhost:5173/*,http://tauri.localhost/*"
```

`infra/k8s/config.env` now has the CloudFront `PUBLIC_API_URL` and `http://tauri.localhost` in `CORS_ORIGINS`.
Apply it (the pods restart on their own):

```powershell
kubectl apply -k infra/k8s
```

### 10.2 GitHub secrets for the APK build

Repo → Settings → Secrets and variables → Actions → New repository secret. PowerShell copies a file as base64:
`[Convert]::ToBase64String([IO.File]::ReadAllBytes("C:\path\file")) | Set-Clipboard`

| Secret | Value |
|---|---|
| `GOOGLE_SERVICES_JSON_B64` | base64 of `google-services.json` (Firebase console → Project settings → Android app) |
| `ANDROID_KEYSTORE_B64` | base64 of your release keystore (the one whose SHA-1 is `1A:26:12:…:36:98`) |
| `ANDROID_KEYSTORE_PASSWORD` | keystore password |
| `ANDROID_KEY_ALIAS` | key alias in that keystore |
| `ANDROID_KEY_PASSWORD` | key password |
| `LOCATION_MAPS_API_KEY` | output of `aws location describe-key --region ap-south-1 --key-name patangguard-dev-maps --query Key --output text` |

The APK must be signed with that keystore: the Firebase Android key is restricted to its SHA-1, so push
notifications only work in an APK signed with it.

### 10.3 Build and publish

- Test build: Actions → **Android APK** → **Run workflow**. The APK is attached to the run as an artifact.
- Release: `git tag v0.1.0; git push origin v0.1.0`. The workflow also creates a GitHub Release with the APK.

Install on a phone: open the release page in Chrome on the phone, download the APK, allow "Install unknown apps"
for Chrome when asked.

### 10.4 Building on your own machine (optional)

Needs JDK 21, Android SDK with `platforms;android-37.0`, `build-tools;35.0.0` and `ndk;27.2.12479018`, Rust with
the `aarch64-linux-android` target, and Node 24. Copy `google-services.json` into
`apps/android-tauri/src-tauri/gen/android/app/`, create `apps/android-tauri/src-tauri/gen/android/keystore.properties`:

```properties
storeFile=C:\\path\\to\\release.jks
storePassword=…
keyAlias=…
keyPassword=…
```

then:

```powershell
cd apps/android-tauri
npm ci; npm ci --prefix ../../frontend
$env:NDK_HOME = "$env:ANDROID_HOME\ndk\27.2.12479018"
npx tauri android build --apk --target aarch64
```

## 9. Tear down (after judging)

Delete the Ingress first so the ALB is removed, then the stacks, then the cluster:

```powershell
kubectl delete -k infra/k8s
aws cloudformation delete-stack --region ap-south-1 --stack-name patangguard-dev-cdn
aws cloudformation delete-stack --region ap-south-1 --stack-name patangguard-dev-app
eksctl delete cluster -f infra/eks/cluster.yaml
```

The core stack (tables, photo bucket, Cognito) costs almost nothing when idle and keeps your data. Delete it last
if you want everything gone; the tables and bucket are retained by design and must be deleted by hand.

## Rebuilding the map data (only if the sheet changes)

```powershell
uv run scripts/fetch_districts.py   # district boundaries
uv run scripts/clean_centres.py     # needs data/private/karuna_directory.csv for NGO names
```

## Running the tests

```powershell
cd frontend
npm ci
npm run typecheck
npm test
```

Backend:

```powershell
cd backend/server
npm ci
npm run typecheck
npm test
```
