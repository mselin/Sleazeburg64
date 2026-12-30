// SPDX-License-Identifier: GPL-2.0-or-later
// Tests of tools/pack.mjs: that what it packs unpacks to the same bytes, and that the stream is the one its opening
// describes, byte for byte. The 6502's unpacker is held to the same in tests/e2e/pack.test.mjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pack, unpack } from './pack.mjs';

const same = (bytes) => assert.deepEqual([...unpack(pack(bytes))], [...bytes]);

test('packing unpacks to the same bytes: empty, one byte, runs, and long stretches of nothing alike', () => {
  same(new Uint8Array(0));
  same(Uint8Array.of(42));
  same(new Uint8Array(1000).fill(7)); // a copy that overlaps what it copies, over and over
  let seed = 1;
  const random = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) >>> 23;
  same(Uint8Array.from({ length: 5000 }, random)); // literal runs past 128
  same(Uint8Array.from({ length: 70000 }, (_, i) => (i % 300 < 150 ? random() : i & 255))); // further back than 32767
});

test('the token stream: 128 bytes as they are at most, 3 to 129 copied, how far back in one byte or two, and $ff to end', () => {
  const packed = pack(Uint8Array.from({ length: 200 }, (_, i) => (i * 7919) & 255));
  assert.equal(packed[0], 127, 'the first 128 as they are');
  assert.equal(packed[packed.length - 1], 0xff);
  const runs = pack(new Uint8Array(300).fill(9));
  // One byte as it is, then copies of 129 from one back, then the rest.
  assert.deepEqual([...runs.subarray(0, 8)], [0, 9, 0xfe, 1, 0xfe, 1, 0xa6, 1]);
  // Four bytes again: from 127 back one byte says so, and from 128 two, the high one first with its bit 7 set.
  const again = (back) => [...pack(Uint8Array.from({ length: back + 4 }, (_, i) => i % back))].slice(-5);
  assert.deepEqual(again(127), [125, 126, 0x81, 127, 0xff]);
  assert.deepEqual(again(128), [127, 0x81, 0x80, 128, 0xff]);
  assert.ok(pack(new Uint8Array(20000)).length < 500, 'nothing but zeroes packs small');
});

test('the shortest packing: no copy that costs more than the bytes as they are', () => {
  // Three bytes seen before, between bytes that are new: as a copy they would take three bytes, and a second run's
  // count another.
  const bytes = Uint8Array.of(1, 2, 3, 10, 11, 1, 2, 3, 12, 13);
  assert.deepEqual([...pack(bytes)], [bytes.length - 1, ...bytes, 0xff]);
});
