; SPDX-License-Identifier: GPL-2.0-or-later
; The raster interrupts, and the handshake with the main loop.
;
; A frame starts at the bottom of the screen. The bottom interrupt, in the border on line 250, puts in place the
; frame that the main loop (main.asm) left ready, and the loop, which has waited for that (wait), then has until the
; next line 250 to work out the one after and hand it over (publish). It works on next_ and the interrupt shows
; cur_, so a frame that is not ready in time is late and never half made: the last one is shown again (missed).
;
; Three interrupts a frame are here, and the sprite multiplexer's (sprites.asm) comes between the bottom one and the
; split, as often as it has sprites to use again. Each sets the line and the address of the next:
;
;   line 250  bottom. Puts in place the city's mode, fine scroll, screen and sprites for the next frame, and
;             plays the music: a test build's tune, or Sleazeburg128's radio (dial.asm, which on that machine also
;             puts an interrupt of its own on line 40, on the way to the next one).
;   line 213  split. The city ends after line 215 whatever its fine scroll, and lines 216-222 are black.
;   line 221  panel_irq. The panel starts on line 223 in its own mode, colours and scroll.
;
; Start with wait and publish, then bottom, which is the whole of the handshake. They are apart because the order
; here is that in memory. split and panel_irq are a matter of timing, and this is how it works:
;
; The video chip fetches a row of characters on a "bad line", a line whose low three bits equal the vertical fine
; scroll, and shows the row for eight lines. The city's last row (20) has its bad line somewhere in 208-215. The
; panel must start on line 223 for every fine scroll, so 223 has to be a bad line and 216-222 must not be: one
; there would start the panel early, or show row 20 again. So the fine scroll is set to 6 early in line 215
; (unless it is 7, when 215 is row 20's own bad line), and to 7 once line 216 has begun, which leaves 223 as the
; next bad line. From line 216 the mode is extended colour plus bitmap, which is invalid and shows black whatever
; the multicolour bit says: that hides what is left of row 20, so the city has a fixed edge, and lets the panel's
; character mode be set while it is black.
;
; Two writes are timed to the cycle, and both are aimed at the right border and the start of the next line,
; after one line's picture and before the next one's: the black mode for line 216 at the end of line 215,
; and the panel's mode at the end of line 222. That window is about twenty cycles wide, and the loops that
; wait for a line land anywhere in seven, so each wait is followed by a fixed delay that puts the write in
; the middle of it. With fine scroll 7, line 215 is a bad line, which holds the processor until cycle 55
; whenever it reaches it. If the wait ends before that, the delay is held there and the write lands at the end
; of line 215; if it ends there (sprites fetched early in line 215 can make it), at cycle 55-57, the write lands
; early in line 216, a few cycles before its picture. Those few cycles are why no sprite may be fetched on line
; 216 or below (traffic.show): one would take them, and the band would start a pixel late.
;
; The split's interrupt comes on line 213, two lines early: when the line it comes on is a bad line (fine scroll
; 5), the processor only gets to it at cycle 55, and it must still be waiting before line 215 begins.

SPLIT_LINE      = 213
BLACK_LINE      = 216
PANEL_LINE      = 223
PANEL_IRQ_LINE  = 221
BOTTOM_LINE     = 250
CITY_D011       = %00010000     ; screen on, 24 rows; the fine scroll goes in bits 0-2
CITY_D016       = %00010000     ; multicolour, 38 columns; the fine scroll goes in bits 0-2
BLACK_D011      = %01110111     ; extended colour and bitmap modes as well: invalid, so black
PANEL_D011      = %00010111     ; fine scroll 7: a bad line on 223
PANEL_D016      = %00001000     ; two-colour characters, 40 columns, no scroll

frame           .block

; ---------- the frame being made, and the one shown ----------
; The main loop writes next_ and the bottom interrupt copies it to cur_. The copy goes by the order of these, sprite
; 0's six bytes in a row in both.
                .section zp
commit          .byte ?         ; 1 when next_ holds a frame for the bottom interrupt to put in place
next_d011       .byte ?
next_d016       .byte ?
next_d018       .byte ?
next_sx         .byte ?         ; sprite 0, the player's car or the player on foot: x (low 8 bits), x bit 8,
next_sxh        .byte ?         ; y, pointer, whether it is on, and its colour, with bit 7 set for a
next_sy         .byte ?         ; multicolour sprite
next_sp         .byte ?
next_d015       .byte ?
next_sc         .byte ?
cur_d011        .byte ?         ; what the city is shown with this frame
cur_d016        .byte ?
cur_d018        .byte ?
cur_sx          .byte ?
cur_sxh         .byte ?
cur_sy          .byte ?
cur_sp          .byte ?
cur_d015        .byte ?
cur_sc          .byte ?
fresh           .byte ?         ; bottom: 1 when it put a new frame in place, 0 when it showed the last again
                .send

                .section bss
count           .word ?         ; frames shown
missed          .word ?         ; frames shown again because the main loop had not finished the next one
                .send

; ---------- the handshake, on the main loop's side ----------
; Wait until the bottom interrupt has taken the frame published last: the start of a pass of the main loop, with
; next_ free to be written again. X and Y kept.
wait            lda commit
                bne wait
                rts

; next_ holds the next frame, whole: the next bottom interrupt may take it. X and Y kept. (video.follow may publish
; before it copies the screen, as that can go on past the interrupt: video.asm.)
publish         lda #1
                sta commit
                rts

; ---------- line 213: the city ends ----------
; In time for line 215, one of two ways, as the fine scroll leaves that line a bad one or not (the opening).
; black_6 and black_7 are the timed write, for line 216's black.
split           pha
                txa
                pha
                tya
                pha
                lda cur_d011
                and #7
                cmp #7
                beq scroll7
                lda #BLACK_LINE - 1     ; scrolls 0-6: line 215 is no bad line
-               cmp VIC_RASTER
                bne -
                lda #CITY_D011 | 6      ; so that 216 is no bad line with scroll 0
                sta VIC_CTRL1
                ldy #9                  ; 44 cycles: to the end of line 215's picture
-               dey
                bne -
                lda #BLACK_D011 & ~1    ; black, still with scroll 6. The write lands in cycles 60-66
black_6         sta VIC_CTRL1
                jmp band
scroll7         lda #BLACK_LINE - 1     ; scroll 7: line 215 is row 20's bad line
-               cmp VIC_RASTER
                bne -
                nop                     ; into the bad line, which holds the processor to cycle 55
                nop
                nop
                nop
                nop
                nop
                lda #BLACK_D011
black_7         sta VIC_CTRL1
band            lda #0                  ; no sprites below the city
                sta SPRITE_ON
                lda #BLACK
                sta VIC_BACKGROUND
                lda #PANEL_D016
                sta VIC_CTRL2
                lda #BLACK_D011         ; scroll 7, for the panel's bad line on 223, once on line 216
                ldx #BLACK_LINE
-               cpx VIC_RASTER
                bne -
                sta VIC_CTRL1
                lda #PANEL_IRQ_LINE     ; the panel's own interrupt next, rather than waiting here
                sta VIC_RASTER
                lda #<panel_irq
                sta $fffe
                lda #>panel_irq
                sta $ffff
                lda #1
                sta VIC_IRQ
                pla
                tay
                pla
                tax
                pla
                rti

; ---------- line 221: the panel starts ----------
; It comes in the black band, where no bad line can hold it up. panel_on is the timed write, at the end of line 222.
panel_irq       pha
                txa
                pha
                tya
                pha
                ldx #PANEL_D011
                lda #PANEL_LINE - 1
-               cmp VIC_RASTER
                bne -
                lda #D018_PANEL         ; the panel's screen, before its bad line reads it
                sta VIC_MEMORY
                ldy #9                  ; 44 cycles + the 6 above: to the end of line 222's picture
-               dey
                bne -
panel_on        stx VIC_CTRL1           ; lands in cycles 57-63 of line 222
                lda #BOTTOM_LINE
                sta VIC_RASTER
                lda #<BOTTOM_IRQ
                sta $fffe
                lda #>BOTTOM_IRQ
                sta $ffff
                lda #1
                sta VIC_IRQ
                pla
                tay
                pla
                tax
                pla
                rti

; ---------- line 250: the next frame is put in place ----------
; The published frame becomes the shown one, or the last is shown again if there is none (late), and all of it goes to
; the video chip, in the border, where nothing of it shows. Then sprites.show_frame does the same for sprites 1-7. The
; main loop goes on from wait when this returns.
.if C128 != 0
BOTTOM_IRQ      = radio.bottom          ; Sleazeburg128's goes to 2 MHz first, then here (src/dial.asm)
.else
BOTTOM_IRQ      = bottom
.endif
bottom          cld                     ; (it may come in the middle of the main loop's sums in decimal: jobs.tick)
                pha
                txa
                pha
                tya
                pha
                lda commit
                beq late
                lda next_d011
                sta cur_d011
                lda next_d016
                sta cur_d016
                lda next_d018
                sta cur_d018
                ldx #5
-               lda next_sx,x
                sta cur_sx,x
                dex
                bpl -
                .cerror next_sc - next_sx != 5 || cur_sc - cur_sx != 5, "the sprite registers are copied as six"
                lda #0
                sta commit
                lda #1
                bne ++
late            inc missed
                bne +
                inc missed + 1
+               lda #0
+               sta fresh
                lda cur_d011
                sta VIC_CTRL1
                lda cur_d016
                sta VIC_CTRL2
                lda cur_d018
                sta VIC_MEMORY
                lda #DARK_GREY
                sta VIC_BACKGROUND
                lda cur_sx              ; sprite 0, the player's car or the player (sprites.show_frame sets its
                sta SPRITE_X            ; x bit 8 and whether it is multicolour, and switches it on with the
                lda cur_sy              ; others)
                sta SPRITE_Y
                lda cur_sc
                sta SPRITE_COLOUR
                lda cur_sp
                sta SCREEN_A + $3f8
                sta SCREEN_B + $3f8
                inc count
                bne +
                inc count + 1
+               lda fresh
                lsr
                jsr sprites.show_frame  ; sprites 1-7, and the next interrupt: the multiplexer's or the split's
.if C128 != 0
                jsr radio.irq           ; Sleazeburg128: the ack, and a frame of the radio (dial.asm)
.else
                lda #1
                sta VIC_IRQ
.endif
.if MUSIC != 0
                jsr tune.play
.endif
shown           pla                     ; (the tests stop here: a frame is in place)
                tay
                pla
                tax
                pla
                rti

; ---------- at the start ----------
; Start the interrupts with the city shown as cur_ says. The interrupts stay
; masked: main.asm's start lets them in when all the rest is set up.
                .section once_sq        ; (run once, at start, from where the multiplications' table goes: main.asm)
init            lda #0
                sta cur_d015            ; no sprite until the main loop places one
                sta next_d015
                sta SPRITE_MC
                sta SPRITE_EXPAND_X
                sta SPRITE_EXPAND_Y
                sta SPRITE_BEHIND
                jsr sprites.init
                lda #0
                sta commit
                sta count
                sta count + 1
                sta missed
                sta missed + 1
                lda #<split
                sta $fffe
                lda #>split
                sta $ffff
                lda #SPLIT_LINE
                sta VIC_RASTER
                lda cur_d011            ; bit 7 clear: the interrupt lines are below 256
                sta VIC_CTRL1
                lda cur_d016
                sta VIC_CTRL2
                lda cur_d018
                sta VIC_MEMORY
                lda #1
                sta VIC_IRQ_MASK
                sta VIC_IRQ             ; forget one that may be waiting
                rts
                .send

                .bend
