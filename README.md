<h1 align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/wordmark-en-dark.svg" />
    <source media="(prefers-color-scheme: light)" srcset="docs/assets/wordmark-en-light.svg" />
    <img src="docs/assets/wordmark-en-light.svg" alt="ONI Canvas" height="52" />
  </picture>
</h1>

<p align="center">
  <strong>English</strong> · <a href="README.zh-CN.md">简体中文</a>
</p>

If you have ever played *Oxygen Not Included* with a calculator in one hand and the wiki in the other trying to balance water, oxygen, heat, and power, **ONI Canvas** was built for you.

ONI Canvas is also a full application example for [Rattle Flow Engine](https://github.com/jadevo1ce/rattle-flow-engine). The `main` branch consumes the standalone engine. The [typescript branch](https://github.com/jadevo1ce/onicanvas/tree/typescript) preserves the original TypeScript solver. Try the [electrolyzer canvas](docs/flow-engine.md#try-it-on-the-canvas) or read the [example code](src/examples/electrolyzer.check.ts) to see how a game recipe becomes a computation graph.

Try it directly in your browser at <https://onicanvas.com/> *(supports both English and Simplified Chinese)*.

![ONI Canvas interface showing an Oxygen Not Included production chain](docs/assets/preview-en.jpg)

> ONI Canvas is an independent, open-source fan project. It is not affiliated with or endorsed by Klei Entertainment. *Oxygen Not Included*, its names, game content, and visual assets belong to their respective rights holders.

## What it is like to use

Place buildings, materials, Duplicants, plants, critters, and rockets on an infinite canvas, then connect them into a production chain. Pin a target rate, supply, or building count anywhere in the graph, and the canvas solves the flow rates, building counts, heat, and power for the whole system. Nothing is meant to be a black box—click any connection to see the game data, formulas, and unit conversions behind every number.

Day-to-day details stay out of your way: you can switch flow rates between per cycle and per second and choose your preferred heat and temperature units without changing the underlying canvas. If you play *Spaced Out!*, you can stack rocket modules right on the canvas to check height, propellant use per cycle, cruise speed, and range (see the [rocketry guide](docs/rocketry.md)). As builds grow larger, directional transport channels let you route shared resources with priorities, balance breakpoints let you split supply and demand boundaries (see the [transport guide](docs/pool-model.md)), and whole subgraphs can be folded into reusable systems. You can save and load JSON files, export a watermarked PNG, or generate a share link that lasts 180 days.

If you want to look around first, open any of these ready-made canvases—anything you drag or edit stays in your own browser:

[Rhex Ranching](https://onicanvas.com/c/raptor) · [5× Geotuned Volcano](https://onicanvas.com/c/volcano) · [Crude Oil Cracking](https://onicanvas.com/c/oil) · [Frost Burger Starship](https://onicanvas.com/c/burger)

And if you are just getting started, there are a few short guides built right into the app: [Desktop quick start](https://onicanvas.com/#docs/quick-start-desktop), [Mobile quick start](https://onicanvas.com/#docs/quick-start-mobile), [Balance breakpoints](https://onicanvas.com/#docs/balance-breakpoint), and [Ignoring inputs and outputs](https://onicanvas.com/#docs/ignored-ports).

## Feedback & community

Coverage is still growing, and while the canvas is handy for planning a build, it is always worth double-checking tricky setups in-game. If a formula looks off, something feels awkward, or a mechanic you need is missing, feel free to reach out through **Feedback & Discussion** in the top-right corner of the app, open a topic in [GitHub Issues](https://github.com/jadevo1ce/onicanvas/issues) or [GitHub Discussions](https://github.com/jadevo1ce/onicanvas/discussions), or stop by the Chinese community posts on Bilibili ([Developer Column](https://www.bilibili.com/read/readlist/rl1087225) · [Feedback Thread](https://www.bilibili.com/opus/1281564747323408422)). When reporting a calculation bug, sharing the smallest canvas that reproduces it helps a lot.

## Running it yourself

Use Node.js `24.12.0` and pnpm `11.5.3`. The first install downloads the pinned engine from GitHub Releases. The package includes the WebAssembly modules, so you can run the canvas without a Rattle toolchain.

```sh
pnpm install --frozen-lockfile
pnpm dev
```

That starts the frontend at `http://localhost:5173` and the local API at `http://localhost:8787`. Common checks and build commands:

```sh
pnpm typecheck       # TypeScript checks
pnpm test:server     # Backend tests
pnpm check           # Full checks (types, i18n, hygiene, solver regressions)
pnpm build           # Build production assets
pnpm start           # Serve the production build and API (default port 8787)
```

Run `pnpm example:electrolyzer` to see 1,000 grams of water per second become 888 grams of oxygen and 112 grams of hydrogen. The [integration guide](docs/flow-engine.md) covers graph construction, calls, exact receipts and engine upgrades.

See [self-hosting](docs/feedback-service.md) and [switching between branches](docs/flow-engine.md#switch-between-branches). The [previous release guide](docs/solver-release-runbook.md) (Chinese) applies to an older build. Use `scripts/check-production-build.mjs` only for the historical release manifest.

## Contributing

Bug reports, formula checks, translation fixes, and pull requests are all welcome. Before sending code, take a quick look at [`CONTRIBUTING.md`](CONTRIBUTING.md) and our [`CODE_OF_CONDUCT.md`](CODE_OF_CONDUCT.md). Commits are signed off with `git commit -s` under [DCO 1.1](DCO.txt); no separate CLA is needed.

## License, game assets & policies

The ONI Canvas application uses [AGPL-3.0-only](LICENSE). Section 13 covers offering the corresponding source to users of a modified network service.

The [standalone engine](https://github.com/jadevo1ce/rattle-flow-engine) offers its original code under [MIT](https://github.com/jadevo1ce/rattle-flow-engine/blob/v0.6.2/LICENSE). The bundled WebAssembly contains runtime components with their own [upstream notices](https://github.com/jadevo1ce/rattle-flow-engine/blob/v0.6.2/NOTICE.md).

*Oxygen Not Included* artwork, names, game text, official translations, runtime data exports, wiki-derived content, and screenshots containing them remain under their respective rights holders' terms and are **not** covered by AGPL. The maintainers have contacted Klei Entertainment about public repository distribution and are awaiting a substantive reply. See [`THIRD_PARTY_ASSETS.md`](THIRD_PARTY_ASSETS.md), [`DATA_SOURCES.md`](DATA_SOURCES.md), and [`NOTICE.md`](NOTICE.md) for details.

If you run your own public fork or mirror, please use a name and logo that distinguish your service from **ONI Canvas** / **缺氧计算画布** and `onicanvas.com` ([`TRADEMARKS.md`](TRADEMARKS.md)). You can also read how the official site handles data in [`PRIVACY.md`](PRIVACY.md), how to report security issues privately in [`SECURITY.md`](SECURITY.md), and what changed recently in [`CHANGELOG.md`](CHANGELOG.md).

---

Copyright (c) 2026 ONI Canvas contributors.
