// SPDX-License-Identifier: GPL-2.0-or-later
// Packs Sleazeburg128's part for RAM bank 1 (src/c128.asm, from BANK1_AT to bank1_top) tighter than
// tools/pack.mjs's byte tokens do: counts and flags go in bits, so short copies and short counts cost little.
// to_bank1's bank1_unpack (src/c128.asm) unpacks it in bank 1 before the game starts; the Commodore 64's program
// and everything else that tools/pack.mjs packs stay as they are.
//
//   node tools/bitpack.mjs <program.prg> <labels.txt> <packed.bin> <from> <to>
//
// packs the program's bytes from the label <from> up to <to>, as the labels file (64tass -l) gives them.
// tools/build-c128.sh runs it.
//
// The packed stream mixes whole bytes (bytes as they are, and the low byte of how far back a copy reaches) with
// bytes of bits, read top bit first. The unpacker takes the next byte of the stream for bits at the moment it has
// none left, so the packer puts each byte of bits at the place in the stream that moment comes.
//
// A count n (1 to 65535) in bits: for each bit of n after its top one, from the top, a 1 and then that bit; then
// a 0. So 1 is 0, 2 is 100, 3 is 110, 4 is 10100.
//
// Tokens, one after another:
//
//   0, a count n, then n bytes as they are. A copy follows, with no 1 before it.
//   1, a count (far - 1 >> 8) + 1, a byte (far - 1) & 255, a count len - 1: copy len bytes (2 or more) from far
//      bytes back (1 to 65280; a copy may run on into what it copies).
//   1, a count 256: the end. (As with a copy, there is no 1 straight after bytes as they are.)
//
// How to read it: bitunpack, at the end, is the stream read back, and the shortest way to see it. bitpack works out
// which tokens to use (cheapest) and writes them (written).
import { alike, packProgram } from './pack.mjs';

const FAR = 65280, LONGEST = 65535, END = 256;
const TRIES = 1024; // how many places are looked at for copies from each, the nearest first

/** The best packing of bytes into the stream above: the fewest bits, worked out over every place. */
export function bitpack(bytes) {
  return written(bytes, cheapest(bytes));
}

// ---------- which tokens to use ----------
// Taking the longest copy at each place is not the best: a shorter one may leave the next copy at a better place.
// So this goes through the places from the start, and keeps for each the cheapest way there, in bits, from the
// cheapest ways to those before it. There are two for each place, as what comes next costs one bit less after bytes
// as they are: `lit`, the last token such bytes, and `cop`, a copy or nothing yet.

/** How many bits the count n takes. */
const bits = (n) => 2 * (31 - Math.clz32(n)) + 1;
/** What a copy from far bytes back costs in bits, but for its length: the count of the high part and the byte. */
const farBits = (far) => bits(((far - 1) >> 8) + 1) + 8;

/** The tokens of the cheapest packing, in order: { from, len } for bytes as they are, { from, len, far } a copy. */
function cheapest(bytes) {
  const n = bytes.length;
  const lit = new Float64Array(n + 1).fill(Infinity), cop = new Float64Array(n + 1).fill(Infinity);
  // How each was got to: from where, and for a copy how far back, and whether after bytes as they are.
  const litFrom = new Int32Array(n + 1), copFrom = new Int32Array(n + 1), copFar = new Int32Array(n + 1);
  const copAfterLit = new Uint8Array(n + 1);
  // The least of cop[i] - 8i up to each place: no run of bytes as they are from further back can do better.
  const least = new Float64Array(n + 1);

  // Bytes as they are, ending at i: after a copy (or at the start), from the nearest place back first.
  const endLiteral = (i) => {
    for (let from = i - 1; from >= 0 && i - from <= LONGEST; from--) {
      if (least[from] + 8 * i + 2 >= lit[i]) break;
      const c = cop[from] + 1 + bits(i - from) + 8 * (i - from);
      if (c < lit[i]) [lit[i], litFrom[i]] = [c, from];
    }
  };
  // A copy from i, from far bytes back, of each length from shortest to longest.
  const copy = (i, far, shortest, longest) => {
    const afterLit = lit[i] <= cop[i] + 1, base = (afterLit ? lit[i] : cop[i] + 1) + farBits(far);
    for (let len = shortest; len <= longest; len++) {
      const c = base + bits(len - 1), at = i + len;
      if (c < cop[at]) [cop[at], copFrom[at], copFar[at], copAfterLit[at]] = [c, i, far, afterLit ? 1 : 0];
    }
  };
  // Copies from i, of what is at places with the same two bytes: the nearest place back first, and only lengths
  // longer than a nearer one gave.
  const places = new Map(), before = new Int32Array(n).fill(-1);
  const startCopies = (i) => {
    const key = bytes[i] | (bytes[i + 1] << 8), nearest = places.get(key) ?? -1;
    let longest = 1;
    for (let j = nearest, tries = 0; j >= 0 && i - j <= FAR && tries < TRIES; j = before[j], tries++) {
      if (bytes[j + longest] !== bytes[i + longest]) continue;
      const len = alike(bytes, j, i, LONGEST);
      if (len <= longest) continue;
      copy(i, i - j, longest + 1, len);
      longest = len;
      if (i + len === n || len === LONGEST) break;
    }
    before[i] = nearest;
    places.set(key, i);
  };
  cop[0] = 0;
  for (let i = 0; i <= n; i++) {
    endLiteral(i);
    least[i] = Math.min(i ? least[i - 1] : Infinity, cop[i] - 8 * i);
    if (i + 2 <= n) startCopies(i);
  }

  // The cheapest way to the end, followed back to the start.
  const tokens = [];
  let at = n, isLit = lit[n] < cop[n] + 1;
  while (at > 0) {
    if (isLit) {
      tokens.push({ from: litFrom[at], len: at - litFrom[at] });
      at = litFrom[at];
      isLit = false;
    } else {
      tokens.push({ from: copFrom[at], len: at - copFrom[at], far: copFar[at] });
      [at, isLit] = [copFrom[at], copAfterLit[at] === 1];
    }
  }
  return tokens.reverse();
}

// ---------- the stream ----------

/** The tokens as the stream, with the end after them. */
function written(bytes, tokens) {
  const out = [];
  let bitsAt = -1, used = 8; // the byte of bits being filled, and how many of its bits are
  const bit = (b) => {
    if (used === 8) [bitsAt, used] = [out.push(0) - 1, 0];
    if (b) out[bitsAt] |= 0x80 >> used;
    used++;
  };
  const count = (v) => {
    for (let s = 30 - Math.clz32(v); s >= 0; s--) bit(1), bit((v >> s) & 1);
    bit(0);
  };
  let afterLit = false;
  for (const t of tokens) {
    if (t.far === undefined) {
      bit(0), count(t.len);
      for (let k = 0; k < t.len; k++) out.push(bytes[t.from + k]);
    } else {
      if (!afterLit) bit(1);
      count(((t.far - 1) >> 8) + 1), out.push((t.far - 1) & 255), count(t.len - 1);
    }
    afterLit = t.far === undefined;
  }
  if (!afterLit) bit(1);
  count(END);
  return Uint8Array.from(out);
}

/** Unpack the stream: what bank1_unpack does, in JavaScript, for the tests and to check what was packed. */
export function bitunpack(packed) {
  const out = [];
  let at = 0, held = 0, left = 0;
  const byte = () => packed[at++];
  const bit = () => {
    if (!left) [held, left] = [byte(), 8];
    return (held >> --left) & 1;
  };
  const count = () => {
    let v = 1;
    while (bit()) v = ((v << 1) | bit()) & 0xffff;
    return v;
  };
  for (let afterLit = false; ; ) {
    if (!afterLit && !bit()) {
      for (let k = count(); k > 0; k--) out.push(byte());
      afterLit = true;
      continue;
    }
    const high = count();
    if (high >= END) return Uint8Array.from(out);
    const far = (((high - 1) << 8) | byte()) + 1;
    for (let k = count() + 1; k > 0; k--) out.push(out[out.length - far]);
    afterLit = false;
  }
}

if (import.meta.url === `file://${process.argv[1]}`)
  packProgram('bitpack', { packer: bitpack, unpacker: bitunpack }, process.argv.slice(2));
