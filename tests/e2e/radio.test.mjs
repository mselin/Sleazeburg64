// SPDX-License-Identifier: GPL-2.0-or-later
// End-to-end tests of the car radio (src/radio.asm) against its model (tools/radio.mjs's Radio), by itself. In the
// game it is radio-game.test.mjs's, and Sleazeburg128's radio radio128.test.mjs's.
//
// The program here is one made for the test. It plays the car radio's tune with the SID's registers in RAM, so that
// what it writes can be read back, and with what the radio reads of the game (the raster, the player on foot, the
// siren, the helicopter, Big Honk) in RAM too, set frame by frame from a list the test writes. It keeps, frame by
// frame, those registers and the radio's variables, and how many cycles it took (CIA 1's timer, with the screen off).
//
// Every frame, through the tune twice, on foot, near the bottom interrupt and with the game's sounds on its voices,
// must be the model's; and no frame through the whole tune may take more than tools/radio.mjs's MOST, which its SKIP
// is worked out from.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT } from './vice.mjs';
import { OUT, assemble, withProgram } from './game.mjs';
import { BOTTOM, MOST, RESTORE, Radio, SKIP, VAR_LIST, compileRadio } from '../../tools/radio.mjs';
import { parseTune } from '../../tools/tune.mjs';

// ---------- the program that plays it ----------

const BATCH = 128; // frames the program keeps before the test reads them
const BUFFER = 0x6000;
const INPUTS = 0x5c00; // what the radio reads of the game, for each frame of a batch (IN bytes)
const IN = 7;
const HONK_AD = /^VOICE_AD\s*=\s*\$([0-9a-f]+)/m.exec(readFileSync(join(ROOT, 'src/honk.asm'), 'utf8'))[1];
const SOURCE = `${OUT}/radio/plays.asm`; // (not radio.asm: it would include itself)
mkdirSync(join(ROOT, OUT, 'radio'), { recursive: true });
writeFileSync(join(ROOT, SOURCE), `; Made by tests/e2e/radio.test.mjs.
SID             = shadow                ; the SID's registers, in RAM
VIC_CTRL1       = ctrl1                 ; and the raster
VIC_RASTER      = raster
WITH_HONK       = true
CIA1            = $dc00
OUT             = $fb                   ; where the next frame is kept
IN              = $fd                   ; and what the game has for the next
BATCH           = ${BATCH}
VARS            = radio.s_sr + 3 - radio.tick

                * = $0801
                .word (+), 2026
                .null $9e, format("%d", start)
+               .word 0

start           sei
                lda #$0b                ; the screen off: no bad lines, so the timer counts the radio's cycles alone
                sta $d011
                lda #8                  ; voice 1's pulse width $0800, as police.asm's init sets it
                sta SID + 3
                jsr radio.init
ready           jmp next_batch          ; (the test writes the first batch's inputs here)
next_batch      lda #<${BUFFER}         ; a frame: what the radio has written, then its variables
                sta OUT
                lda #>${BUFFER}
                sta OUT + 1
                lda #<${INPUTS}
                sta IN
                lda #>${INPUTS}
                sta IN + 1
                lda #BATCH
                sta count
each            ldy #0
-               lda shadow,y
                sta (OUT),y
                iny
                cpy #25
                bne -
                ldx #0
-               lda radio.tick,x
                sta (OUT),y
                iny
                inx
                cpx #VARS
                bne -
                lda cycles              ; and how long the frame before took
                sta (OUT),y
                iny
                lda cycles + 1
                sta (OUT),y
                iny
                tya
                clc
                adc OUT
                sta OUT
                bcc +
                inc OUT + 1
+               ldy #0                  ; the game, for the next frame
                lda (IN),y
                sta raster
                iny
                lda (IN),y
                sta ctrl1
                iny
                lda (IN),y
                sta foot.on
                iny
                lda (IN),y
                sta police.wail
                iny
                lda (IN),y
                sta police.tone
                iny
                lda (IN),y
                sta police.hook
                iny
                lda (IN),y
                sta honk.flap
                lda IN
                clc
                adc #${IN}
                sta IN
                bcc +
                inc IN + 1
+               lda #$ff                ; CIA 1's timer A counts the radio's cycles down from $ffff
                sta CIA1 + 4
                sta CIA1 + 5
                lda #$11                ; (loaded and started: its last cycle is the first counted)
                sta CIA1 + 14
                jmp radio.frame
main_loop       lda #0                  ; (stopped as this is written)
                sta CIA1 + 14
                lda CIA1 + 4
                sta cycles
                lda CIA1 + 5
                sta cycles + 1
                dec count
                beq kept
                jmp each
kept            jmp next_batch          ; (the test reads them here)

count           .byte 0
cycles          .word $ffff
shadow          .fill 25
raster          .byte 0
ctrl1           .byte 0
foot            .block
on              .byte 0
                .bend
police          .block
wail            .byte 0
tone            .byte 0
hook            .byte $60               ; (an rts, or a jmp while the helicopter is about)
                .bend
honk            .block
flap            .byte 0
VOICE_AD        = $${HONK_AD}
                .bend
status          .block                  ; (radio.idle's: the panel's row 3, not run here)
PANEL           = $0400
ROW3            = 80
fund
row3_colour
spaces          rts
                .bend
LIGHT_BLUE      = 14

                .dsection once_sq
                .dsection radio_code
                .align 256
                .dsection radio_data
                .include "radio.asm"
`);

const program = assemble('radio/plays', { source: SOURCE });
const L = program.labels;
const NAMES = VAR_LIST.map(([name]) => name).filter((name) => name !== 'shift'); // (shift is scratch)
const SNAP = 25 + VAR_LIST.reduce((n, [, size]) => n + size, 0) + 2; // (and the cycles the frame before took)
const compiled = compileRadio(parseTune(readFileSync(join(ROOT, 'music/neon-mile.txt'), 'utf8')));
const ROUND = compiled.steps.after * compiled.speed;

// ---------- the program and the model, compared ----------

/** The model's state, as the program keeps it, but for the player's scratch byte. */
function modelState(r) {
  const state = { sid: r.sid.slice() };
  for (const name of NAMES) state[name] = [r[name]].flat();
  return state;
}

/** The program's, from a frame it kept. */
function kept(bytes) {
  const state = { sid: [...bytes.subarray(0, 25)] };
  for (const [name, size] of VAR_LIST) {
    const at = 25 + L[`radio.${name}`] - L['radio.tick'];
    if (name !== 'shift') state[name] = [...bytes.subarray(at, at + size)];
  }
  return state;
}

/**
 * What the game is doing, frame by frame: stretches of a few frames to a few dozen, each with the raster at
 * a line where the main loop may end (most often clear of the bottom interrupt), the player now and then on
 * foot, and the siren, the helicopter and Big Honk now and then on their voices. The same every run.
 */
function game(frames) {
  let seed = 172;
  const random = (n) => {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    return (seed >> 8) % n;
  };
  const LINES = [0, 100, 213, BOTTOM - SKIP - 1, BOTTOM - SKIP, 240, BOTTOM - 1, BOTTOM, 255, 256, 300, 311];
  const out = [];
  while (out.length < frames) {
    const raster = random(4) ? LINES[random(LINES.length)] : random(312);
    const foot = random(10) === 0, busy = [random(6) === 0, random(6) === 0, random(6) === 0];
    const siren = busy[0] ? [random(2) ? 1 + random(255) : 0, 1 + random(2)] : [0, 0];
    if (busy[0] && random(2)) siren.reverse();
    const bytes = [raster & 255, ((raster >> 1) & 0x80) | 0x1b, foot ? 1 : 0, ...siren, busy[1] ? 0x4c : 0x60, busy[2] ? 1 + random(255) : 0];
    const one = { raster, foot, busy, bytes };
    for (let n = 1 + random(40); n && out.length < frames; n--) out.push(one);
  }
  return out;
}

test('the car radio plays its tune as the model does, every frame, twice through, with all the game does', () =>
  withProgram(program.prg, async (vice) => {
    const frames = Math.ceil((3.2 * ROUND) / BATCH) * BATCH;
    const inputs = game(frames);
    const model = new Radio(compiled);
    let played = 0, heard = 0, held = 0;
    await vice.runTo(L.ready);
    for (let f = 0; f < frames; f += BATCH) {
      await vice.write(INPUTS, inputs.slice(f, f + BATCH).flatMap((i) => i.bytes));
      await vice.runTo(L.kept);
      const batch = await vice.read(BUFFER, BATCH * SNAP);
      for (let i = 0; i < BATCH; i++) {
        if (f + i) {
          const { raster, foot, busy } = inputs[f + i - 1];
          if (model.frame({ raster, foot, busy })) played += !foot;
          else held++;
        }
        const want = modelState(model), got = kept(batch.subarray(i * SNAP, (i + 1) * SNAP));
        assert.deepEqual(got, want, `after ${f + i} frames (the game then: ${JSON.stringify(inputs[Math.max(0, f + i - 1)])})`);
        heard |= want.sid[4] | want.sid[11] | want.sid[18];
      }
    }
    assert.ok(heard & 1, 'some gate on: the tune is not all silence');
    assert.ok(played >= 2 * ROUND, `the tune twice through: ${played} of ${2 * ROUND} frames`);
    assert.ok(held > 100, `held near the bottom interrupt: ${held} frames`);
    assert.equal(RESTORE[2][19], parseInt(HONK_AD, 16), 'Big Honk\'s envelope as src/honk.asm has it');
  }));

test(`the car radio takes at most ${MOST} cycles a frame, through the whole tune`, () =>
  withProgram(program.prg, async (vice) => {
    // In a car, nothing else on the SID, far from the bottom interrupt: every frame of a round, played.
    const frames = Math.ceil((ROUND + 1) / BATCH) * BATCH;
    const bytes = [0, 0x1b, 0, 0, 0, 0x60, 0];
    let most = 0, at = 0;
    await vice.runTo(L.ready);
    for (let f = 0; f < frames; f += BATCH) {
      await vice.write(INPUTS, Array.from({ length: BATCH }, () => bytes).flat());
      await vice.runTo(L.kept);
      const batch = await vice.read(BUFFER, BATCH * SNAP);
      for (let i = f ? 0 : 1; i < BATCH; i++) {
        const cycles = 0xffff - batch.readUInt16LE((i + 1) * SNAP - 2);
        if (cycles > most) [most, at] = [cycles, f + i];
      }
    }
    console.log(`the most: ${most} cycles, in frame ${at}`);
    assert.ok(most <= MOST, `${most} cycles in frame ${at}`);
    assert.ok(most > MOST / 2, `${most} cycles: the timer counts`);
  }));
