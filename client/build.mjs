import { readFileSync, readdirSync, mkdirSync, writeFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { brotliDecompressSync } from 'node:zlib';
import { Script } from 'node:vm';

function validateHtml(html) {
  const scripts = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)]
    .filter(match => !/\btype\s*=\s*["']importmap["']/i.test(match[1]))
    .map(match => match[2]);
  if (!scripts.length) throw new Error('Game HTML has no inline JavaScript.');
  scripts.forEach((source, index) => new Script(source, { filename: 'game-inline-' + index + '.js' }));
  const ids = [...html.matchAll(/\bid=["']([^"']+)["']/g)].map(match => match[1]);
  const duplicates = ids.filter((id, index) => ids.indexOf(id) !== index);
  if (duplicates.length) throw new Error('Duplicate HTML id(s): ' + [...new Set(duplicates)].join(', '));
  const idSet = new Set(ids);
  const used = [...html.matchAll(/\$\(["']([^"']+)["']\)/g)].map(match => match[1]);
  const missing = [...new Set(used.filter(id => !idSet.has(id)))];
  if (missing.length) throw new Error('JavaScript references missing element id(s): ' + missing.join(', '));
  console.log('Validated ' + scripts.length + ' inline script(s), ' + idSet.size + ' unique HTML ids.');
}

const root = dirname(fileURLToPath(import.meta.url));
const sourceDir = join(root, 'source');
const outputDir = join(root, 'dist');
mkdirSync(outputDir, { recursive: true });
const rawGame = join(sourceDir, 'game.html');
if (existsSync(rawGame)) {
  const html = readFileSync(rawGame, 'utf8');
  validateHtml(html);
  writeFileSync(join(outputDir, 'index.html'), html);
  console.log('Built online game (' + Buffer.byteLength(html, 'utf8') + ' bytes) from source/game.html');
} else {
  const parts = readdirSync(sourceDir)
    .filter(name => name.startsWith('live-') && name.endsWith('.txt'))
    .sort((a, b) => Number(a.slice(5, -4)) - Number(b.slice(5, -4)));

  if (parts.length !== 6) {
    throw new Error('Expected six restored game payload parts; found ' + parts.length + ': ' + parts.join(', '));
  }

  const encoded = parts.map(name => readFileSync(join(sourceDir, name), 'utf8').trim()).join('');
  const html = brotliDecompressSync(Buffer.from(encoded, 'base64'));
  const decodedHtml = html.toString('utf8');
  validateHtml(decodedHtml);
  writeFileSync(join(outputDir, 'index.html'), decodedHtml);
  console.log('Built restored game (' + html.length + ' bytes) from ' + parts.length + ' payload parts');
}

const modelSourceDir = join(root, 'assets', 'models');
if (existsSync(modelSourceDir)) {
  const modelFiles = readdirSync(modelSourceDir).filter(name => name.endsWith('.glb.b64'));
  if (modelFiles.length) {
    const publishedModels = join(outputDir, 'assets', 'models');
    mkdirSync(publishedModels, { recursive: true });
    for (const name of modelFiles) {
      const encoded = readFileSync(join(modelSourceDir, name), 'utf8').trim();
      writeFileSync(join(publishedModels, name.slice(0, -4)), Buffer.from(encoded, 'base64'));
    }
    console.log('Published ' + modelFiles.length + ' GLB model asset(s).');
  }
}
