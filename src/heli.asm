; SPDX-License-Identifier: GPL-2.0-or-later
; The police helicopter, by the browser game's design (specs/design.md there, "The police helicopter"), part 1:
; its searchlight. At heat 5 it comes from 220 pixels away, out of sight, and follows the player wherever they
; go, straight over buildings and water; once in view the panel says so. It matches the player's speed and
; closes the gap on top of that, drifting up to 5 pixels round them. While it is over them, within 21 pixels
; either way, the heat does not cool. Below heat 5 it flies straight on the way it is facing, lighting nobody
; up, and is gone once it is 300 pixels away and out of view; wasted or busted, it is gone at once.
;
; How the C64 does it (docs/ROADMAP.md): each axis on its own, in 8 bits, in sixteenths of a pixel a frame:
; distances are boxes, not circles; it comes from one of four sides; the ring is two frames turned by half a
; step, swapped every 4 frames. tests/e2e/play.mjs (Heli) does the same in JavaScript.
;
; Where it is: its code in the city screens' rows the panel hides, copied there at start (once_sq), and so are
; its variables and the ring's two frames (HELI_*, main.asm).

heli            .block

TOP             = 83                    ; its top speed in sixteenths of a pixel a frame: 260 px/s
ACC             = 2                     ; how much that changes in a frame: 312 px/s²
GO              = $40                   ; leaving: this fast, the way it faces (200 px/s)
FACING          = 7                     ; it turns to face where it goes from this fast (22 px/s)
FROM            = 220                   ; it comes from this far away
OVER            = 21                    ; over the player: this near either way (16 + 5)
FAR             = 128                   ; leaving: gone this far away either way, out of view
NEAR_GAP        = 120                   ; the gap it closes counts no further than this
RING_A          = HELI_RING_A / 64      ; the ring's two frames
RING_B          = HELI_RING_B / 64
                .cerror RING_B - RING_A != 16, "the ring's frames are picked by clock & 4, times 4"

; Its variables, in zero page the game leaves free (main.asm): X = 0 for across, 2 for down, as in player_at.
                .section heli_zp
h               .word ?, ?              ; where it is
v               .byte ?                 ; its speed, signed (and down, at v + 2)
f               .byte ?, ?, ?           ; the sixteenths of a pixel
fs              .byte ?                 ; the way it faces: GO, -GO or 0
last            .byte ?, ?, ?           ; the player's position a frame ago, low byte
said            .byte ?                 ; 1 once the panel has said it is overhead
leaving         .byte ?                 ; 1 below heat 5
nears           .byte ?                 ; how many ways it is within OVER this frame
fars            .byte ?                 ; how many ways it is FAR or further
dl              .byte ?                 ; a distance, its low byte
sgn             .byte ?                 ; and its high byte
lim             .byte ?                 ; clamp: the limit
pv              .byte ?                 ; the player's speed this frame, in sixteenths
                .send

; Once a frame from police.watch with heat, and through police.hook while it is about with none.
                .section heli_up
update          lda police.hook         ; (jmp, not rts: about)
                cmp #$60
                bne about
                lda status.heat         ; (not about: it comes at heat 5)
                cmp #5
                bcc +
                jmp spawn
+               rts
about           ldy #0
                sty nears
                sty fars
                lda status.heat
                cmp #5
                bcs +
                iny
+               sty leaving
                ldx #2
                jsr axis
                ldx #0
                jsr axis
                jmp cool
                .send

; Each axis (X): how it goes, and where.
                .section heli_ax1
axis            lda player_at,x         ; the player's speed: this frame's step, at most 5 either way
                tay
                sec
                sbc last,x
                sty last,x
                ldy #5
                jsr clamp
                asl
                asl
                asl
                asl
                sta pv
                lda player_at,x
                sec                     ; how far it is from them
                sbc h,x
                sta dl
                lda player_at + 1,x
                sbc h + 1,x
                sta sgn
                jmp ax2
                .send
                .section heli_ax2
ax2             lda dl                  ; the gap, at most NEAR_GAP either way
                asl
                lda sgn
                adc #0
                beq +                   ; (-128 to 127: as it is)
                inc fars                ; (further: far, FAR)
                lda sgn
                asl
                lda #$7f
                adc #0
                .byte $2c               ; (bit: past the next two bytes)
+               lda dl
                ldy #NEAR_GAP
                jsr clamp
                sta dl
                clc                     ; within OVER?
                adc #OVER - 1
                cmp #2 * OVER - 1
                bcs +
                inc nears
+               jmp ax3
                .send
                .section heli_ax3
ax3             lda pickups.clock       ; the drift round the player: a triangle of 4 every 256 frames
                lsr
                lsr
                lsr
                lsr
                clc
                adc axis_k,x
                and #15                 ; (-4 to 4)
                cmp #8
                bcc +
                eor #15
+               sbc #3
                clc
                adc dl
                cmp #$80                ; half of it, and the player's speed
                ror
                clc
                adc pv
                jmp ax4
                .send
                .section heli_ax4
ax4             bvc +
                lda pv                  ; (too much either way: as much as it can)
                asl
                lda #$7f
                adc #0
+               ldy leaving
                beq +
                lda fs,x                ; (leaving: straight on, the way it faces)
+               ldy #TOP
                jsr clamp
                sec                     ; its speed towards that
                sbc v,x
                bvc +
                eor #$80                ; (too much either way: the right sign, and more than ACC)
+               ldy #ACC
                jsr clamp
                jmp ax5
                .send
                .section heli_ax5
ax5             clc
                adc v,x
                sta v,x                 ; facing the way it goes, once it goes fast enough
                bpl +
                eor #$ff
+               cmp #FACING
                bcc +
                lda v,x
                and #$80
                ora #GO
                sta fs,x
+               jmp ax6
                .send
                .section heli_ax6
ax6             lda v,x                 ; and on: sixteenths kept, whole pixels added
                clc
                adc f,x
                tay
                and #15
                sta f,x
                tya
                ldy #0
                eor #$80                ; (-128 to 127 as 0 to 255, a sixteenth, back)
                lsr
                lsr
                lsr
                lsr
                sec
                sbc #8
                bpl +
                dey
+               clc
                adc h,x
                sta h,x
                tya
                adc h + 1,x
                sta h + 1,x
                rts
                .send

; Over the player with heat 5, and no police near: no cooling.
                .section heli_cool
cool            lda nears
                eor #2
                ora leaving
                ora police.around
                bne +
                inc status.cool
                bne +
                inc status.cool + 1
+               jmp ring
                .send
; The ring, when in sight.
                .section heli_ring
ring            ldx #3
-               lda h,x
                sta pickups.mid_x,x
                dex
                bpl -
                lda pickups.clock
                and #4
                asl
                asl
                ora #RING_A
                sta sprites.sp
                lda #YELLOW
                sta sprites.sc
                ldx sprites.n
                lda #0
                jsr pickups.in_view     ; (X kept)
                cpx sprites.n
                jmp listed
                .send
                .section heli_list
listed          beq hidden
                lda leaving
                bne unlist
                lda said
                bne +
                inc said
                ldx #status.MSG_HELI
                jmp status.say
+               rts
unlist          dec sprites.n           ; (leaving: no light)
                rts
hidden          lda leaving             ; out of view, leaving and far enough: gone
                beq +
                lda fars
                beq +
gone            lda #$60                ; (rts)
                sta police.hook
+               rts
                .send

; Not about, and heat 5: it comes from FROM above or below, out of sight, facing away.
                .section heli_spawn
spawn           ldx #3
-               lda player_at,x
                sta h,x
                dex
                bpl -
                lda #0
                ldx #last + 2 - v
-               sta v,x
                dex
                bpl -
                sta said
                jsr pickups.rnd
                and #1
                tay
                clc
                lda h + 2
                adc from_lo,y
                sta h + 2
                lda h + 3
                adc from_hi,y
                sta h + 3
                lda from_fs,y
                sta fs + 2
                lda #$4c                ; (jmp)
                sta police.hook
                rts
                .send

; A signed, at most Y either way.
                .section heli_clamp
clamp           sty lim
                cmp #$80
                bcs neg
                cmp lim
                bcc +
                tya
+               rts
neg             clc
                adc lim
                bcs +
                tya
                eor #$ff
                adc #1
                rts
+               sbc lim
                rts
                .send
                .section heli_data
axis_k          .byte 4, 0, 0           ; the drift: across the cosine (a quarter on), down the sine
from_lo         .byte <-FROM, <FROM     ; above, below
from_hi         .byte >-FROM, >FROM
from_fs         .char -GO, GO
                .send

                .bend
