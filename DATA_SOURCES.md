# Data Sources & Correction Rules

**English** · [简体中文](DATA_SOURCES.zh-CN.md)

Last updated: 2026-12-10

ONI Canvas combines runtime game exports, official localization files, Wiki cross-checks, reproducible in-game measurements, and project-defined modeling rules. This document explains how those sources enter the repository and how conflicts are resolved.

## Source hierarchy

For values directly determined by game code, prioritize sources in the following order:

1. **Runtime behavior or structured exports from the current game build:** Confirms active recipes, rates, states, and configurations.
2. **Bundled game data and official localization files:** Provides stable IDs, names, descriptions, and static properties.
3. **Official Klei release notes and announcements:** Clarifies design intent and balance changes across updates.
4. **Pinned revisions of the official *Oxygen Not Included* Wiki:** Supplements explanations and cross-checks edge cases.
5. **Reproducible in-game measurements:** Resolves mechanics that cannot be dumped cleanly from static definitions.
6. **Project modeling rules:** Translates discrete events, probabilities, or player choices into steady-state canvas rates.

This hierarchy is not mechanical. Runtime values, data files, and in-game displays can differ due to difficulty settings, DLCs, world traits, mods, or rounding. Whenever sources disagree, document all sources, build versions, and reproduction conditions explicitly.

## Data stored in this repository

| Path | Contents | Maintenance workflow |
| --- | --- | --- |
| `src/data/oni/dump/**` | Structured runtime snapshots of buildings, recipes, elements, critters, plants, and Duplicants | Exported from a local game install using the helper mod in [`mod/README.md`](mod/README.md) |
| `src/data/oni/*.json` | Normalized datasets consumed by the frontend and solver | Generated or enriched via `scripts/extract-*.mjs` and `scripts/enrich-*.mjs` |
| `src/data/oni/wiki/**` | Structured Wiki cross-check datasets | Fetched from pinned pages or APIs |
| `src/data/*.ts` | Project modeling code, hand-verified rules, and curated constants | Maintained through code review, research notes, and automated `.check.ts` suites |
| `docs/research/**`, `docs/audit/**` | Mechanic research notes, audit fixtures, and verification records | Maintained alongside model updates and regression checks |

Extraction scripts read only from local game directories explicitly supplied or discovered on the developer's machine. Never commit game DLLs, AssetRipper dumps, or raw asset bundles to Git.

## Requirements for updating data snapshots

When adding or refreshing a game data snapshot, include the following in your pull request:

- Public game version or build number;
- Enabled DLCs, language, and any settings affecting values;
- Date the data was collected;
- Scripts, mod version, or commit used to generate the data;
- Whether any manual edits were applied and why;
- Diff summary against the previous snapshot plus corresponding regression checks.

Historical snapshots in the repository do not yet carry a uniform machine-readable build manifest, so file contents alone do not guarantee alignment to a single exact game build. Future regenerations should add a unified source manifest; until then, verify contested numbers using Git history, research notes, and in-game testing.

## Wiki and community sources

Official Wiki: <https://oxygennotincluded.wiki.gg/>

When citing the Wiki, link to the specific page and pinned revision (or record the access date). The Wiki is helpful for spotting omissions and explaining mechanics, but it must not silently override current runtime game behavior when they conflict. Forum posts, videos, and third-party wikis are useful leads, yet key conclusions should be verified via runtime data or repeatable in-game testing.

Wiki text licenses do **not** automatically cover images owned by Klei or other rights holders embedded on those pages. See [`THIRD_PARTY_ASSETS.md`](THIRD_PARTY_ASSETS.md) for asset boundaries.

## Modeling and rounding

ONI Canvas converts discrete in-game events into average rates per second, per cycle, or per building/critter/plant. Every conversion should make clear:

- Original constants and their units;
- Multipliers, probabilities, duty cycles, and time bases;
- Whether the number represents an expected value, cap, steady-state average, or instantaneous peak;
- The distinction between internal calculation precision and display rounding;
- Which inputs come from user configuration versus fixed game facts.

Edge calculation breakdowns should expose these intermediate quantities rather than showing only a final number (see [`src/calculation/README.md`](src/calculation/README.md) *(in Chinese)*).

## Reporting data issues

Report numeric or mechanical bugs via **Feedback & Discussion** in the top-right corner of <https://onicanvas.com/> or the [Data or Formula Correction issue template](https://github.com/jadevo1ce/onicanvas/issues/new?template=data_correction.yml). Include the game version, minimal reproduction, observed value, expected value, and source. Keep screenshots containing game assets cropped strictly to the relevant evidence.
