# Official Showcase Canvases

**English** · [简体中文](README.zh-CN.md)

This directory stores curated example canvas JSON files selected by the maintainers for public demonstrations, documentation, announcements, and videos. It is **not** a storage directory for regular user shares or feedback.

## Current permanent showcase links

`manifest.json` defines each file, title, and stable slug. Current published showcases:

| Source file | Title | Live link |
| --- | --- | --- |
| `霸王鹦养殖.json` | Rhex Ranching (`霸王鹦养殖`) | <https://onicanvas.com/c/raptor> |
| `5调谐火山.json` | 5× Geotuned Volcano (`五调谐火山`) | <https://onicanvas.com/c/volcano> |
| `原油裂化.json` | Crude Oil Cracking (`原油裂化`) | <https://onicanvas.com/c/oil> |
| `汉堡星舰.json` | Frost Burger Starship (`汉堡星舰`) | <https://onicanvas.com/c/burger> |

Showcase links (`/c/<slug>`) do not expire automatically and are updated by maintainers; regular user `/s/` share links still expire after 180 days. Opening either kind of link loads a local browser copy and never modifies server records.

## Adding or updating files

1. Build the example in ONI Canvas and export a complete JSON save via **Save**.
2. Place the `.json` file directly in this directory alongside this README.
3. For new examples, prefer short, stable lowercase kebab-case filenames (for example `oxygen-production.json` or `heat-and-power.json`). Keep existing filenames unchanged when updating an already published showcase so slugs stay stable.
4. Never hand-craft empty JSON files or manually edit save schema versions—always export from the app.
5. After major schema updates, re-open and re-verify each canvas to confirm it loads and solves cleanly, then re-export.
6. Files in this directory are committed to the public repository—never include private information, secrets, or someone else's canvas without permission.

## Maintainer publishing workflow

Adding a JSON file here does **not** upload or publish it automatically.

1. From the repository root, run:
   ```sh
   pnpm exec tsx scripts/prepare-showcases.ts
   ```
   This migrates legacy saves through the real app import, solve, and export pipeline, confirms every showcase solves deterministically with no lost nodes or edges, re-imports the exported result to verify round-trip fidelity, and writes validated files to `output/showcase-prepared/` without modifying source JSONs. Unresolved transport directions or incomplete solves block publishing.

2. Transfer the validated files to the server and publish each slug (for example, `raptor`):
   ```sh
   node server/publish-showcase.mjs \
     --dir /var/lib/oni-canvas/feedback/showcases \
     --file /path/to/prepared/raptor.json \
     --slug raptor --title '霸王鹦养殖'
   ```

Publishing notes:

- The target directory must match `SHOWCASE_DATA_DIR` (defaults to `FEEDBACK_DATA_DIR/showcases`). Public APIs are read-only; only maintainers with write access on the host can publish, and no extra public port is required.
- Re-publishing under the same `slug` keeps the URL unchanged. Identical content is a no-op; content or title changes retain an immutable snapshot under `revisions/*.json` before atomically switching `current.json`. If a publish is interrupted, verify no publish process is running before removing `.publish-lock`.
- To roll back, extract `archive` from the desired `revisions/*.json` file, save it as JSON, and re-publish under the same `slug`. Historical revisions are never removed by regular share cleanup. Back up the showcase directory alongside feedback and share data.
- “Non-expiring” does not guarantee permanent cross-version compatibility; re-verify and refresh showcases when save schemas change.
- Because `showcase/` is outside `public/`, frontend builds do not expose these JSON files directly as static assets.
