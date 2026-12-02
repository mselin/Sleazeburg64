; SPDX-License-Identifier: GPL-2.0-or-later
; The car radio's player, a frame of the tune whose tables and variables are in the scope it is included in
; (tools/radio.mjs makes them): src/radio.asm says how it plays. Sleazeburg 64 has one, in the city's characters
; (src/radio.asm), which reads what goes on in the game itself and goes on to main_loop. Sleazeburg128 has one
; for each of its tunes, in RAM bank 1 (src/bank1.asm, where BANK1 is true), which reads it from bank1's flags,
; as src/dial.asm sets them in bank 0, and returns; and reset, which starts the tune again.

play            ldx #2
.if BANK1
                lda flags               ; held (bit 0): on foot, the music off, or a tune's first frame
                lsr a
                bcc steps
.else
                lda foot.on
                beq steps
.endif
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
+               and #$7f                ; its frequency:
.if BANK1
                tay                     ; Sleazeburg128's from a table of every note (tools/radio.mjs's
                lda n_lo,y              ; NOTE_FREQS), in one go
                sta s_flo,x
                lda n_hi,y
                jmp fhi
.else
                ldy #7                  ; from the table's octave (b-6 to a#7), halved for each octave down
-               cmp #12                 ; (tools/radio.mjs adds the 1 that puts b-6 first)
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
.endif
slide           lda s_fhi,x
                clc
                adc i_slide,y
fhi             sta s_fhi,x
                dex
                bpl each_age

output          ldx #0                  ; voice 1: the siren's while it is heard
.if BANK1
                lda flags
                and #SIREN
.else
                lda police.wail
                ora police.tone
.endif
                beq +
                lda #0                  ; (police.asm's init)
                sta SID + 5
                lda #$f0
                sta SID + 6
                jsr hold
                bne voice2              ; (always: A = $fe)
+               jsr put
voice2          inx                     ; voice 2: the helicopter's while it is about
.if BANK1
                lda flags
                and #HELI
                beq +
.else
                lda police.hook
                cmp #$4c                ; (a jmp)
                bne +
.endif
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
  .if BANK1
                lda flags
                and #HONK
  .else
                lda honk.flap
  .endif
                beq +
                lda #0                  ; (honk.asm's init)
                sta SID + 14
                sta SID + 20
  .if BANK1
                lda #HONK_AD
  .else
                lda #honk.VOICE_AD
  .endif
                sta SID + 19
                jsr hold
                bne done                ; (always)
+
.endif
.if BANK1
                lda sounds.busy         ; and the alarm's, lane assist's or braking's (src/alarm.asm) while
                beq +                   ; they have it
                jsr hold
                bne done                ; (always)
+
.endif
                jsr put
.if BANK1
done            rts
.else
done            jmp main_loop
.endif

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

.if BANK1
reset           ldx #VARS - 1           ; the tune from its start: the variables as they start (start)
-               lda start,x
                sta tick,x
                dex
                bpl -
                rts
.endif
