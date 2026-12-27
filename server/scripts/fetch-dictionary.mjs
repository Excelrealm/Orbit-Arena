import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.resolve(__dirname, '../src/games/data');
const OUT_PATH = path.join(DATA_DIR, 'dictionary.txt');

const MIN_LEN = 2;
const MAX_LEN = 15;
const ALPHA_RE = /^[a-z]+$/;

// ENABLE1 is the primary source. Wordnik's list is only a fallback if the
// raw GitHub URL is unavailable.
const SOURCES = [
  {
    name: 'ENABLE1',
    url: 'https://raw.githubusercontent.com/dolph/dictionary/master/enable1.txt',
  },
  {
    name: 'Wordnik wordlist (fallback)',
    url: 'https://raw.githubusercontent.com/wordnik/wordlist/main/wordlist-20210729.txt',
  },
];

async function download() {
  fs.mkdirSync(DATA_DIR, { recursive: true });

  let lastError;
  for (const source of SOURCES) {
    try {
      console.log(`Downloading ${source.name} …`);
      const res = await fetch(source.url);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);

      const raw = await res.text();
      const kept = [];
      const seen = new Set();

      for (const line of raw.split(/\r?\n/)) {
        const w = line.trim().toLowerCase();
        if (w.length < MIN_LEN || w.length > MAX_LEN) continue;
        if (!ALPHA_RE.test(w)) continue;
        if (seen.has(w)) continue;
        seen.add(w);
        kept.push(w);
      }

      if (kept.length < 20_000) {
        throw new Error(`only ${kept.length} usable words — looks incomplete`);
      }

      fs.writeFileSync(OUT_PATH, kept.join('\n') + '\n', 'utf8');
      console.log(`Wrote ${kept.length.toLocaleString()} words → ${OUT_PATH}`);
      return;
    } catch (err) {
      lastError = err;
      console.warn(`  ${source.name} failed: ${err.message}`);
    }
  }

  throw lastError || new Error('All dictionary sources failed.');
}

download().catch((err) => {
  console.error(`Dictionary download failed: ${err.message}`);
  process.exit(1);
});