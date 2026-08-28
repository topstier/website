# Task 5 — Curated catalog data report

## Status

Implemented the five browser-fetchable catalog JSON files and the catalog integrity test in the workstation builder.  The catalog is intentionally static: no live API, scraping, account, payment, 3D, or runtime image generation was added.

## Sources and validation date

All catalog entries were manually validated on **2026-08-28**.  Model URLs are official publishing-organization model cards on Hugging Face: Qwen (`Qwen/*`), DeepSeek (`deepseek-ai/*`), Meta (`meta-llama/*`), Mistral AI (`mistralai/*`), and Google (`google/*`).  Hardware URLs are manufacturer product pages from NVIDIA, AMD, Intel, ASUS, Kingston, Corsair, Samsung, Western Digital, Seagate, be quiet!, Seasonic, Fractal Design, LIAN LI, Noctua, and ARCTIC.

Prices are manual US-market ranges, labelled with region, source name/URL, and the validation date.  They are not real-time quotes.  The CNY reference is **1 USD = 6.7811 CNY**, the 2026-08-28 CFETS-authorized RMB central parity rate, with the official CFETS source page at https://www.chinamoney.com.cn/chinese/bkccpr/index.html?tab=2.  CNY conversion remains manually maintained by design.

## Implementation files

- `dist/topstier-cloudflare-minimal/workstation-builder/data/models.json`
- `dist/topstier-cloudflare-minimal/workstation-builder/data/components.json`
- `dist/topstier-cloudflare-minimal/workstation-builder/data/compatibility-rules.json`
- `dist/topstier-cloudflare-minimal/workstation-builder/data/reference-images.json`
- `dist/topstier-cloudflare-minimal/workstation-builder/data/exchange-rates.json`
- `dist/topstier-cloudflare-minimal/workstation-builder/tests/data.test.mjs`

The model set contains 16 INT4 local-inference presets.  The component set contains 35 SKUs: 6 NVIDIA-only GPUs (16/24/32/48/96 GB tiers), 4 CPUs, 4 motherboards, 4 memory kits, 4 SSDs, 5 PSUs, 4 cases, and 4 coolers.  GPU families are restricted to `NVIDIA GeForce RTX` and `NVIDIA RTX PRO`; compatibility rules cap a build at two GPUs.

## Validation-first evidence

RED was recorded before the data files existed:

```text
$ node --test tests/data.test.mjs
✖ catalog has approved scope and valid references
Error: ENOENT: no such file or directory, open '.../data/models.json'
tests 1; pass 0; fail 1
```

GREEN after the five data files were added:

```text
$ node --test tests/data.test.mjs
✔ catalog has approved scope and valid references
tests 1; pass 1; fail 0
```

Final verification command:

```sh
node --test tests/data.test.mjs && node --test tests/engine.test.mjs
```

The final run passed 15 tests total (catalog: 1; engine: 14).  `git diff --check` also completed without output.

## Self-review and uncertainties

- Model weight, framework-overhead, and KV-cache values are explicit INT4 deployment baselines rather than parameter-count formulas.  They must be rebenchmarked when a different quantizer, context length, or runtime is selected.
- Where manufacturers do not publish a stable physical or electrical field for the exact sellable configuration, the value is `null` (for example, some board-partner GPU dimensions, PSU cable confirmation, case GPU-slot limit, and cooler watt rating).  The existing engine converts those to `review`, rather than guessing a fit.
- US price ranges are procurement guidance, not offers.  A buyer must re-check local availability, board-partner dimensions, connector bundles, and final warranty/channel terms before purchase.
- Reference-image records are mappings only; no image assets were generated or changed by this task.
