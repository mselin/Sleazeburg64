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
; part of the city: about one frame in forty on the long drive). As tools/tune.mjs's player, a step is SPEED
; frames, and each voice reads one event ahead, in the step's last frame, with a hard restart before a note. An
; instrument's first wave entry is its note's first frame, the second the rest of it, and from the third frame
; its frequency's top byte slides.
;
; In a car, when the panel has no message, its row 3 says what is playing (idle, from status.asm's draw_row3).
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
                lda VIC_RASTER          ; and 0-215, 250-255
                sec
                sbc #BOTTOM - SKIP
                cmp #SKIP
                bcs play
                jmp main_loop           ; too near it: the tune holds

play            ldx #2
                lda foot.on
                beq steps
-               jsr hold                ; on foot: nothing goes on, and the voices are let go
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
                ldy inst,x              ; a note (pnote, which stays till the step's last frame: SPEED 3 or more)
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
read_on         ldy left,x
                dey
                bne read_on_next
read_event      ldy pos,x               ; the next event of the pattern: pnote (REST, or the note transposed),
                inc pos,x               ; dur and inst
                lda patterns,y
                cmp #$ff                ; the end of the pattern
                bne event
next_pattern    ldy opos,x              ; the next pattern from the voice's list, and any transposition on the way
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
                bcc read_event          ; (always: carry clear)
event           cmp #$c0                ; an instrument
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
                cmp #REST               ; (a note is at most TOP_NOTE, below it: tools/tune.mjs)
                beq read_on_next
                jsr hold                ; a note next: the hard restart
                lda #0
                sta s_ad,x
                sta s_sr,x
read_on_next    dex
                bpl read_on

ages            ldx #2                  ; each voice's note: its first frame, its second, and then its slide
each_age        ldy ins,x
                lda age,x
                cmp #2
                bcs slide
                inc age,x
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
                adc pnote,x             ; (seven bits: $75 is -12)
+               and #$7f                ; its frequency: from the table's octave (b-6 to a#7), halved for each
                ldy #7                  ; octave down (tools/radio.mjs adds the 1 that puts b-6 first)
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
                beq fhi
-               lsr a
                ror s_flo,x
                dey
                bne -
                beq fhi                 ; (always)
slide           lda s_fhi,x
                clc
                adc i_slide,y
fhi             sta s_fhi,x
                dex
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
                bne done                ; (always)
+
.endif
                jsr put
done            jmp main_loop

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

; The panel's row 3 with no message (status.asm's draw_row3): on foot the election fund (status.asm), in a car
; the radio, the station and the tune, in light blue. (The design's line scrolls; this one fits.)
idle            lda foot.on
                beq +
                jmp status.fund
+               lda #LIGHT_BLUE
                jsr status.row3_colour
show            ldx #size(station) - 1
-               lda station,x
                sta status.PANEL + status.ROW3,x
                dex
                bpl -
                ldx #size(station)
                jmp status.spaces
                .enc "screen"
station         .text "radio sid fm: neon mile"
                .enc "none"

                .send

                .section radio_data
                .include "radio-tune.inc"
                .send
                .bend
