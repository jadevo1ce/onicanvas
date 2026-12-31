# Notices

Copyright (c) 2026 ONI Canvas contributors.

The ONI Canvas application is licensed under the GNU Affero General Public License version 3 only (`AGPL-3.0-only`). See [`LICENSE`](LICENSE).

This repository also contains third-party game assets, names, text, factual data, screenshots, and derived materials that are not relicensed under the AGPL. See [`THIRD_PARTY_ASSETS.md`](THIRD_PARTY_ASSETS.md) and [`DATA_SOURCES.md`](DATA_SOURCES.md).

## Direct JavaScript dependencies

The project currently uses the following direct dependencies. Their own license files and notices remain controlling.

| Package | Role | License |
| --- | --- | --- |
| [`rattle-flow-engine`](https://github.com/jadevo1ce/rattle-flow-engine) | Process calculation | MIT for original code, Apache-2.0 and additional terms for upstream components |
| `@xyflow/react` | Canvas graph UI | MIT |
| `html-to-image` | PNG and clipboard image rendering | MIT |
| `highs` / HiGHS | Isolated solver comparison tests only (WebAssembly) | MIT; [distributed notice](public/licenses/highs.txt) |
| `nodemailer` | Optional feedback email notifications | MIT-0 |
| `react`, `react-dom` | UI runtime | MIT |
| `zustand` | Application state | MIT |
| `@tailwindcss/vite`, `tailwindcss` | CSS tooling | MIT |
| `@vitejs/plugin-react`, `vite` | Build tooling | MIT |
| `exceljs` | Local data workbook tooling | MIT |
| `js-yaml` | YAML tooling | MIT |
| `sharp` | Local image processing | Apache-2.0 |
| `tsx` | TypeScript script runner | MIT |
| `typescript` | TypeScript compiler | Apache-2.0 |

Type declaration packages are licensed separately by their authors, primarily under MIT. Transitive dependencies may use MIT, ISC, BSD, Apache-2.0, MPL-2.0, LGPL-3.0-or-later, CC-BY-4.0, or other licenses. The exact installed inventory is generated from the lockfile with:

```bash
pnpm licenses list
```

When distributing built artifacts, preserve all notices required by the versions actually included in that distribution. The package metadata and `pnpm-lock.yaml` are the authoritative version inventory; this summary does not replace upstream license texts.

## Rattle computation kernel

The original [flow engine](https://github.com/jadevo1ce/rattle-flow-engine) is offered under [MIT](https://github.com/jadevo1ce/rattle-flow-engine/blob/v0.6.3/LICENSE). Its package includes the license, a [notice](https://github.com/jadevo1ce/rattle-flow-engine/blob/v0.6.3/NOTICE.md) describing changes to the export table, the Apache-2.0 license and upstream attribution texts. Keep the versioned text file under `dist/licenses/` with web and Worker builds. These terms do not extend to the application or game assets.
