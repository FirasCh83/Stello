# iPay (Audasoft) — integration evidence and release gate

Inspected official public pages 2026-12-08. No dashboard API reference, sandbox tenant or STELLO merchant agreement was supplied. **No provider calls, verified iPay sandbox transactions or production settlement claims.** Payment configuration fails closed. There is no fake checkout in the shipped application. Contract tests inject an isolated adapter inside the test harness only.

| Topic | Public evidence | Required before enabling |
|---|---|---|
| Authentication | [Developers](https://www.ipay.tn/developpeurs): organization UUID in `X-Org-Id`, `Authorization: Bearer` with admin-generated JWT advertised as valid one year | sandbox base URL, token scope, expiry/rotation, merchant binding, secret management |
| Customers, products | `POST /api/admin/customers` overview; configure success/failure webhooks per product | request/response examples, product creation/mapping, customer deduplication, validation & errors |
| One-shot creation & URL | [One-shot](https://www.ipay.tn/produits/paiement-oneshot): `POST /api/admin/transactions/create-oneshot`, redirect to returned link | exact fields, currency/amount unit, provider ID, callback/return contract, allowlisted checkout hosts, idempotency and timeout reconciliation |
| Status | public `GET /api/admin/transactions` list | authoritative transaction lookup, final gateway capture vs provisional declaration, original amount/currency/order/beneficiary, error examples |
| Events | [Webhooks](https://www.ipay.tn/produits/webhooks-integrations): JSON POST; `transaction.created`, `.completed`, `.failed`; `id,status,product_id,customer_id,month,amount,currency,invoice_reference` listed | actual payload/types; stable event vs transaction ID, signature and raw-body canonicalization, replay window/key rotation or authenticated lookup; no trust in plain JSON |
| Finality | public page says completed can follow a **customer declaration** of bank transfer/postal order, manual dashboard action, OR gateway confirmation | distinguish irreversible/merchant-authorized evidence. Disable any method that cannot be verified; valid notification transport alone isn't evidence of funds |
| Failure/retries | gateway failure/time-window expiry; automatic webhook retries and history advertised | retry schedule/codes, order of events, idempotency and reconciliation of ambiguous creates, reversals/refunds |
| Sandbox/methods | [Homepage](https://www.ipay.tn/): cards via ClicToPay, wallets, bank transfer, postal orders, SMS advertised | separate test credentials/hosts, enabled methods, safe test instruments, amounts/limits, delayed and failed simulations |
| Sellers/settlement | [Solutions](https://www.ipay.tn/solutions): marketplace split/configurable commissions advertised | signed seller/submerchant arrangement, KYC/KYB, beneficiary verification, direct settlement timing, refunds, disputes, responsibilities and evidence per transaction |
| Fees | [Pricing](https://www.ipay.tn/pricing): 0 TND monthly, 1% capped at 5 TND per transaction, external charges possible | VAT, provider-specific fees, payout/reversal costs. Not STELLO commission; no rate hardcoded into order accounting |
| Terms/recurring | [CGU](https://www.ipay.tn/cgu) do not establish STELLO's right to hold creator funds. [Recurring](https://www.ipay.tn/produits/paiement-recurrent) is a public offer | separate subscription agreement/mandates; membership adapter disabled |

## Platform subscription checkout (creator → STELLO)

The project contains **no authenticated iPay subscription documentation**. A recurring *request* is not evidence of a reusable payment method or an unattended debit. None of the following could be verified for this merchant:

| Capability | Current behavior / evidence needed |
|---|---|
| Tokenization and stored methods | No card form, saved card, token vault or mandate. Obtain provider-hosted consent, allowed methods and credential lifecycle. |
| Unattended recurring card charging | Disabled. Obtain mandate and merchant enrollment, authentication/3DS requirements and opt-out rules. |
| Periodic generation of payment requests | Not assumed. Obtain scheduling/period boundaries, references and whether the customer must authorize each request. |
| Recurring failures and retries | No invented iPay event/status. Obtain signed failure samples, lookup finality, ordering, retry and dunning rules. |
| Cancellation and plan changes | No remote cancel or proration action. Obtain supported operations, effective dates, refund and dispute behavior. |
| Eligible payment instruments | No live instrument advertised until the authenticated contract confirms which methods can verify final payment for STELLO. |

The internal adapter supports **one explicitly purchased period**, not a scheduler. A test-only gateway exercises first payment and creator-initiated renewal. The production adapter advertises zero methods and fails closed before creating an attempt. Only verified, final evidence bound to the platform merchant, purpose, attempt, subscription, offer, amount, currency and reference can activate a term. A raw notification alone is never proof. Ambiguous creates without a bound reference wait for operator/provider investigation, not a fresh charge. Failed/expired attempts can retry; contradictory later captures and mismatches are held for review. Product checkout uses its original separate merchant/beneficiary checks, webhook, order and delivery records.

Owner action: supply redacted dashboard reference and signed sample event + authoritative status examples (including manual vs captured), retry/refund information and written pilot/beneficiary rules. Provision test credentials in a server-only secret store, **not chat, Git or frontend `.env`**. A single-merchant pilot still needs approval. If no signature is available, use provider-supported authenticated verification and bind the reference to our pending attempt. Until documentation supports it, do neither speculative HTTP requests nor user-controlled state changes. Provider test matrix: success, failure, abandonment, duplicate event, invalid notification, out-of-order/delayed success, wrong reference/amount/currency/merchant, transient failures. Test fixtures exercise STELLO only; repeat with real test credentials before launch.