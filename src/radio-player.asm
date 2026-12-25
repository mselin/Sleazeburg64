; SPDX-License-Identifier: GPL-2.0-or-later
; The car radio's player: play plays one frame of a tune, and shares the SID with the game's sounds.
;
; It is included in a scope that has the tune's tables and the player's variables (tools/radio.mjs makes both),
; and which says with BANK1 which of the two machines it is for:
;
;   Sleazeburg 64    (BANK1 false) one player, in the city's characters (src/radio.asm). It reads what goes on
;                    from the game itself, and goes on to main_loop.
;   Sleazeburg128    (BANK1 true) one for each of its tunes, in RAM bank 1 (src/bank1.asm), as the tables are
;                    addressed absolutely. It reads what goes on from bank 1's flags, which src/dial.asm works
;                    out in bank 0, and returns. It has reset too, which starts the tune again.
;
; A step of the tune is SPEED frames. Each voice reads its pattern one event ahead, in a step's last frame, so
; that the frame before a note can have a hard restart: the gate off and the envelope quick, for the note's attack
; to start at once. Then every frame each voice's note goes on: its first frame is its instrument's first wave
; entry, its second the second entry, which stays, and from the third its frequency's top byte slides.
; src/player.asm, for the title page, works alike, but can do more.
;
; A frame goes from play through four parts, each on to the next: steps (what was read ahead starts), read_on (the
; next events), ages (the notes' waves and slides) and output (the SID). X is the voice, 0 to 2, and most loops
; count it down. Nothing is kept: A, X and Y are used.

; ---------- a frame ----------
; With the player on foot, or on Sleazeburg128 with the tune held for any reason, nothing goes on.
play            ldx #2
.if BANK1
                lda flags               ; held (bit 0): on foot, the music off, or a tune's first frame
                lsr a
                bcc steps
.else
                lda foot.on
                beq steps
.endif
-               jsr hold                ; held: the voices are let go
                dex
                bpl -
                jmp output

; ---------- a step starts ----------
; In a step's first frame (tick is 0), a voice whose event is over (left) starts the one it has read ahead: a rest
; lets go of the note, and a note takes its instrument, from its first frame (age 0).
steps           lda tick
                bne same_step
new_step        dec left,x              ; (X = 2 from play)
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
; ---------- reading ahead ----------
; In a step's last frame, a voice whose event ends with it reads the next one: pnote (REST, or the note
; transposed), dur and inst. A byte of a pattern is a note or REST below $80, a length from $80, an instrument
; from $c0, or $ff, the end. A byte of a voice's list (orders) is a pattern below $80, a transposition from $80, or
; $ff and where in orders to go on.
same_step       dec tick
                bne ages
                ldx #2
read_on         ldy left,x
                dey
                bne read_on_next
read_event      ldy pos,x
                inc pos,x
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

; ---------- the notes go on ----------
; Each voice's note by its age: its first frame, its second, and then its slide. The variables s_* are what the
; radio means the voice's registers to be, whether or not a sound of the game's has the voice.
ages            ldx #2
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

; ---------- to the SID ----------
; Each voice is the radio's (put) unless a sound of the game's has it. Then the registers that sound set up once
; and expects to stay are put back, as the radio may have written over them, and the radio's note is let go.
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

; Voice X's note silent till its next. A is $fe after, so not zero: callers branch on it. X and Y kept.
hold            lda #$fe
                sta gate,x
                rts

; Voice X as the radio means it: its envelope before its control register, for the hard restart. X kept.
put             ldy voff,x
                lda s_flo,x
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
; The tune from its start: the variables, from tick on, as they start (start's).
reset           ldx #VARS - 1
-               lda start,x
                sta tick,x
                dex
                bpl -
                rts
.endif
