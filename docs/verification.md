# Verification record · 2026-12-08

## Creator membership and live editor upgrade

**Production builds passed. `npm run test:stack`: 54 Vitest/Supertest tests across 10 files and 4 Chromium browser tests passed.** The harness applied all seven migrations to fresh PostgreSQL, used private S3-compatible storage and captured SMTP, and served a production frontend bundle from its own temporary directory. It stopped the disposable services at the end.

- Verified registration and email/Google onboarding, private profile review, username/social-link validation, account resumption, explicit plan selection and staff offer management. Verified pending/failed/expired creators cannot read or mutate studio resources; the UI redirect is not the access control.
- Exercised subscription checkout creation, concurrent starts, verified capture, duplicate notifications, provider lookup outage/recovery, explicit renewal, declined-payment retry, mismatched evidence quarantine and ambiguous creates. No product order or download entitlement is created by a membership payment. The default iPay boundary refused checkout.
- Verified owner isolation for design, image and product references, publication and unpublication, draft/public image separation and optimistic revision conflicts. In the browser, changed colors, fonts, biography, image, product order/visibility and button shape, used undo/redo, interrupted autosave, typed during an in-flight save, restored publication and resolved a second-tab conflict. Viewed desktop, tablet and mobile previews. The guest purchase test still downloaded the original file bytes and reported the product sale separately.
- Prisma validation and both Compose configurations passed. Reviewed desktop/mobile checkout and editor screenshots; the browser run writes them under `test-results/`. Vite reported its existing non-fatal Zod comment warnings.

No pilot database migration, live iPay calls, actual payment, recurring debit, public deployment or Docker rollout was performed for this upgrade. See [provider gates](payment-integration.md#platform-subscription-checkout-creator--stello) and [deployment impact](creator-memberships.md#operator-setup).

## Earlier catalog pilot verification (historical baseline)

**Local catalog pilot: working at this earlier check. iPay sandbox and real-money sales: blocked, not certified.**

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