#!/usr/bin/env bash
# 编译 dump mod 并部署到 ONI 的 Dev mods 目录。
set -euo pipefail

export DOTNET_ROOT="/opt/homebrew/opt/dotnet/libexec"
HERE="$(cd "$(dirname "$0")" && pwd)"
DEST="$HOME/Library/Application Support/unity.Klei.Oxygen Not Included/mods/Dev/OniCanvasDumper"

echo "==> 编译"
dotnet build "$HERE/OniCanvasDumper.csproj" -c Release -o "$HERE/bin"

echo "==> 部署到 $DEST"
mkdir -p "$DEST"
cp "$HERE/bin/OniCanvasDumper.dll" "$DEST/"
cp "$HERE/mod.yaml" "$DEST/"
cp "$HERE/mod_info.yaml" "$DEST/"

echo "==> 完成。启动游戏到主菜单后，导出文件位于 ~/Documents/oni-canvas-dump/buildings.json"
