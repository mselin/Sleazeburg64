// SPDX-License-Identifier: GPL-2.0-or-later
// End-to-end tests of the music player (src/player.asm) against its model (tools/tune.mjs's Player).
//
// The program here is not the game but one made for the test. It plays the title page's tune with the SID's
// registers in RAM, so that what the player writes can be read back, and keeps, frame by frame, those registers and
// the player's variables. Every frame of the tune, through to its start again and once round its loop, must be the
// model's. The car radio's player is another: radio.test.mjs.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT } from './vice.mjs';
import { OUT, assemble, withProgram } from './game.mjs';
import { Player, VOICES, compile, parseTune } from '../../tools/tune.mjs';

// ---------- the program that plays it ----------

const BATCH = 128; // frames the program keeps before the test reads them
const BUFFER = 0x4000;
const SOURCE = `${OUT}/player/plays.asm`; // (not player.asm: it would include itself)
mkdirSync(join(ROOT, OUT, 'player'), { recursive: true });
writeFileSync(join(ROOT, SOURCE), `; Made by tests/e2e/player.test.mjs.
SID             = shadow                ; the SID's registers, in RAM
ZP              = $fb                   ; (two bytes: the player's)
OUT             = $fd                   ; where the next frame is kept
BATCH           = ${BATCH}
SNAP            = 25 + music.vars_end - music.vars

                * = $0801
                .word (+), 2026
                .null $9e, format("%d", start)
+               .word 0

start           sei
                jsr music.init
next_batch      lda #<${BUFFER}         ; a frame: what the player has written, then its variables
                sta OUT
                lda #>${BUFFER}
                sta OUT + 1
                lda #BATCH
                sta count
each            ldy #0
-               lda shadow,y
                sta (OUT),y
                iny
                cpy #25
                bne -
                ldx #0
-               lda music.vars,x
                sta (OUT),y
                iny
                inx
                cpx #music.vars_end - music.vars
                bne -
                tya
                clc
                adc OUT
                sta OUT
                bcc +
                inc OUT + 1
+               jsr music.play
                dec count
                bne each
kept            jmp next_batch              ; (the test reads them here)

count           .byte 0
shadow          .fill 25

music           .block
                .include "player.asm"
                .include "song-sunset.inc"
                .bend
`);

const program = assemble('player/plays', { source: SOURCE });
const L = program.labels;
const VARS = L['music.vars'], SNAP = 25 + L['music.vars_end'] - VARS;
const compiled = compile(parseTune(readFileSync(join(ROOT, 'music/sunset.txt'), 'utf8')));

// ---------- the program and the model, compared ----------

/** The model's state, as the program keeps it, but for the player's scratch bytes. */
function modelState(p) {
  const state = { sid: p.sid.slice(), tick: p.tick, frame: p.frame };
  for (const name of ['opos', 'pat', 'ppos', 'trans', 'inst', 'dur', 'left', 'pnote', 'note', 'ins', 'wpos', 'gate'])
    state[name] = p[name].slice();
  state.pw = p.pw.slice();
  return state;
}

/** The program's, from a frame it kept. */
function kept(bytes) {
  const at = (name, n = 1) => [...bytes.subarray(25 + L[`music.${name}`] - VARS, 25 + L[`music.${name}`] - VARS + n)];
  const state = { sid: [...bytes.subarray(0, 25)], tick: at('tick')[0], frame: at('frame')[0] | (at('frame', 2)[1] << 8) };
  for (const name of ['opos', 'pat', 'ppos', 'trans', 'inst', 'dur', 'left', 'pnote', 'note', 'ins', 'wpos', 'gate'])
    state[name] = at(name, VOICES);
  const pwl = at('pwl', VOICES), pwh = at('pwh', VOICES);
  state.pw = pwl.map((lo, x) => (pwh[x] << 8) | lo);
  return state;
}

test('the player plays the title page tune as the model does, every frame, from its start to once round its loop', () =>
  withProgram(program.prg, async (vice) => {
    const frames = (compiled.steps.before + 2 * compiled.steps.after) * compiled.speed + BATCH;
    const model = new Player(compiled);
    let heard = 0;
    for (let f = 0; f < frames; f += BATCH) {
      await vice.runTo(L.kept);
      const batch = await vice.read(BUFFER, BATCH * SNAP);
      for (let i = 0; i < BATCH; i++) {
        if (f + i) model.play();
        const want = modelState(model), got = kept(batch.subarray(i * SNAP, (i + 1) * SNAP));
        assert.deepEqual(got, want, `after ${f + i} frames`);
        heard |= want.sid[4] | want.sid[11] | want.sid[18];
      }
    }
    assert.ok(heard & 1, 'some gate on: the tune is not all silence');
  }));
