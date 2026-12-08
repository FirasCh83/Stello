# Verification record · 2026-12-08

**Local catalog pilot: working. iPay sandbox and real-money sales: blocked, not certified.**

| Executed check | Result |
|---|---|
| `npm run build` on Node 22.19 | Server and client typechecks, Prisma generation and Vite production bundle passed. Vite ignores two non-functional PURE comment annotations in Zod. |
| `npm run test:stack` | **42 Vitest/Supertest tests across 8 files and 3 Chromium Playwright tests passed.** Fresh PostgreSQL 17 cluster; six migrations applied. HTTP S3-compatible test service and local SMTP receiver. Test data never enters the local pilot DB. |
| Identity and publication | Registration/login, duplicate email, reserved names, email verification, reset token reuse, session expiry/revocation, CSRF, cross-creator isolation, admin role changes, upload/update/archive and store/product publication gates checked. |
| Google signup/sign-in | Offline OIDC fixture signed ID tokens with an ephemeral RSA key; the real backend handled code exchange, PKCE, key lookup and verification. Covered new and returning users, password/email collisions, suspension, cancellation, invalid signatures/claims, browser binding, expiry and concurrent replay. Chromium completed onboarding and returned to the same studio after logout/login. **No real Google client or Google account login was exercised.** |
| Financial and delivery boundaries | Server-authoritative millimes, pending receipt protection, invalid/duplicate/delayed/failed/expired confirmations, mismatched evidence quarantine, retry and reconciliation, concurrent capture idempotency, entitlement access/revocation/expiry and SMTP failure recovery checked. |
| Browser purchase journey | Creator registers, verifies through the captured email, publishes a downloadable product, publishes the store. A guest sees a pending receipt before payment and a failure on decline. A successful **test-provider** payment then delivers a personal email link; the browser downloads the exact original bytes, and the sale appears in the creator and admin views. |
| Docker local runtime | Built and started separate web/API images with real PostgreSQL, VersityGW (private S3) and Mailpit. Local `/api/health/ready` returned 200. Seed created a labeled store at `/demo-studio`; rerunning it created no duplicates. The real S3 service returned **403** to anonymous object access; backend presigned retrieval returned the original seed file. |
| Browser layout | Opened the app in real Chrome at 390px and 1280px, checked overflow and navigation, reviewed landing and creator dashboard screenshots. Arabic direction checked for horizontal overflow; full translations not shipped. |
| Deployment hygiene | Local and production Compose configs parsed, `.env` excluded from Git, `npm audit` reported zero known npm advisories at the time of the check. No public deployment or Git push. |

Not exercised: authenticated iPay APIs, iPay sandbox payments, approved multi-seller splitting/settlement, production SMTP deliverability, a hosted R2 account, or an external production deployment. The scanner boundary is covered with protocol tests for clean/rejected/unavailable results; local development uploads are explicitly unscanned by default. No claim of malware-free files or independent security certification. No real sales or revenue were seeded.

Reproduce from [setup.md](setup.md). Provider sign-off and missing documents: [payment-integration.md](payment-integration.md). Operational accounting: [accounting.md](accounting.md).