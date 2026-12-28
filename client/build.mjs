import { readFileSync, readdirSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { brotliDecompressSync } from 'node:zlib';

const root = dirname(fileURLToPath(import.meta.url));
const sourceDir = join(root, 'source');
const parts = readdirSync(sourceDir).filter(name => /^part-\d+\.txt$/.test(name)).sort();
if (!parts.length) throw new Error('No compressed HTML source chunks found.');
const encoded = parts.map(name => readFileSync(join(sourceDir, name), 'utf8').trim()).join('');
const compressed = Buffer.from(encoded, 'base64');
const html = brotliDecompressSync(compressed);
const outputDir = join(root, 'dist');
mkdirSync(outputDir, { recursive: true });
writeFileSync(join(outputDir, 'index.html'), html);
console.log(`Built index.html (${html.length} bytes)`);
