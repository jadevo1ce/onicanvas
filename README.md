# ONI Canvas

**English** · [简体中文](README.zh-CN.md)

[![Live App](https://img.shields.io/badge/Live_App-onicanvas.com-0ea5e9?style=flat-square)](https://onicanvas.com/)
[![License: AGPL-3.0-only](https://img.shields.io/badge/License-AGPL--3.0--only-blue?style=flat-square)](LICENSE)
[![UI Languages](https://img.shields.io/badge/UI-English_%7C_%E7%AE%80%E4%BD%93%E4%B8%AD%E6%96%87-10b981?style=flat-square)](https://onicanvas.com/)
[![Release Snapshot](https://img.shields.io/badge/Snapshot-20261124--u60--b6fab52-64748b?style=flat-square)](CHANGELOG.md)

**ONI Canvas** is an open-source, visual production-chain calculator for *Oxygen Not Included*. Place buildings, materials, Duplicants, plants, critters, thermal links, and rockets on an infinite canvas to solve full-chain mass, energy, heat, and power balances — then click any connection to inspect the exact numbers and step-by-step formula behind them.

- **Try online:** <https://onicanvas.com/> *(English & Simplified Chinese UI)*
- **Status:** Public beta — game data, formulas, save schemas, and UI are actively evolving.
- **Development:** Starts directly on [`main`](https://github.com/jadevo1ce/onicanvas); this clone includes the data and assets needed to run and test locally.
- **Feedback & community:** Use **Feedback & Discussion** in the top-right corner of the app, [GitHub Issues](https://github.com/jadevo1ce/onicanvas/issues), or [GitHub Discussions](https://github.com/jadevo1ce/onicanvas/discussions).

> ONI Canvas is an independent, community-built fan project. It is not affiliated with or endorsed by Klei Entertainment. *Oxygen Not Included*, its names, game data, and visual assets belong to their respective rights holders.

## Live examples

Open any official showcase canvas directly in your browser (edits stay in your local copy):

| Showcase | What it demonstrates | Live link |
| --- | --- | --- |
| **Rhex Ranching** | Critter ranching, closed resource loops, and balance breakpoints | [onicanvas.com/c/raptor](https://onicanvas.com/c/raptor) |
| **5× Geotuned Volcano** | Geotuning, heat transfer, steam turbines, and power generation | [onicanvas.com/c/volcano](https://onicanvas.com/c/volcano) |
| **Crude Oil Cracking** | Multi-stage petroleum/sour-gas processing and thermal balance | [onicanvas.com/c/oil](https://onicanvas.com/c/oil) |
| **Frost Burger Starship** | End-to-end food chains combined with *Spaced Out!* rocketry | [onicanvas.com/c/burger](https://onicanvas.com/c/burger) |

## Key features

- **Visual graph & full-chain solver:** Lay out buildings, materials, and processes on an infinite canvas, set input/output constraints or fixed counts, and solve rates, building counts, and power requirements across the entire network.
- **Explainable calculations:** Click any edge to inspect the live formula chain, unit conversions, game-data facts, and solver constraints — not a black-box number.
- **Broad ONI mechanics:** Models supported interactions across Duplicants, plants, critters, labor/upkeep, temperature, heat transfer, and power grids.
- **Flexible units:** Independently switch flow time (`cycle` / `s`), heat (`MDTU` / `kDTU`), and temperature (`°C` / `°F` / `K`). Preferences are stored locally without altering the underlying canvas data.
- ***Spaced Out!* rocketry:** Assemble custom rocket stacks, validate height and module rules, and calculate propellant per cycle, cruise speed, loaded range, and equivalent endurance. See the [rocketry guide](docs/rocketry.md).
- **Directional transport pools & breakpoints:** Share materials across distant parts of a canvas via directional **Send / Receive** channels with priorities, alongside per-node fixed boundaries and balance breakpoints. See the [transport and migration guide](docs/pool-model.md).
- **Nested reusable systems:** Fold subgraphs into reusable custom systems with explicit public ports.
- **Import, export & sharing:** Save/load JSON files, export or copy watermarked PNGs, generate expiring share links, or submit in-app feedback with screenshots and an optional canvas attachment.

> Calculation results are meant to assist planning and should still be verified in-game. If a formula or number looks off, sharing a minimal reproducing canvas helps us fix it quickly.

## User guides

Each in-app guide has a direct shareable link:

- [Desktop quick start](https://onicanvas.com/#docs/quick-start-desktop)
- [Mobile quick start](https://onicanvas.com/#docs/quick-start-mobile)
- [Balance breakpoints](https://onicanvas.com/#docs/balance-breakpoint)
- [Ignoring inputs and outputs](https://onicanvas.com/#docs/ignored-ports)

## Architecture & tech stack

- **Frontend:** React 19, TypeScript, Tailwind CSS v4, Zustand, and `@xyflow/react` (React Flow)
- **Solver & explainability:** Custom graph conservation & integer-count solver running in a Web Worker, optional [HiGHS](https://highs.dev/) WebAssembly sparse LP acceleration, and a single-source-of-truth calculation evidence pipeline (`src/calculation/`, `src/explain/`)
- **Internationalization:** Full English and Simplified Chinese UI via `i18next` / `react-i18next`, verified by automated locale audits
- **Backend:** Lightweight Node.js server (`server/`) handling static hosting, expiring `/s/` shares, `/c/` showcases, and optional in-app feedback

## Run locally

Use Node.js `24.12.0` (run `nvm use` in the repository root with [`.nvmrc`](.nvmrc)) and pnpm `11.5.3` (minimum toolchain in [`package.json`](package.json): Node `>= 20`, pnpm `>= 10`).

```sh
pnpm install --frozen-lockfile
pnpm dev
```

By default, `pnpm dev` starts:

- Frontend (Vite): `http://localhost:5173`
- Local API server: `http://localhost:8787`

### Common commands

| Command | Purpose |
| --- | --- |
| `pnpm dev` | Run Vite frontend and local API server together |
| `pnpm typecheck` | Run TypeScript type checks |
| `pnpm test:server` | Run backend unit and integration tests |
| `pnpm check:i18n` | Audit English / Simplified Chinese locale parity and runtime text |
| `pnpm check:repo-hygiene` | Verify public repository hygiene rules |
| `pnpm check` | Run typecheck, i18n checks, repo hygiene, and all `*.check.ts` suites |
| `pnpm build` | Build production frontend assets |
| `pnpm start` | Serve the production build and API |

## Deploy the production version

The initial `main` snapshot reproduces production release `20261124-u60-b6fab52` (source commit `b6fab525f642b04c3754f1c14ccc9dbc8c562ebc`), including the images, tutorial assets, game datasets, and translations used by that release.

```sh
pnpm install --frozen-lockfile
pnpm build
node scripts/check-production-build.mjs
pnpm start
```

- The server listens on port `8787` by default; check health at `GET /api/health`.
- `scripts/check-production-build.mjs` verifies all 1,936 built frontend files, the 13 server/dependency/license files, and the 2 public repository metadata files (`package.json` and `THIRD_PARTY_ASSETS.md`) against [`release/production.json`](release/production.json). Use it to verify the baseline release; feature branches may change build output.
- For self-hosting, admin auth, SMTP notifications, persistent storage, and reverse proxy / CDN configuration, see [`docs/feedback-service.md`](docs/feedback-service.md).
- For upgrading a live site while preserving older client assets and user saves, see [`docs/solver-release-runbook.md`](docs/solver-release-runbook.md) *(in Chinese)*.

## Repository layout

```text
src/        Frontend UI, canvas state, calculation providers, explainability, and solver
server/     Static file hosting, expiring share links, showcases, and feedback API
scripts/    Data extraction, checks, i18n audits, and release verification scripts
mod/        ONI mod for exporting structured game data from a local installation
public/     Static project assets, tutorials, and game icons
showcase/   Curated example canvas JSON files published to /c/ links
docs/       Model specifications, deployment guides, and release runbooks
deploy/     Reference Nginx and systemd templates
release/    Production snapshot checksums and Tailwind manifest
```

## Contributing & community

Contributions of all kinds are welcome — from bug reports, formula verifications, and translation improvements to solver and UI pull requests.

- Read [`CONTRIBUTING.md`](CONTRIBUTING.md) before opening a PR.
- Follow our [`CODE_OF_CONDUCT.md`](CODE_OF_CONDUCT.md) in all project spaces.
- Sign off your commits under the [Developer Certificate of Origin (DCO 1.1)](DCO.txt) (`git commit -s`). No separate CLA is required.

### Community & feedback channels

- **In-app:** **Feedback & Discussion** button in the top-right corner of <https://onicanvas.com/>
- **GitHub:** [Issues](https://github.com/jadevo1ce/onicanvas/issues) (bugs, data corrections, feature proposals) · [Discussions](https://github.com/jadevo1ce/onicanvas/discussions) (Q&A and canvas sharing)
- **Bilibili (Chinese community):** [Developer Column](https://www.bilibili.com/read/readlist/rl1087225) · [Feedback Thread](https://www.bilibili.com/opus/1242656410972454920)

## License, third-party assets, and trademarks

### Software license

Original software in this repository is licensed under the **GNU Affero General Public License v3.0 only (`AGPL-3.0-only`)**. If you modify the software and make it available over a network, Section 13 generally requires you to offer users the complete corresponding source code of your version. See [`LICENSE`](LICENSE).

### Third-party game assets & data

*Oxygen Not Included* icons, names, in-game text, official translations, runtime exports, wiki-derived materials, and screenshots containing them remain subject to their respective rights holders' terms and are **excluded** from the project's AGPL grant. The maintainers have contacted Klei Entertainment regarding redistribution in a public repository and are awaiting a substantive reply.

- [`THIRD_PARTY_ASSETS.md`](THIRD_PARTY_ASSETS.md) — Asset inventory, provenance, and outstanding permission questions
- [`DATA_SOURCES.md`](DATA_SOURCES.md) — Data provenance hierarchy, generation workflow, and correction rules
- [`NOTICE.md`](NOTICE.md) — Direct software dependencies and third-party notices

### Trademarks & branding

While AGPL permits copying, modifying, and redistributing the code, it does not grant rights to the names **“ONI Canvas”** or **“缺氧计算画布”**, the project logo, or the `onicanvas.com` brand. If you operate a public fork or mirror, use a distinct name and logo and clearly credit upstream. See [`TRADEMARKS.md`](TRADEMARKS.md).

## Privacy, security, and release notes

- [`PRIVACY.md`](PRIVACY.md) — Data handling, retention, and user choices on the official site
- [`SECURITY.md`](SECURITY.md) — Supported versions and private vulnerability reporting
- [`CHANGELOG.md`](CHANGELOG.md) — Notable user-facing changes and snapshot history

---

Copyright (c) 2026 ONI Canvas contributors.
