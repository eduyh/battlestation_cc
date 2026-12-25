import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const OUT_DIR = path.join(ROOT_DIR, 'docs');

function copyDirRecursive(src, dest) {
  fs.mkdirSync(dest, { recursive: true });
  let count = 0;
  let bytes = 0;
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, entry.name);
    const d = path.join(dest, entry.name);
    if (entry.isDirectory()) {
      const sub = copyDirRecursive(s, d);
      count += sub.count;
      bytes += sub.bytes;
    } else if (entry.isFile()) {
      fs.copyFileSync(s, d);
      count++;
      bytes += fs.statSync(d).size;
    }
  }
  return { count, bytes };
}

fs.rmSync(OUT_DIR, { recursive: true, force: true });
fs.mkdirSync(OUT_DIR, { recursive: true });

let totalFiles = 0;
let totalBytes = 0;
const add = (r) => { totalFiles += r.count; totalBytes += r.bytes; };

add(copyDirRecursive(path.join(ROOT_DIR, 'public'), OUT_DIR));
add(copyDirRecursive(path.join(ROOT_DIR, 'shared'), path.join(OUT_DIR, 'shared')));
add(copyDirRecursive(path.join(ROOT_DIR, 'games'), path.join(OUT_DIR, 'games')));
add(copyDirRecursive(path.join(ROOT_DIR, 'server', 'sim'), path.join(OUT_DIR, 'server', 'sim')));

const threeDest = path.join(OUT_DIR, 'vendor', 'three', 'build');
fs.mkdirSync(threeDest, { recursive: true });
for (const fname of ['three.module.js', 'three.core.js']) {
  const src = path.join(ROOT_DIR, 'node_modules', 'three', 'build', fname);
  const dst = path.join(threeDest, fname);
  fs.copyFileSync(src, dst);
  totalFiles++;
  totalBytes += fs.statSync(dst).size;
}

fs.writeFileSync(path.join(OUT_DIR, '.nojekyll'), '');
totalFiles++;

console.log(`Built GitHub Pages bundle at ${OUT_DIR}`);
console.log(`Files: ${totalFiles}, Total size: ${(totalBytes / 1024 / 1024).toFixed(2)} MB`);
