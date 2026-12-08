# STELLO

**Your content. Your audience. Your business.** A mobile-first digital storefront for Tunisian creators. A React/Vite client, Express API and PostgreSQL database, with private S3 object delivery and SMTP email. Money is stored as integer TND millimes.

## Run locally

```sh
node scripts/init-local.mjs
docker compose up --build -d
```

Open **http://localhost:5173**. Verification, reset, sale and delivery emails in local development go to **http://localhost:58025**. Local setup, seed, admin bootstrap, test commands and hot reload: [docs/setup.md](docs/setup.md). Do not expose the development email inbox publicly.

## What works

- Register with email/password or, when configured, **Continue with Google**. Both use STELLO's own session and creator onboarding; Google sign-in never requests Gmail access. [Google Web client setup](docs/setup.md#continue-with-google-optional).
- Email verification, reviewed creator profile, administrator-configured membership offers, separate hosted subscription checkout boundary and verified-payment studio access. The shipped iPay adapter is disabled; there is **no free dashboard bypass**. See [membership flow and migration impact](docs/creator-memberships.md).
- `/dashboard/store/editor`: customize the actual storefront with an immediate desktop/tablet/mobile preview, scoped private image uploads, palettes, fonts, layout and product presentation. Autosave uses revision checks; publishing at `/:username` is a separate explicit action.
- Upload and sell versioned PDF, EPUB, ZIP, CSV or TXT resources. Product edits and archival preserve existing purchases. Upload and re-encode covers. Sample landing-page shops are explicitly labeled demos; optional seed adds a real, clearly labeled sample listing with a downloadable file.
- Guest checkout, authoritative price snapshots, protected receipt status, separate payment/event/order records, verified-event processing, duplicate handling, personal emailed entitlements and expiring signed downloads. The provider gate below applies.
- Creator orders, confirmed gross revenue, product performance; admin user/creator/access controls, catalog moderation, customer/order/payment/event inspection, reports and membership offer management, separate term-payment history and audit trail. Staff access switches control moderation only.

## Payment status — important

**Not enabled for real or iPay sandbox payments.** Public iPay pages confirm an API and one-shot checkout but do not specify a sufficiently verified checkout/status/webhook contract or approved seller settlement for this account. Some `transaction.completed` notifications may follow a customer declaration. Redirects and unverifiable events cannot change an order to paid. STELLO has a provider-independent payment interface and a fail-closed iPay boundary; the working contract-test provider is **only in `tests/`**, never in shipped code. No live money, custodial wallet, payout simulation or recurring creator billing. See [integration evidence + exact owner handoff](docs/payment-integration.md).

## Documentation

[Product](docs/product-spec.md) · [Architecture](docs/architecture.md) · [Database](docs/database.md) · [API](docs/api.md) · [Security](docs/security.md) · [Build roadmap](docs/implementation-roadmap.md) · [Deployment & recovery](docs/deployment.md) · [Verification](docs/verification.md)
