import { readFileSync, readdirSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { brotliDecompressSync } from 'node:zlib';

const root = dirname(fileURLToPath(import.meta.url));
const sourceDir = join(root, 'source');
const parts = readdirSync(sourceDir)
  .filter(name => /^live-\\d+\\.txt$/.test(name))
  .sort((a, b) => Number(a.match(/\\d+/)[0]) - Number(b.match(/\\d+/)[0]));

if (parts.length !== 6) {
  throw new Error('Expected six restored game payload parts; found ' + parts.length);
}

const encoded = parts.map(name => readFileSync(join(sourceDir, name), 'utf8').trim()).join('');
const html = brotliDecompressSync(Buffer.from(encoded, 'base64'));
const outputDir = join(root, 'dist');
mkdirSync(outputDir, { recursive: true });
writeFileSync(join(outputDir, 'index.html'), html);
console.log('Built restored game (' + html.length + ' bytes) from ' + parts.length + ' payload parts');
