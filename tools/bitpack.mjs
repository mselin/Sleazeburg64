// SPDX-License-Identifier: GPL-2.0-or-later
// Packs Sleazeburg128's part for RAM bank 1 (src/c128.asm, from BANK1_AT to bank1_top) tighter than
// tools/pack.mjs's byte tokens do: counts and flags go in bits, so short copies and short counts cost little.
// to_bank1's bank1_unpack (src/c128.asm) unpacks it in bank 1 before the game starts; the Commodore 64's program
// and everything else that tools/pack.mjs packs stay as they are.
//
// The packed stream mixes whole bytes (bytes as they are, and the low byte of how far back a copy reaches) with
// bytes of bits, read top bit first. The unpacker takes the next byte of the stream for bits at the moment it has
// none left, so the packer puts each byte of bits at the place in the stream that moment comes.
//
// A count n (1 to 65535) in bits: for each bit of n after its top one, from the top, a 1 and then that bit; then
// a 0. So 1 is 0, 2 is 100, 3 is 110, 4 is 10100.
//
// Tokens, one after another:
//   0, a count n, then n bytes as they are. A copy follows, with no 1 before it.
//   1, a count (far - 1 >> 8) + 1, a byte (far - 1) & 255, a count len - 1: copy len bytes (2 or more) from far
//      bytes back (1 to 65280; a copy may run on into what it copies).
//   1, a count 256: the end. (As with a copy, there is no 1 straight after bytes as they are.)
//
// Usage: node tools/bitpack.mjs <program.prg> <labels.txt> <packed.bin> <from> <to>
//   packs the program's bytes from the label <from> up to <to>, as the labels file (64tass -l) gives them.
import { readFileSync, writeFileSync } from 'node:fs';
import { readLabelFile, region } from './pack.mjs';

const FAR = 65280, LONGEST = 65535, END = 256, TRIES = 1024;

/** How many bits the count n takes. */
const bits = (n) => 2 * (31 - Math.clz32(n)) + 1;
/** What a copy from far bytes back costs in bits, but for its length: the count of the high part and the byte. */
const farBits = (far) => bits(((far - 1) >> 8) + 1) + 8;

/** The best packing of bytes into the stream above: the fewest bits, worked out over every place. */
export function bitpack(bytes) {
  const n = bytes.length;
  // At each place: the fewest bits to get there with the last token bytes as they are (lit), or a copy or nothing
  // yet (cop); and how (from where, and for a copy from which kind of token and how far back).
  const lit = new Float64Array(n + 1).fill(Infinity), cop = new Float64Array(n + 1).fill(Infinity);
  const litFrom = new Int32Array(n + 1), copFrom = new Int32Array(n + 1), copFar = new Int32Array(n + 1);
  const copAfterLit = new Uint8Array(n + 1);
  // The least of cop[i] - 8i up to each place: no run of bytes as they are from further back can do better.
  const least = new Float64Array(n + 1);
  const heads = new Map(), chain = new Int32Array(n).fill(-1);
  const key = (i) => bytes[i] | (bytes[i + 1] << 8);
  cop[0] = 0;
  for (let i = 0; i <= n; i++) {
    // Bytes as they are, ending here: after a copy (or at the start), from the nearest place back first.
    for (let from = i - 1; from >= 0 && i - from <= LONGEST; from--) {
      if (least[from] + 8 * i + 2 >= lit[i]) break;
      const c = cop[from] + 1 + bits(i - from) + 8 * (i - from);
      if (c < lit[i]) [lit[i], litFrom[i]] = [c, from];
    }
    least[i] = Math.min(i ? least[i - 1] : Infinity, cop[i] - 8 * i);
    if (i + 2 > n) continue;
    // Copies from here: the nearest place back first, and only lengths longer than a nearer one gave.
    const afterLit = lit[i] <= cop[i] + 1, base = afterLit ? lit[i] : cop[i] + 1;
    let longest = 1;
    for (let j = heads.get(key(i)) ?? -1, tries = 0; j >= 0 && i - j <= FAR && tries < TRIES; j = chain[j], tries++) {
      if (bytes[j + longest] !== bytes[i + longest]) continue;
      let len = 0;
      while (i + len < n && len < LONGEST && bytes[j + len] === bytes[i + len]) len++;
      if (len <= longest) continue;
      const c0 = base + farBits(i - j);
      for (let l = longest + 1; l <= len; l++) {
        const c = c0 + bits(l - 1);
        if (c < cop[i + l]) [cop[i + l], copFrom[i + l], copFar[i + l], copAfterLit[i + l]] = [c, i, i - j, afterLit ? 1 : 0];
      }
      longest = len;
      if (i + len === n || len === LONGEST) break;
    }
    chain[i] = heads.get(key(i)) ?? -1;
    heads.set(key(i), i);
  }
  // Back from the end to the start, then write the tokens out in order.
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
  const out = [];
  let bitsAt = -1, used = 8;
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
  for (const t of tokens.reverse()) {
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

/** Unpack the stream: what bank1_unpack does, in JavaScript, for the tests. */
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

if (import.meta.url === `file://${process.argv[1]}`) {
  const [prgPath, labelPath, outPath, from, to] = process.argv.slice(2);
  const labels = readLabelFile(labelPath);
  if (labels[from] === undefined || labels[to] === undefined) throw new Error(`${labelPath}: no ${from} or ${to}`);
  const bytes = region(readFileSync(prgPath), labels[from], labels[to]);
  const packed = bitpack(bytes);
  const back = bitunpack(packed);
  if (back.length !== bytes.length || back.some((b, k) => b !== bytes[k])) throw new Error('packing does not unpack to the same bytes');
  writeFileSync(outPath, packed);
  console.log(`bitpack: ${bytes.length} bytes from $${labels[from].toString(16)} to ${packed.length}`);
}
