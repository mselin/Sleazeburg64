// SPDX-License-Identifier: GPL-2.0-or-later
// Tests of tools/same-places.mjs, which must notice anything that moved between two builds, and must not take two
// files it could not read for two builds alike.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { moved } from './same-places.mjs';

test('what moved between two builds is named, and what the packing itself changes is not', () => {
  const build = { start: 0x0810, 'car.move': 0x9000, file_end: 0xc000 };
  assert.deepEqual(moved(build, { ...build, file_end: 0xb000, packed_start: 0x4000, PACKED: 1 }), []);
  assert.deepEqual(moved(build, { ...build, 'car.move': 0x9001 }), ['car.move']);
  assert.deepEqual(moved(build, { ...build, extra: 1 }), ['extra'], 'in the packed build only');
  assert.deepEqual(moved({ ...build, extra: 1 }, build), ['extra'], 'in the unpacked build only');
});

test('files with no labels in them are refused, not found alike', () => {
  assert.throws(() => moved({}, {}), /no labels/);
});
