# Contributing to ONI Canvas

**English** · [简体中文](CONTRIBUTING.zh-CN.md)

Start from `main`. Small bug fixes, translation improvements, and game-data corrections are welcome. For a new feature, major interface change, or model redesign, open an [issue](https://github.com/jadevo1ce/onicanvas/issues) to discuss the scope first. Report security issues [privately](SECURITY.md).

## Run your copy

Fork the repository on GitHub, clone your fork, and create a topic branch from `main`. Install Node.js 24.12.0 (`nvm install` in this directory if you use nvm) and pnpm 11.5.3. This snapshot includes the data needed for development and tests.

```sh
pnpm install --frozen-lockfile
pnpm dev
```

Open `http://localhost:5173`. The local API listens on `http://localhost:8787`. To try a small check, run `node --import tsx src/i18n/locale.check.ts` and find the rule for `en_GB` in `src/i18n/locale.ts`.

| If you are changing | Start here | Focused check |
| --- | --- | --- |
| Interface text or translations | `src/components/`, `src/i18n/locales/` | `pnpm check:i18n` |
| A calculation or solver rule | [Calculation models](src/calculation/README.md), `src/solver/` | Run a nearby check, e.g. `node --import tsx src/calculation/providers/steamTurbine.check.ts` |
| Feedback, sharing, or site serving | `server/` | `pnpm test:server` |

## Verify a change

Run `pnpm check`, `pnpm test:server`, and `pnpm build` before submitting code. The first command includes TypeScript, localization, repository hygiene, and the calculation regression suite. For a documentation-only change, check affected links and say which checks you ran. For UI changes, exercise the affected flow on both desktop and touch layouts.

Keep calculation steps explainable. For a data correction, include the game build and DLCs, relevant settings, a small reproducible canvas or in-game steps, the expected and observed calculations, a verifiable source, and a regression check. Record disagreements between sources in the change. See [data sources](DATA_SOURCES.md).

Keep existing saves usable when changing a file format. Server changes should validate input sizes and structures. Update the [privacy policy](PRIVACY.md) when adding data collection or network calls. Leave credentials, private feedback, personal saves, and build output out of commits.

## Open a pull request

Target `main`. Describe the user-visible change, how you tested it, and any effect on saved canvases, deployment, privacy, or licenses. Include before-and-after screenshots for UI changes when useful.

Sign each commit with `git commit -s` under the [Developer Certificate of Origin](DCO.txt). The sign-off becomes part of the public Git history. Use your GitHub privacy email if preferred. Copyright stays with contributors. Original contributions use the project's [AGPL-3.0-only license](LICENSE) unless a file specifies other terms. No separate CLA is required.

## Third-party content

Klei game assets are outside the software license. Record the source and terms for every new third-party asset or dependency. Submit only material you have the right to contribute. Keep game assemblies, raw asset bundles, decompiled game source, and wholesale copies of game or wiki text out of pull requests. See [third-party assets](THIRD_PARTY_ASSETS.md) and [dependency notices](NOTICE.md).
