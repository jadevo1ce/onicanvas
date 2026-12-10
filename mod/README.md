# ONI Canvas Recipe Dumper Mod

**English** · [简体中文](README.zh-CN.md)

This directory contains a lightweight *Oxygen Not Included* Harmony mod (`OniCanvasDumper`) that exports structured runtime game data and UI icons from your local game installation for use with ONI Canvas data converters.

> **Do not commit** compiled binaries (`mod/bin/`, `mod/obj/`) or dumped game data/icons to Git.

## Prerequisites

- A legally owned local installation of *Oxygen Not Included*
- [.NET SDK](https://dotnet.microsoft.com/download) capable of targeting `netstandard2.1`

## 1. Build the mod

`OniCanvasDumper.csproj` references Unity and ONI assemblies from the game's `Managed/` directory. Set the `ONI_GAME_MANAGED` environment variable (or pass `-p:GameManaged=...`) to match your OS and Steam library location:

- **macOS (default Steam path):**
  ```sh
  export ONI_GAME_MANAGED="$HOME/Library/Application Support/Steam/steamapps/common/OxygenNotIncluded/OxygenNotIncluded.app/Contents/Resources/Data/Managed"
  dotnet build mod/OniCanvasDumper.csproj -c Release -o mod/bin
  ```
- **Windows (PowerShell, default Steam path):**
  ```powershell
  $env:ONI_GAME_MANAGED = "C:\Program Files (x86)\Steam\steamapps\common\OxygenNotIncluded\OxygenNotIncluded_Data\Managed"
  dotnet build mod/OniCanvasDumper.csproj -c Release -o mod/bin
  ```
- **Linux (default Steam path):**
  ```sh
  export ONI_GAME_MANAGED="$HOME/.local/share/Steam/steamapps/common/OxygenNotIncluded/OxygenNotIncluded_Data/Managed"
  dotnet build mod/OniCanvasDumper.csproj -c Release -o mod/bin
  ```

## 2. Deploy as a local Dev mod

Copy these three files into ONI's `mods/Dev/OniCanvasDumper/` folder:

- `mod/bin/OniCanvasDumper.dll`
- `mod/mod.yaml`
- `mod/mod_info.yaml`

Typical `mods/Dev/OniCanvasDumper` locations:

- **macOS:** `$HOME/Library/Application Support/unity.Klei.Oxygen Not Included/mods/Dev/OniCanvasDumper`
- **Windows:** `%USERPROFILE%\Documents\Klei\OxygenNotIncluded\mods\Dev\OniCanvasDumper`
- **Linux:** `$HOME/.config/unity3d/Klei/Oxygen Not Included/mods/Dev/OniCanvasDumper`

> macOS users with Homebrew .NET installed at `/opt/homebrew/opt/dotnet/libexec` can also inspect or run the convenience script [`mod/build-and-deploy.sh`](build-and-deploy.sh).

## 3. Run the game and collect output

1. Launch *Oxygen Not Included*, open **Mods**, enable **ONI-Canvas Recipe Dumper**, and restart when prompted.
2. Once the game reaches the main menu (`MainMenu.OnSpawn`), the mod automatically writes structured JSON files and PNG UI icons to `SpecialFolder.Personal/oni-canvas-dump`:
   - **macOS / Linux (Mono):** `~/oni-canvas-dump/`
   - **Windows:** `%USERPROFILE%\Documents\oni-canvas-dump\`
3. Exported files include:
   - `buildings.json`, `complex-recipes.json`, `elements.json`, `material-classes.json`
   - `critters.json`, `special-critters.json`, `plants.json`, `foods.json`
   - `geysers.json`, `equipment.json`, `diseases.json`, `rooms.json`
   - `duplicant-attributes.json`, `duplicant-biology.json`, `prefab-names.json`
   - `icons/*.png` (prefab UI sprites, skipping raw element droplets)

## 4. Feed the dump into ONI Canvas scripts

Copy the exported JSON files into `src/data/oni/dump/` and run the extraction scripts under `scripts/` (such as `scripts/extract-oni-data.mjs`, `scripts/extract-names.mjs`, `scripts/extract-recipes.mjs`, `scripts/extract-entities.mjs`, and `scripts/enrich-creatures.mjs`) according to [`DATA_SOURCES.md`](../DATA_SOURCES.md). Keep raw icon dumps and game DLLs out of pull requests unless properly reviewed under [`THIRD_PARTY_ASSETS.md`](../THIRD_PARTY_ASSETS.md).

## Optional: `mod/inspect/`

`mod/inspect/` is a small standalone .NET reflection helper used during maintenance to inspect internal ONI class field names directly from `Assembly-CSharp.dll`.
