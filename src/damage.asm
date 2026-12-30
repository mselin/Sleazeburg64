; SPDX-License-Identifier: GPL-2.0-or-later
; What cars take: walls, crashes, rams and shots wear a car down, it smokes, burns and blows up, and that takes
; whoever and whatever stands near with it. By the browser game's rules (specs/design.md there, "Walls" and "Car
; against car", and js/cars.js for the fire), in what a frame here has time for.
;
; The idea is one number for each car, traffic.hp, which says how it is and, once it burns, for how much longer:
;
;   1 to 100         its health, in hundredths of what its kind can take (sports car 80, ordinary 100, police 140,
;                    limo 170), so that the panel's bar, repairs and a new car are the same for all of them
;   BURNT_OUT + n    on fire, with n frames until it blows up
;   0                past harming: burnt out, or flooded (water.asm); nobody gets into it again
;
; The player's car is the traffic's place SLOTS, as it is for its position; the panel's CAR bar is that one
; (status.car_hp). On foot the place holds 0, and getting in and out moves the number with the car (got_in, got_out).
;
; Being hurt: hurt takes damage off a car, and sets it on fire when there is no more. The damage comes from
; wall_hit (the player's car against a wall), crash (it against a traffic car: both), rammed (a police car against
; it) and shot_car (a bullet).
;
; Burning: fires counts each fire down, and blow_up is the end of it: people near are killed, cars near hurt, which
; may set them on fire in turn, and the player too, for good at the wheel. What is left is a black wreck, solid.
;
; Being seen: tint is the colour a car is shown in. A smoking car flickers grey, or black when it is nearly done
; for; a burning one flashes yellow, orange and red, and white at the end. And a car on its last legs is slow
; (slowed).
;
; Where the C64 differs from the browser game:
;   - smoke and fire are the car's colours, as the sprites for puffs and flames are not there to be had;
;   - "nearly done for" is by hundredths of the car's own health, where the design has the same points for every kind;
;   - in a crash the speed that counts is the player's own, as it is for knocking a car off its lane (traffic.hit),
;     and in a ram how much faster the police car goes than the player;
;   - the explosion reaches 28 pixels either way, a square, for people and cars alike (the design's circles, 30 and
;     32 pixels round, are as big);
;   - Big Honk minds nothing, explosions neither.
;
; tests/e2e/traffic-model.mjs and play.mjs do the same in JavaScript, and the tests hold the two to each other.

damage          .block

WHOLE           = 100                   ; as good as new
BURNT_OUT       = WHOLE                 ; traffic.hp on fire: this and the frames left
BURNS           = 130                   ; the frames a car burns (2.6 seconds)
SMOKES          = 45                    ; less health than this: smoke ...
BLACK_SMOKE     = 20                    ; ... and than this, black
SLOW            = 40                    ; less than this: slow
WHITE_HOT       = 10                    ; the last frames of a fire, white
BLAST           = 28                    ; how far an explosion reaches, either way
BLAST_HURTS     = 60                    ; what it takes of the player's health on foot
WORTH_PAINT     = WHOLE - 5             ; the paint shop takes a car worse than this with no heat too

                .section extra_late     ; (where there is room: waiting.asm)
; ---------- being hurt ----------
; Car X loses A of its health; with none left it is on fire. Nothing more happens to one on fire or past harming.
; X kept.
hurt            tay                     ; (none: no more to it)
                beq unhurt
                sta by
                lda traffic.hp,x
                beq unhurt
                cmp #BURNT_OUT + 1
                bcs unhurt
                sbc by                  ; (C clear: one more, so that at 1 there is none left)
                bcc alight
                adc #0                  ; (C set: and that one back)
                bne keep_hp             ; (always)
alight          lda #BURNT_OUT + BURNS
                sta any
keep_hp         sta traffic.hp,x
                cpx #SLOTS              ; the player's: the panel shows it
                bne unhurt
                stx status.car_shown    ; (not 0)
                cmp #BURNT_OUT + 1
                bcc unhurt
                ldx #status.MSG_FIRE
                jsr status.say
                ldx #SLOTS
unhurt          rts

; How far |v| (traffic.t1:t0, 1/256 pixel a frame) is over Y, / 16: 0 if it is not. X kept.
excess          sty kept
                sec
                lda traffic.t0
                sbc kept
                sta kept
                lda traffic.t1
                sbc #0
                bcc none
                ldy #4
-               lsr
                ror kept
                dey
                bne -
                lda kept
                rts
none            lda #0
                rts

; The player's car has hit a wall, moving along car.vel_off: the design's (speed - 35) * 0.14 of a sports car's 80,
; which is (|v| - HARD) * 9 / 256.
wall_hit        ldy car.vel_off
                jsr traffic.how_fast
                ldy #traffic.HARD
                jsr excess
                lsr
                sta by
                lsr
                lsr
                lsr
                adc by                  ; (a bit more or less for the carry)
                ldx #SLOTS
                jmp hurt

; The player's car and traffic car X have met at |v| (traffic.t1:t0): the design's (closing - 40) * 0.22, the
; lighter car taking more, by their weights and what each can take. In 16ths of a pixel a frame over RAM, the
; player's loses all of it (0.93 to 1.1 by the sums, for the three kinds it can meet), and the other
;   an ordinary car   0.63    1/2 + 1/8
;   a police car      0.43    1/4 + 1/8
;   the job's limo    0.29    1/4
; X kept, and traffic.t1:t0.
crash           ldy #traffic.RAM
                jsr excess
                beq unhurt
                jsr kind
                lda kept
                lsr
                cpy #0
                beq +
                lsr
+               sta by
                cpy #2
                beq +
                lda kept
                lsr
                lsr
                lsr
                clc
                adc by
+               jsr hurt
                txa
                pha
                lda kept
                ldx #SLOTS
                jsr hurt
                pla
                tax
                rts

; Police car X rams the player's car (police.shove), along Y (car.vel_x + Y), rm $ff if going back, before either's
; speed changes: they close at how much faster it goes, twice its sp less the player's. X, Y kept.
rammed          lda traffic.sp,x
                asl
                sta traffic.t0
                lda #0
                rol
                sta traffic.t1
                lda car.vel_x,y
                eor police.rm
                sta kept
                sec
                lda traffic.t0
                sbc kept
                sta traffic.t0
                lda car.vel_x + 1,y
                eor police.rm
                sta kept
                lda traffic.t1
                sbc kept
                sta traffic.t1
                bmi +                   ; (the player is getting away)
                tya
                pha
                jsr crash
                pla
                tay
+               rts

; A bullet on car X: the player's, or an officer's on the player's car. X kept.
shot_car        jsr kind
                lda shot_takes,y
                jmp hurt
; An officer's bullet on the player (police.cop_bullet): on foot it hurts them, else their car.
shot_at         ldx #SLOTS
                lda foot.on
                beq shot_car
                sta police.shot         ; (foot.on is 1: wasted by it, the police take the weapons)
                lda #police.SHOT_HURT
                jsr police.harm
                lsr police.shot         ; (and 0 again)
                rts

; ---------- burning ----------
; Once a frame of the traffic's with time for it, if there may be a fire (any: traffic.rest): every fire has `since`
; frames less to go, and at none the car blows up.
fires           ldx #SLOTS
                lsr any                 ; (at least halved each time: 0 in the end, unless one still burns)
each_fire       lda traffic.on,x
                beq next_fire
                lda traffic.hp,x
                cmp #BURNT_OUT + 1
                bcc next_fire
                sbc since
                cmp #BURNT_OUT + 1
                bcc +
                sta traffic.hp,x
                sta any
                bcs next_fire           ; (always)
+               stx burning
                jsr blow_up
                lda police.paused       ; (the player is down: the rest burn on after the pause)
                bne +
                ldx burning
next_fire       dex
                bpl each_fire
+               rts

                .send
                .section car_more       ; (and here: MORE_CODE, waiting.asm)
; Car X blows up. The player's own is first left as a traffic car, with them on foot in the middle of it.
blow_up         lda #0
                sta fatal
                cpx #SLOTS
                bne +
                inc fatal
                jsr foot.way16
                lda #0
                sta foot.sinking
                jsr water.free_place
                stx foot.slot
                jsr water.at_car
                ldx foot.slot
+               lda #0                  ; burnt out
                sta traffic.hp,x
.if C128 != 0
                sta radio.assist,x      ; (and its driver assistance and alarm with it)
.endif
                jsr off_lane
                lda traffic.pl,x        ; people.cx, cy: its middle, for all that is near
                sta people.cx
                lda traffic.ph,x
                sta people.cx + 1
                lda traffic.pl + N1,x
                sta people.cy
                lda traffic.ph + N1,x
                sta people.cy + 1
                cpx jobs.limo           ; the job's limo: botched
                bne +
                lda #status.MSG_ART
                jsr jobs.end_next_tick
+               jsr kill_near
                jsr hurt_near
                lda fatal               ; and the player: at the wheel ...
                beq +
                lda #police.R_BOOM
                jmp police.wasted
+               lda foot.on             ; ... or on foot
                beq survived
                ldx #SLOTS
                lda #BLAST
                jsr gun.near_car
                bcs survived
                lda #BLAST_HURTS
                jsr police.harm
survived        jmp count_wreck         ; (if that wasted them, there is no job any more)

                .send

                .section extra_late
; Everyone near an explosion (people.cx, cy) is dead, and that is no crime of the player's.
kill_near       ldx #CROWD - 1          ; (who it is)
-               lda people.on,x
                beq +
                lda #BLAST
                ldy #0
                jsr people.beside
                bcs +
                lda #people.DOWN_TIME
                sta people.down,x
                lda #0
                sta people.ko,x
+               dex
                bpl -
                rts

; ---------- in and out ----------
; The player gets into car X (jobs.car_taken, under the I/O area): it is as it was. X kept.
got_in          lda traffic.hp,x
                sta traffic.hp + SLOTS
                rts
; The player has left their car in place X (foot.out_here), which stays there (traffic.mine): as it was, or past
; harming if it flooded; and on foot there is none. Then the job's part (jobs.car_left), with Y the car's foot.sinking.
; X kept.
got_out         stx traffic.mine
                lda traffic.hp + SLOTS
                ldy foot.sinking
                beq +
                lda #0
+               sta traffic.hp,x
                lda #0
                sta traffic.hp + SLOTS
                jmp jobs.car_left
                .section gap_code       ; (and here: after the map, waiting.asm)
; A car has blown up, whoever wrecked it, and the player has lived through it: on the job PARKING DISPUTE that is one
; more on row 2. (Through a gate, as pickups.counted is under the I/O area.)
count_wreck     lda jobs.on
                beq +
                lda jobs.next
                cmp #jobs.WRECK_JOB
                bne +
                #io_gate pickups.counted
+               rts
; Every car near an explosion (people.cx, cy) is hurt, the player's too.
hurt_near       ldx #SLOTS
-               lda traffic.on,x
                beq +
                lda #BLAST
                jsr gun.near_car
                bcs +
                jsr kind
                lda blast_takes,y
                jsr hurt
+               dex
                bpl -
                rts
; Y: car X's kind, 0 an ordinary car, 1 a police car, 2 the job's limo, 3 the player's. X kept.
kind            ldy #3
                cpx #SLOTS
                beq +
                dey
                cpx jobs.limo
                beq +
                dey
                lda police.cop,x
                ora police.patrol,x
                bne +
                dey
+               rts
; By kind, what a bullet takes (20, and an officer's 7), and an explosion near (55).
shot_takes      .byte 20, 14, 12, 9
blast_takes     .byte 55, 39, 32, 69
; Car X is off its lane, a wreck: it rolls on as it goes, with no more turns to take. X, Y kept.
off_lane        lda #1
                sta traffic.wreck,x
                lda #0
                sta traffic.ghost,x
                sta traffic.blocked,x
                lda #$ff
                sta traffic.turn,x
                rts
; With no heat, the paint shop is only for a car in need of it (police.watch): A is the player's car's traffic.hp.
mend_look       sec
                sbc #WORTH_PAINT
                cmp #WHOLE - WORTH_PAINT + 1
                bcc +
                jmp police.paint_look
+               rts
                .send

; ---------- what is seen ----------
; The colour the player's car is shown in (car.show). It is asked for in every frame at the wheel, so this also says
; whether the car is slow in the next: slowed is what car.engine adds to how wet it is, for water.accel and the
; tables after it, 4 for a car on its last legs or on fire.
mine_tint       ldx #0
                lda traffic.hp + SLOTS
                cmp #WHOLE
                beq ++                  ; (as good as new, as mostly)
                bcs +
                cmp #SLOW
                bcs ++
+               ldx #4
+               stx slowed
                lda car.colour
                ldx #SLOTS
; The colour car X is shown in, A being its own (water.shade). X, Y kept.
tint            sta traffic.t1
                lda traffic.hp,x
                beq shown               ; burnt out: black (0)
                cmp #BURNT_OUT + 1
                bcs flames
                cmp #SMOKES
                bcs its_own
                cmp #BLACK_SMOKE        ; smoke: 4 frames in 16
                lda traffic.tick
                and #%1100
                bne its_own
                bcc shown               ; (black)
                lda #GREY
                rts
its_own         lda traffic.t1
shown           rts
flames          cmp #BURNT_OUT + WHITE_HOT + 1
                lda #WHITE
                bcc shown
                lda traffic.tick        ; a colour for 4 frames
                lsr
                lsr
                and #3
                stx traffic.t1
                tax
                lda flame_colours,x
                ldx traffic.t1
                rts
flame_colours   .byte YELLOW, ORANGE, RED, ORANGE

; ---------- what is remembered ----------
slowed          .byte 0                 ; 4: the player's car is slow (mine_tint)
any             .byte 0                 ; not 0: there may be a fire
since           .byte 1                 ; the frames fires has to count: 1, and those of colour memory before it
burning         .byte 0                 ; fires: which car
fatal           .byte 0                 ; blow_up: 1 if the player was at the wheel
kept            .byte 0                 ; crash: |v| over the least that harms, / 16
by              .byte 0                 ; hurt: how much
                .send
                .cerror BLACK != 0, "tint expects black to be 0"
                .bend
