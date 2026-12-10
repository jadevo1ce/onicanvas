# 缺氧计算画布数据导出模组（OniCanvasDumper）

[English](README.md) · **简体中文**

本目录包含一个轻量的《缺氧》Harmony 模组（`OniCanvasDumper`），用于从你本地安装的游戏中导出结构化运行时数据与 UI 图标，供 ONI Canvas 的数据转换脚本使用。

> **请勿提交**编译产物（`mod/bin/`、`mod/obj/`）或导出的游戏数据与图标到 Git 仓库。

## 环境准备

- 已正版安装的本地《缺氧》（*Oxygen Not Included*）游戏
- 支持编译 `netstandard2.1` 的 [.NET SDK](https://dotnet.microsoft.com/download)

## 1. 编译模组

`OniCanvasDumper.csproj` 会引用游戏 `Managed/` 目录下的 Unity 与 ONI 程序集。请按你的操作系统和 Steam 安装位置设置 `ONI_GAME_MANAGED` 环境变量（或通过 `-p:GameManaged=...` 传入）：

- **macOS（Steam 默认路径）：**
  ```sh
  export ONI_GAME_MANAGED="$HOME/Library/Application Support/Steam/steamapps/common/OxygenNotIncluded/OxygenNotIncluded.app/Contents/Resources/Data/Managed"
  dotnet build mod/OniCanvasDumper.csproj -c Release -o mod/bin
  ```
- **Windows（PowerShell，Steam 默认路径）：**
  ```powershell
  $env:ONI_GAME_MANAGED = "C:\Program Files (x86)\Steam\steamapps\common\OxygenNotIncluded\OxygenNotIncluded_Data\Managed"
  dotnet build mod/OniCanvasDumper.csproj -c Release -o mod/bin
  ```
- **Linux（Steam 默认路径）：**
  ```sh
  export ONI_GAME_MANAGED="$HOME/.local/share/Steam/steamapps/common/OxygenNotIncluded/OxygenNotIncluded_Data/Managed"
  dotnet build mod/OniCanvasDumper.csproj -c Release -o mod/bin
  ```

## 2. 部署到本地 Dev 模组目录

将以下三个文件复制到游戏的 `mods/Dev/OniCanvasDumper/` 目录：

- `mod/bin/OniCanvasDumper.dll`
- `mod/mod.yaml`
- `mod/mod_info.yaml`

各平台常见的 `mods/Dev/OniCanvasDumper` 路径：

- **macOS：** `$HOME/Library/Application Support/unity.Klei.Oxygen Not Included/mods/Dev/OniCanvasDumper`
- **Windows：** `%USERPROFILE%\Documents\Klei\OxygenNotIncluded\mods\Dev\OniCanvasDumper`
- **Linux：** `$HOME/.config/unity3d/Klei/Oxygen Not Included/mods/Dev/OniCanvasDumper`

> macOS 用户若通过 Homebrew 安装了 .NET（位于 `/opt/homebrew/opt/dotnet/libexec`），也可以参考或直接使用便捷脚本 [`mod/build-and-deploy.sh`](build-and-deploy.sh)。

## 3. 启动游戏并获取导出文件

1. 启动《缺氧》，进入「模组（Mods）」菜单，启用 **ONI-Canvas Recipe Dumper** 并按提示重启游戏。
2. 当游戏加载到主菜单（`MainMenu.OnSpawn`）时，模组会自动向 `SpecialFolder.Personal/oni-canvas-dump` 写入结构化 JSON 和 PNG 图标：
   - **macOS / Linux（Mono）：** `~/oni-canvas-dump/`
   - **Windows：** `%USERPROFILE%\Documents\oni-canvas-dump\`
3. 导出内容包括：
   - `buildings.json`、`complex-recipes.json`、`elements.json`、`material-classes.json`
   - `critters.json`、`special-critters.json`、`plants.json`、`foods.json`
   - `geysers.json`、`equipment.json`、`diseases.json`、`rooms.json`
   - `duplicant-attributes.json`、`duplicant-biology.json`、`prefab-names.json`
   - `icons/*.png`（物品/建筑等 Prefab 的 UI 图标，跳过基础元素液滴图标）

## 4. 配合仓库脚本更新数据目录

将导出的 JSON 文件放入 `src/data/oni/dump/`，再按 [`DATA_SOURCES.zh-CN.md`](../DATA_SOURCES.zh-CN.md) 的说明运行 `scripts/` 下的提取与补全脚本（例如 `scripts/extract-oni-data.mjs`、`scripts/extract-names.mjs`、`scripts/extract-recipes.mjs`、`scripts/extract-entities.mjs` 与 `scripts/enrich-creatures.mjs`）。请勿将游戏 DLL 或未经审慎核对的原始图标导出直接提交到 Pull Request，素材边界见 [`THIRD_PARTY_ASSETS.zh-CN.md`](../THIRD_PARTY_ASSETS.zh-CN.md)。

## 附：`mod/inspect/`

`mod/inspect/` 是一个轻量的独立 .NET 反射工具，维护期间用于直接检查游戏 `Assembly-CSharp.dll` 中的字段结构。
