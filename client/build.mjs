import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { brotliDecompressSync } from 'node:zlib';

const root = dirname(fileURLToPath(import.meta.url));
const encodedPath = join(root, 'site.html.br.b64');
const outputDir = join(root, 'dist');
mkdirSync(outputDir, { recursive: true });
const compressed = Buffer.from(readFileSync(encodedPath, 'utf8').trim(), 'base64');
const html = brotliDecompressSync(compressed);
writeFileSync(join(outputDir, 'index.html'), html);
console.log(`Built index.html (${html.length} bytes)`);
