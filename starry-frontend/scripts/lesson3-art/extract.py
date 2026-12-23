"""把三本样书里的插画取出来, 按出现的顺序编号。用法: extract.py 输出目录"""
import sys, os, re, base64, hashlib
out = sys.argv[1]; books = os.path.join(os.path.dirname(os.path.abspath(__file__)), '../../public/picturebook')
for book in ['race', 'color', 'dino']:
    t = open(os.path.join(books, book, 'template.html'), encoding='utf8').read(); seen = set(); os.makedirs(os.path.join(out, book), exist_ok=True)
    for m in re.finditer(r'data:image/(png|jpeg|webp|jpg);base64,([A-Za-z0-9+/=]+)', t):
        b = base64.b64decode(m.group(2)); h = hashlib.md5(b).hexdigest()
        if h not in seen: seen.add(h); open(os.path.join(out, book, f'{len(seen):02d}.{m.group(1)}'), 'wb').write(b)
    print(book, len(seen))
