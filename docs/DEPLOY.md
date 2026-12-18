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
