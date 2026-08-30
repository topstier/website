# Task 1 report: single-currency price state and compact price view

## Files changed

- `dist/topstier-cloudflare-minimal/workstation-builder/app.js`
  - Added `formatPriceRange(range, currency, exchangeRates, rules)` and exported it.
  - Added persisted `currency` state (default `CNY`), sanitization, and `set-currency` reducer handling.
  - Added delegated `currency-toggle` controls to tier, component, and result surfaces.
  - Routed all customer-facing tier/component/result/SKU price rendering through the active-currency formatter.
  - Removed price source, region, date, and FX-source metadata from customer cards, result facts, summaries, mail text, and exported result configuration fields while retaining source metadata in loaded catalog objects for maintenance.
- `dist/topstier-cloudflare-minimal/workstation-builder/styles.css`
  - Added compact segmented currency toggle styling.
- `dist/topstier-cloudflare-minimal/workstation-builder/tests/app.test.mjs`
  - Added formatter, default-state, reducer isolation, delegated action, copied-summary, and metadata suppression assertions.
  - Updated existing UI/export expectations for the single-currency contract.
- `dist/topstier-cloudflare-minimal/workstation-builder/tests/commercial-ui.test.mjs`
  - Updated tier price expectation to active CNY and asserted pricing-source metadata is absent.

## Verification

Command:

```text
node --test dist/topstier-cloudflare-minimal/workstation-builder/tests/app.test.mjs dist/topstier-cloudflare-minimal/workstation-builder/tests/commercial-ui.test.mjs
```

Result: 26 tests passed, 0 failed.

Syntax check:

```text
node --check dist/topstier-cloudflare-minimal/workstation-builder/app.js
```

Result: passed.

## Decisions

- Tier rendering has no state parameter, so it starts with CNY selected; component and result rendering use `current.currency`.
- USD output bypasses FX freshness; CNY output returns `人民币价格待更新` for missing or stale FX.
- The supplied contract expects the displayed upper CNY bound to round upward to the next ¥100, so the formatter preserves the existing lower-bound conversion and rounds the upper bound upward.
- Catalog item `price` objects remain loaded and are still used to calculate ranges, but source name/URL, region, and update date are not copied into customer-facing result/export objects.

## Fix round

- Updated `renderTierView` to accept the active currency and wired `renderTiers` to pass `state.currency`.
- Currency controls now disable CNY when FX is stale or missing while leaving USD enabled on tier, component, and result surfaces.
- Restored `convertUsdRangeToCny` nearest-¥100 rounding, including the explicit `¥7,200–8,600` expectation.
- Added markup tests for active USD tier output and stale-FX disabled state.
- Fix-round verification: final targeted suite passed 27 tests with 0 failures; syntax check passed.

## Concerns

- The brief’s initial example conflicted with the existing nearest-¥100 helper; the implementation follows the review decision and existing helper (`¥7,200–8,600`).
- Node reports the repository’s existing module-type warning because `app.js` is imported as an ES module without a package `type` declaration; tests and syntax check still pass.
