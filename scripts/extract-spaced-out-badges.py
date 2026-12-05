from pathlib import Path
import argparse

import UnityPy
from PIL import Image


parser = argparse.ArgumentParser(
    description='Extract the localized Spaced Out! logos used by the in-app DLC scope badge.',
)
parser.add_argument(
    '--game-data',
    type=Path,
    required=True,
    help='OxygenNotIncluded.app/Contents/Resources/Data directory',
)
args = parser.parse_args()

root = Path(__file__).resolve().parents[1]
source = args.game_data / 'sharedassets0.assets'
output = root / 'public/oni-icons/ui/dlc'
output.mkdir(parents=True, exist_ok=True)

targets = {
    'expansion1_logo': 'spaced-out-en.png',
    'expansion1_logo_cn': 'spaced-out-zh.png',
}
found: set[str] = set()
environment = UnityPy.load(str(source))

for obj in environment.objects:
    if obj.type.name != 'Sprite':
        continue
    sprite = obj.read()
    filename = targets.get(sprite.m_Name)
    if filename is None:
        continue
    image = sprite.image.convert('RGBA')
    alpha_bounds = image.getchannel('A').getbbox()
    if alpha_bounds:
        image = image.crop(alpha_bounds)
    image.thumbnail((320, 240), Image.Resampling.LANCZOS)
    image.save(output / filename, optimize=True)
    found.add(sprite.m_Name)
    print(sprite.m_Name, image.size, output / filename)

missing = targets.keys() - found
if missing:
    raise SystemExit(f'Missing sprites: {", ".join(sorted(missing))}')
