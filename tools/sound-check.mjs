#!/usr/bin/env node
// SPDX-License-Identifier: GPL-2.0-or-later
// Whether a recording from the emulator has sound in it, for tools/music-test.sh: a tune that was never started
// records as well as one that plays.
//
//   tools/sound-check.mjs <recording.wav>
//
// says how long the sound is and how loud, and fails if it is silent. Whether it sounds right takes ears.
import { readFileSync } from 'node:fs';

const file = process.argv[2];
const wav = readFileSync(file);
const at = wav.indexOf('data') + 8; // the samples, 16 bits each, after the chunk's name and length
let low = 32767, high = -32768;
for (let i = at; i + 1 < wav.length; i += 2) {
  const v = wav.readInt16LE(i);
  low = Math.min(low, v);
  high = Math.max(high, v);
}
if (!(high - low > 1000)) { // (a program with no tune records as a flat line)
  console.error(`${file} is silent`);
  process.exit(1);
}
const seconds = ((wav.length - at) / 2 / wav.readUInt32LE(24) / wav.readUInt16LE(22)).toFixed(1);
console.log(`ok: ${file} (${seconds} s of sound, peak to peak ${high - low})`);
