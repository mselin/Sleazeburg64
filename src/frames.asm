; SPDX-License-Identifier: GPL-2.0-or-later
; The player on foot's pictures: the sprite frames, most of them made as they are needed.
;
; tools/assets.mjs draws 50 frames: eight directions in five walking poses, two swimming, and eight punching.
; Turning a figure over gives another of them, so the program file holds only sixteen (player_data, at
; PLAYER_FRAMES, where the video chip sees them), 1K for what would be 3200 bytes, and the rest are made from them
; when they are needed. Each is one of the sixteen as it is, or flipped left to right, or top to bottom (within
; lines 0-19: line 20 is empty), or both. player_made has, for each frame, the frame it is made from * 4, + 1 if
; flipped left to right, + 2 if top to bottom.
;
; foot.show asks point for a frame, and gets the sprite pointer to show; so start at point, and then make. One of
; the sixteen as it is is shown from where it is. One that is flipped is made into one of two buffers
; (PLAYER_BUFFERS), the one the sprite was not last shown from, so the picture being shown is never written over; and
; a frame made already is shown again from its buffer. Making one takes about 30 raster lines, so it is done only in
; a frame with time to spare (as pickups.update is): in another, the picture stays as it was for a frame longer.
;
; It all lives here, from PLAYER_FRAMES up: the sixteen frames, then the order to read a frame's bytes in for each
; way of flipping it, and the code. So the data comes first. The table of byte pairs turned round is at PAIRS_BACK
; (main.asm). What is left, up to the screens, is for code that runs from low down (the section low_more).

PLAYER_FRAME_COUNT = 50
PLAYER_PUNCH    = 42                    ; the frames punching, by direction (after walking and swimming)
BUFFER_SPRITE   = PLAYER_BUFFERS / 64

frames          .block
; ---------- what they are made from ----------
; The sixteen frames the program file holds.
player_data     .binary "player.bin"
                .cerror size(player_data) != 16 * 64, "sixteen frames"
pairs_back      = PAIRS_BACK            ; a byte of four pixel pairs with them in the opposite order (main.asm)
; For each way of flipping a frame (1: left to right, 2: top to bottom, 3: both), where in the frame it is
; made from each byte of it is read from: lines 0-19 turned over, three bytes a line, and line 20 as it is.
order
.for f = 1, f < 4, f += 1
.for i = 0, i < 63, i += 1
                .byte i >= 60 ? i : ((f & 2) != 0 ? 19 - i / 3 : i / 3) * 3 + ((f & 1) != 0 ? 2 - i % 3 : i % 3)
.next
.next
                .cerror (order & 255) + 3 * 63 > 256, "the reading orders cross a page"
order_lo        .byte <order, <(order + 63), <(order + 126)

; ---------- what is remembered ----------
                .section bss
held            .byte ?, ?              ; the frame each buffer holds ($ff: none yet)
shown           .byte ?                 ; the buffer the sprite was last shown from: 0 or 1
                .send

; ---------- a frame to show ----------
; In: A = a frame, 0-49. Out: A = the sprite pointer to show it from. Uses X and Y.
point           tax
                lda player_made,x
                lsr
                bcs +
                lsr
                bcs +
                adc #PLAYER_SPRITE      ; one of the sixteen, as it is (the carry is clear: bit 1 was)
                rts
+               txa
                ldy #1
-               cmp held,y              ; made already?
                beq +
                dey
                bpl -
                lda busy                ; no: made only in a frame with time to spare, with no colour memory
                bne late                ; to work out and the screen not moving a character
                jsr screen_moves
                bcs late
                lda shown               ; into the buffer not shown
                eor #1
                pha
                tay
                txa
                sta held,y
                jsr make
                pla
                tay
+               sty shown
                tya
                clc
                adc #BUFFER_SPRITE
                rts
late            lda frame.next_sp       ; else what was shown stays a frame longer: unless it was the car, when
                cmp #CAR_SPRITE         ; it is the frame this one is made from, as it is
                bcc +
                cmp #CAR_SPRITE + 16
                bcs +
                lda player_made,x
                lsr
                lsr
                clc
                adc #PLAYER_SPRITE
+               rts

; ---------- making one ----------
; Make frame X, a flipped one, in buffer Y. Uses A, X and Y. It writes the addresses into its loop (get, from, to),
; which runs 63 times.
make            lda player_made,x
                pha
                and #3                  ; how it is flipped: 1-3
                tax
                lda order_lo - 1,x
                sta get + 1
                pla
                lsr
                lsr                     ; the frame it is made from: 0-15, 64 bytes each
                pha
                lsr
                lsr
                clc
                adc #>PLAYER_FRAMES
                sta from + 2
                pla
                and #3
                lsr
                ror
                ror
                ora #<PLAYER_FRAMES
                sta from + 1
                lda buffer_lo,y
                sta to + 1
                txa
                lsr                     ; C: flipped left to right (kept all through the loop)
                ldx #62                 ; line 20 too: empty in all of them
get             ldy order,x
from            lda $ffff,y
                bcc to
                tay                     ; left to right: each byte's pixels turned round too
                lda pairs_back,y
to              sta PLAYER_BUFFERS,x
                dex
                bpl get
                rts

buffer_lo       .byte <PLAYER_BUFFERS, <(PLAYER_BUFFERS + 64)
                .cerror (PLAYER_BUFFERS & $ff) > $80, "the buffers cross a page"
                .cerror (PLAYER_FRAMES & 255) != 0, "the player's frames start on a page"

; How each frame is made from the sixteen.
player_made     .binary "player-made.bin"

; ---------- at start ----------
; Nothing made yet.
                .section tile_room1     ; (run once, at start, from where the panel's message goes: main.asm)
                .section once_msg
init            lda #$ff
                sta held
                sta held + 1
                lda #0
                sta shown
                rts
                .send
                .send

                .bend
