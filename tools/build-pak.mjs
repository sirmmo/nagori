#!/usr/bin/env node
// Builds dist/nagori-art.pak and dist/pak.json from GuttyKreum's bought packs (The Japan
// Collection: Portraits and Icons), as tools/art.json lists them. Run it on a machine that has the
// packs:
//
//   node tools/build-pak.mjs                  # HUMBLE defaults to /srv/games/assets/humble
//   HUMBLE=/path/to/humble node tools/build-pak.mjs
//
// Their terms allow use inside a game but forbid redistribution and extraction, so:
//  - nothing from them is ever committed (dist/ is in .gitignore; tools/check-staged.sh refuses it);
//  - nothing is served as a plain file: the pak is deflated and scrambled (js/pak.js).
// Published games load it from https://packs.fantasymaps.org/nagori/ (copy dist/ there; the page's
// <meta name="nagori-pak-base"> says where). Without the packs the script writes a pak.json with no
// pak, and the game draws its stand-ins (js/art.js). Works with Node 16 or newer, no dependencies.

import { readFileSync, writeFileSync, mkdirSync, existsSync, rmSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';
import { packRaw, pakFrom } from '../js/pak.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const HUMBLE = process.env.HUMBLE || '/srv/games/assets/humble';
const OUT = join(ROOT, 'dist');
const PORTRAITS = 'GuttyKreum_Portraitsv1/Portraits/transparent_bg';
const ICONS = 'GuttyKreum_TheJapanCollection_Icons/Individual_Icons_48x48';
const PACKS = [
  { test: PORTRAITS, name: 'The Japan Collection: Portraits', author: 'GuttyKreum' },
  { test: ICONS, name: 'The Japan Collection: Icons', author: 'GuttyKreum' },
];

function main() {
  mkdirSync(OUT, { recursive: true });
  const index = { built: new Date().toISOString(), art: null, packs: [] };
  const spec = JSON.parse(readFileSync(join(ROOT, 'tools/art.json'), 'utf8'));
  const files = [];
  const add = (name, rel) => {
    const p = join(HUMBLE, rel);
    if (existsSync(p)) files.push({ name, type: 'image/png', bytes: readFileSync(p) });
    else console.warn(`  (missing ${rel}: ${name} keeps its stand-in)`);
  };
  for (const [k, face] of Object.entries(spec.portraits)) add(`portrait/${k}`, `${PORTRAITS}/${face}_transparent.png`);
  for (const [k, n] of Object.entries(spec.icons)) add(`icon/${k}`, `${ICONS}/GuttyKreum_JapanCollection_Icons_${String(n).padStart(3, '0')}.png`);
  index.packs = PACKS.filter((p) => existsSync(join(HUMBLE, p.test))).map(({ name, author }) => ({ name, author }));
  if (!files.length) {
    rmSync(join(OUT, 'nagori-art.pak'), { force: true });
    writeFileSync(join(OUT, 'pak.json'), JSON.stringify(index, null, 1) + '\n');
    console.log(`No packs at ${HUMBLE}: wrote dist/pak.json without a pak. The game draws its stand-ins.`);
    return;
  }
  const raw = packRaw(files);
  const pak = Buffer.from(pakFrom(zlib.deflateSync(raw, { level: 9 }), raw.length));
  writeFileSync(join(OUT, 'nagori-art.pak'), pak);
  index.art = { file: 'nagori-art.pak', entries: files.length, bytes: pak.length };
  writeFileSync(join(OUT, 'pak.json'), JSON.stringify(index, null, 1) + '\n');
  console.log(`dist/nagori-art.pak: ${files.length} images, ${(pak.length / 1024).toFixed(0)} KB`);
}

main();
