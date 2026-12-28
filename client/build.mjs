import { readFileSync, readdirSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { brotliDecompressSync } from 'node:zlib';

const root = dirname(fileURLToPath(import.meta.url));
const sourceDir = join(root, 'source');
const parts = readdirSync(sourceDir)
  .filter(name => name.startsWith('live-') && name.endsWith('.txt'))
  .sort((a, b) => Number(a.slice(5, -4)) - Number(b.slice(5, -4)));

if (parts.length !== 6) {
  throw new Error('Expected six restored game payload parts; found ' + parts.length + ': ' + parts.join(', '));
}

const encoded = parts.map(name => readFileSync(join(sourceDir, name), 'utf8').trim()).join('');
const html = brotliDecompressSync(Buffer.from(encoded, 'base64'));
const outputDir = join(root, 'dist');
mkdirSync(outputDir, { recursive: true });
writeFileSync(join(outputDir, 'index.html'), html);
console.log('Built restored game (' + html.length + ' bytes) from ' + parts.length + ' payload parts');
