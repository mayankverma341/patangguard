# Deploying PatangGuard (from your machine)

Region: `ap-south-1`. All commands run from the repo root.

## 0. Tools

- AWS CLI v2, logged in to account `632948245408` (`aws sts get-caller-identity` should show it)
- [uv](https://docs.astral.sh/uv/)

## 1. Check the Google client secret format

The template reads the secret as a **plain string** (the `GOCSPX-…` value), not JSON. This prints only the format, not the secret:

```bash
aws secretsmanager get-secret-value --region ap-south-1 \
  --secret-id arn:aws:secretsmanager:ap-south-1:632948245408:secret:google-oauth-client-secret-l5MUO8 \
  --query SecretString --output text \
  | python3 -c "import sys; s=sys.stdin.read().strip(); print('JSON - tell Kiro the key name' if s.startswith('{') else 'plain string - OK')"
```

## 2. Deploy the core stack

```bash
aws cloudformation deploy --region ap-south-1 \
  --stack-name patangguard-dev-core \
  --template-file infra/cloudformation/core.yaml \
  --parameter-overrides \
    Stage=dev \
    GoogleClientId=276061055190-s8ipt8e211ckptqfbm84mrfcurfirplu.apps.googleusercontent.com \
    GoogleClientSecretArn=arn:aws:secretsmanager:ap-south-1:632948245408:secret:google-oauth-client-secret-l5MUO8 \
    CognitoDomainPrefix=patangguard-dev
```

If the domain prefix is taken, pick another (lowercase, no "aws", "amazon" or "cognito").

Then print the outputs and paste them to Kiro:

```bash
aws cloudformation describe-stacks --region ap-south-1 --stack-name patangguard-dev-core \
  --query "Stacks[0].Outputs[].[OutputKey,OutputValue]" --output table
```

## 3. Finish the Google OAuth client

In Google Cloud Console → APIs & Services → Credentials → the OAuth client above:

- **Authorised redirect URIs:** add the `GoogleRedirectUri` output, `https://patangguard-dev.auth.ap-south-1.amazoncognito.com/oauth2/idpresponse`.
- **OAuth consent screen:** add your test users' Gmail addresses while the app is in "Testing".

## 4. Restrict the Firebase API keys (before the repo goes public)

Google Cloud Console → APIs & Services → Credentials, project `patangguard-63bf2`:

- **Browser key** (`AIzaSyAW…`): Application restriction "Websites": `http://localhost:5173/*` and your Amplify domain once it exists.
- **Android key** (`AIzaSyC0…`): Application restriction "Android apps": package `com.patangguard.app`, SHA-1 `1A:26:12:E7:2E:86:D4:B2:BB:65:C0:E8:AF:8F:46:B2:AA:DD:36:98`.
- On both: API restrictions limited to the Firebase APIs they use (Firebase Installations, FCM Registration).

## 5. English centre names (Nova Lite, about 1 minute)

```bash
AWS_REGION=ap-south-1 uv run scripts/transliterate_names.py
uv run --group dev pytest -q
git add data/centres.geojson data/name_translit.json && git commit -m "data: add English centre names"
```

If Bedrock says access is denied, enable Amazon Nova Lite under Bedrock → Model access in ap-south-1.

## Rebuilding the map data (only if the sheet changes)

```bash
uv run scripts/fetch_districts.py   # district boundaries
uv run scripts/clean_centres.py     # needs data/private/karuna_directory.csv for NGO names
```
