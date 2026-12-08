# Build order and release gates

1. Foundation: isolated npm workspace, API liveness and DB readiness, migration, SPA proxy, local Compose. Validate against disposable real PostgreSQL.
2. Identity: Argon2id, hashed sessions and single-use verification/reset tokens, same-origin CSRF, creator onboarding and role boundaries.
3. Catalog: one store per creator, curated themes, scoped product editing and file versions, publication gates, public product pages, preview.
4. Commerce: authoritative integer price snapshot, pending order, provider-independent checkout and verified event processor. iPay wire protocol remains blocked on private contract; do not substitute Konnect or live money.
5. Delivery: private S3 storage, safe file types/size, real or fail-closed scanning, email outbox, expiring entitlement access, download logging.
6. Operations: confirmed gross analytics, creator order detail, admin moderation, pilot activation, audit trail, guest reports.
7. Verification: unit + Supertest/real PostgreSQL + Playwright; isolate provider fixtures. Actual third-party sandbox certification is a separate release gate.
8. Deployment: independent containers, private DB/storage, SMTP and TLS/secret setup, restore and monitoring runbooks. No real rollout without owner approval.

9. Paid creator onboarding and versioned live editor: implemented independently of provider certification. See [creator memberships](creator-memberships.md) for migration impact, operator configuration and unsupported operations.

Document executed checks and external gates in README. No staging environment, DNS, real merchant credentials or real customer data assumed.