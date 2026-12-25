; SPDX-License-Identifier: GPL-2.0-or-later
; The police helicopter, by the browser game's design (specs/design.md there, "The police helicopter"): its
; searchlight, its body and rotor, facing the way it went most, and its chop. At heat 5 it comes from out of sight,
; above or below, and follows the player wherever they go, straight over buildings and water; once in view the panel
; says so. It keeps up with the player and closes the gap on top of that, drifting up to 4 pixels round them. While
; it is over them, within 21 pixels either way, and no police are near, the heat does not cool. Below heat 5 it
; flies straight on, up or down the way it came, lighting nobody up, and is gone once it is out of view; wasted or
; busted, it is gone at once (police.calm).
;
; The idea is to keep where it is from the player, each axis on its own, not where it is in the city. Then it keeps
; up at any speed by itself, and each frame only has to close some of the gap: a thirty-second of what is left to
; where it drifts to.
;
; A frame that moves the colour memory (`busy`, main.asm) has no time to spare (#233). At heat 5 the helicopter does
; less in it, and makes up for it where it can:
;   - it closes none of the gap, and in the frame before, twice as much, a sixteenth (drift);
;   - its sprites are those listed the frame before (look).
;
; To read it, start at `update`, called once a frame while there is heat. While the helicopter is about, police.hook
; is a jmp to `about`, a frame of it, so that it goes on without heat too. The parts:
;
;   It comes                   update, arrive
;   A frame of it              about, and the window's corner
;   Its sound                  chop
;   Where it is                drift, each, close, where
;   What is seen               look, lit, face, tell; gone, its end; and the ring
;
; It is in pieces, where there is room (main.asm), joined by jmp: the city screens' rows 21-24, which the panel
; hides (screen B's in the program file where they are, screen A's copied there at start), the font's blank
; characters, the tables by tile and the code copied up. Its variables are in zero page the game leaves free.
;
; Where the C64 differs from the browser game: distances are boxes, not circles, and the ring of light is one frame
; of dots. tests/e2e/heli-model.mjs does the same in JavaScript, and the tests hold the two to each other.

heli            .block

FROM            = 120                   ; it comes from this far above or below: out of sight (the window shows 84)
GO              = 4                     ; leaving: this many pixels a frame (200 px/s)
OVER            = 21                    ; over the player: this near either way (16 + 5)
ROWS_A          = SCREEN_A + ROWS * 40  ; the rows of the city screens the panel hides
ROWS_B          = SCREEN_B + ROWS * 40
HELI_AT         = $0300                 ; its rotor's two frames and its body's east and west (waiting.asm) ...
NS              = $07c0                 ; ... and its body's north or south, turned over between them
ROTOR           = HELI_AT / 64
RING            = (ROWS_B + 56) / 64    ; the ring's frame, there
                .cerror (ROWS_B + 56) % 64 != 0, "the ring's frame is not where a sprite's can be"

; Its variables, in zero page (main.asm): X = 0 for across, 2 for down, as in player_at.
                .section heli_zp
d               .word ?, ?              ; where it is from the player: 1/256 pixel, then pixels, signed
said            .byte ?                 ; 1 once the panel has said it is overhead (arrive clears it with d) ...
faces           .byte ?                 ; ... and which way it faces: 0 east, 1 west, 17 north or south (eor 14:
                                        ; the body's frame)
last            .byte ?, ?, ?, ?        ; ... and where it was 8 frames before (low bytes), then how far it went
                                        ; since: across, then down (arrive clears these too)
h               .word ?, ?              ; where it is in the city
fs              .byte ?                 ; leaving: pixels a frame down (up: negative)
nears           .byte ?                 ; whether it is within OVER each way this frame (each)
t               .byte ?                 ; bit 7: twice as much of the gap closed this frame (drift); face's u
closing         .word ?                 ; how much of the gap it closes this frame
                .send
                .section zp
kept            .byte ?                 ; how many things were listed once its sprites were (look)
                .send

; ---------- it comes ----------
; Once a frame from police.watch with heat (paint_heli), and through police.hook without.
                .section tile_room2     ; (where there is room: main.asm)
update          lda status.heat         ; heat 5 and not about: it comes
                cmp #5
                bcc +
                lda police.hook
                cmp #$60                ; (rts)
                beq arrive
+               jmp police.hook
; Not about, and heat 5: it comes from FROM above or below, which is also the way it goes once the heat drops (away).
; It faces east until it has flown far enough to tell (faces).
arrive          lda #0
                ldx #last + 3 - d
-               sta d,x
                dex
                bpl -
                jsr pickups.rnd
                and #1
                tax
                jmp spawn2
                .send
                .section tile_room6
spawn2          sta SID + 13            ; (A 0 or 1: sustain 0, the quickest releases, for chop)
                lda come_from,x
                sta d + 3
                lda away,x
                sta fs
                lda #$4c                ; (jmp)
                sta police.hook
                rts
                .send
                .section heli_font2     ; (the font's blank character 59: main.asm)
come_from       .char -FROM, FROM
away            .char -GO, GO
                .send

; ---------- a frame of it ----------
                .section heli_b1        ; (screen B's hidden rows: main.asm)
; From police.hook, while it is about. The window's corner and the sound first (corner goes on to chop). Then, with
; heat 5, where it is (drift), whether it keeps the heat from cooling, and its sprites (look); below heat 5 it flies
; straight on, fs pixels down or up, and its sprites are listed afresh (fresh), which ends it once out of view.
about           jsr corner              ; (for pickups.in_view, in light)
                lda status.heat
                cmp #5
                bcs +
                lda fs                  ; below heat 5: straight on
                bpl leave
                dec h + 3
leave           clc
                adc h + 2
                sta h + 2
                bcc light
                inc h + 3
                bcs light               ; (always)
+               jsr drift
                lda nears               ; over the player both ways with heat 5, and no police near: no cooling
                and #$c0                ; (status.update cools after this, by one frame)
                ora police.around
                bne seen
                inc status.cool
                bne seen
                inc status.cool + 1
seen            jmp look                ; (with heat 5: perhaps as listed the frame before)
light           jmp fresh
                .send

; The window's corner, as traffic.show works it out, for pickups.in_view: the helicopter is listed before the cars
; (main.asm), and police.make_lit uses traffic.cx and cy until then.
                .section tile_room4
corner          sec
                lda cam_lo
                sbc #11
                sta traffic.cx
                lda cam_hi
                sbc #0
                sta traffic.cx + 1
                jmp corner_y
                .send
                .section tile_room5
corner_y        sec
                lda cam_lo + 1
                sbc #10
                sta traffic.cy
                lda cam_hi + 1
                sbc #0
                sta traffic.cy + 1
                jmp chop
                .send

; ---------- its sound ----------
; A chop every 4 frames (0.08 seconds; the design's is 0.09), a burst of low noise from the SID's second voice, the
; gate on for 2 frames of them. foot.init sets the voice up: noise at $0700, the quickest attack, a decay longer
; than the burst; spawn2 sets silence after that (sustain 0) and a quick release, so that a chop left with its gate
; on, when it goes at once, fades out by itself.
                .section police_high    ; (with the code copied up: HIGH_CODE)
; Every frame while it is about, as the end of corner.
chop            lda pickups.clock
                and #2
                lsr
                ora #$80                ; (noise, the gate in bit 0)
chop_at         sta SID + 11
                rts
                .send

; ---------- where it is ----------
; With heat 5, from about: the drift both ways, but in a frame that moves the colour memory (busy), which has no
; time to spare (#233). There it keeps where it is from the player, so it takes the player's step alone, and
; the frame before one, the screen moving a character, closes twice as much of the gap (t, for each).
drift           lda busy
                bne keep
                jsr screen_moves
                ror t
                ldx #2
                jsr each
                ldx #0
                jmp each
keep            ldx #2                  ; (where keeps X; nears stays as it was, d being the same)
-               clc
                jsr where
                dex
                dex
                bpl -
                rts

                .section heli_font2
axis_k          .byte 4, 0, 0           ; the drift: across a quarter on from down (each, by X = 0 or 2)
                .send
; Each way (X): where it drifts to, a triangle of 4 either way every 256 frames, and a thirty-second of the gap
; to there closed (a sixteenth with bit 7 of t set: drift). The player's own step comes by itself, as where it is
; is kept from them.
                .section heli_b2        ; (screen B's hidden rows: main.asm)
each            lda pickups.clock
                lsr
                lsr
                lsr
                lsr
                clc
                adc axis_k,x
                and #15
                cmp #8
                bcc +
                eor #15
+               sbc #3                  ; (-4 to 4)
                ldy #0
                eor #$ff                ; the gap, in pixels: d less that
                sec
                adc d + 1,x
                bpl +
                dey
+               sty closing + 1
                asl                     ; times 8, in 1/256 pixel
                rol closing + 1
                asl
                rol closing + 1
                asl
                rol closing + 1
                bit t                   ; (or 16)
                bpl +
                asl
                rol closing + 1
+               sta closing
                lda d,x
                jmp close
                .send
                .section heli_more      ; (MORE_CODE: main.asm)
close           sec
                sbc closing
                sta d,x
                lda d + 1,x
                sbc closing + 1
                sta d + 1,x
                clc                     ; within OVER? (nears: bit 7 set if not, then bit 6 the other way)
                adc #OVER - 1
                cmp #2 * OVER - 1
                ror nears
                clc                     ; (for where)
                jmp where
                .send
                .section tile_room1
; Where it is in the city, each way (X), from the player: h. C clear on the way in; X kept.
where           ldy #0
                lda d + 1,x
                bpl +
                dey
+               adc player_at,x         ; (C clear)
                sta h,x
                tya
                adc player_at + 1,x
                sta h + 1,x
                rts
                .send

; ---------- what is seen ----------
; Its sprites with heat 5, from about: in a frame that moves the colour memory (busy), which has no time to spare
; (#233), once it has been in view (said), not listed afresh but those listed the frame before again (kept): it
; is listed first, so they are still first in the list (sprites.plan leaves the list alone), and near where they
; were on the screen, as it keeps where it is from the player then (drift) and the window follows the player. It
; still turns the way it goes (face). Otherwise, and below heat 5, listed afresh (lit).
look            lda busy
                and said
                beq fresh
                lda kept
                sta sprites.n
                jmp face
fresh           jsr lit
                lda sprites.n
                sta kept
                rts

; The rotor, the body under it and, with heat 5, the ring, 14 pixels lower; once in view the panel's message.
; All three are in view at the same times (pickups.in_view measures from mid_x, mid_y alone), so it works out
; where the body goes and lists the others from there (sprites.add keeps sx, sy, sp and sc).
                .section heli_a         ; (screen A's hidden rows, copied there at start: waiting.asm)
lit             jsr face
                ldx #3
-               lda h,x
                sta pickups.mid_x,x
                dex
                bpl -
                lda status.heat
                cmp #5
                php                     ; (C: heat 5)
                ldx sprites.n
                lda faces               ; the body ...
                eor #14
                sta sprites.sp
                lda #BLUE | $80
                sta sprites.sc
                lda #-14
                jsr pickups.in_view     ; (X kept)
                cpx sprites.n           ; (out of view: nothing listed)
                beq out
                lda pickups.clock       ; ... and the rotor at the same place, turning every other frame, listed
                lsr                     ; after it to be on top ($40: sprites.wrap)
                and #1
                ora #ROTOR
                ldy #LIGHT_GREY | $40
                jsr again
                plp
                bcc done
                lda sprites.sy          ; with heat 5 the ring, 14 lines lower (C set)
                adc #14 - 1
                sta sprites.sy
                lda #RING
                ldy #YELLOW
                jsr again
                jmp tell
out             plp                     ; leaving and out of view: gone
                bcs done
                jmp gone
done            rts
again           sta sprites.sp
                sty sprites.sc
                jmp sprites.add

; Which way it faces, every 8 frames: the way it went most since, across or down. Not moving, as it was.
face            lda pickups.clock
                and #7
                bne flipped
                ldx #2
-               lda h,x
                tay
                sec
                sbc last,x
                sta last + 1,x
                sty last,x
                dex
                dex
                bpl -
                clc                     ; (A: across) u = across + down, v = across - down
                adc last + 3
                sta t
                lda last + 1
                sec
                sbc last + 3
                tay
                ora t
                beq flipped             ; (not moving)
                tya
                eor t
                bmi upright             ; (more down than across)
                lda t                   ; across: east or west by u
                rol
                rol
                and #1
                sta faces
                rts
upright         lda #17
                sta faces
                lda t                   ; north (u negative) or south: the frame's top byte has bit 7 set facing
                eor NS + 7              ; south; the other way, it is turned over, row by row
                bmi flipped
                ldx #45
-               lda NS + 7,x
                pha
                dex
                dex
                dex
                bpl -
                ldx #45
-               pla
                sta NS + 7,x
                dex
                dex
                dex
                bpl -
flipped         rts
                .send
                .section tile_room5
; In view with heat 5: the panel says so, once.
tell            lda said
                bne +
                inc said
                ldx #status.MSG_HELI
                jmp status.say
; It is about no longer: out of view below heat 5 (lit), or at once (police.calm). police.hook is an rts again.
gone            lda #$60                ; (rts)
                sta police.hook
+               rts
                .send

; The ring: 16 dots, a sprite's frame.
                .section heli_ring
                .byte %00000000, %00000000, %00000000
                .byte %00000000, %00000000, %00000000
                .byte %00000000, %00001000, %00000000
                .byte %00000000, %01000001, %00000000
                .byte %00000010, %00000000, %00100000
                .byte %00000000, %00000000, %00000000
                .byte %00000000, %00000000, %00000000
                .byte %00000100, %00000000, %00010000
                .byte %00000000, %00000000, %00000000
                .byte %00000000, %00000000, %00000000
                .byte %00001000, %00000000, %00001000
                .byte %00000000, %00000000, %00000000
                .byte %00000000, %00000000, %00000000
                .byte %00000100, %00000000, %00010000
                .byte %00000000, %00000000, %00000000
                .byte %00000000, %00000000, %00000000
                .byte %00000010, %00000000, %00100000
                .byte %00000000, %01000001, %00000000
                .byte %00000000, %00001000, %00000000
                .byte %00000000, %00000000, %00000000
                .byte %00000000, %00000000, %00000000
                .byte 0
                .send

                .bend
