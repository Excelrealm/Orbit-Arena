import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.join(__dirname, 'data');
const DICT_PATH = path.join(DATA_DIR, 'dictionary.txt');
const CUSTOM_PATH = path.join(DATA_DIR, 'custom-words.txt');

const MIN_WORD_LEN = 2;
const MAX_WORD_LEN = 15;
const ALPHA_RE = /^[a-z]+$/;

// Small built-in fallback so the game still runs before the dictionary is
// downloaded. The console warning makes this obvious — it is not meant for
// production play.
const FALLBACK_RAW = `
a i an as at be by do go he if in is it me my no of on or so to up us we
all and ant any are arm art ask ate bad bag ban bar bat bay bed bee bet big
bin bit bow box boy bud bug bun bus but buy cab can cap car cat cod cop cot
cow cry cub cup cut dad dam day den did die dig dim din dip dog dot dry due
dug ear eat egg end era eye fan far fat fed fee few fig fin fir fit fix fly
foe fog for fox fry fun fur gag gap gas gel gem get gig got gum gun gut guy
gym had ham has hat hay hem hen her hew hid him hip his hit hog hop hot how
hub hug hum hut ice icy ill ink inn ion ire jag jam jar jaw jay jet jig job
jog jot joy jug jut key kid kin kit lab lad lag lap law lay led leg let lid
lie lip lit lob log lop lot low lug mad man map mar mat may men met mid mix
mob mod mom mop mow mud mug mum nab nag nap net new nib nil nip nit nod nor
not now nun nut oak oar oat odd ode off oil old one orb ore our out owl own
pad pal pan par pat paw pay pea peg pen pep per pet pie pig pin pit ply pod
pop pot pry pub pug pun pup put rag ram ran rap rat raw ray red rib rid rig
rim rip rob rod roe rot row rub rug rum run rut sad sag sap sat saw say sea
see set sew she shy sin sip sir sit ski sky sly sob sod son sop sow soy spa
spy sty sub sue sum sun sup tab tag tan tap tar tax tea ten the tie tin tip
toe ton too top tot tow toy try tub tug two use van vat vet vex via vie vow
wad wag war was wax way web wed wet who why wig win wit woe wok won woo wow
yak yam yap yes yet you zap zen zip zoo zoe hana
`;

/**
 * Parse a word list text file.
 *  - Strips everything after `#` on each line (comments).
 *  - Lowercases and filters to 2–15 letters, a–z only.
 *  - When allowDeny is true, lines starting with `-` are marked as denials
 *    (used only for custom-words.txt).
 */
function parseWords(raw, { allowDeny = false } = {}) {
  const entries = [];

  for (const rawLine of raw.split(/\r?\n/)) {
    const line = rawLine.split('#')[0].trim();
    if (!line) continue;

    let deny = false;
    let word = line;

    if (allowDeny && word.startsWith('-')) {
      deny = true;
      word = word.slice(1).trim();
    }

    word = word.toLowerCase();

    if (word.length < MIN_WORD_LEN || word.length > MAX_WORD_LEN) continue;
    if (!ALPHA_RE.test(word)) continue;

    entries.push({ word, deny });
  }

  return entries;
}

function loadDictionary() {
  const set = new Set();

  if (fs.existsSync(DICT_PATH)) {
    const raw = fs.readFileSync(DICT_PATH, 'utf8');
    for (const { word } of parseWords(raw)) set.add(word);

    console.log(
      `[dictionary] loaded ${set.size.toLocaleString()} words from ${path.basename(DICT_PATH)}`
    );

    if (set.size < 50_000) {
      console.warn(
        '[dictionary] fewer than 50k words — file may be incomplete. ' +
        'Run: npm run fetch-dictionary'
      );
    }
  } else {
    console.warn(`[dictionary] ${DICT_PATH} not found — using a tiny built-in fallback.`);
    console.warn('[dictionary] Run: npm run fetch-dictionary (one time)');
    for (const { word } of parseWords(FALLBACK_RAW)) set.add(word);
  }

  if (fs.existsSync(CUSTOM_PATH)) {
    const raw = fs.readFileSync(CUSTOM_PATH, 'utf8');
    let added = 0;
    let removed = 0;

    for (const { word, deny } of parseWords(raw, { allowDeny: true })) {
      if (deny) {
        if (set.delete(word)) removed++;
      } else if (!set.has(word)) {
        set.add(word);
        added++;
      }
    }

    if (added || removed) {
      console.log(`[dictionary] custom-words.txt: +${added} added, -${removed} removed`);
    }
  }

  return set;
}

export const WORDS = loadDictionary();
export const DICTIONARY_SIZE = WORDS.size;

export const TILE_DISTRIBUTION = [
  ['A', 9, 1], ['B', 2, 3], ['C', 2, 3], ['D', 4, 2], ['E', 12, 1],
  ['F', 2, 4], ['G', 3, 2], ['H', 2, 4], ['I', 9, 1], ['J', 1, 8],
  ['K', 1, 5], ['L', 4, 1], ['M', 2, 3], ['N', 6, 1], ['O', 8, 1],
  ['P', 2, 3], ['Q', 1, 10], ['R', 6, 1], ['S', 4, 1], ['T', 6, 1],
  ['U', 4, 1], ['V', 2, 4], ['W', 2, 4], ['X', 1, 8], ['Y', 2, 4],
  ['Z', 1, 10], ['', 2, 0], // blanks
];

export const LETTER_VALUES = Object.fromEntries(
  TILE_DISTRIBUTION.filter(([l]) => l).map(([l, , v]) => [l, v])
);