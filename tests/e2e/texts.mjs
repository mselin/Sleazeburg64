// SPDX-License-Identifier: GPL-2.0-or-later
// The texts of src/words.asm, and both versions' check that the game shows each as it is written there.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { readPanel, screenText } from './game.mjs';
import { ROOT } from './vice.mjs';

/** The texts of a list in src/words.asm, in capitals as the screen has them: with Sleazeburg128's own, or not. */
function written(list, c128) {
  const [, both, own] = new RegExp(`^${list} +=(.*?)\\.\\. \\(C128 != 0 \\?(.*)`, 'm').exec(readFileSync(join(ROOT, 'src/words.asm'), 'utf8'));
  return [...(c128 ? both + own : both).matchAll(/"([^"]*)"|'([^']*)'/g)].map((m) => (m[1] ?? m[2]).toUpperCase());
}

/** Each message said (status.say) and read back from msg_buf; then each of row 2's (jobs.row2), from the panel. */
export async function everyText(vice, L, { c128 }) {
  await vice.runTo(L.ready);
  const { SP } = await vice.registers();
  const call = async (routine, x) => { // (with X, to come back to L.ready)
    await vice.write(0x100 + SP - 1, [(L.ready - 1) & 255, (L.ready - 1) >> 8]);
    for (const [r, v] of [['SP', SP - 2], ['X', x], ['PC', L[routine]]]) await vice.setRegister(r, v);
    await vice.runTo(L.ready);
  };
  const messages = written('MESSAGES', c128), rows = written('ROW_TEXTS', c128);
  assert.deepEqual([messages.length, rows.length], c128 ? [42, 12] : [40, 10], 'the texts there are');
  for (const [x, text] of messages.entries()) {
    await call('status.say', x);
    assert.equal(screenText(await vice.read(L.msg_buf, Math.max(40, text.length))).trimEnd(), text);
  }
  let at = 0;
  for (const text of rows) {
    await call('jobs.row2', at);
    assert.equal((await readPanel(vice))[1], text);
    at = (await vice.registers()).X; // (left past the text's last byte, where the next one starts)
  }
}
