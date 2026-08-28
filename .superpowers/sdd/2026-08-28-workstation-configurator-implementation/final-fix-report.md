# Workstation Configurator — final fix wave report

- Date: 2026-08-28
- Branch: `feature/workstation-builder`
- Worktree: `/Users/erikqian/Documents/Codex/2026-06-12/app/.worktrees/workstation-builder`
- Commit: the commit containing this report, subject `fix: harden workstation configurator recommendations`
- Scope: the single allowed whole-branch final fix wave; no deploy, merge, push, or `wrangler.jsonc` change was performed.

## Outcome

The Critical finding and all twelve Important/Minor review items were addressed in the static runtime, catalog, user interface, export, and automated tests. Known incompatibilities are blocking, unknown compatibility metadata stays explicitly `review`, and only `valid`/`review` alternatives are offered. The final local suite passes 60/60.

## Finding disposition

1. **RDIMM/ECC/capacity safety — fixed.** Memory and motherboard records now carry buffering, ECC support, capacity, channels, slots, and module count. Independent checks block known RDIMM/UDIMM, ECC, maximum-capacity, channel, and module-count conflicts. A real catalog test blocks Kingston RDIMM on the ASUS X870E consumer board.
2. **Three complete tiers — fixed.** Minimum, balanced, and performance are distinct full CPU/motherboard/memory/storage/PSU/case/cooling/GPU recipes. Each tier receives its own compatibility, DC/wall power, and total-price evaluation. Step 3 renders full-system total, wall power, PSU, performance grade, trade-off, and recipe.
3. **Demand controls — fixed.** Four compact follow-up groups plus expert controls persist quantization, context tokens, concurrency, latency, noise, and always-on intent. These values affect model eligibility/order, VRAM/KV estimate, and hardware recipe overrides. Catalog behavior tests establish that context/concurrency and latency/noise change model or hardware recommendations and that home/office are distinct.
4. **Compatibility breadth — fixed.** Explainable checks now cover GPU height, physical slot width, PCIe electrical width/lanes/obstruction, multi-card spacing, ECC/RDIMM, memory capacity/channels/modules, PSU ATX generation, radiator position, and air-cooler height. A missing field yields `review`; a known mismatch yields `blocked`.
5. **Usable valid baselines — fixed.** Case slot capacity and categorical height/air/radiator fields, cooler compatibility/capacity fields, and motherboard electrical/topology fields were populated. The real catalog test asserts one valid single-GPU and one valid dual-GPU build; all three default tier recipes also evaluate `valid` in the tier behavior test.
6. **Model field-level traceability — fixed with explicit evidence downgrade.** Every model now records version, parameter count, release date, exact named Q4_K_M GGUF artifact URL, plus separately dated VRAM, KV-cache, engine, and parallelism evidence/method fields. Community artifacts and derived planning envelopes are labelled `community-artifact-review` / `planning-estimate`; they are not presented as measured throughput or authoritative vendor validation.
7. **Complete runtime catalog validation — fixed.** Validation covers models, components, compatibility rules/recipes/overrides, FX, price ranges, dates, source names/URLs, finite positive values, unique IDs, and cross-references. Defensive price/FX rendering prevents invalid data becoming `NaN`, `$0`, or a render-time throw.
8. **PSU margin semantics — fixed.** Rated headroom is `ratedW - sustainedDcW` and is shown in watts and percent; peak headroom is separate. The distance from the recommended capacity is named `recommendedCapacityDeltaW`, not headroom.
9. **Controlled selectors — fixed.** Selectors are built from `compatibleAlternatives` and show only `valid`/`review`. A currently selected blocked item is retained as the single exception so the user can see the problem and use the recommended-build recovery action.
10. **Dual-GPU truthfulness — fixed.** Output and export show per-card VRAM × count, evidence-backed execution mode/limitations, and the explicit warning that cards do not form a unified VRAM pool. Two cards are recommended only when the model's field-level parallelism evidence lists a verified tensor/offload mode.
11. **State recovery — fixed.** Restored state is repaired against current catalog version, model/tier/recipe allowlists, component types, and current IDs. Invalid IDs are discarded and the step is moved to the nearest valid point. The load-error view offers a dedicated “clear configuration state and retry” action without deleting catalog files.
12. **Price/FX provenance — fixed.** Tier cards, component choices, results, text export, and JSON export propagate SKU source name, URL, region, and date as well as FX source name, URL, and update date. Items without an official public quote URL are labelled as channel snapshots.
13. **Minor lifecycle/copy/date issues — fixed.** Blob URLs are revoked with a zero-delay next-task callback; the flow states that progress is automatically saved in this browser; result/export uses each SKU date and displays the catalog date range rather than masking older SKUs with one newest date.

## Automated evidence

Commands executed from the worktree root after the final code/data/style/test changes:

```text
node --check dist/topstier-cloudflare-minimal/workstation-builder/engine.mjs
PASS

node --check dist/topstier-cloudflare-minimal/workstation-builder/app.js
PASS (Node emitted only its pre-existing package-level MODULE_TYPELESS_PACKAGE_JSON warning)

node --test dist/topstier-cloudflare-minimal/workstation-builder/tests/*.test.mjs
tests 60
pass 60
fail 0
cancelled 0
skipped 0
todo 0

git diff --check
PASS (no output)
```

Coverage added in this wave includes independent memory/ECC/capacity checks, GPU/PCIe/ATX/radiator/air-cooler checks, missing-field review semantics, real valid single/dual catalogs, full tier recipes, demand-driven recommendations, runtime schema/cross-reference validation, selector filtering/recovery, stale-state repair, load-error clearing, source propagation, truthful dual-GPU output, and delayed Blob revocation.

## Explicitly parked / not claimed

- The catalog records conservative planning envelopes, not model-specific tokens-per-second benchmarks. Where an authoritative measured value was unavailable, the UI remains `review`; no unsupported precision was invented.
- Community GGUF artifacts are traceable to exact filenames but remain community artifacts. Their live availability was not made a prerequisite for the zero-network static application.
- Some vendor products whose public specifications do not expose every compatibility dimension continue to produce an explicit `review` check. They are not silently treated as compatible.
- Real-browser print preview, external mail-client opening, and physical download UI were not automated in this environment; the underlying rendering/action/file contracts have Node behavior tests.
- Wrangler was not installed in the existing environment and no Wrangler configuration changed. No deployment or local Wrangler run was attempted, consistent with the authorized scope.
- Prices remain dated catalog/channel snapshots rather than a live-commerce feed. The UI and export retain the source, region, URL when available, and per-item date so users can re-check them.
