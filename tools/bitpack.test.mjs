// SPDX-License-Identifier: GPL-2.0-or-later
// Tests of tools/bitpack.mjs: that what it packs unpacks to the same bytes, that the stream is the one its opening
// describes, worked out bit by bit here, and that it is worth having beside tools/pack.mjs. The 6502's unpacker is
// held to it in tests/e2e/c128.test.mjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bitpack, bitunpack } from './bitpack.mjs';
import { pack } from './pack.mjs';

const same = (bytes) => assert.deepEqual([...bitunpack(bitpack(bytes))], [...bytes]);

test('bit packing unpacks to the same bytes: empty, one byte, runs, nothing alike, and far back', () => {
  same(new Uint8Array(0));
  same(Uint8Array.of(42));
  same(Uint8Array.of(1, 2));
  same(new Uint8Array(1000).fill(7)); // a copy that runs on into what it copies
  same(new Uint8Array(70000).fill(3)); // longer than the longest copy
  let seed = 1;
  const random = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) >>> 23;
  same(Uint8Array.from({ length: 5000 }, random)); // bytes as they are, many at once
  // Further back than 65280:
  same(Uint8Array.from({ length: 70000 }, (_, i) => (i % 300 < 150 ? random() : i & 255)));
  const text = new TextEncoder().encode('GAGGLE CAM: THIS INCIDENT IS LOGGED! GAGGLE CAM DOWN. THE GEESE APPROVE.');
  same(Uint8Array.from({ length: 3000 }, (_, i) => (i % 7 ? text[i % text.length] : random())));
});

test('the stream: counts in bits, bytes as they are and far\'s low byte whole, and a count of 256 to end', () => {
  // Nothing: a 1, then 256 (1 and 0 for each of its 8 bits after the top one, then 0): 18 bits, three bytes.
  assert.deepEqual([...bitpack(new Uint8Array(0))], [0b11010101, 0b01010101, 0b00000000]);
  // One byte: 0, a count 1 (0), the byte; then the end with no 1 before it, 17 bits: six in the first byte of
  // bits, the rest in two more after the 42.
  assert.deepEqual([...bitpack(Uint8Array.of(42))], [0b00101010, 42, 0b10101010, 0b10000000]);
  // Five 9s: one as it is (0, count 1: 0, the 9), then a copy of 4 from 1 back (no 1 before it, count 1: 0,
  // the byte 0, count 3: 110), then the end's 1 and its count's first bit, all in the first byte of bits.
  const five = bitpack(new Uint8Array(5).fill(9));
  assert.deepEqual([...five.subarray(0, 3)], [0b00011011, 9, 0]);
});

test('bank 1\'s kind of bytes pack smaller this way than with tools/pack.mjs\'s byte tokens', () => {
  let seed = 7;
  const random = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) >>> 23;
  // Code-like: short stretches seen before, near and far, among bytes as they are.
  const bytes = [];
  while (bytes.length < 20000) {
    if (bytes.length > 64 && random() < 160) {
      const far = 1 + (random() % 64) * (random() < 128 ? 1 : 40), len = 2 + (random() & 7);
      for (let k = 0; k < len; k++) bytes.push(bytes[bytes.length - far]);
    } else bytes.push(random() & 63);
  }
  const data = Uint8Array.from(bytes);
  same(data);
  assert.ok(bitpack(data).length < pack(data).length * 0.9, `${bitpack(data).length} against ${pack(data).length}`);
});
