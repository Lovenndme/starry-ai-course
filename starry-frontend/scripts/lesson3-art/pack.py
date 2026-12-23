"""把拆好的场景打成一个离线可用的 .js 素材包 (图片用 base64, 双击网页也能放): pack.py out目录 目标.js 包id 标题 场景…"""
import sys, os, io, json, base64; from PIL import Image
base, dst, pid, title, names = sys.argv[1], sys.argv[2], sys.argv[3], sys.argv[4], sys.argv[5:]
uri = lambda b: 'data:image/webp;base64,'+base64.b64encode(b).decode()
def enc(p, **k): f = io.BytesIO(); im = Image.open(p); im.save(f, 'WEBP', method=6, **k); return uri(f.getvalue())
scenes = {}
for n in names:
    d = os.path.join(base, n); m = json.load(open(d+'/meta.json', encoding='utf8')); m['id'] = n
    m['bg'] = enc(d+'/bg.webp', quality=78); m['src'] = enc(d+'/orig.webp', quality=68)
    for a in m['actors']:
        a['img'] = uri(open(f'{d}/{a["id"]}.webp', 'rb').read())
        if 'shut' in a: a['lids'] = [uri(open(f'{d}/{a["id"]}.shut{i}.webp', 'rb').read()) for i in (0, 1)]
    scenes[n] = m
os.makedirs(os.path.dirname(dst), exist_ok=True)
open(dst, 'w', encoding='utf8', newline='\n').write('/* 第 3 课素材包，由 scripts/lesson3-art/pack.py 生成，不要手改 */\n(self.StarryStagePacks=self.StarryStagePacks||[]).push('+json.dumps(dict(id=pid, title=title, scenes=scenes), ensure_ascii=False, separators=(',', ':'))+');\nself.StarryStage&&self.StarryStage.registerPack();\n')
print(dst, round(os.path.getsize(dst)/1e6, 2), 'MB', {k: len(v['actors']) for k, v in scenes.items()})
