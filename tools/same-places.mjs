#!/usr/bin/env node
// SPDX-License-Identifier: GPL-2.0-or-later
// Whether two builds of the game put everything in the same place. tools/build-game.sh assembles the game
// twice, once as it runs and once carrying part of that packed, and what was packed only fits the program
// around it if nothing moved in between.
//
//   tools/same-places.mjs <labels.txt> <labels.txt>
//
// takes the two builds' files of 64tass labels, the unpacked one's first. It names what moved, the first ten, and
// fails if anything did.
import { fileURLToPath } from 'node:url';
import { readLabelFile } from './pack.mjs';

// What only the packed build has, and where its file ends, which is what the packing is for.
const OF_THE_PACKING = /^(packed_|PACK|file_end)/;

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [unpacked, packed] = process.argv.slice(2).map(readLabelFile);
  const names = moved(unpacked, packed);
  if (names.length) {
    console.error('same-places: the packed build puts things in other places than the build that was packed');
    for (const name of names.slice(0, 10)) console.error(`  ${name}: ${unpacked[name]}, then ${packed[name]}`);
    process.exit(1);
  }
}

/** The labels that differ between the builds, or are in one of them only. */
export function moved(unpacked, packed) {
  // Two files that could not be read are alike too: a comparison of nothing must not pass.
  if (!Object.keys(unpacked).length) throw new Error('no labels in the unpacked build\'s file');
  const names = new Set([...Object.keys(unpacked), ...Object.keys(packed)]);
  return [...names].filter((name) => !OF_THE_PACKING.test(name) && unpacked[name] !== packed[name]);
}
