; SPDX-License-Identifier: GPL-2.0-or-later
; The music player, for tunes of our own: it plays the title page's (title-page.asm), with nothing else going on.
; (The car radio has a smaller player, which can do less: radio-player.asm.)
;
; Include it in a block, with the tune's .inc and ZP: two bytes of zero page it may use. init sets the SID up
; and the tune at its start; play, once a frame, plays it. Neither keeps X or Y.
;
; tools/tune.mjs compiles a tune (music/*.txt, whose form it explains) into the tables the player reads, the .inc,
; which says what its bytes are. It also has a model of the player (Player), which the tests hold it to, frame by
; frame.
;
; A step of the tune is SPEED frames. Each voice reads its pattern one event ahead, in the last frame of the step
; before the event's. When that brings a note, the voice's gate goes off and its envelope is made quick for that
; frame (a hard restart), so that the note's attack starts at once. Every frame, each voice takes the next entry of
; its instrument's wave (its control register and its note), and its pulse width sweeps.
;
; Start with play. It goes through three parts: step, in a step's first frame, starts what was read ahead; ahead,
; in its last, reads the next events (read_event, next_pattern); and voice, in every frame, writes the SID. X is
; the voice, 0 to 2, throughout.

REST            = $60                   ; (tools/tune.mjs)

; ---------- the start ----------
; The SID quiet, its filter and volume set for good, and every voice's first event read ahead, for the first step.
init            ldx #vars_end - vars - 1 ; everything to nothing
                lda #0
-               sta vars,x
                dex
                bpl -
                ldx #$14                ; the voices quiet
-               sta SID,x
                dex
                bpl -
                ldx #2
-               lda f_regs,x            ; the filter
                sta SID + $15,x
                lda #$fe                ; each voice's gate off
                sta gate,x
                lda #1                  ; its first event at the first step
                sta left,x
                lda ostart,x
                sta opos,x
                jsr next_pattern
                jsr read_event
                dex
                bpl -
                lda #VOLUME             ; (and the filter's mode)
                sta SID + $18
                rts

; ---------- a frame ----------
play            inc frame
                bne +
                inc frame + 1
+               lda tick
                bne same_step
                ldx #2                  ; the first frame of a step: what was read ahead starts
step            dec left,x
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
                lda i_wave,y
                sta wpos,x
                lda i_pwl,y
                sta pwl,x
                lda i_pwh,y
                sta pwh,x
                lda i_sr,y
                pha
                lda i_ad,y
                ldy voff,x
                sta SID + 5,y
                pla
                sta SID + 6,y
                lda #$ff                ; the gate on
gate_set        sta gate,x
step_on         dex
                bpl step
                lda #SPEED
                sta tick
same_step       dec tick
                bne voices
                ldx #2                  ; the last frame of a step: read on where an event ends
ahead           lda left,x
                cmp #1
                bne ahead_on
                jsr read_event
                lda pnote,x
                cmp #REST
                beq ahead_on
                lda #$fe                ; a note next: the hard restart
                sta gate,x
                ldy voff,x
                lda #0
                sta SID + 5,y
                sta SID + 6,y
ahead_on        dex
                bpl ahead
; Every frame: each voice's wave, frequency and pulse.
voices          ldx #2
voice           ldy wpos,x
                lda w_ctrl,y
                cmp #$ff                ; the wave goes on from another entry
                bne +
                lda w_note,y
                tay
                lda w_ctrl,y
+               and gate,x
                sta ctrl
                iny
                tya
                sta wpos,x
                lda w_note - 1,y
                bmi +                   ; that note, whatever is played
                clc
                adc note,x              ; (seven bits: $74 is -12)
+               and #$7f
                clc                     ; its frequency: from the table's octave (b-6 to a#7), halved for each
                adc #1                  ; octave down
                ldy #$ff
                sec
-               iny
                sbc #12
                bcs -
                adc #12                 ; (carry clear)
                sty shift
                tay
                lda f_lo,y
                sta flo
                lda f_hi,y
                ldy shift
-               cpy #7
                beq +
                lsr a
                ror flo
                iny
                bne -
+               ldy voff,x
                sta SID + 1,y
                lda flo
                sta SID,y
                lda pwl,x
                sta SID + 2,y
                lda pwh,x
                sta SID + 3,y
                lda ctrl
                sta SID + 4,y
                ldy ins,x               ; the pulse sweeps
                lda i_sweep,y
                bpl +
                dec pwh,x
+               clc
                adc pwl,x
                sta pwl,x
                bcc +
                inc pwh,x
+               dex
                bmi +
                jmp voice
+               rts

; ---------- reading ahead ----------
; The next event of voice X's pattern: pnote (REST, or the note transposed), dur and inst. A byte of a pattern is a
; note or REST below $80, a length from $80, an instrument from $c0, or $ff, the end. X kept.
read_event      jsr pat_byte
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

; A = the next byte of voice X's pattern. X kept.
pat_byte        ldy pat,x
                lda pat_lo,y
                sta ZP
                lda pat_hi,y
                sta ZP + 1
                ldy ppos,x
                inc ppos,x
                lda (ZP),y
                rts

; Voice X's next pattern from its list, and any transposition on the way. A byte of the list (orders) is a pattern
; below $80, a transposition from $80, or $ff and where in orders to go on. X kept.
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
+               sta pat,x
                lda #0
                sta ppos,x
                rts

; ---------- its table and its variables ----------
voff            .byte 0, 7, 14          ; each voice's registers

vars                                    ; (init clears them all)
tick            .byte 0                 ; frames left of this step
frame           .word 0                 ; frames played, for the tests
ctrl            .byte 0                 ; (scratch)
flo             .byte 0
shift           .byte 0
opos            .fill 3                 ; each voice's: where it is in orders
pat             .fill 3                 ; its pattern
ppos            .fill 3                 ; where it is in it
trans           .fill 3                 ; its transposition
inst            .fill 3                 ; the instrument for the notes it reads
dur             .fill 3                 ; how long the events it reads last
left            .fill 3                 ; steps left of the event playing
pnote           .fill 3                 ; the event read ahead: a note, or REST
note            .fill 3                 ; the note playing
ins             .fill 3                 ; its instrument
wpos            .fill 3                 ; where its wave is
gate            .fill 3                 ; $ff, or $fe while it releases
pwl             .fill 3                 ; its pulse width
pwh             .fill 3
vars_end
