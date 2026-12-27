; SPDX-License-Identifier: GPL-2.0-or-later
; Water: what the canal and the fountains do to the player's car, and what becomes of a car that floods. By the
; browser game's rules (specs/design.md there, "Water"), in what a frame here has time for.
;
; The idea is one number, wet: how many thirds of the car are in the water. update works it out once a frame, and
; everything else goes by it. So there are three ways in: update, from the main loop; drag, grip and the tables from
; accel on, which the car's handling asks (car.engine, car.grip_of); and shade, for the colour of a car in the
; traffic. The player swimming is foot.asm's. The file goes in that order.
;
; How wet. Three points along the car, its middle and 6 pixels ahead of and behind it (the points car.hits
; looks at), are each over water or not: wet is 0 to 3. It is looked at after the
; window has moved, and not in a frame that moves the screen a character, which has no time to spare (as for Big
; Honk): the frame after one of those never moves it, so what the handling uses is at most two frames old. On foot
; there is no car, and wet is 0.
;
; Wading. With wet thirds of the car in the water (the design's w = wet / 3):
; - acceleration 18, 14, 11 or 7 (x (1 - 0.6 w));
; - on top of the drag, the forward speed loses wet times 1/32 of itself a frame (the design's 4 w a second
;   is wet times 1/37);
; - top speed 1024, 785, 546 or 307 (x (1 - 0.7 w)), and backwards 0.4 of that;
; - grip less wet times a sixth of it (x (1 - w / 2), to within one);
; - braking as on land.
;
; Flooding. Wholly in the water, the car floods: the player is out at its middle, swimming, and the car stays
; where it is as a car with no driver in the traffic's tables, as one the player leaves does (foot.asm), but
; one that nobody can get into again and that is out of the way: the player's car passes over it. The browser
; game lets it drift to a stop, and only a car on the bottom is out of the way; here it stops where it floods,
; by when wading has slowed it to little more than a pixel a frame.
;
; Sinking. A flooded car goes down over 200 frames (4 seconds), which traffic.sink counts: in its own colour
; for the first 60, awash; light blue for the next 90, water over the bodywork; and black from then on, on the
; bottom, where it stays. The browser game redraws its picture for each stage; a colour costs no sprite frames.
;
; tests/e2e/water-model.mjs does the same in JavaScript, and the tests hold the two to each other exactly.

WATER_KIND      = 3                     ; a tile's kind (tools/assets.mjs)
SINK_AWASH      = 60                    ; traffic.sink, from 1 when it floods: the last frame of each stage
SINK_UNDER      = 150
SINK_DONE       = 200

water           .block

; ---------- what is remembered ----------
                .section bss
wet             .byte ?                 ; thirds of the player's car in the water, 0-3
dir             .byte ?                 ; update: the car's sprite direction
sixth           .byte ?                 ; grip
drop            .word ?                 ; drag
                .send

; ---------- how wet ----------
; Once a frame, after the window has moved (and the traffic): how wet the player's car is, and whether it floods.
update          lda foot.on
                beq +
                lda #0                  ; on foot: no car
                sta wet
dry             rts
+               jsr screen_moves
                bcs dry
                lda #0
                sta wet
                jsr car.here            ; its middle ...
                jsr car.survey          ; (no water in the tiles round it: none at any of the three points,
                and #2                  ; all within 6 pixels of it)
                beq dry
                jsr point
                lda car.angle + 1
                clc
                adc #8
                lsr
                lsr
                lsr
                lsr
                sta dir
                tax                     ; ... 6 pixels ahead ...
                lda car.axis_x,x
                ldx #0
                jsr nudge
                ldx dir
                lda car.axis_y,x
                ldx #2
                jsr nudge
                jsr point
                ldx dir                 ; ... and 6 behind
                lda car.axis_x,x
                ldx #0
                jsr nudge_back
                ldx dir
                lda car.axis_y,x
                ldx #2
                jsr nudge_back
                jsr point
                lda wet
                cmp #3
                bne dry

; ---------- flooding ----------
; Wholly in the water (update runs on into this): the car floods. The player is out at its middle, and it goes into
; the traffic's tables where it is.
flood           jsr free_place
                bmi dry
                stx foot.slot
                lda dir
                sta foot.k
                lda #1                  ; swimming, and the car going down
                sta foot.swim
                sta foot.sinking
                lda #0
                sta wet
; The player out at the car's middle, and the car left there (foot.out_here). In: foot.slot, the car's place in the
; traffic's tables; foot.k, the way its picture points; foot.sinking. The police use it too (police.step_out).
at_car          ldy #1
-               lda car.pos_x + 1,y
                sta foot.tx,y
                lda car.pos_y + 1,y
                sta foot.ty,y
                dey
                bpl -
                jmp foot.out_here

; X: a free place in the traffic's tables for the player's car (there always is one while they are in it), or N set.
free_place      ldx #SLOTS - 1
-               lda traffic.on,x
                beq +
                dex
                bpl -
+               txa
                rts

; ---------- its points ----------
; wet + 1 if the point car.px, car.py is over water.
point           jsr car.kind_at
                cmp #WATER_KIND
                bne +
                inc wet
+               rts

; car.px (X = 0) or car.py (X = 2) -= 2 A, for a signed byte from -6 to 6: from the point ahead to the point
; behind.
nudge_back      asl
                eor #$ff
                clc
                adc #1
; car.px (X = 0) or car.py (X = 2) += A, a signed byte. Getting out of the car uses it too (foot.leave).
nudge           ldy #0
                cmp #0
                bpl +
                dey
+               clc
                adc car.px,x
                sta car.px,x
                tya
                adc car.px + 1,x
                sta car.px + 1,x
                rts

; ---------- wading ----------
; By wet, for car.engine: the acceleration, and the top speeds forwards and backwards; and by wet again for a car on
; its last legs (damage.slowed), 0.85 of the acceleration and 0.7 of the speed. Then the drag, which it calls, and the
; grip, which car.grip_of ends in.
accel           .byte 18, 14, 11, 7, 15, 12, 9, 6
TOPS            = [1024, 785, 546, 307, 717, 550, 382, 215]
top_lo          .byte <TOPS
top_hi          .byte >TOPS
back_lo         .byte <($10000 - TOPS * 2 / 5)
back_hi         .byte >($10000 - TOPS * 2 / 5)

; car.nf -= wet * (car.nf >> 5), the shift keeping the sign.
drag            ldy wet
                beq +
                lda car.nf
                sta drop
                lda car.nf + 1
                sta drop + 1
                ldx #5
-               lda drop + 1
                cmp #$80
                ror drop + 1
                ror drop
                dex
                bne -
-               sec
                lda car.nf
                sbc drop
                sta car.nf
                lda car.nf + 1
                sbc drop + 1
                sta car.nf + 1
                dey
                bne -
+               rts

; car.held_grip -= wet * (car.held_grip / 6).
grip            ldy wet
                beq +
                lda car.held_grip
                ldx #$ff
                sec
-               inx
                sbc #6
                bcs -
                stx sixth
                lda car.held_grip
-               sec
                sbc sixth
                dey
                bne -
                sta car.held_grip
+               rts

; ---------- sinking ----------
; The colour of traffic car X: its own, unless it is hurt (damage.tint), or how far down it is if it flooded.
shade           lda traffic.sink,x
                beq dry_land
                cmp #SINK_AWASH + 1
                bcc own
                cmp #SINK_UNDER + 1
                lda #LIGHT_BLUE
                bcc +
                lda #BLACK
+               rts
own             lda traffic.col,x
                rts
dry_land        lda traffic.hp,x        ; (as good as new, as most are: no more to it)
                cmp #damage.WHOLE
                beq own
                lda traffic.col,x
                jmp damage.tint

                .bend
