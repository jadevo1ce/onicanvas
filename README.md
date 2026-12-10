# ONI Canvas

**English** · [简体中文](README.zh-CN.md)

ONI Canvas is a visual calculator for *Oxygen Not Included*. Connect buildings, resources, and Duplicants on a canvas to see what a production chain consumes, what it produces, and how much power it needs. Click a connection to see the numbers and the formula behind them.

[Open the canvas](https://onicanvas.com/)

**Development starts on [`main`](https://github.com/jadevo1ce/onicanvas).** The clone includes the inputs for this release. The [contributing guide](CONTRIBUTING.md) explains how to run the app, find a module, and test a change.

**Licensing:** Original ONI Canvas code is [AGPL-3.0-only](LICENSE). Klei game artwork, names, text, official translations, and game materials in screenshots and data exports are excluded. See the [third-party asset notice](THIRD_PARTY_ASSETS.md).

This branch contains the ONI Canvas 1.0 release. To report a problem, open **Feedback & Discussion** in the upper-right corner of the canvas.

> ONI Canvas is an independent fan project. Klei Entertainment has no affiliation with the project and has not endorsed it. The *Oxygen Not Included* name, game content, and related assets belong to their respective rights holders.

## Deploy the production version

Build and serve ONI Canvas with Node.js 24.12.0 and pnpm 11.5.3. The repository includes the images, tutorials, data files, and translations used by the application.

```sh
pnpm install --frozen-lockfile
pnpm build
pnpm start
```

The server listens on port 8787 by default. Visit `/api/health` to check it. To reproduce the earlier U60 deployment (`20261124-u60-b6fab52`), follow the [verification steps at its source snapshot](https://github.com/jadevo1ce/onicanvas/tree/edeb6f43135db4e8711d18147e473a8f4a28084a#deploy-the-production-version).

For a new installation, configure administrator access, email, persistent storage, and the reverse proxy using the [service configuration guide](docs/feedback-service.md). When updating a running site, preserve older client assets and saved canvases as described in the [release and rollback guide](docs/solver-release-runbook.md).

This branch includes third-party game images, text, and wiki-derived data. See the [third-party asset notice](THIRD_PARTY_ASSETS.md) for redistribution details. The deployment environment stores server secrets, user feedback, and shared canvases.

## What you can model

- Lay out materials, buildings, and processes on an infinite canvas. Set input and output constraints, then inspect the rates, building counts, and power requirements for the whole chain.
- Model supported interactions involving Duplicants, plants, critters, temperature, heat, and power.
- Choose flow rates per cycle or per second, heat in MDTU or kDTU, and temperature in °C, °F, or K. The defaults are per cycle, MDTU, and °C. Inputs and displays convert together. Unit preferences are stored on your device and preserve the canvas's underlying values.
- Assemble *Spaced Out!* rockets. Check rocket height and module layout, propellant use per cycle, cruise speed, loaded range, and equivalent endurance. The [rocketry guide](docs/rocketry.md) includes a worked example.
- Share resources through directional transport connections with priorities. A pool imports automatically only when it has no **Send** endpoint. Adding a **Send** endpoint limits the pool to supply from the canvas, even at zero flow. Pools never export automatically. Set fixed values, temperature, and balance breakpoints on individual nodes. When an older canvas has ambiguous transport directions, the app preserves the original and asks you to choose a direction. See the [transport and migration guide](docs/pool-model.md).
- Import and export JSON saves, copy or export a watermarked PNG, or share a canvas through a link that expires.
- Send feedback with a description, screenshots, and an optional copy of your canvas.

Use the results to plan a build and check it in the game. If a calculation looks wrong, a small canvas that reproduces it helps us investigate.

## User guides

Each guide has its own shareable link.

- [Desktop quick start](https://onicanvas.com/#docs/quick-start-desktop)
- [Mobile quick start](https://onicanvas.com/#docs/quick-start-mobile)
- [Balance breakpoints](https://onicanvas.com/#docs/balance-breakpoint)
- [Ignoring inputs and outputs](https://onicanvas.com/#docs/ignored-ports)

## Run locally

Use Node.js 24.12.0 (or `nvm use` in this directory) and pnpm 11.5.3.

```sh
pnpm install --frozen-lockfile
pnpm dev
```

The development server runs the frontend at `http://localhost:5173` and the API at `http://localhost:8787` by default.

```sh
pnpm typecheck       # Type-check the TypeScript code
pnpm test:server     # Run the server tests
pnpm check           # Run all project checks
pnpm build           # Build for production
pnpm start           # Serve the production build and API
```

For deployment and feedback service settings, see the [service configuration guide (in Chinese)](docs/feedback-service.md).

## Repository layout

```text
src/       Frontend, canvas state, calculation models, and solver
server/    Feedback, short links, and static file serving
scripts/   Data generation, checks, and maintenance
mod/       Tools for exporting structured data from a local game installation
public/    Static assets and game icons
showcase/  Example canvases selected by the maintainers (JSON)
docs/      Model notes, deployment guides, and project policies
```

Maintainers can add an exported canvas to [showcase/](showcase/README.md) for a Bilibili announcement or video. The validation and publishing scripts create a permanent `/c/` link. Adding a file does not upload it. Regular share links still expire.

## Contributing

Read the [contributing guide](CONTRIBUTING.md) before submitting code. When proposing a data correction, please include:

- The game version and any relevant DLC.
- Steps to reproduce the issue in the game, a screenshot, or a reliable source.
- The affected nodes or formulas and the result you expect.
- The smallest canvas that reliably reproduces the issue.

Sign off your commits under the Developer Certificate of Origin (DCO). No separate contributor license agreement is required. Report security issues privately using the [security policy](SECURITY.md).

## License and third-party assets

The project's original software is licensed under the **GNU Affero General Public License v3.0 only (AGPL-3.0-only)**. If you modify the software and let people use it over a network, section 13 generally requires you to offer those users the complete corresponding source for your version. See the [license](LICENSE).

Game icons, names, in-game text, runtime data exports, wiki-derived content, and screenshots containing these materials remain subject to their respective rights holders' terms. These third-party materials are excluded from the project’s AGPL grant.

- [Third-party assets](THIRD_PARTY_ASSETS.md) identifies the materials, their sources, and outstanding permission questions.
- [Data sources](DATA_SOURCES.md) explains where data comes from, how it is generated, and how corrections are handled.
- [Notices](NOTICE.md) lists software dependencies and copyright notices.

The maintainers have asked Klei about redistribution in a public repository and are awaiting a substantive reply.

## Project name and logo

The AGPL permits copying and modifying the code. Use of the names “ONI Canvas” and “缺氧计算画布”, the project logo, and the `onicanvas.com` brand is governed separately. If you run a fork or mirror, choose a name and logo that distinguish your service from the original, and credit this project. See the [trademark policy](TRADEMARKS.md).

## Privacy, security, and release notes

- [Privacy policy](PRIVACY.md) covers the data the official site processes, retention periods, and user choices.
- [Security policy](SECURITY.md) explains how to report a vulnerability and which versions are supported.
- [Changelog](CHANGELOG.md) lists major user-facing changes.

Copyright (c) 2026 ONI Canvas contributors.
