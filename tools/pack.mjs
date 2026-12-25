// SPDX-License-Identifier: GPL-2.0-or-later
// Packs the part of the game that waits after the character set and tiles in the program file: the city map, the
// code that start copies up and the passers-by's frames (src/waiting.asm; PACKED in src/main.asm). start unpacks it
// in place (unpack in src/main.asm) before anything else, so the rest of the program never knows.
//
//   node tools/pack.mjs <program.prg> <labels.txt> <packed.bin> [<from> <to>]
//
// packs the program's bytes from city_map up to program_end, as the labels file (64tass -l) gives them; or from the
// label <from> up to <to>. tools/build-game.sh runs it between assembling the game as it runs and assembling it again
// around what was packed. tools/picture.mjs packs the title pictures the same way.
//
// The packed stream is a run of tokens:
//
//   $00-$7f  n + 1 bytes as they are follow;
//   $80-$fe  copy n - $80 + 3 bytes (3 to 129) from earlier in what has been unpacked: the two bytes after
//            the token say how far back, low byte first;
//   $ff      the end.
//
// Sleazeburg128's bank 1 has a tighter packing of its own, tools/bitpack.mjs, which shares this module's command
// line and its last part: reading a program file and its labels.
import { readFileSync, writeFileSync } from 'node:fs';

/**
 * The command line, for this packer and tools/bitpack.mjs's: packs what is between two labels of a program file,
 * and refuses to write it if it does not unpack to the same bytes.
 */
export function packProgram(name, { packer, unpacker }, [prgPath, labelPath, outPath, from, to]) {
  const labels = readLabelFile(labelPath);
  if (labels[from] === undefined || labels[to] === undefined) throw new Error(`${labelPath}: no ${from} or ${to}`);
  const bytes = region(readFileSync(prgPath), labels[from], labels[to]);
  const packed = packer(bytes);
  const back = unpacker(packed);
  if (back.length !== bytes.length || back.some((b, k) => b !== bytes[k]))
    throw new Error('packing does not unpack to the same bytes');
  writeFileSync(outPath, packed);
  console.log(`${name}: ${bytes.length} bytes from $${labels[from].toString(16)} to ${packed.length}`);
}

// ---------- packing ----------
// At each place, the longest stretch that was there before becomes a copy, if it is MIN bytes or more, as a copy's
// token takes three itself; else the byte goes as it is.

const MIN = 3, MAX = 129, FAR = 0xffff;
const TRIES = 256; // how many places are looked at for the longest copy, the nearest first

/** Pack bytes into the token stream described above. */
export function pack(bytes) {
  const out = [], places = placesIn(bytes);
  let literal = [];
  const flush = () => {
    for (let i = 0; i < literal.length; i += 128) {
      const run = literal.slice(i, i + 128);
      out.push(run.length - 1, ...run);
    }
    literal = [];
  };
  let i = 0;
  while (i < bytes.length) {
    const { length, from } = places.longest(i);
    if (length >= MIN) {
      flush();
      const back = i - from;
      out.push(0x80 + length - MIN, back & 255, back >> 8);
    } else literal.push(bytes[i]);
    for (const next = i + Math.max(length, 1); i < next; i++) places.remember(i);
  }
  flush();
  out.push(0xff);
  return Uint8Array.from(out);
}

/**
 * The places gone through so far, to copy from: remember(i) adds one, and longest(i) is the longest stretch that is
 * the same at i and at one of them, { length, from }, or length 0. They are found by their first MIN bytes: the
 * newest place with those, and before each place the one with the same.
 */
function placesIn(bytes) {
  const newest = new Map(), before = new Int32Array(bytes.length).fill(-1);
  const key = (i) => bytes[i] | (bytes[i + 1] << 8) | (bytes[i + 2] << 16);
  const atEnd = (i) => i + MIN > bytes.length; // (too near it to have a key, or a copy)
  return {
    remember(i) {
      if (atEnd(i)) return;
      before[i] = newest.get(key(i)) ?? -1;
      newest.set(key(i), i);
    },
    longest(i) {
      let best = { length: 0, from: 0 };
      if (atEnd(i)) return best;
      let j = newest.get(key(i)) ?? -1;
      for (let tries = 0; j >= 0 && i - j <= FAR && tries < TRIES && best.length < MAX; tries++) {
        const length = alike(bytes, j, i, MAX);
        if (length > best.length) best = { length, from: j };
        j = before[j];
      }
      return best;
    },
  };
}

/** How many bytes are the same from `earlier` on as from `i` on: `most`, or to the end, at most. */
export function alike(bytes, earlier, i, most) {
  let n = 0;
  while (n < most && i + n < bytes.length && bytes[earlier + n] === bytes[i + n]) n++;
  return n;
}

/** Unpack a token stream: what start does, in JavaScript, for the tests and to check what was packed. */
export function unpack(packed) {
  const out = [];
  for (let at = 0; ; ) {
    const t = packed[at++];
    if (t === 0xff) return Uint8Array.from(out);
    if (t < 0x80) for (let n = t + 1; n > 0; n--) out.push(packed[at++]);
    else {
      const back = packed[at] | (packed[at + 1] << 8);
      at += 2;
      for (let n = t - 0x80 + MIN; n > 0; n--) out.push(out[out.length - back]);
    }
  }
}

// ---------- program files and their labels ----------

/** The labels a 64tass labels file (-l) gives, by name: addresses in hex, and what is worked out in decimal. */
export function readLabelFile(path) {
  const labels = {};
  for (const line of readFileSync(path, 'utf8').split('\n')) {
    const m = line.match(/^([A-Za-z_][\w.]*)\s*=\s*(?:\$([0-9a-fA-F]+)|(\d+))\s*$/);
    if (m) labels[m[1]] = m[2] !== undefined ? parseInt(m[2], 16) : Number(m[3]);
  }
  return labels;
}

/** The bytes of a program file (load address first) from address `from` up to `to`. */
export function region(prg, from, to) {
  const load = prg[0] | (prg[1] << 8);
  return prg.subarray(2 + from - load, 2 + to - load);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const [prg, labels, out, from = 'city_map', to = 'program_end'] = process.argv.slice(2);
  packProgram('pack', { packer: pack, unpacker: unpack }, [prg, labels, out, from, to]);
}
