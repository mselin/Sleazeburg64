; SPDX-License-Identifier: GPL-2.0-or-later
; Sleazeburg128's sounds on modern, in RAM bank 1 (src/bank1.asm includes it): the car alarm anti-theft sets off
; (the design's "Car alarms"), lane assist's chime and emergency braking's beeps. They have the SID's voice 3,
; which is the radio's else: while `busy`, the radio (src/radio-player.asm's voice3) holds its note there. Big
; Honk's honk comes first (the flags' HONK): the sounds write nothing then, their time running on. A chime or
; the beeps come before the alarm, which counts on, silent, underneath. tests/e2e/assist-model.mjs (Sound) is the
; model of this that the tests hold it to.
;
; cue runs in assist.frame (src/assist.asm), after a pass of the main loop on modern, before it says what it has
; to: what it is to say starts a sound (anti-theft's stop the alarm, lane assist the chime, braking the beeps);
; and for the alarm, how near the player is to its car, and, 7 seconds into it, its word in the status line.
; frame runs every frame on modern, at the end of tunes.entry: it plays them. hazard runs after it, every frame:
; the alarmed car's hazard lights, lit on the alarm's high notes.
;
; The alarm: 20 seconds (1000 frames) of two notes in turn, 1250 Hz then 850 Hz, a pulse wave, every 0.25
; seconds (12 frames, then 13); each a hard restart of two frames, its gate on for one, then its release. As loud
; as the player is near its car: the player in it, or not more than 20 pixels from it, an attack rate of 4, and
; slower the further, by the steps of 20 pixels the browser game's 1 - d / 300 goes down by, to none at 285
; pixels (the browser game's 0.95 * 300): there the radio has voice 3 for the note. The car is alarm_car
; (src/dial.asm: the player's, or the slot it was left in, which got and park keep); the alarm ends when that
; slot's car is gone, flooded or another, and with it alarm_car. 350 frames in, if the player is nearer than 300
; pixels to it, the status line has a word on it: a stolen police car's, or one of six at random.
;
; warble is a GAGGLE camera's alarm (src/cams.asm calls it, after frame, on its beats): a beep of 1700 Hz or
; 1300 Hz, a pulse wave, as loud as loudness says for the player's distance from the camera. It is a step script
; like the chime's, in RAM after the beeps', its pitch and envelope written in before it starts: a hard restart
; of two frames, the gate on for one, then four of its release. It does not cut a chime or the beeps short, but
; a new chime or beeps cuts it; the car alarm counts on under it, silent, as under them.

sounds          .block
SID             = $d400
ALARM_CAR       = game.ALARM_CAR        ; $ff none, SLOTS the player's car, else the slot of the car left
CAR_COP         = game.ALARM_COP        ; 1: the player's car is a police car
PLAYER_AT       = game.ALARM_PLAYER_AT  ; the player's middle in the city: x, then y
AT              = assist.AT
SLOTS           = assist.SLOTS
RIDERS          = assist.RIDERS
MODERN          = assist.MODERN
T_ON            = brakes.T_ON
T_PL            = brakes.T_PL
T_PH            = brakes.T_PH
T_SINK          = brakes.T_SINK
N1              = brakes.N1
NONE            = $ff
FRAMES          = 1000                  ; the alarm's length (20 seconds) ...
SAYS_AT         = FRAMES - 350          ; ... and the frames left when it has its word (7 seconds in)
HEARD           = 20306                 ; heard nearer than this, in quarter squares (285 pixels) ...
SAY_NEAR        = 22500                 ; ... and its word said nearer than this (300)
RELEASE         = 6                     ; the alarm's slowest release rate (204 ms)
MSG_ALARM       = assist.MSG_ALARM      ; its words: the first of six ...
MSG_COP         = assist.MSG_COP        ; ... the last a stolen police car's
LIMITS          := ()                   ; the steps of 20 pixels (100 j^2 in quarter squares), then hearing
                .for j := 1, j <= 14, j += 1
LIMITS          := LIMITS .. (100 * j * j,)
                .next
LIMITS          := LIMITS .. (HEARD,)
RATE_BY         = (4, 4, 4, 4, 4, 5, 5, 5, 6, 7, 8, 8, 9, 9, 10, 0) ; the attack rate, by the steps past
                .cerror len(RATE_BY) != len(LIMITS) + 1, "an attack rate for each step"
CHANCES         = (43, 86, 128, 171, 214) ; one of six: rnd below the first, ... at or past the last
pitch           .function hz            ; the SID's frequency register for hz, on a PAL machine
                .endf int(round(hz * 16777216.0 / 985248)) ; (a float: 64tass divides integers as integers)
ANGLE           = game.ALARM_ANGLE      ; the player's car's direction (car.angle's high byte) ...
T_FACE          = game.ALARM_T_FACE     ; ... and the way each traffic car faces, 0-15
HAZARD_FRAME    = game.HAZARD_FRAME     ; the lights' sprite frame, in bank 0 under bank 1's RAM here ...
HAZARD_LIT      = game.HAZARD_LIT       ; ... and its last byte, 1 while they are lit
RCR_8K          = $0e                   ; MMU_RCR: 8K common at the bottom and the top (src/c128.asm's) ...
RCR_16K         = $0f                   ; ... 16K: bank 0's to $3fff, HAZARD_FRAME with it
COMMON_ALARM    = (ALARM_CAR, CAR_COP, PLAYER_AT, PLAYER_AT + 3, ANGLE, T_FACE, T_FACE + SLOTS - 1)
                .for where in COMMON_ALARM
                .cerror !assist.common(where), format("the sounds use $%04x, outside the common RAM", where)
                .next

; What assist says this pass, before it says it (assist.msg), and for the alarm, how near it is.
cue             ldx assist.msg
                cpx #assist.MSG_THEFT
                bne lane
                lda #<FRAMES            ; anti-theft has stopped the player's car: its alarm, from a high note
                sta left
                lda #>FRAMES
                sta left + 1
                lda #0
                sta beat
                sta hi
                sta due
                lda #SLOTS
                sta ALARM_CAR
                lda CAR_COP
                sta cop
                jmp place
lane            ldy #CHIME_AT              ; lane assist's chime ...
                cpx #assist.MSG_LANE
                beq +
                ldy #BEEPS_AT              ; ... or braking's beeps, from their start
                cpx #assist.MSG_BRAKE
                bne place
+               sty cue_at
                lda #0
                sta cue_left
place           lda left                ; the alarm's car
                ora left + 1
                bne +
                lda #NONE
                sta ALARM_CAR
                rts
+               ldx ALARM_CAR
                cpx #SLOTS
                bne left_car
                lda #RATE_BY[0]           ; the player in it
                sta rate
                lda #1
                sta near
                jmp saying
left_car        lda T_ON,x              ; left where it stopped: gone, flooded or another car, it ends
                beq gone
                lda T_SINK,x
                bne gone
                lda AT,x
                and #$3f
                cmp #assist.STOPPED
                beq distance
gone            lda #0
                sta left
                sta left + 1
                lda #NONE
                sta ALARM_CAR
                rts
distance        lda #0                  ; q(|dx|) + q(|dy|): a quarter of the distance squared ...
                sta sum
                sta sum + 1
                sec
                lda T_PL,x
                sbc PLAYER_AT
                sta dlo
                lda T_PH,x
                sbc PLAYER_AT + 1
                jsr add_q
                bcs far
                sec
                lda T_PL + N1,x
                sbc PLAYER_AT + 2
                sta dlo
                lda T_PH + N1,x
                sbc PLAYER_AT + 3
                jsr add_q
                bcs far
                jsr loudness            ; ... and how loud by the steps it is past
                sta rate
                lda sum
                cmp #<SAY_NEAR
                lda sum + 1
                sbc #>SAY_NEAR
                lda #0
                rol a
                eor #1
                sta near
                jmp saying
far             lda #0                  ; 512 pixels or more across or down
                sta rate
                sta near
saying          lda due                 ; 7 seconds in: its word, when assist has nothing else to say
                beq said
                lda assist.msg
                bne said
                sta due
                lda near
                beq said
                ldx #MSG_COP - MSG_ALARM ; a stolen police car's ...
                lda cop
                bne +
                jsr assist.rnd          ; ... or one of six
                ldx #0
-               cmp chance,x
                bcc +
                inx
                cpx #len(CHANCES)
                bne -
+               txa
                clc
                adc #MSG_ALARM
                sta assist.msg
said            rts

; The attack rate for sum (a quarter of the distance squared): by how many of the steps of 20 pixels it is past,
; 0 out of hearing.
loudness        ldx #0
-               lda sum
                cmp lim_lo,x
                lda sum + 1
                sbc lim_hi,x
                bcc +
                inx
                cpx #len(LIMITS)
                bne -
+               lda rates,x
                rts

; A GAGGLE camera's beep (src/cams.asm): A the attack rate (loudness's, not 0), X 1 high, 0 low. Not over a
; chime or the beeps; from the next frame on.
warble          ldy cue_at
                beq +
                cpy #WARBLE_AT
                bcc warbled             ; (a chime or the beeps)
+               tay
                lda warble_lo,x
                sta CAM_BEEP + 1
                sta CAM_BEEP + 7
                sta CAM_BEEP + 13
                lda warble_hi,x
                sta CAM_BEEP + 2
                sta CAM_BEEP + 8
                sta CAM_BEEP + 14
                tya                     ; the attack as loud as it is near ...
                asl a
                asl a
                asl a
                asl a
                sta CAM_BEEP + 9
                sta CAM_BEEP + 15
                cpy #RELEASE            ; ... and the release no quicker
                bcs +
                ldy #RELEASE
+               tya
                ora #$f0
                sta CAM_BEEP + 10
                sta CAM_BEEP + 16
                lda #WARBLE_AT
                sta cue_at
                lda #0
                sta cue_left
warbled         rts

; A quarter of the square of the difference A (high byte), dlo (low byte), rounded down, added to sum. C set if
; 512 or more, or the sum past 65535.
add_q           ora #0
                bpl +
                eor #$ff                ; |d|
                tay
                lda dlo
                eor #$ff
                clc
                adc #1
                sta dlo
                tya
                adc #0
+               cmp #2
                bcs added               ; (C set: far)
                ldy dlo
                lsr a
                bcs +
                lda sum                 ; (C clear)
                adc brakes.q_lo,y
                sta sum
                lda sum + 1
                adc brakes.q_hi,y
                sta sum + 1
                rts
+               clc
                lda sum
                adc brakes.q_lo + 256,y
                sta sum
                lda sum + 1
                adc brakes.q_hi + 256,y
                sta sum + 1
added           rts

; A frame of the sounds.
frame           lda RIDERS              ; on modern (the title page's)
                cmp #MODERN
                beq +
                rts
+               lda tunes.flags         ; Big Honk has the voice
                and #tunes.HONK
                sta mute
                lda #0
                sta busy
                ldy cue_at              ; a chime or beeps: a step of them
                beq alarm
                lda cue_left
                bne cue_on
                lda scripts,y           ; the next step's frames: none, the end
                bne +
                sta cue_at
                beq alarm               ; (always)
+               sta cue_left
                lda mute
                bne +
                jsr put
+               lda cue_at
                clc
                adc #STEP_LEN
                sta cue_at
cue_on          dec cue_left
                lda #1
                sta busy
                lda #0
                sta owned               ; (the alarm's note is not heard again till its next)
alarm           lda left
                ora left + 1
                bne +
                rts
+               lda mute
                ora cue_at
                sta held                ; not 0: the alarm does not have the voice this frame
                beq +
                lda #0
                sta owned
+               lda beat
                bne beat_on
                lda hi                  ; a new note, high and low in turn: the hard restart first
                eor #1
                sta hi
                tax
                lda pitch_lo,x
                sta note + 1
                lda pitch_hi,x
                sta note + 2
                lda #0
                sta note + 3
                sta note + 4
                sta owned
                lda #$40
                sta note + 5
                lda rate                ; as loud as the player is near now, the whole note
                sta note_rate
                beq beaten              ; (out of hearing)
                lda held
                bne beaten
                ldy #NOTE_AT
                jsr put
                inc owned
                bne beaten              ; (always)
beat_on         ldx owned
                beq beaten
                cmp #2
                beq gate_on
                cmp #3
                bne beaten
                lda #$40                ; its gate off after a frame: it dies away
                bne gated               ; (always)
gate_on         lda note_rate           ; its gate on, the attack as loud as it is near ...
                asl a
                asl a
                asl a
                asl a
                sta note + 3
                lda note_rate           ; ... and the release no quicker (no ADSR bug at gate off)
                cmp #RELEASE
                bcs +
                lda #RELEASE
+               ora #$f0
                sta note + 4
                lda #$41
gated           sta note + 5
                ldy #NOTE_AT
                jsr put
beaten          lda note_rate           ; heard: the radio does without the voice
                beq +
                lda #1
                sta busy
+               inc beat                ; the next frame's beat: a high note 12 frames, a low one 13
                lda hi
                eor #13
                cmp beat
                bne +
                lda #0
                sta beat
+               lda left
                bne +
                dec left + 1
+               dec left
                lda left
                cmp #<SAYS_AT
                bne +
                lda left + 1
                cmp #>SAYS_AT
                bne +
                lda #1
                sta due
+               rts

; The hazard lights (the browser game's "Car alarms": yellow at the car's four corners on the alarm's high
; notes), every frame after frame. Lit: on modern, the alarm sounding, its note the high one; HAZARD_LIT says so
; to src/dial.asm's shade and show, which list them over the car the next pass, with HAZARD_FRAME drawn for the
; way that car faces (faces: tools/assets.mjs's eight, the same turned round). Both are in bank 0's RAM below
; $4000, which RCR_16K brings in for a moment; this code and faces are above it, in bank 1's as ever.
hazard          ldy #0                  ; Y: 1 lit
                lda RIDERS
                cmp #MODERN
                bne lit_y
                lda left
                ora left + 1
                beq lit_y
                ldx ALARM_CAR           ; (none, or past the slots: not lit)
                cpx #SLOTS
                bcc its_car
                bne lit_y
                lda ANGLE               ; the player's car: the way car.show has it face
                clc
                adc #8
                lsr a
                lsr a
                lsr a
                lsr a
                bpl faced               ; (always)
its_car         lda T_FACE,x            ; a car left
faced           and #7
                ldy hi
                beq lit_y
                cmp drawn               ; lit: drawn for that way, if it is not
                beq lit_y
                sta drawn
                tax
                lda faces_lo,x
                sta draw + 1
                lda faces_hi,x
                sta draw + 2
                lda #RCR_16K
                sta MMU_RCR
                ldx #62
draw            lda $ffff,x
                sta HAZARD_FRAME,x
                dex
                bpl draw
                sty HAZARD_LIT          ; (Y = 1)
                sty lit
                lda #RCR_8K
                sta MMU_RCR
                rts
lit_y           cpy lit                 ; HAZARD_LIT, if it is not Y already
                beq +
                sty lit
                lda #RCR_16K
                sta MMU_RCR
                sty HAZARD_LIT
                lda #RCR_8K
                sta MMU_RCR
+               rts
in_bank1        = (hazard, lit_y + 4, draw, draw + 2)
                .for where in in_bank1
                .cerror where < $4000 || where >= $c000, format("the hazard lights' $%04x is not in bank 1's", where)
                .next
                .cerror HAZARD_FRAME + 64 > $4000 || HAZARD_FRAME < $2000, "the hazard lights' frame is not where RCR_16K brings it"

; Step Y of the scripts on voice 3: its pitch, envelope, then its control register.
put             lda scripts + 1,y
                sta SID + 14
                lda scripts + 2,y
                sta SID + 15
                lda scripts + 3,y
                sta SID + 19
                lda scripts + 4,y
                sta SID + 20
                lda scripts + 5,y
                sta SID + 18
                rts

left            .word 0                 ; the alarm's frames to go, 0 none
beat            .byte 0                 ; the frame of its note
hi              .byte 0                 ; 1: the note is the high one
note_rate       .byte 0                 ; that note's attack rate, 0 not heard
rate            .byte 0                 ; and the next's, by the last pass's distance
near            .byte 0                 ; 1: near enough for its word
owned           .byte 0                 ; 1: the note is heard: the alarm started it, and has had the voice since
cue_at          .byte 0                 ; the chime's or beeps' step (scripts), 0 none
cue_left        .byte 0                 ; and that step's frames to go
busy            .byte 0                 ; 1: the radio holds its note on voice 3 (src/radio-player.asm)
cop             .byte 0                 ; 1: the alarm's car is a police car
due             .byte 0                 ; 1: its word is due
mute            .byte 0                 ; not 0: Big Honk has the voice this frame
held            .byte 0                 ; not 0: and the alarm does not
sum             .word 0                 ; (cue's)
dlo             .byte 0
drawn           .byte $ff               ; the way HAZARD_FRAME is drawn for, $ff none yet
lit             .byte $ff               ; and HAZARD_LIT as written ($ff: not yet, so that the first writes it)

; The sounds' steps on voice 3: frames, then the frequency (low, high), attack and decay, sustain and release,
; and the control register. Gate off with AD and SR 0 for two frames first: a hard restart.
STEP_LEN        = 6
stage           .function n, hz, ad, sr, ctrl
                .endf (n, <pitch(hz), >pitch(hz), ad, sr, ctrl)
TRI             = $10
PULSE           = $40
scripts
NOTE_AT         = * - scripts           ; the alarm's note, as it is now
note            .byte stage(0, 0, 0, 0, PULSE)
CHIME_AT        = * - scripts           ; lane assist's: two notes down, triangle ...
                .byte stage(2, 988, $00, $00, TRI)
                .byte stage(1, 988, $33, $f3, TRI | 1)
                .byte stage(4, 988, $33, $f3, TRI)
                .byte stage(1, 784, $34, $f4, TRI | 1)
                .byte stage(9, 784, $34, $f4, TRI)
                .byte stage(0, 0, 0, 0, 0)
BEEPS_AT        = * - scripts           ; ... braking's: three high beeps, a pulse
                .byte stage(2, 1760, $00, $00, PULSE)
                .byte stage(1, 1760, $22, $92, PULSE | 1)
                .byte stage(4, 1760, $22, $92, PULSE)
                .byte stage(1, 1760, $22, $92, PULSE | 1)
                .byte stage(3, 1760, $22, $92, PULSE)
                .byte stage(1, 1760, $22, $92, PULSE | 1)
                .byte stage(4, 1760, $22, $92, PULSE)
                .byte stage(0, 0, 0, 0, 0)
WARBLE_AT       = * - scripts           ; ... and a GAGGLE camera's beep (warble writes its pitch and envelope)
CAM_BEEP        = scripts + WARBLE_AT
                .byte stage(2, 1700, $00, $00, PULSE)
                .byte stage(1, 1700, $00, $f0, PULSE | 1)
                .byte stage(4, 1700, $00, $f0, PULSE)
                .byte stage(0, 0, 0, 0, 0)
                .cerror * - scripts > 256, "the scripts are past what Y reaches"
pitch_lo        .byte <pitch(850), <pitch(1250) ; the alarm's: low, high
pitch_hi        .byte >pitch(850), >pitch(1250)
warble_lo       .byte <pitch(1300), <pitch(1700) ; the cameras': low, high
warble_hi       .byte >pitch(1300), >pitch(1700)

lim_lo          .byte <LIMITS           ; the steps of 20 pixels, then hearing
lim_hi          .byte >LIMITS
rates           .byte RATE_BY           ; the attack rate, by the steps past
chance          .byte CHANCES
                .cerror MSG_COP - MSG_ALARM != len(CHANCES), "six words, the police car's last"
faces           .binary "hazard.bin"    ; the hazard lights, for eight ways (tools/assets.mjs hazardFrame)
faces_lo        .byte <(faces + range(0, 8 * 64, 64))
faces_hi        .byte >(faces + range(0, 8 * 64, 64))
                .cerror faces < $4000 || faces + 8 * 64 > $c000 || lit < $4000, "the hazard lights' faces are not in bank 1's"
                .bend
