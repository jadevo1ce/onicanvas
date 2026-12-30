# Third-party assets

**English** · [简体中文](THIRD_PARTY_ASSETS.zh-CN.md)

**The canvas application uses AGPL-3.0-only. Neither that license nor the engine's MIT license covers Klei game materials.** Klei Entertainment and other rights holders retain their rights in *Oxygen Not Included*, its artwork, names, game text, and official translations. Including these materials in a working copy of the application grants no additional license to extract, redistribute, sublicense, or sell them.

| Material | Where to find it | Rights and provenance |
| --- | --- | --- |
| Game and DLC artwork | `public/oni-icons/` | Sprites from game installations and images obtained through ONI Wiki file pages. Game artwork retains its original rights, including when cropped or combined. See the exceptions and version notes below. |
| Screenshots and composites | `public/docs/quick-start/`, `public/docs/static-ui/`, `public/empty-state/` | These show the project interface alongside game artwork or text. The project cannot relicense those elements. |
| Runtime exports, names, and official translations | `src/data/oni/dump/`, `src/data/oni/localization/`, other files in `src/data/oni/` | The project does not claim ownership over game facts or grant rights in copied game text or other protected expression. |
| Wiki material and research excerpts | `src/data/oni/wiki/`, parts of `docs/` and the processed datasets | Check the specific revision, file page, attribution requirements, and upstream terms. A page's text license may differ from the license of an image on it. |
| Project code and third-party dependencies | `src/`, `server/`, `scripts/`, `mod/` | Original algorithms and extraction tools are covered by the [software license](LICENSE). Game material embedded in code retains its original rights. Software dependencies have [their own licenses](NOTICE.md). |

Klei's guidelines address free fan projects. The maintainers have asked Klei specifically about including extracted materials in a public Git repository. We have not received express permission for that distribution. Check the applicable terms before reusing any third-party content. [Klei Player Creation Guidelines](https://support.klei.com/hc/en-us/articles/360029880791-Player-Creation-Guidelines)

For a new third-party file, record its source URL or game build, author or rights holder, date or revision, destination path, and applicable terms. Rights holders can request a correction or removal through **Feedback & Discussion** on the [project website](https://onicanvas.com/). Please include the repository path. For game data and wiki citations, see the [data sources](DATA_SOURCES.md) and the [ONI Wiki](https://oxygennotincluded.wiki.gg/).

## Artwork provenance

### Spaced Out! rocket module icons

The 32 engine/module UI icons listed by `src/data/rocketCatalog.ts` were extracted from the locally installed Oxygen Not Included release 744825 (Expansion 1, DLC 3, and shared game assets). They are original Klei game artwork. `scripts/extract-rocket-icons.py` reproduces the extraction with UnityPy/Pillow and the decompiled config files; no generated replacement art is used.

The rocket category collage, `public/oni-icons/ui/cat/rocket.png`, was assembled on 2026-09-07 from four of those original game sprites: `HabitatModuleSmall`, `CO2Engine`, `SmallOxidizerTank`, and `KeroseneEngineClusterSmall`. `scripts/build-rocket-category-icon.mjs` reproduces the transparent composition of a CO2 rocket and a small petroleum rocket. The arrangement is project work; the underlying module artwork remains Klei's, with the same third-party rights boundary as the source sprites. No separate web download or additional license grant is involved.

The starmap distance icon, `public/oni-icons/ui/starmap/hex.png`, was composed on 2026-09-07 from the `space_bg`, `hex`, and `hex_fill` Sprites in the locally installed release 744825's `sharedassets0.assets` (OxygenNotIncluded.app/Contents/Resources/Data). `scripts/extract-starmap-icon.py` crops a patch of the original 2048×1024 nebula/star background, increases brightness by 35% for small-icon readability, and clips it with the native hex mask and a violet-gray-tinted native border. The result is 128 px high with a transparent exterior. The source artwork remains Klei's; the local game assets provide no separate redistribution license or source URL. No web download or generated sky artwork was used.

The localized Spaced Out! scope badges, `public/oni-icons/ui/dlc/spaced-out-{zh,en}.png`, were extracted on 2026-10-01 from the `expansion1_logo_cn` and `expansion1_logo` Sprites in the same locally installed release 744825 `sharedassets0.assets`. `scripts/extract-spaced-out-badges.py` crops transparent padding and downsizes the official marks for the catalog, editor, and canvas UI. The source artwork remains Klei's; the local game assets provide no separate redistribution license or source URL.

### U60 icon fallbacks

The archived public fallback uses original ONI Canvas pictograms for the following U60 entries. Their source geometry is in `scripts/generate-u60-fallback-icons.mjs` and only that geometry is used to render these PNGs. The pictograms identify game entries without reproducing game artwork.

- Support tools: `ResearchArchives.png`, `WorkshopTools.png`, `KitchenTools.png`, `ForgeTools.png`.
- Recreation: `SandboxBuilding.png`, `Trampoline.png`.
- Merpip adult, juvenile, and egg: `SquirrelAquatic.png`, `SquirrelAquaticBaby.png`, `SquirrelAquaticEgg.png`. The two live-material entries reuse their matching adult or juvenile pictogram.

All nine live in `public/oni-icons/u60-canvas-v1/`. The Space Racer uses the byte-for-byte existing `AstronautTrainingCenter.png` from the preceding ONI Canvas release, served from the same versioned directory to avoid reusing a cached preview image. That existing icon remains subject to the third-party terms described above.

### U60 original artwork in the production build

The U60 production build uses `public/oni-icons/u60-native-local-v1/`. The ten files are byte-for-byte copies of the previously reviewed local build at `273b145`, originating from the locally installed Oxygen Not Included build 764025. Klei Entertainment owns the game artwork. The namespace avoids cached pictograms from the previous preview. The project does not grant a license to the original sprites.
