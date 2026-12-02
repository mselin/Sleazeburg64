; SPDX-License-Identifier: GPL-2.0-or-later
; Sleazeburg128's GAGGLE cameras on modern (the browser game's "GAGGLE cameras", mselin/gta-c64's js/cams.js), in
; RAM bank 1 (src/bank1.asm includes it): what they see, and how they look. tests/e2e/cams-model.mjs is the model
; of it that the tests hold it to.
;
; Each stands on a tile of its own whose top-left (kind A) or top-right (kind B) character, 118 or 119, holds
; the pavement (tools/cams.mjs, which says where they stand and why so). frame, every frame at the end of
; tunes.entry, draws a camera into each kind's character: on modern, black on a dark grey pole, its light lit for
; 34 frames in each 100 (the browser game's floor(clock * 1.5) % 3 = 0), or for 50 frames after a report
; flashing (floor(clock * 8) & 1: lit in frames 7-12 and 19-24 of each 25); on classic, the pavement alone again.
; Every camera of a kind looks the same, flashing too: none comes within a screen of another of its kind, so the
; one on screen is the one that reported. The characters, and bank 0's bytes below, are in its RAM below $4000,
; which RCR_16K brings in for a moment; this code and its bytes are above it, in bank 1's as ever.
;
; watch, after a pass of the main loop on modern (src/assist.asm's frame, before its count, while src/dial.asm's
; fast still has car.fwd's high byte):
;
; - sight: the camera that sees the player at player_at, from its table (tools/cams.mjs's camSight: 24 x 24 cells
;   of 8 pixels, the browser's sees() at each cell's middle), $ff none; no two see one place. It goes to bank 0's
;   CAM_SEES (src/status.asm), whose boost makes a crime the camera sees count half again, calls the next police
;   car at once and leaves the camera in CAM_SAW for this;
; - watching: while a camera sees the player with heat on them, the heat does not cool (status.asm's cool back to
;   its 9 seconds; not when its low byte is 0, as the main loop may be in the middle of counting it down);
; - reckless driving: in a car a camera sees, faster than 125 pixels a second, or 60 on the pavement, is a crime
;   of 2, which each camera reports once in 4 seconds: CAM_CRIME, for src/dial.asm's done to add (boosted, as it
;   is seen), once it has added the last. The speed is |car.fwd|, not the browser's with the slide in it;
; - reports (CAM_SAW): that camera's kind flashes for a second and says one of the six CAM_SEEN lines in turn
;   (src/assist.asm's MSG_CAM), at most once in 6 seconds, and not when something was said since (status.asm's
;   said128: the browser says its line first and a rise in heat after it), nor over braking's words.

cams            .block
RIDERS          = assist.RIDERS
MODERN          = assist.MODERN
FOOT            = assist.FOOT
FAST            = assist.FAST           ; car.fwd's high byte, or $80: car.update has not run since assist.count
SPEED_LO        = game.BRAKES_SPEED_LO  ; and its low byte
GROUND          = game.CAMS_GROUND      ; the kind of tile under the car's middle
PLAYER_AT       = game.CAMS_PLAYER_AT   ; x, then y
HEAT            = game.CAMS_HEAT
COOL            = game.CAMS_COOL
COOL_FRAMES     = game.CAMS_COOL_FRAMES
SEES            = game.CAMS_SEES        ; bank 0's, below $4000 (src/status.asm)
SAW             = game.CAMS_SAW
CRIME           = game.CAMS_CRIME
GLYPHS          = game.CAMS_GLYPHS      ; characters 118 and 119, 8 bytes each
RCR_8K          = sounds.RCR_8K
RCR_16K         = sounds.RCR_16K
PERIOD          = 100                   ; frames: the light's two seconds ...
LIT_FOR         = 34                    ; ... of which it is lit for the first 34 (frame mod 100 <= 33)
BEAT            = 25                    ; flashing: lit in frames 7-12 and 19-24 of each 25
NONE_AT         = 0                     ; looks' offsets: the pavement's (classic) ...
UNLIT_AT        = 16                    ; ... the camera unlit ...
LIT_AT          = 32                    ; ... and lit (tools/cams.mjs's CAM_LOOKS) ...
KIND_B          = 8                     ; ... kind B's character 8 on
PAVEMENT        = 4                     ; GROUND: pavement or plaza (tools/assets.mjs's KIND_OF)
SPEEDING        = 640                   ; car.fwd, in 1/256 pixel a frame: 125 pixels a second (CAM.speeding) ...
ON_PAVEMENT     = 307                   ; ... and 60 (CAM.pavement): 59.96
RECKLESS        = 2 * 2                 ; the crime, in half points (CAM.reckless)
AGAIN           = 4 * 50                ; frames before a camera reports it again (CAM.again)
FLASH           = 50                    ; frames a kind flashes after a report
SAY_GAP         = 6 * 50                ; frames from one line to the next (CAM.sayGap)
LINES           = 6                     ; (src/assist.asm's SAID_CAM)
CAMS            = 17
CELLS           = 24                    ; a camera's table: 24 x 24 cells of 8 pixels, a bit each
SIDE            = CELLS * 8
TABLE           = CELLS * CELLS / 8

; Each frame: the clock, the countdowns and the looks on modern; on classic the pavement, and nobody sees.
frame           lda RIDERS
                cmp #MODERN
                beq on_modern
                ldx told                ; classic: CAM_SEES $ff, if watch left it else ...
                inx
                beq +
                lda #RCR_16K
                sta MMU_RCR
                lda #$ff
                sta SEES
                sta told
                lda #RCR_8K
                sta MMU_RCR
+               ldx #1                  ; ... and each kind's character the pavement alone
-               ldy #NONE_AT
                jsr show
                dex
                bpl -
                rts

on_modern       ldx clock               ; its light's clock a frame on
                inx
                cpx #PERIOD
                bcc +
                ldx #0
+               stx clock
                ldx #CAMS - 1           ; the countdowns
-               lda saw_wait,x
                beq +
                dec saw_wait,x
+               dex
                bpl -
                lda line_wait
                bne +
                lda line_wait + 1
                beq ++
                dec line_wait + 1
+               dec line_wait
+               ldx #1                  ; X: the kind
each_kind       ldy #UNLIT_AT           ; lit for the first 34 frames of 100 ...
                lda clock
                cmp #LIT_FOR
                bcs +
                ldy #LIT_AT
+               lda flashing,x
                beq steady
                dec flashing,x
                ldy #UNLIT_AT           ; ... or flashing
                lda clock
-               cmp #BEAT
                bcc +
                sbc #BEAT
                bcs -                   ; (always)
+               cmp #19
                bcs lit
                cmp #7
                bcc steady
                cmp #13
                bcs steady
lit             ldy #LIT_AT
steady          jsr show
                dex
                bpl each_kind
                rts

; Kind X's character (0 A, 1 B) as the look at Y in looks (NONE_AT, UNLIT_AT, LIT_AT), if it is not already. X
; kept.
show            tya
                cmp shown,x
                beq shown_rts
                sta shown,x
                stx which
                txa                     ; kind B's 8 bytes on
                beq +
                lda #KIND_B
+               ora shown,x
                ora #7
                tay                     ; Y: the look's last byte ...
                and #15
                tax                     ; ... and X its character's
                lda #RCR_16K
                sta MMU_RCR
                lda #8
                sta bytes
draw            lda looks,y
                sta GLYPHS,x
                dey
                dex
                dec bytes
                bne draw
                lda #RCR_8K
                sta MMU_RCR
                ldx which
shown_rts       rts

; After a pass of the main loop, on modern.
watch           ldx #CAMS - 1           ; sight: the camera whose table has the player's cell
look            lda PLAYER_AT
                sec
                sbc ox_lo,x
                sta dx
                lda PLAYER_AT + 1
                sbc ox_hi,x
                bne next
                lda dx
                cmp #SIDE
                bcs next
                lda PLAYER_AT + 2
                sec
                sbc oy_lo,x
                sta dy
                lda PLAYER_AT + 3
                sbc oy_hi,x
                bne next
                lda dy
                cmp #SIDE
                bcc cell
next            dex
                bpl look
                bmi seen                ; (always: X = $ff, none)
cell            lda dx                  ; the cell's bit, $80 >> (column & 7) ...
                lsr a
                lsr a
                lsr a
                and #7
                tay
                lda masks,y
                sta mask
                lda dy                  ; ... in byte row * 3 + column / 8
                lsr a
                lsr a
                lsr a
                sta row
                asl a
                adc row                 ; (C clear: row < 24)
                sta row
                lda dx
                asl a
                rol a
                rol a
                and #3
                clc
                adc row
                tay
                lda tab_lo,x
                sta cell_at + 1
                lda tab_hi,x
                sta cell_at + 2
cell_at         lda $ffff,y
                and mask
                beq next
seen            stx now                 ; X: the camera that sees the player, $ff none
                txa
                bmi watched
                lda HEAT                ; watching: with heat on them, it does not cool ...
                beq watched
                lda COOL                ; ... (unless the main loop may be counting it down)
                beq watched
                lda #<COOL_FRAMES
                sta COOL
                lda #>COOL_FRAMES
                sta COOL + 1
watched         lda #0                  ; reckless driving where it is seen
                sta caught
                txa
                bmi window
                lda FOOT                ; in a car ...
                bne window
                lda saw_wait,x          ; ... this camera has not reported for 4 seconds ...
                bne window
                lda FAST                ; ... and car.update has run: |car.fwd| ...
                cmp #$80
                beq window
                ldy #<(SPEEDING + 1)    ; ... over 640, or 307 on the pavement
                lda #>(SPEEDING + 1)
                sty limit
                sta limit + 1
                lda GROUND
                cmp #PAVEMENT
                bne +
                ldy #<(ON_PAVEMENT + 1)
                lda #>(ON_PAVEMENT + 1)
                sty limit
                sta limit + 1
+               lda FAST
                bpl +
                lda #0
                sec
                sbc SPEED_LO
                tay
                lda #0
                sbc FAST
                jmp ++
+               ldy SPEED_LO
+               cpy limit
                sbc limit + 1
                bcc window
                inc caught
window          lda #RCR_16K            ; bank 0's bytes: who sees, ...
                sta MMU_RCR
                stx SEES
                stx told
                ldy SAW                 ; ... which saw a crime (Y), ...
                lda #$ff
                sta SAW
                lda caught               ; ... and the crime, once bank 0 has added the last (else next frame)
                beq shut
                lda CRIME
                bne busy
                lda #RECKLESS
                sta CRIME
                bne shut                ; (always)
busy            lda #0
                sta caught
shut            lda #RCR_8K
                sta MMU_RCR
                lda caught
                beq +
                lda #AGAIN
                sta saw_wait,x
+               cpy #$ff                ; a report: its kind flashes ...
                beq stepped
                tya
                and #$1f
                tax
                lda x_lo,x              ; (kind B's in the right half of its tile)
                and #KIND_B
                beq +
                lda #1
+               tax
                lda #FLASH
                sta flashing,x
                lda line_wait           ; ... and says so, if it has not for 6 seconds ...
                ora line_wait + 1
                bne stepped
                lda #<SAY_GAP
                sta line_wait
                lda #>SAY_GAP
                sta line_wait + 1
                tya                     ; ... unless something was said since (it has had its say) ...
                and #$40
                ora assist.msg          ; ... or braking has something to say
                bne stepped
                lda line
                clc
                adc #assist.MSG_CAM
                sta assist.msg
stepped         ldx line                ; the next line in turn, each pass
                inx
                cpx #LINES
                bcc +
                ldx #0
+               stx line
                rts

; Its bytes (cams-model.mjs reads them from shown on, in this order).
shown           .byte $ff, $ff          ; each kind's look drawn: none yet
clock           .byte 0
flashing        .byte 0, 0              ; each kind's frames left flashing
line_wait       .word 0                 ; frames before another line
line            .byte 0                 ; the line it says next (0-5)
told            .byte $ff               ; what CAM_SEES has: the camera that sees the player, $ff none
saw_wait        .fill CAMS, 0           ; each camera's frames before it reports reckless driving again
now             .byte $ff               ; (watch's)
caught          .byte 0                 ; reckless driving seen this pass
limit           .word 0
dx              .byte 0
dy              .byte 0
row             .byte 0
mask            .byte 0
which           .byte 0                 ; (show's)
bytes           .byte 0
masks           .byte $80, $40, $20, $10, 8, 4, 2, 1
tab_lo
                .for i in range(CAMS)
                .byte <(tables + i * TABLE)
                .next
tab_hi
                .for i in range(CAMS)
                .byte >(tables + i * TABLE)
                .next
looks           .binary "cams128.bin"   ; tools/cams.mjs
                .cerror * - looks != 3 * 16, "three looks of two characters"
sight           .binary "cams128-sight.bin" ; (tools/cams.mjs's camSight: eight lists, then the tables)
                .cerror * - sight != CAMS * (8 + TABLE), "a camera's place and table for each of 17"
x_lo            = sight
ox_lo           = sight + 4 * CAMS
ox_hi           = sight + 5 * CAMS
oy_lo           = sight + 6 * CAMS
oy_hi           = sight + 7 * CAMS
tables          = sight + 8 * CAMS
in_bank1        = (frame, show, draw, shown_rts, window, shut + 4, shown, bytes, looks, looks + 47)
                .for where in in_bank1
                .cerror where < $4000 || where >= $c000, format("the cameras' $%04x is not in bank 1's", where)
                .next
                .cerror GLYPHS + 16 > $4000 || GLYPHS < $2000, "the cameras' characters are out of RCR_16K's reach"
                .cerror CRIME >= $4000 || SEES >= $4000 || SAW >= $4000, "bank 0's camera bytes out of RCR_16K's"
                .for where in (FAST, SPEED_LO, GROUND, PLAYER_AT, PLAYER_AT + 3, HEAT, COOL, COOL + 1, FOOT)
                .cerror !assist.common(where), format("the cameras use $%04x, outside the common RAM", where)
                .next
                .bend
