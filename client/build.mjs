import { readFileSync, readdirSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { brotliDecompressSync } from 'node:zlib';

const root = dirname(fileURLToPath(import.meta.url));
const sourceDir = join(root, 'source');
const names = readdirSync(sourceDir).filter(name => /^part-\\d+\\.txt$/.test(name)).sort();
const candidates = [];
if (names.length) candidates.push(['joined parts', names.map(name => readFileSync(join(sourceDir, name), 'utf8').trim()).join('')]);
try { candidates.push(['game-00 backup', readFileSync(join(sourceDir, 'game-00.txt'), 'utf8').trim()]); } catch {}
let html;
const errors = [];
for (const [label, encoded] of candidates) {
  try {
    html = brotliDecompressSync(Buffer.from(encoded, 'base64'));
    console.log('Recovered HTML from ' + label);
    break;
  } catch (error) { errors.push(label + ': ' + error.message); }
}
if (!html) throw new Error('No valid compressed game payload. ' + errors.join(' | '));
const outputDir = join(root, 'dist');
mkdirSync(outputDir, { recursive: true });
writeFileSync(join(outputDir, 'index.html'), html);
console.log('Built index.html (' + html.length + ' bytes)');
