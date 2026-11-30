; SPDX-License-Identifier: GPL-2.0-or-later
; The car radio: a small player for one tune of our own, in play, while the player is in a car. tools/radio.mjs
; compiles the tune (music/*.txt, with less in it than the title page's: see there) into the tables it reads,
; an .inc, and has a model of it (Radio) that the tests hold it to, frame by frame.
;
; Its code is in the city's characters 120-183 (radio_code), the tune and its variables in a page of their own
; (radio_data, $4400; src/main.asm), which the program file holds as they start (tools/radio.mjs). No zero
; page. Every voice's pulse width is $0800 (init, with what start runs once), the siren's too, and nothing
; changes it.
;
; It plays in the time a frame has left: the main loop ends here (frame), after video.ahead (and the pause
; after going down, police.asm's downed), and this goes on to main_loop. It plays unless the raster is in the
; SKIP lines before the bottom interrupt, below the city's picture (216-249), where it could run into that
; interrupt and make the next frame start late; then the tune holds a frame (so it is a little slower in a busy
; part of the city: about one frame in forty on the long drive). As tools/tune.mjs's player, a step is SPEED frames, and each voice reads one event ahead, in the
; step's last frame, with a hard restart before a note. An instrument's first wave entry is its note's first
; frame, the second the rest of it, and from the third frame its frequency's top byte slides.
;
; It shares the SID with the game's sounds, which come first: voice 1 the siren (src/police.asm), voice 2 the
; helicopter's chop (src/heli.asm) and voice 3 Big Honk's honk (src/honk.asm). While a sound has its voice the
; radio writes only what that sound set up and expects to stay (and it may have written over), and its own
; note on that voice is silent until its next. On foot the tune stops where it is, and every voice it has is
; let go; in a car again it goes on. The volume ($d418) is the siren's: 15.

radio           .block
REST            = $60                   ; (tools/tune.mjs)
SKIP            = 34                    ; (tools/radio.mjs)
BOTTOM          = 250                   ; (irq.asm: the bottom interrupt)

                .section once_sq        ; (run once, at start, from where the multiplications' table goes: main.asm)
init            lda #0                  ; voices 2 and 3's pulse width $0800, for good, as the siren's (police.asm)
                sta SID + 9
                sta SID + 16
                lda #8
                sta SID + 10
                sta SID + 17
                rts
                .send

                .section radio_code
frame           lda VIC_CTRL1           ; raster lines 256-311: the bottom interrupt has been
                bmi play
                lda VIC_RASTER
                cmp #BOTTOM             ; and 250-255
                bcs play
                cmp #BOTTOM - SKIP
                bcc play
                jmp main_loop           ; too near it: the tune holds

play            ldx #2
                lda foot.on
                beq steps
-               lda #$fe                ; on foot: nothing goes on, and the voices are let go
                sta gate,x
                dex
                bpl -
                jmp output

steps           lda tick
                bne same_step
new_step        dec left,x              ; the first frame of a step: what was read ahead starts (X = 2)
                bne step_on
                lda dur,x
                sta left,x
                lda #$fe                ; a rest: the gate off
                ldy pnote,x
                cpy #REST
                beq gate_set
                tya                     ; a note
                sta note,x
                ldy inst,x
                tya
                sta ins,x
                lda i_ad,y
                sta s_ad,x
                lda i_sr,y
                sta s_sr,x
                lda #0
                sta age,x
                lda #$ff                ; the gate on
gate_set        sta gate,x
step_on         dex
                bpl new_step
                lda #SPEED
                sta tick
same_step       dec tick
                bne ages
                ldx #2                  ; the last frame of a step: read on where an event ends
read_on         lda left,x
                cmp #1
                bne read_on_next
                jsr read_event
                lda pnote,x
                cmp #REST
                beq read_on_next
                lda #$fe                ; a note next: the hard restart
                sta gate,x
                lda #0
                sta s_ad,x
                sta s_sr,x
read_on_next    dex
                bpl read_on

ages            ldx #2                  ; each voice's note: its first frame, its second, and then its slide
each_age        ldy ins,x
                lda age,x
                cmp #2
                bcc +
                lda s_fhi,x
                clc
                adc i_slide,y
                sta s_fhi,x
                jmp age_on
+               inc age,x
                lsr a                   ; the second frame: the instrument's second entry
                tya
                bcc +
                adc #INSTS - 1          ; (carry set)
+               tay
                lda i_c1,y
                sta s_ctrl,x
                lda i_n1,y
                bmi +                   ; that note, whatever is played
                clc
                adc note,x              ; (seven bits: $74 is -12)
+               and #$7f
                clc                     ; its frequency: from the table's octave (b-6 to a#7), halved for each
                adc #1                  ; octave down
                ldy #7
-               cmp #12
                bcc +
                sbc #12
                dey
                bne -
+               sty shift
                tay
                lda f_lo,y
                sta s_flo,x
                lda f_hi,y
                ldy shift
                beq +
-               lsr a
                ror s_flo,x
                dey
                bne -
+               sta s_fhi,x
age_on          dex
                bpl each_age

output          ldx #0                  ; voice 1: the siren's while it is heard
                lda police.wail
                ora police.tone
                beq +
                lda #0                  ; (police.asm's init)
                sta SID + 5
                lda #$f0
                sta SID + 6
                jsr hold
                bne voice2              ; (always: A = $fe)
+               jsr put
voice2          inx                     ; voice 2: the helicopter's while it is about
                lda police.hook
                cmp #$4c                ; (a jmp)
                bne +
                lda #0                  ; (foot.asm's init; heli.asm sets its sustain and release itself)
                sta SID + 7
                lda #7
                sta SID + 8
                sta SID + 12
                jsr hold
                bne voice3              ; (always)
+               jsr put
voice3          inx                     ; voice 3: Big Honk's while he honks
.if WITH_HONK
                lda honk.flap
                beq +
                lda #0                  ; (honk.asm's init)
                sta SID + 14
                sta SID + 20
                lda #honk.VOICE_AD
                sta SID + 19
                jsr hold
                jmp main_loop
+
.endif
                jsr put
                jmp main_loop

hold            lda #$fe                ; voice X's note silent till its next
                sta gate,x
                rts

put             ldy voff,x              ; voice X as the radio means it: its envelope before its control
                lda s_flo,x             ; register, for the hard restart
                sta SID,y
                lda s_fhi,x
                sta SID + 1,y
                lda s_ad,x
                sta SID + 5,y
                lda s_sr,x
                sta SID + 6,y
                lda s_ctrl,x
                and gate,x
                sta SID + 4,y
                rts

; The next event of voice X's pattern, read ahead: pnote (REST, or the note transposed), dur and inst.
read_event      ldy pos,x
                inc pos,x
                lda patterns,y
                cmp #$ff                ; the end of the pattern
                bne +
                jsr next_pattern
                jmp read_event
+               cmp #$c0                ; an instrument
                bcc +
                and #$1f
                sta inst,x
                bcs read_event          ; (always)
+               cmp #$80                ; how long
                bcc +
                and #$3f
                adc #0                  ; (carry set: one more)
                sta dur,x
                bcc read_event          ; (always)
+               cmp #REST
                beq +
                clc
                adc trans,x
+               sta pnote,x
                rts

; Voice X's next pattern from its list, and any transposition on the way.
next_pattern    ldy opos,x
                inc opos,x
                lda orders,y
                cmp #$ff                ; the list goes round
                bne +
                lda orders + 1,y
                sta opos,x
                bcs next_pattern        ; (always)
+               cmp #$80
                bcc +
                adc #$5f                ; (carry set: $a0 is none)
                sta trans,x
                jmp next_pattern
+               tay
                lda p_start,y
                sta pos,x
                rts

voff            .byte 0, 7, 14          ; each voice's registers

                .send

                .section radio_data
                .include "radio-tune.inc"
                .send
                .bend
