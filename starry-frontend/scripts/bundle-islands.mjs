// Compile src/islands/main.js with esbuild into public/islands/preview.js,
// and build the standalone single-file offline preview HTML.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const esbuild = require('../node_modules/esbuild');

const frontendRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const entry = path.join(frontendRoot, 'src/islands/main.js');
const builtJs = path.join(frontendRoot, 'public/islands/preview.js');

await esbuild.build({
  entryPoints: [entry],
  outfile: builtJs,
  bundle: true,
  format: 'iife',
  target: ['es2022'],
  minify: true,
  charset: 'utf8',
  legalComments: 'none'
});

const root = new URL('../public/', import.meta.url);
const output = new URL('../../output/', import.meta.url);
const target = new URL('星启-学科群岛-离线版.html', output);
const read = name => readFile(new URL(name, root), 'utf8');

async function inlineAssets(text, prefix) {
  const matches = text.matchAll(/(?:src=|href=|url\()"([^"]+\.(?:webp|png))"/g);
  for (const rel of new Set(Array.from(matches, match => match[1]))) {
    const type = rel.split('.').at(-1);
    const bytes = await readFile(new URL(prefix + rel, root));
    text = text.replaceAll('"' + rel + '"', '"data:image/' + type + ';base64,' + bytes.toString('base64') + '"');
  }
  return text;
}

const page = (await read('islands.html'))
  .replace(/^\s*<link rel="preload".+$/gm, '')
  .replace('  <script defer src="./islands/preview.js"></script>', '');
const html = await inlineAssets(page, '');
const mapCss = await inlineAssets(await read('islands/map.css'), 'islands/');
const labsCss = await inlineAssets(await read('islands/labs.css'), 'islands/');
const script = (await read('islands/preview.js')).replace(/<\/script>/gi, '<\\/script>');

const bundled = html
  .replace('<link rel="stylesheet" href="./islands/map.css">', () => '<style>\n' + mapCss + '\n</style>')
  .replace('<link rel="stylesheet" href="./islands/labs.css">', () => '<style>\n' + labsCss + '\n</style>')
  .replace('</body>', () => '<script>\n' + script + '\n</script>\n</body>');

const staticParts = html
  .replace('<link rel="stylesheet" href="./islands/map.css">', () => '<style>\n' + mapCss + '\n</style>')
  .replace('<link rel="stylesheet" href="./islands/labs.css">', () => '<style>\n' + labsCss + '\n</style>');
const extMatch = staticParts.match(/(?:src|href)="\.\/[^"]*"|url\("(?!data:)[^"]*"/);
if (extMatch) {
  throw new Error('Unexpected external dependency in bundled islands HTML/CSS: ' + extMatch[0]);
}
if (/<!--[\s\S]*?<script/i.test(script)) {
  throw new Error('Unsafe comment/script sequence inside bundled script');
}

await mkdir(output, { recursive: true });
await writeFile(target, bundled);
console.log(fileURLToPath(target), Buffer.byteLength(bundled), 'bytes');
