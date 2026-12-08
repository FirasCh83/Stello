# Local setup

Recommended: Node 22.12+ with npm, Docker Desktop (Linux containers) or Docker Engine with Compose. From the repository root:

```sh
node scripts/init-local.mjs
docker compose up --build -d
```

Open **http://localhost:5173** (use `localhost`, not `127.0.0.1`, to match the configured browser origin). API readiness: http://localhost:4100/api/health/ready. Local email inbox: http://localhost:58025. Signup → open the verification email in Mailpit → review a creator profile → select an administrator-configured membership. **Subscription checkout is disabled without the verified iPay contract; a normal local account stops here, not in the paid studio.** Use the disposable browser test suite below for the full hosted-checkout-to-editor journey. See [memberships and upgrade impact](creator-memberships.md). Explore `/demo/atelier-safa` for a clearly labeled design example. Real customer checkout is intentionally unavailable until iPay gates close. The email catcher does not send externally. Stop without data loss using `docker compose stop`.

`init-local` writes a new, gitignored `.env` with random local credentials, never overwrites an existing one. A shell `.env` pointing to a real database must not be used for tests. Compose builds web/API images, starts PostgreSQL and private S3-compatible VersityGW, creates/checks the bucket and applies migrations. Named volumes keep the database and product files. Optional development uploads are marked **unscanned** by default. To scan locally, set `SCAN_MODE=clamd` and start `docker compose --profile scan up -d` (allow time for signatures and RAM). Production always requires ClamAV.

For hot reload, start dependencies + one-time jobs with `docker compose up -d db storage mail bucket migrate` (stop `web`/`api` first if already running). Install dependencies with `npm ci`, generate `npm run generate`, then `npm run dev`. Host-mode uses `.env`/loopback ports. `npm run db:seed` adds one labeled storefront and real local sample file, no sales/admin credentials. To appoint a staff account: register, verify, then run `npm run admin -- you@example.com` from an authorized DB operator workstation. Existing sessions are revoked. Do not use a user's real email for a local demo.

## Continue with Google (optional)

This creates a **STELLO account using an existing Google identity**, not a Gmail mailbox. Email/password still works with no Google configuration.

1. In [Google Auth Platform](https://console.cloud.google.com/auth/clients), configure the consent screen/branding and audience. For local development, use a test project and accounts you control. Create an OAuth client of type **Web application**. Only `openid email` scopes are requested; don't enable the Gmail API.
2. Under **Authorized redirect URIs**, add exactly `http://localhost:5173/api/auth/google/callback` for local development. For a hosted site use a separate Web client and `https://YOUR-DOMAIN/api/auth/google/callback`. Use the frontend origin (not port 4100); the same-origin proxy forwards the callback. No JavaScript origin or frontend secret is needed for this redirect flow.
3. Put `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` in the local ignored `.env` (hosted: the API secret manager). Never use a `VITE_` variable, commit a downloaded credentials JSON, or paste the secret into chat. Leave both empty to hide the option; partial configuration stops the API from starting.
4. Run `docker compose up --build -d` to apply the migration and rebuild the API and web client. With hot reload instead: run `npm run migrate && npm run generate` against the **local development database**, then restart `npm run dev`. Open `/register` or `/login` at the configured origin and select **Continue with Google**. Test a new account, logout, returning login and cancellation using accounts you control.

New Google accounts start as verified creators. Returning users are matched by Google's stable `sub`, never just by email. A colliding account is not merged: use the original sign-in method. For Google-only accounts password recovery stays with Google. Gmail and Google Workspace are supported; a Google account using an unrelated third-party mailbox without a Workspace `hd` claim should use STELLO's email flow. [Google's Testing audience](https://support.google.com/cloud/answer/15549945) is **not** a STELLO invitation gate: sign-in-only scopes have a test-user exception. Keep the deployment private until STELLO enforces invitations for both signup methods.

## Automated checks

```sh
npm ci
npm run generate
npm run build
npm test
# once, from the project root (Windows Git Bash):
python -m venv .local/visual-env
.local/visual-env/Scripts/python -m pip install 'moto[server]>=5.1,<6' playwright
# Linux/macOS: use .local/visual-env/bin/python instead
npx playwright install chromium
npm run test:stack
```

Alternatively set `MOTO_SERVER` to an installed `moto_server` executable; set `CHROME_PATH` to a compatible existing Chromium/Chrome. Tests use an available Windows Chrome automatically. PostgreSQL is a real disposable isolated cluster; storage is an HTTP S3-compatible emulator with a private bucket, and SMTP is a local capture service. No real processor calls or customer emails. The fixture payment server is under `tests/` only: no runtime switch or HTTP endpoint in the shipped app can fake a payment. `test:integration` runs the service tests; `test:e2e` builds the production client and drives the browser against loopback-only services. To inspect the paid experience interactively in the disposable test environment, run `PWDEBUG=1 npm run test:e2e` in Git Bash and step through the Chromium journeys; no local pilot account or iPay credentials are needed. Use a non-root OS account for embedded PostgreSQL. Python is needed for the isolated S3 test harness, not the deployed application.

`npm run build` verifies TypeScript and generates the API + static client. `scripts/visual-smoke.py` optionally inspects a running app on desktop/mobile and stores screenshots in `.local/visual`. Network access is needed for initial dependencies/images. Secrets: provision test credentials outside source control, not in chat. See deployment.md for production infrastructure and operating policy.