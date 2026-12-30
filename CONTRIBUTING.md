# Contributing to ONI Canvas

**English** · [简体中文](CONTRIBUTING.zh-CN.md)

Thank you for helping improve ONI Canvas! Start from `main`. Small bug fixes, translation improvements, documentation edits, and game-data corrections backed by clear evidence are especially welcome.

All participation in this repository and community spaces is governed by our [Code of Conduct](CODE_OF_CONDUCT.md).

## Before you start

- For new features, significant UI redesigns, or solver/model refactors, open a [GitHub Issue](https://github.com/jadevo1ce/onicanvas/issues) or [Discussion](https://github.com/jadevo1ce/onicanvas/discussions) first to align on direction.
- Small, unambiguous fixes (typos, minor doc edits, targeted bug fixes) can go straight to a pull request.
- **Do not disclose security vulnerabilities publicly.** Follow [`SECURITY.md`](SECURITY.md) instead.
- Never commit secrets, live user feedback, private canvases, build artifacts, or local absolute paths (checked automatically by `pnpm check:repo-hygiene` and CI).
- Never add third-party game assets, game DLLs, decompiled source code, or wiki files without clear provenance and rights.

## Run your copy locally

Fork the repository on GitHub, clone your fork, and create a topic branch from `main`.

- **Recommended toolchain:** Node.js `24.12.0` (`nvm install` / `nvm use` in this directory via [`.nvmrc`](.nvmrc)) and pnpm `11.5.3`
- **Minimum toolchain:** Node.js `>= 20` and pnpm `>= 10` (see [`package.json`](package.json))

This branch includes the game data and assets required for development and tests, so you can start right away:

```sh
pnpm install --frozen-lockfile
pnpm dev
```

Open `http://localhost:5173` (the local API server listens on `http://localhost:8787`).

> **Quick warm-up exercise:** Run `node --import tsx src/i18n/locale.check.ts`, then locate the `en_GB` handling rule in `src/i18n/locale.ts`.

### Starting points by task

| If you are changing | Start here | Focused check |
| --- | --- | --- |
| UI copy, controls, or localization | `src/components/`, `src/i18n/locales/` | `pnpm check:i18n` |
| Calculation formulas and engine integration | [Calculation providers](src/calculation/README.md) (Chinese), [graph and engine](docs/flow-engine.md) | Run `pnpm example:electrolyzer` and the affected checks |
| Explainability traces | [`src/explain/README.md`](src/explain/README.md) *(in Chinese)* | `node --import tsx src/explain/playerCalculationDocument.check.ts` |
| Save formats, caching, or migrations | [`src/persistence/README.md`](src/persistence/README.md) *(in Chinese)* | `node --import tsx src/persistence/canvasDocument.check.ts` |
| Directional transport pools & breakpoints | [`docs/pool-model.md`](docs/pool-model.md), `src/transportGraph.ts` | `node --import tsx src/transportGraph.check.ts` |
| *Spaced Out!* rocketry calculations | [`docs/rocketry.md`](docs/rocketry.md), `src/data/` | `node --import tsx src/solver/rocket.store.check.ts` |
| Feedback, shares, or site serving | `server/`, [`docs/feedback-service.md`](docs/feedback-service.md) | `pnpm test:server` |
| Local game data dumper mod | [`mod/README.md`](mod/README.md) | Build with `dotnet build` locally |
| Curated `/c/` showcases | [`showcase/README.md`](showcase/README.md) | `pnpm exec tsx scripts/prepare-showcases.ts` |

## Verify a change

GitHub Actions (`.github/workflows/checks.yml`) runs `pnpm test:server`, `pnpm build`, and `pnpm check` on pushes and PRs to `main`. Before opening a pull request, run:

```sh
pnpm typecheck
pnpm test:server
pnpm check
pnpm build
```

- `pnpm check` runs TypeScript checks, bilingual localization audits (`pnpm check:i18n`), repository hygiene checks (`pnpm check:repo-hygiene`), and the full `*.check.ts` regression suite.
- For documentation-only PRs, run `pnpm check:repo-hygiene`, verify modified links, and state in the PR description which checks were skipped.
- If you add or modify calculation formulas, provider ports, or metrics, refresh the coverage baseline in the same PR:

```sh
pnpm coverage:baseline
```

- For UI changes, verify both desktop and touch/mobile layouts. Do not commit Playwright captures or local debug outputs.

## Data and formula corrections

Numeric or mechanical changes should include verifiable evidence:

1. **Game version & DLC:** Public build number, enabled DLCs, and relevant game settings.
2. **Reproduction:** In-game steps or a minimal canvas demonstrating the discrepancy.
3. **Authoritative source:** Runtime game data, in-game measurement, or a pinned official Wiki revision.
4. **Calculation diff:** Current result, expected result, and intermediate formula steps.
5. **Automated regression check:** A `.check.ts` assertion covering the corrected rule.

When sources disagree, record the disagreement explicitly instead of silently picking one number. See [`DATA_SOURCES.md`](DATA_SOURCES.md) for the source hierarchy and generation rules.

## Engineering principles

- **Keep calculations explainable:** Avoid bare magic numbers without traceable sources or formula evidence.
- **Extend the canonical model:** Improve existing providers/models rather than creating a parallel second implementation.
- **Maintain bilingual UI parity:** Keep `src/i18n/locales/en/` and `src/i18n/locales/zh-CN/` synchronized and pass `pnpm check:i18n`.
- **Protect user saves:** Any save schema change must handle migration, clear error messages, and backward compatibility.
- **Validate all backend inputs:** Enforce size limits, schema checks, and plain-text escaping (never execute user content as HTML).
- **Keep governance docs in sync:**
  - New network requests or user data handling → update [`PRIVACY.md`](PRIVACY.md) and [`PRIVACY.zh-CN.md`](PRIVACY.zh-CN.md).
  - New third-party dependencies or assets → update [`NOTICE.md`](NOTICE.md) / [`NOTICE.zh-CN.md`](NOTICE.zh-CN.md) or [`THIRD_PARTY_ASSETS.md`](THIRD_PARTY_ASSETS.md) / [`THIRD_PARTY_ASSETS.zh-CN.md`](THIRD_PARTY_ASSETS.zh-CN.md).

## Commits, Pull Requests, and DCO

Target `main`, and keep each commit focused on a single, self-contained change. In your pull request, describe:

- Motivation and user-visible impact;
- Verification steps and test results;
- Sources for any game data or formulas;
- Any impact on saved canvases, deployment, privacy, or licensing boundaries;
- Before/after screenshots for UI changes (paste them in the GitHub PR description rather than committing temporary captures).

### Developer Certificate of Origin (DCO)

This project uses the [Developer Certificate of Origin 1.1](DCO.txt). Every commit must include a sign-off line:

```text
Signed-off-by: Your Name <your.email@example.com>
```

Git adds this automatically with `-s`:

```sh
git commit -s -m "Describe your change"
```

Sign-off metadata stays in the public Git history. You can configure a GitHub no-reply address. Copyright stays with contributors. Application contributions default to **`AGPL-3.0-only`**. Submit general solver changes to [Rattle Flow Engine](https://github.com/jadevo1ce/rattle-flow-engine), whose original code is MIT licensed. Keep third-party terms intact. No separate CLA is required.

## Third-party content

Klei game assets remain outside the software license. Submit only material you have the right to contribute, and record the source and terms for any new third-party asset or dependency. Keep game DLLs, raw asset bundles, decompiled game source, and wholesale copies of game or wiki text out of pull requests.

See [`THIRD_PARTY_ASSETS.md`](THIRD_PARTY_ASSETS.md) and [`NOTICE.md`](NOTICE.md).
