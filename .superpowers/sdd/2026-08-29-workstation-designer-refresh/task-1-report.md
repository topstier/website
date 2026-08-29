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

## Concerns

- The brief’s phrase “existing rounding rule” conflicts with its explicit `1000–1200 USD @ 7.2` expected output (`¥7,200–8,700`), while the pre-existing engine helper rounds that upper value to ¥8,600. The implementation follows the explicit Task 1 expectation by rounding the upper display bound upward; this changes some existing displayed totals by at most ¥100.
- Node reports the repository’s existing module-type warning because `app.js` is imported as an ES module without a package `type` declaration; tests and syntax check still pass.
