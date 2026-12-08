# Creator memberships and the storefront editor

## What a creator can do

1. Register with full name, email and a confirmed password and follow the verification email. Google uses the existing verified identity flow; a new creator supplies a private full name during profile setup. No second mailbox challenge, additional Google scope or Google password is requested.
2. Choose an available username, add a display name, biography, optional image and up to five HTTPS links. Review the storefront URL and save. This reserves the handle, **not** a public store.
3. Select a membership configured by staff and confirm the offer. There is no automatic trial, seeded commercial price or default plan. No offers means a saved profile and an explicit waiting screen.
4. Review the period, conditions and final TND amount. In an enabled hosted adapter the creator expressly agrees, goes to the provider and can return to a pending status. A redirect, staff access toggle, product order or browser flag cannot activate the studio. Only verified membership payment does that. A failed payment can be retried; a pending attempt is resumed, not recreated.
5. After confirmation, continue to `/studio`. `/studio/subscription` shows terms, payment history, paid-through date and any known next charge. The single-term contract has **no automatic debit**: stop by not buying another term. At expiry only billing/setup access remains. Select an available offer to renew. Mid-term switches, saved cards, automatic charging and provider cancellation are **not enabled**.

Login, refresh and returning from another browser use the account's saved progress. `/onboarding` selects the current step from verified email, the one-to-one creator profile, immutable selected offer, payment status and the completed/paid-through timestamps. Expiry is enforced at request time even between maintenance runs. The first successful payment records completion once; renewal never asks a returning creator to recreate a profile. Existing published catalogs remain public under existing moderation rules; payment gates creator **studio access**, not buyers' prior file entitlements.

## Operator setup

Use the authorized [admin bootstrap](setup.md) if needed. In `/admin` → **Manage plans**, enter the approved price in TND, billing interval, features (one per line) and conditions. Create the unpublished offer, then choose **Offer plan**. To change commercial terms, create a replacement offer and retire the old one. Historical payments reference immutable terms. No DB editing, default paid fixture, or admin “mark paid” action is needed or supported. Staff pausing/unpausing is a separate moderation control.

**Important deployment effect:** existing `PILOT` / manually unpaused creators do not get converted into paid subscribers. The migration keeps profiles, product files, storefront URLs/configuration and order history, but requires a verified membership payment for the dashboard. With the shipped iPay adapter disabled, an ordinary creator can reach plan selection/checkout, **not the dashboard**. Schedule this migration accordingly. Test the full flow with `npm run test:stack` on disposable services before upgrading a pilot. Do not use test providers or fabricate a payment in a real database.

## Design workspace

`/dashboard/store/editor` (also linked from `/studio/store`) renders the same React component as `/:handle`. Profile, image, palette/custom colors, typography, alignment, spacing, button/card styles, layout, image aspect, text visibility and product ordering update the local preview immediately. Switch desktop/tablet/mobile sizes; on a phone switch between the editor and the preview. The private product preview remains available separately for unpublished products.

After 900 ms of inactivity a valid edit saves to the **private draft**. Save, undo, redo, discard local edits and restore the last publication do not publish. An explicit publication moves one revision into the live snapshot, including its image and URL; unpublish hides it without destroying that snapshot. Changes in another tab cause a conflict, not last-writer-wins. On a network error, keep the tab open: edits remain in memory and can be retried. A navigation/unload warning protects unsaved edits; the app does not promise offline persistence after a forced close. Uploaded image objects are immutable so a draft or undo operation never replaces live bytes. Do not delete assets referenced by either snapshot; plan retention/cleanup for unused uploads.

## Release evidence

The two financial domains use different adapter contracts, tables, signing/lookup boundaries and tests. Product sales, downloads and revenue never include platform membership fees. See [iPay evidence and open questions](payment-integration.md) before enabling either provider. No authenticated iPay subscription reference or sandbox instruments were present for this change.
