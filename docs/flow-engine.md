# How ONI Canvas uses Rattle Flow Engine

[简体中文](flow-engine.zh-CN.md) · [Engine](https://github.com/jadevo1ce/rattle-flow-engine) · [Executable example](../src/examples/electrolyzer.check.ts) · [Original TypeScript branch](https://github.com/jadevo1ce/onicanvas/tree/typescript)

ONI Canvas is a full application example for [Rattle Flow Engine](https://github.com/jadevo1ce/rattle-flow-engine). The application knows about water, oxygen, electrolyzers and game units. The engine takes processes, materials, coefficients and boundary conditions. Two water nodes can represent separate pools, so graph identifiers follow node identities.

## Try it on the canvas

Open the [electrolyzer canvas](examples/electrolyzer.canvas.json) on GitHub and select **Download raw file**. Export your current canvas first, then choose **Open** to load the downloaded file. Enable automatic calculation and use kg per cycle. Select the water node and reduce its supply from 600 to 300 to see how utilization and output change.

| Water per cycle | Oxygen per cycle | Hydrogen per cycle | Electrolyzer | Average power |
| ---: | ---: | ---: | --- | ---: |
| 600 kg | 532.8 kg | 67.2 kg | 1 at full load | 120 W |
| 300 kg | 266.4 kg | 33.6 kg | 1 at 50% utilization | 60 W |

A cycle lasts 600 seconds. At half load the continuous scale is 0.5 and you still build one machine. The program below checks both operating points and imports the saved example to verify its initial result.

## Run an electrolyzer

From the project root, use Node 24.12.0 and pnpm 11.5.3.

```sh
pnpm install --frozen-lockfile
pnpm example:electrolyzer
```

The [example](../src/examples/electrolyzer.check.ts) creates an oxygen node and selects the real electrolyzer recipe as its source. The canvas adds the water and hydrogen nodes. The example disables automatic solving to show the graph and the call separately. It runs in a separate process without touching saved browser data.

| Material | Recipe rate per machine (g/s) | Engine boundary (g/s) | Canvas |
| --- | ---: | ---: | --- |
| Water | −1000 | +1000 | Supply 1000 |
| Oxygen | +888 | −888 | Export 888 |
| Hydrogen | +112 | −112 | Export 112 |

Positive recipe rates produce material. Positive boundaries bring it into the graph. The canvas pin `-1000` offers 1,000 g/s of water. The adapter sets the import limit, direction and preference to use the supply. This graph consumes it all. In other graphs, the canvas can report unused supply.

The example halves the water supply by setting the pin to `-500` on the same canvas. The continuous scale drops to 0.5 and the outputs become 444 and 56 g/s. Both runs check the scale, determination, mass balance and exact rational receipts.

## Follow a request

1. [Calculation providers](../src/calculation/README.md) turn game data, settings and units into port rates with source information.
2. [storeToLinear](../src/calculation/integration/store-bridge.ts) translates nodes and edges into processes, recipes and boundaries. A balance breakpoint changes settlement while leaving the physical connection intact. Requiring full processing places a separate restriction on surplus.
3. The [Worker](../src/calculation/worker/solveGraph.worker.ts) keeps a runtime for each canvas session. In [the application store](../src/store.ts), `solveGraph` calls the public `solve` for flows and `solveProperties` for dependent properties. The application retains its game rules and display units.
4. Check the response state, conflicts and unavailable components. Exhausted budgets and missing evidence leave a question open. Check `determined` on individual values. Read receipts from their original measurement objects before cloning. Independent components can still display results.

## Verification and measurements

Use `solve(graph)` or pass a search allowance and a runtime. Version 1 still accepts the old `exactVerification` boolean. Both values use the same checked publication policy. Preserve original quantities when modelling a recipe or a user pin. A display value alone may round away an integer boundary.

Run `node --import tsx scripts/benchmark-flow.mjs 5` for five samples per scenario after one warm-up. Append names such as `arbor water crop twin` to run a subset. The [benchmark](../scripts/benchmark-flow.mjs) prepares the production engine and measures a fresh canvas, one edit and a replay in the same session. It excludes file loading, UI rendering and Worker transfer. Compare completion status, verification and search charges alongside timings. The sucrose edit deliberately changes a pinned service count and can expose conflicting constraints. Generated port identifiers can change between imports. Digests test that replay preserves a given canvas, so compare different builds with the same fixture and import order.

The page and module Worker import one shared engine file and one shared data file. They have separate execution state. The build checks byte identity and the installed package fingerprint before serving either file.

## Switch between branches

Both versions use canvas file format v18. Browser storage is separate on the same origin. The TypeScript branch uses `oni-canvas-v22`. On first use, `main` can read that data and saves changes under `oni-canvas-v23`. Edits in the two branches do not merge. Export the canvas you want to keep before switching and import that file in the other version. Back up the target canvas before importing.

## Upgrade the engine

The [dependency](../package.json) pins a [GitHub release archive](https://github.com/jadevo1ce/rattle-flow-engine/releases/tag/v0.6.3). The [lockfile](../pnpm-lock.yaml) verifies that archive. The [build](../vite.config.ts) checks the installed entry and notices against the [engine release manifest](../vendor/rattle-flow-engine.json). The page and Worker share the installed engine and require no runtime solver download.

Run `pnpm add` with the new release tarball URL, then copy `release.json` from the corresponding engine tag to `vendor/rattle-flow-engine.json`. In a clean checkout, use a frozen install and run `pnpm example:electrolyzer`, `pnpm check`, `pnpm test:server` and `pnpm build`. Include `dist/licenses/` with deployed assets.

`src/solver/` contains regression cases, fixtures and isolated HiGHS test adapters. White-box tests use `@engine-test/` for selected source modules shipped inside the pinned dependency. Production builds reject those imports and HiGHS. General algorithms and proofs live in the [engine repository](https://github.com/jadevo1ce/rattle-flow-engine). See [typescript](https://github.com/jadevo1ce/onicanvas/tree/typescript) for the previous solver.
