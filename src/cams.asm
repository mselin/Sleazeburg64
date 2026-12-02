; SPDX-License-Identifier: GPL-2.0-or-later
; Sleazeburg128's GAGGLE cameras on modern (the browser game's "GAGGLE cameras"), in RAM bank 1 (src/bank1.asm
; includes it): how they look. Each stands on a tile of its own whose top-left (kind A) or top-right (kind B)
; character, 118 or 119, holds the pavement (tools/cams.mjs, which says where they stand and why so); frame,
; every frame at the end of tunes.entry, draws the camera into those two characters: on modern, black on a dark
; grey pole, its light lit for 34 frames in each 100 (the browser game's floor(clock * 1.5) % 3 = 0); on
; classic, the pavement alone again. The characters are in bank 0's RAM below $4000, which RCR_16K brings in for
; a moment; this code and the looks are above it, in bank 1's as ever.

cams            .block
RIDERS          = assist.RIDERS
MODERN          = assist.MODERN
GLYPHS          = game.CAMS_GLYPHS      ; characters 118 and 119, 8 bytes each
RCR_8K          = sounds.RCR_8K
RCR_16K         = sounds.RCR_16K
PERIOD          = 100                   ; frames: the light's two seconds ...
LIT_FOR         = 34                    ; ... of which it is lit for the first 34 (frame mod 100 <= 33)
NONE_AT         = 0                     ; looks' offsets: the pavement's (classic) ...
UNLIT_AT        = 16                    ; ... the camera unlit ...
LIT_AT          = 32                    ; ... and lit (tools/cams.mjs's CAM_LOOKS)

frame           ldy #NONE_AT            ; Y: the look
                lda RIDERS
                cmp #MODERN
                bne look_y
                ldx clock               ; on modern, its light's clock a frame on
                inx
                cpx #PERIOD
                bcc +
                ldx #0
+               stx clock
                ldy #UNLIT_AT
                cpx #LIT_FOR
                bcs look_y
                ldy #LIT_AT
look_y          cpy shown               ; drawn, if it is not already
                beq done
                sty shown
                tya
                ora #15
                tay
                ldx #15
                lda #RCR_16K
                sta MMU_RCR
draw            lda looks,y
                sta GLYPHS,x
                dey
                dex
                bpl draw
                lda #RCR_8K
                sta MMU_RCR
done            rts

shown           .byte $ff               ; the look drawn: none yet
clock           .byte 0
looks           .binary "cams128.bin"   ; tools/cams.mjs
                .cerror * - looks != 3 * 16, "three looks of two characters"
in_bank1        = (frame, draw, draw + 3, looks, looks + 47)
                .for where in in_bank1
                .cerror where < $4000 || where >= $c000, format("the cameras' $%04x is not in bank 1's", where)
                .next
                .cerror GLYPHS + 16 > $4000 || GLYPHS < $2000, "the cameras' characters are out of RCR_16K's reach"
                .bend
