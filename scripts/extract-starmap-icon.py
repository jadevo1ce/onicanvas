"""Compose a starmap icon from the game's space background and hex sprites."""
import argparse
from pathlib import Path

import UnityPy
from PIL import Image, ImageEnhance

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('--game-data', type=Path, required=True, help='OxygenNotIncluded Data directory')
args = parser.parse_args()
destination = Path(__file__).resolve().parents[1] / 'public/oni-icons/ui/starmap/hex.png'
assets = UnityPy.load(str(args.game_data / 'sharedassets0.assets'))
sprites = {}
for obj in assets.objects:
    if obj.type.name != 'Sprite':
        continue
    sprite = obj.read()
    if sprite.m_Name not in ('hex', 'hex_fill', 'space_bg'):
        continue
    sprites[sprite.m_Name] = sprite.image.convert('RGBA')
    if len(sprites) == 3:
        break
if len(sprites) != 3:
    raise SystemExit('The starmap hex/background sprites were not found in sharedassets0.assets')

outline, fill = sprites['hex'], sprites['hex_fill']
if outline.size != fill.size:
    raise SystemExit('The starmap outline and fill have different dimensions')

# Crop a native nebula/star patch instead of shrinking the entire 2048 px sky.
# Relative coordinates keep the same composition if the source is rescaled.
space = sprites['space_bg']
crop = tuple(round(value * size) for value, size in zip(
    (1095 / 2048, 230 / 1024, 1324 / 2048, 486 / 1024),
    (space.width, space.height, space.width, space.height),
))
background = space.crop(crop).resize(outline.size, Image.Resampling.LANCZOS)
background = ImageEnhance.Brightness(background).enhance(1.35)
background.putalpha(fill.getchannel('A'))
border = Image.new('RGBA', outline.size, '#9093ad')
border.putalpha(outline.getchannel('A'))
icon = Image.alpha_composite(background, border)
icon.thumbnail((128, 128), Image.Resampling.LANCZOS)
destination.parent.mkdir(parents=True, exist_ok=True)
icon.save(destination)
print(f'space_bg crop {crop} + hex + hex_fill -> {destination} {icon.size}')
