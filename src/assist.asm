; SPDX-License-Identifier: GPL-2.0-or-later
; Sleazeburg128's driver assistance on modern (the design's "Cursed driver assistance"), in RAM bank 1
; (src/bank1.asm includes it): anti-theft, which stops a car for good 10 to 25 seconds after the player takes
; it, lane assist, which now and then takes the wheel, and emergency braking (src/brakes.asm). The game's half
; is in src/dial.asm, with the bytes the two share, in the common RAM that both banks see (src/c128.asm).
; tests/e2e/assist-model.mjs is the model of this that the tests hold it to.
;
; frame runs once a frame, at the end of tunes.entry, in the bottom interrupt at 2 MHz: after a pass of the
; main loop (frame.fresh), and only on modern. It
;
; - rolls each new car's (src/dial.asm's fit marks it $7e, or $7f for a police car): every police car has
;   anti-theft, and one car in five else, 17 to 39 steps of 32 frames; lane assist one car in five that is not
;   a police car (bit 7); emergency braking one in four that is not (bit 6). The new car comes in
;   traffic.update and no one can take it before the next pass;
; - looks ahead of the player's car for emergency braking (src/brakes.asm), and has the GAGGLE cameras look for
;   the player (src/cams.asm);
; - counts the player's car down while they drive it, in the steps of the tick car.update had (traffic.update
;   counts it on after), and says so when it stops it (src/dial.asm's engine stops it from then on);
; - for lane assist, driven forward at 256 or more (car.fwd, through dial.asm's fast), every 16 to 47 steps of
;   16 frames takes the wheel for 40 frames, one way and every 8 frames two in three the other, with the stick's
;   LEFT and RIGHT (src/dial.asm's drive), and says so; on foot it lets go and starts afresh in the next car;
; - says what it has to in the panel's row 3 as status.say would, but at once: the text in the row itself, for
;   as long as say keeps one (status.asm's frames_of), in white from the next frame with the time.

assist          .block
HOLD            = game.ASSIST_HOLD
FLIP            = game.ASSIST_FLIP
FAST            = game.ASSIST_FAST
AT              = game.ASSIST_AT
CAR             = game.ASSIST_CAR
SLOTS           = game.ASSIST_SLOTS
TICK            = game.ASSIST_TICK
FOOT            = game.ASSIST_FOOT
FRESH           = game.ASSIST_FRESH
RIDERS          = game.ASSIST_RIDERS
MODERN          = game.ASSIST_MODERN
STOPPED         = 1                     ; anti-theft's last step
SWERVING        = 40                    ; the frames lane assist holds the wheel
MSG_THEFT       = 1                     ; what it says (texts)
MSG_NO          = 2
MSG_LANE        = 3
MSG_BRAKE       = 4
MSG_LIFT        = 5
MSG_ALARM       = 6                     ; the car alarm's word (src/alarm.asm): six, ...
MSG_COP         = 11                    ; ... the last a stolen police car's
MSG_CAM         = 12                    ; a GAGGLE camera's report (src/cams.asm): six, ...
MSG_TAMPER      = 18                    ; ... its alarm on being tampered with: three, ...
MSG_DOWN        = 21                    ; ... and as it goes dark: four
common          .function loc           ; in the 8K at the bottom or the top that both banks see (src/c128.asm)
                .endf loc < $2000 || loc >= $e000
SHARED          = (HOLD, FLIP, FAST, AT, CAR, TICK, FOOT, FRESH, RIDERS, game.STATUS_TEXT, game.STATUS_TEXT + 1)
PANEL_BYTES     = (game.STATUS_MOST, game.STATUS_LEFT, game.STATUS_LEFT + 1, game.STATUS_OFFSET)
PANEL_INK       = (game.STATUS_WANT_INK, game.STATUS_ROW3_INK, game.STATUS_INK_DUE)
PANEL_ROW       = (game.STATUS_ROW3, game.STATUS_ROW3 + 39)
                .for where in SHARED .. PANEL_BYTES .. PANEL_INK .. PANEL_ROW
                .cerror !common(where), format("the driver assistance uses $%04x, outside the common RAM", where)
                .next

frame           lda FRESH               ; after a pass of the main loop, not a frame shown again
                beq +
                lda RIDERS              ; and on modern (the title page's)
                cmp #MODERN
                beq ++
+               rts
+               jsr roll
                jsr brakes.frame        ; (before count, which marks car.update's run looked at: src/brakes.asm)
                jsr cams.watch          ; (the GAGGLE cameras', before count too: src/cams.asm)
                jsr count
                jsr steer
                jsr sounds.cue          ; (what it is to say starts a sound: src/alarm.asm)
                jmp say

; A new game after jail (bank1.asm, as cams.FRESH says): the player is on foot at the hospital beside the start's
; car, parked (police.step_out), which has no driver assistance; the last car's goes, with its lane assist's
; hands on the wheel and its alarm; then the GAGGLE cameras afresh (cams.renew). The game did not stop for them:
; the jail's pause runs no pass of the main loop, so frame never saw the player on foot (count).
afresh          lda #0
                sta CAR
                sta HOLD
                sta FLIP
                sta wait
                sta swerve
                sta pull
                sta was_on
                sta msg
                sta sounds.left
                sta sounds.left + 1
                lda #$80                ; (car.update has not run)
                sta FAST
                lda #sounds.NONE
                sta game.ALARM_CAR
                jmp cams.renew

; Each new car's.
roll            ldx #SLOTS - 1
roll_one        lda AT,x
                and #$fe
                cmp #$7e
                bne rolled
                lda #0
                sta steps
                lda AT,x
                lsr a                   ; every police car ($7f) has anti-theft ...
                bcs arm
                jsr rnd                 ; ... and one car in five else
                cmp #51
                bcs lane
arm             jsr rnd                 ; 17 + r / 16 + r / 32 steps
                lsr a
                lsr a
                lsr a
                lsr a
                sta steps
                lsr a
                clc
                adc #17
                adc steps
                sta steps
lane            lda AT,x                ; lane assist: never a police car, one in five else
                lsr a
                bcs +
                jsr rnd
                cmp #51
                bcs aeb
                lda steps
                ora #$80
                sta steps
aeb             jsr rnd                 ; emergency braking: never a police car, one in four else
                cmp #64
                bcs +
                lda steps
                ora #$40
                sta steps
+               lda steps
                sta AT,x
rolled          dex
                bpl roll_one
                rts

; The player's car's.
count           lda FOOT
                beq driving
                lda #0                  ; on foot: lane assist lets go, and starts afresh in the next car
                sta wait
                sta swerve
                sta pull
                lda #1
                sta was_on
                lda #$80
                sta FAST
                rts
driving         lda was_on              ; just got in: to a car anti-theft has stopped, the immobiliser says no
                beq +
                lda #0
                sta was_on
                lda CAR
                and #$3f
                cmp #STOPPED
                bne +
                lda #MSG_NO
                sta msg
+               lda FAST                ; car.update has not run since the last look: nothing to count
                cmp #$80
                bne +
                rts
+               ldy TICK                ; the tick car.update had
                dey
                sty ticked
                lda CAR
                bpl anti                ; no lane assist
                lda swerve
                beq lane_step
                dec swerve              ; it has the wheel ...
                bne +
                lda #0                  ; ... and lets go
                sta pull
                beq anti
+               lda swerve              ; every 8 frames, two in three the other way
                and #7
                bne anti
                jsr rnd
                cmp #171
                bcs anti
                lda pull
                eor #$fe
                sta pull
                jmp anti
lane_step       lda FAST                ; forward at 256 or more
                beq anti
                bmi anti
                lda ticked              ; a step every 16 frames
                and #15
                bne anti
                lda wait
                bne +
                jsr rnd                 ; 16 to 47 steps to the next time
                and #31
                clc
                adc #16
                sta wait
+               dec wait
                bne anti
                lda #SWERVING           ; it takes the wheel, one way or the other
                sta swerve
                lda #MSG_LANE
                sta msg
                jsr rnd
                and #$80
                ora #$40
                sta pull
anti            lda CAR                 ; anti-theft: a step every 32 frames
                and #$3f
                cmp #STOPPED + 1
                bcc counted             ; none, or stopped already
                lda ticked
                and #31
                bne counted
                dec CAR
                lda CAR
                and #$3f
                cmp #STOPPED
                bne counted
                lda #MSG_THEFT          ; the last: stopped for good
                sta msg
counted         lda #$80
                sta FAST
                rts

; Lane assist's hands on the wheel (src/dial.asm's drive): none, ...
steer           ldx #0
                ldy #0
                lda pull
                beq +
                ldx #JOY_LEFT | JOY_RIGHT ; ... or both held, then one let go: LEFT for pull negative ...
                ldy #JOY_RIGHT
                lda pull
                bmi +
                ldy #JOY_LEFT           ; ... RIGHT for positive
+               stx HOLD
                sty FLIP
                rts

; What it has to say, as status.say.
say             ldy msg
                beq done
                lda #0
                sta msg
                lda left_lo - 1,y       ; for as long as say would
                sta game.STATUS_LEFT
                lda left_hi - 1,y
                sta game.STATUS_LEFT + 1
                lda text_lo - 1,y       ; the text, in row 3 at once ...
                sta text_at + 1
                lda text_hi - 1,y
                sta text_at + 2
                ldx #0
text_at         lda $ffff,x
                beq +
                sta game.STATUS_ROW3,x
                inx
                bne text_at              ; (always: at most 40)
+               lda #$20                ; (the rest of the row blank)
-               cpx #40
                beq +
                sta game.STATUS_ROW3,x
                inx
                bne -                   ; (always)
+               lda #<game.STATUS_ROW3  ; ... and the row is where status.asm draws it from again if it does
                sta game.STATUS_TEXT
                lda #>game.STATUS_ROW3
                sta game.STATUS_TEXT + 1
                lda #0
                sta game.STATUS_MOST
                sta game.STATUS_OFFSET
                lda #WHITE              ; white, from the next frame with the time (status.row3_colour)
                sta game.STATUS_WANT_INK
                cmp game.STATUS_ROW3_INK
                beq done
                lda #1
                sta game.STATUS_INK_DUE
done            rts

; A random byte: traffic.rnd's, on a seed of its own. X and Y kept.
rnd             lda seed + 1
                lsr a
                lda seed
                ror a
                eor seed + 1
                sta seed + 1
                ror a
                eor seed
                sta seed
                eor seed + 1
                sta seed + 1
                rts

seed            .byte $28, $c1          ; (tests/e2e/assist-model.mjs SEED)
wait            .byte 0                 ; lane assist's steps to the next time it takes the wheel, 0 to roll
swerve          .byte 0                 ; the frames it still holds it
pull            .byte 0                 ; and which way: negative left, positive right, 0 not at all
was_on          .byte 0                 ; 1: the player was on foot at the last look
msg             .byte 0                 ; MSG_*: to say
ticked          .byte 0                 ; the tick car.update had
steps           .byte 0                 ; (roll's)

SAID_FIRST      = ("anti-theft engaged: engine immobilised", "the immobiliser says no")
SAID_THEN       = ("cursed lane assist took over", "emergency braking engaged", "lift off the gas, then press again")
SAID_ALARM      = ("bweep bweep. nobody looks up.", "the car alarm wails. nobody cares.", "car alarm: sleazeburg's city anthem")
SAID_ALARM2     = ("the alarm reports you to no one", "car alarms: ignored since 1987", "car alarm: what did you expect?")
SAID_CAM        = ("gaggle cam: shared with 3,000 agencies", "gaggle cam saw that. so did the cops.", "gaggle cam: smile. this is evidence.", "gaggle cam: your good side, reported", "gaggle cam: crime logged. and sold.", "gaggle cam: trending at precinct 64")
SAID_TAMPER     = ("gaggle cam: tampering detected. help!", "gaggle cam: this incident is logged!", "gaggle cam: you cannot delete the cloud")
SAID_DOWN       = ("gaggle cam offline. privacy, briefly.", "gaggle cam down. a pigeon applauds.", "gaggle cam: 404 crime not found", "gaggle cam down. the geese approve.")
SAID_CAMS       = SAID_CAM .. SAID_TAMPER .. SAID_DOWN
MESSAGES        = SAID_FIRST .. SAID_THEN .. SAID_ALARM .. SAID_ALARM2 .. SAID_CAMS ; (64tass: a list on one line)
                .cerror len(MESSAGES) - len(SAID_CAMS) != MSG_COP, "a text for each message"
                .cerror len(SAID_CAM) != cams.LINES || MSG_CAM != MSG_COP + 1, "the cameras' six lines next"
                .cerror MSG_TAMPER != MSG_CAM + len(SAID_CAM) || MSG_DOWN != MSG_TAMPER + len(SAID_TAMPER), "and theirs"
                .cerror len(SAID_TAMPER) != 3 || len(SAID_DOWN) != 4, "the cameras' three and four lines (src/cams.asm)"
frames_of       .function m             ; status.asm's: 50 * max(4, 0.14 * its length + 1.5), and 1
                .endf (len(m) * 7 + 75 > 200 ? len(m) * 7 + 75 : 200) + 1
left_lo
                .for m in MESSAGES
                .byte <frames_of(m)
                .next
left_hi
                .for m in MESSAGES
                .byte >frames_of(m)
                .next
                .enc "screen"
o               := 0
text_lo
                .for m in MESSAGES
                .byte <(texts + o)
o               := o + len(m) + 1
                .next
o               := 0
text_hi
                .for m in MESSAGES
                .byte >(texts + o)
o               := o + len(m) + 1
                .next
texts
                .for m in MESSAGES
                .null m
                .next
                .enc "none"
                .for m in MESSAGES
                .cerror len(m) > 40, "a message that would have to scroll"
                .next
                .bend
