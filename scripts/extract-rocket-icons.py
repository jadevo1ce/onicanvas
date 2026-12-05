from pathlib import Path
import argparse,re,struct,UnityPy,json
from PIL import Image
parser=argparse.ArgumentParser(description='Extract the 32 SO rocket UI sprites from installed Unity assets; requires UnityPy and Pillow.')
parser.add_argument('--game-data',type=Path,required=True,help='OxygenNotIncluded Data directory')
args=parser.parse_args()
root=Path(__file__).resolve().parents[1]
source=root/'output/rocket-research/decompiled'
game=args.game_data
ids=re.findall(r'"id": "([^"]+)"',(root/'src/data/rocketCatalog.ts').read_text())
assets={}
for identifier in ids:
 records=json.loads((root/'docs/research/rocketry/modules-static-data.json').read_text())['buildings']
 record=next((r for r in records if r['id']==identifier),{})
 text=(source/(record.get('config_class',identifier+'Config')+'.cs')).read_text()
 anim=re.search(r'"([^"]+)_kanim"',text)
 if anim:assets[identifier]=anim.group(1)
needed=set(assets.values());builds={};textures={}
for f in [game/'StreamingAssets/expansion1_bundle',game/'StreamingAssets/dlc3_bundle',game/'resources.assets',game/'sharedassets0.assets']:
 env=UnityPy.load(str(f))
 for o in env.objects:
  if o.type.name not in ('TextAsset','Texture2D'):continue
  d=o.read();name=d.m_Name
  if o.type.name=='TextAsset' and name.endswith('_build') and name[:-6] in needed:
   value=d.m_Script
   builds[name[:-6]]=value.encode('utf-8','surrogateescape') if isinstance(value,str) else bytes(value)
  elif o.type.name=='Texture2D' and any(name.startswith(base+'_') for base in needed):textures[name]=d.image
 del env
 print('indexed',f.name,len(builds),len(textures),flush=True)
def frames(buf):
 o=4
 def i():
  nonlocal o
  v=struct.unpack_from('<i',buf,o)[0];o+=4;return v
 def f():
  nonlocal o
  v=struct.unpack_from('<f',buf,o)[0];o+=4;return v
 def st():
  nonlocal o
  n=i();v=buf[o:o+n].decode('ascii');o+=n;return v
 version=i();n=i();i();st();syms=[]
 for _ in range(n):
  h=i()
  if version>9:i()
  i();i();fc=i();fs=[]
  for _ in range(fc):
   frame=i();i();atlas=i()
   for _ in range(4):f()
   fs.append((frame,atlas,f(),f(),f(),f()))
  syms.append((h,fs))
 hashes={}
 for _ in range(i()):
  h=i();hashes[h]=st()
 return [(hashes.get(h,str(h)),fs) for h,fs in syms]
missing=[];sizes={}
for identifier,base in assets.items():
 if base not in builds:missing.append(identifier);continue
 choices=[]
 for name,fs in frames(builds[base]):
  for frame,atlas,x1,y1,x2,y2 in fs:
   image=textures.get(base+'_'+str(atlas))
   if image is None:continue
   w,h=image.size;box=(round(x1*w),round(y1*h),round(x2*w),round(y2*h))
   if box[2]<=box[0] or box[3]<=box[1]:continue
   score=(2 if name=='ui' else 1 if name=='place' else 0,frame==0,(box[2]-box[0])*(box[3]-box[1]))
   choices.append((score,image,box,name))
 if not choices:missing.append(identifier);continue
 _,image,box,name=max(choices,key=lambda c:c[0]);crop=image.crop(box);bbox=crop.getbbox()
 if bbox:crop=crop.crop(bbox)
 crop.thumbnail((128,128));crop.save(root/'public/oni-icons'/f'{identifier}.png')
 sizes[identifier]={'width':crop.width,'height':crop.height}
 print(identifier,name,crop.size,flush=True)
print('missing',missing)
if not missing:
 (root/'src/data/rocketIconSizes.json').write_text(json.dumps(sizes,indent=2)+'\n')
