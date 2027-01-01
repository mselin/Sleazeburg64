; SPDX-License-Identifier: GPL-2.0-or-later
; The police, by the browser game's design (specs/design.md there, "Heat and the police"): the chase, the officers
; on foot, being busted or wasted, and coming back from it. The heat itself is in status.asm, and the
; helicopter in heli.asm.
;
; The idea is that the police are made of what drives and walks already. A police car is a traffic car (traffic.asm)
; with a mark in `cop` (it chases) or `patrol` (it drives as traffic does, and watches); an officer is a passer-by
; (people.asm) with a mark of their own there; an officer's bullet is one of the gun's (gun.asm). So the traffic
; moves the police cars, and asks here only whether a car may appear, what it is, and which way it goes at a
; crossing. The rest is distances: every frame, `watch` looks at who is near the player and what follows from it.
; Distances are taken either way, across and down each on its own: a square, not a circle, as everywhere here.
;
; To read it, start at `watch`, called once a frame, which calls most of the others in turn, and then `go_down`,
; where a chase ends. The parts, each with its own numbers at its top:
;
;   The chase                  allowed, new_car, chasing: what the traffic asks
;   Once a frame               watch, and whether a car is near: hear, within
;   What is remembered         and init, at start
;   The siren's sound          wailing, siren_off
;   Ramming                    shove
;   Boxed in                   boxed_in; car_slow and close, which others use too
;   A stolen police car        cruiser
;   The gates                  respond, gate_join and on: the way to the code under the I/O area
;   Lights and siren           lit_switch, hush, own_switch, take_cop, left_car: whose are on
;   Officers on foot           get_out, seat_officer, on_foot, may_shoot, shoot_io
;   The radio                  unit, backup, officer_down
;   On the pavement            pave_look, pave_io
;   The paint shop             paint_look, paint_io
;   On patrol                  patrols, join_io
;   The player hurt            hits, harm, cop_bullet
;   Going down                 busted, wasted, go_down, and the pause: downed
;   Coming back                back_io, jail_io, put_at
;   What going down takes      down_io, calm
;   A new game                 fresh_city
;   A police car taken         jack_heat: the heat for it
;   The banner                 make_banner, over the pause
;   The light bar              lit_shade, make_lit, lit_make: how the lights are shown
;
; Called from elsewhere, besides those the traffic asks: hits (foot.asm, once a frame on foot), cop_bullet (gun.asm),
; officer_down (people.asm), take_cop, left_car and jack_heat (foot.asm, a car taken and left), quiet (pickups.asm),
; make_banner (jobs.asm), fresh_city (main.asm), and io_open and io_close, the two halves of every io_gate.
;
; Memory decided some of the order: code stands in the file as it stands in memory within each .section, and the
; pieces are where there was room. So down_io, what going down takes, comes after coming back; hush, the siren's
; border, is among the lights; and the light bar is last. What happens seldom runs under the I/O area, behind a
; gate; what the police's own gate leads to is named _io (but for seat_officer). Nothing there may touch a chip.
;
; In a frame that works out colour memory (`busy`, main.asm), the police cars' own checks wait for the next
; frame, which never is one (#247): each car's switch for its lights and siren (lit_switch), an officer getting
; out (get_out), ramming (shove), a patrol car joining the chase (patrols), and whether one is near (`around`
; and patrol_near stay as they were, with the siren and the border). The player's own switch (Space), the wait
; for backup and the lights' blink go on. At heat 5 with five or six police cars near, they take 30-50 lines,
; and that frame has no room for them.
;
; Where the C64 differs from the browser game:
;   - a police car chases at 100 pixels a second, where the design's does 188: a traffic car's speed is a byte;
;   - while there is heat no other traffic appears: the traffic's few places are the police's;
;   - the police are near within 150 pixels. The design's distance is 150 / ZOOM in the city at its scale; the
;     C64's city is drawn a pixel to a pixel, as at ZOOM 1;
;   - police cars keep to their lanes, when ramming too, and turn only at crossings;
;   - the message for being busted cannot say how much was taken: the panel's messages are fixed;
;   - the radio names no districts, as the C64's city has none, and backup is not the nearest cars.
;
; tests/e2e/traffic-model.mjs and play.mjs do the same in JavaScript, and the tests hold the two to each other.

police          .block

; ---------- the chase ----------
; With heat, the police keep up to as many cars chasing as the heat's level, 1 to 5, adding one every CHASE_GAP
; frames. They appear where traffic does, and at a crossing they take the way that brings them nearer.
CHASE_GAP       = 110                   ; frames between police cars (2.2 seconds)
COP_CRUISE      = 255                   ; their cruising speed, in the traffic's 1/128 pixel a frame: the fastest
                                        ; a traffic car goes
ON_PATROL       = 18                    ; a car in traffic is on patrol 18 times in 256 (the design's 7 %)

                .section police_high
; traffic.try_spawn, before anything else: C set if a car may appear. With no heat, any car; with heat, only a
; police car, when one is due: the wait over, and fewer than the heat of them about.
allowed         lda status.heat
                beq yes
                lda chase_wait
                bne no
                ldx #SLOTS - 1
                ldy #0
-               lda traffic.on,x
                beq +
                lda cop,x
                beq +
                lda traffic.wreck,x     ; (an empty one does not chase)
                bne +
                iny
+               dex
                bpl -
                cpy status.heat
                bcs no
yes             sec
                rts
no              clc
                rts

; traffic.try_spawn, a new car in place X, A a random byte (its third): with heat, a police car (white,
; COP_CRUISE), the next one due CHASE_GAP frames from now; else a car as traffic, cruising at CRUISE_MIN plus
; the byte's low six bits, and on patrol (white) if a fourth random byte is below ON_PATROL. A = the cruising
; speed. X kept.
new_car         and #63                 ; (the cruising speed as traffic)
                clc
                adc #CRUISE_MIN
                sta roll
                lda #0
                sta cop,x
                sta patrol,x
                sta lit_on,x            ; (its lights off)
                lda status.heat
                beq +
                inc cop,x
                lda #CHASE_GAP
                sta chase_wait
                lda #COP_CRUISE
                sta roll
                bne painted_white       ; (always)
+               jsr traffic.rnd         ; a fourth random byte: on patrol below ON_PATROL
                cmp #ON_PATROL
                bcs +
                inc patrol,x            ; (a police car on patrol)
painted_white   lda #WHITE
                sta traffic.col,x
+               lda roll
                rts

; traffic.enter, at a crossing, the ways it can go worked out (traffic.ways, traffic.cnt): for car Y, a police
; car with heat about, C set and A = the way to take; else C clear, and it drives as traffic does. It takes the
; way that closes the longer of its gaps to the player, across or down, else the other, else straight on, else
; the first way it can. Y kept.
chasing         lda cop,y
                beq not_chasing
                lda status.heat
                bne +
not_chasing     clc
                rts
+               sec                     ; the gaps to the player
                lda traffic.pl + SLOTS
                sbc traffic.pl,y
                sta dxl
                lda traffic.ph + SLOTS
                sbc traffic.ph,y
                sta dxh
                sec
                lda traffic.pl + SLOTS + N1
                sbc traffic.pl + N1,y
                sta dyl
                lda traffic.ph + SLOTS + N1
                sbc traffic.ph + N1,y
                sta dyh
                ldx #0                  ; the ways that close them: east or west, south or north
                lda dxh
                bpl +
                jsr negate              ; (X = 0: dx)
                ldx #2
+               stx first
                ldx #2
                lda dyh
                bpl +
                jsr negate              ; (X = 2: dy)
                ldx #4
+               dex
                stx second
                lda dxl                 ; the longer first: |dx| < |dy|, down first
                cmp dyl
                lda dxh
                sbc dyh
                bcs +
                lda first
                ldx second
                sta second
                stx first
+               lda first
                jsr can_go
                bcs +
                lda second
                jsr can_go
                bcs +
                lda traffic.dir,y       ; else straight on, if it can
                jsr can_go
                bcs +
                lda traffic.ways        ; else the first way it can
                sec
+               rts
; C set if way A is among the ways it can go. A, Y kept.
can_go          ldx #0
-               cpx traffic.cnt
                beq +
                cmp traffic.ways,x
                beq ++
                inx
                bne -
+               clc
+               rts
; dx (X = 0) or dy (X = 2) negated. X, Y kept.
negate          sec
                lda #0
                sbc dxl,x
                sta dxl,x
                lda #0
                sbc dxh,x
                sta dxh,x
                rts

; ---------- once a frame ----------
; What the police see and do. The police are around (`around`) when a police car that chases, and is not a wreck,
; is within NOTICE pixels of the player either way, or an officer who is not down within FOOT_NOTICE. Then, with
; heat, the siren is on, the border flashes red and blue, and the heat does not cool (status.update).
NOTICE          = 150                   ; the police around: this many pixels either way
SIREN_TIME      = 25                    ; frames each colour of the border (half a second)

; Once a frame (main_loop), after the traffic has moved and before the status panel cools the heat: the wait for
; the next police car, then all that the police do, then the siren. With no heat there is little to do: only a
; patrol car near matters, to a player in a stolen police car or on the pavement (car.ground is the last the car
; was on). No register is kept.
; `hook` ends the frames with no heat. It is an rts, which heli.asm turns into a jmp to heli.about while the
; helicopter is about (heli.arrive, heli.gone).
watch           lda chase_wait
                beq +
                dec chase_wait
+               ldx status.heat         ; (with no heat, nothing more: whether they are near matters only with it,
                bne with_heat           ; but for a patrol car that sees a stolen police car, or driving on the
                stx around              ; pavement: car.ground is the last the car was on; none around)
                lda traffic.hp + SLOTS  ; (and the paint shop, for a damaged car)
                cmp #damage.WHOLE
                beq +
                jsr damage.mend_look
+               lda stolen
                bne +
                lda car.ground
                cmp #PAVEMENT
                bne hook
+               jsr patrols
                jsr cruiser
                jsr pave_look
                lda stolen              ; (and in a police car, its switch: own_alone)
                beq hook
                jsr own_alone
hook            rts                     ; (or jmp heli.about)
                .word heli.about
with_heat       jsr lit_switch          ; (each police car's lights and siren switch; `around` afresh)
                jsr make_lit            ; (the lights, before traffic.show)
                lda busy                ; in a frame of colour memory (1), the cars' own checks wait for the next,
                bne cars_done           ; and `around` and patrol_near stay as they were (#247: lit_switch too)
                jsr patrols             ; (a patrol car near joins the chase)
                ldx #SLOTS - 1
each            stx looked
                lda traffic.on,x
                beq next
                lda cop,x
                beq next
                lda traffic.wreck,x     ; (a wreck chases nobody)
                bne next
                jsr get_out             ; (an officer, if it is slow and near)
                ldx looked
                lda traffic.wreck,x
                bne next
                jsr shove               ; ramming: a chasing car charges, and knocks the player's car (keeps X)
                sec
                lda traffic.pl,x
                sbc traffic.pl + SLOTS
                tay
                lda traffic.ph,x
                sbc traffic.ph + SLOTS
                jsr within
                bcs next
                sec
                lda traffic.pl + N1,x
                sbc traffic.pl + SLOTS + N1
                tay
                lda traffic.ph + N1,x
                sbc traffic.ph + SLOTS + N1
                jsr within
                bcs next
                inc around              ; (0 before the first: lit_switch)
next            dex
                bpl each
cars_done       jsr on_foot             ; the officers: near, and arresting
                lda status.heat
                beq quiet               ; (busted)
sound           jsr boxed_in            ; (with heat: busted, after long enough boxed in)
                jsr cruiser             ; (and in a stolen police car, the heat to 2)
                jsr pave_look           ; (and driving on the pavement)
                jsr paint_heli          ; (and the paint shop, and the helicopter)
                lda status.heat         ; the siren: with heat and the police near
                beq quiet
                lda around
                bne flashing
                jsr hush                ; (no border, but the siren still, for a lit car near)
                lda lit_near
                beq quiet
                jmp wailing
flashing        dec siren
                bpl +
                lda #SIREN_TIME - 1
                sta siren
                lda flash
                eor #1
                sta flash
+               ldx flash
                lda siren_colours,x
                sta VIC_BORDER
                jmp wailing             ; and the sound
quiet           jmp siren_off           ; (where there is room)
; lit_switch: within, for a car answering a radio call (lit_x bit 7: respond) the difference halved first, so
; that it is heard from twice as far (the design's "Heard coming"): from 2 * NOTICE one way, 2 * NOTICE + 1 the
; other (the halving rounds down). X kept.
hear            bit lit_x
                bpl within
                cmp #$80                ; (the sign)
                ror a
                pha
                tya
                ror a
                tay
                pla
; C clear if the difference A (high), Y (low) is NOTICE or less either way. X kept.
within          pha
                tya
                clc
                adc #NOTICE
                tay
                pla
                adc #0
                beq +                   ; 0-255
                cmp #1
                bne far
                cpy #2 * NOTICE + 1 - 256
                rts
+               clc
                rts
far             sec
                rts
siren_colours   .byte RED, BLUE

; ---------- what is remembered ----------
cop             .fill SLOTS, 0          ; 1: this place in the traffic's tables is a police car
chase_wait      .byte 0                 ; frames before another police car can appear
around          .byte 0                 ; 1: a police car within NOTICE of the player, this frame
siren           .byte 0                 ; frames before the border changes colour
flash           .byte 0                 ; the border's colour: 0 red, 1 blue
looked          .byte 0                 ; watch: the car looked at
patrol          .fill SLOTS, 0          ; 1: a police car on patrol in ordinary traffic
patrol_near     .byte 0                 ; 1: one of them within PATROL_NOTICE of the player, this frame
aim             .fill CROWD, 0          ; an officer's frames before they can shoot again (by people's places)
shot            .byte 0                 ; 1: the player is being hurt by an officer's shot
stolen          .byte 0                 ; 1: the player's car is a police car (foot.take; foot.out_here ends it)
boxed_for       .byte 0                 ; frames boxed in (here: watch clears it in any build)
window_for      .byte 0                 ; frames with an officer at the window
                .send
                .section tile_room1
; (here for room: the police's sections are full)
pave_wait       .byte 0                 ; frames before driving on the pavement is a crime again
roll            .byte 0                 ; new_car: the cruising speed
wail            .byte 0                 ; frames into the siren's wail
tone            .byte 0                 ; what the siren's voice plays: 0 nothing, 1 the low note, 2 the high
                .send

                .section boot           ; (runs once: main.asm)
; At start (boot, once what runs from higher up is there; nothing here is in the screens video.init clears):
; no police, and none due yet; and the siren's voice, the SID's first, set up but for its pitch and gate.
init            lda #15                 ; full volume, a square wave, at full sustain from the first moment
                sta SID + $18           ; sustain from the first moment
                lda #8
                sta SID + 3
                lda #$f0
                sta SID + 6
                ldx #SLOTS - 1
                lda #0
                sta SID + 2
                sta SID + 5
-               sta cop,x
                dex
                bpl -
                sta chase_wait
                sta around
                sta siren
                sta flash
                sta lit_used
                sta lit_blink
                lda #$ff                ; (no lit car's frame wanted)
                sta lit_want
                rts
                .send

; ---------- the siren's sound ----------
; With the siren on, the SID's first voice wails: a square wave, the low note for NOTE frames, the high one for
; NOTE, then a frame of nothing, over and over. It is quiet the moment the siren stops. `tone` says what it plays,
; for the tests, as the SID's registers cannot be read back, and for the car radio, which has the voice while the
; siren does not (radio-player.asm).
WAIL_TIME       = 35                    ; a wail every 0.7 seconds ...
NOTE            = 17                    ; ... of two notes this long (the design's 0.33 seconds) ...
LOW_NOTE        = 620 * 16777216 / 985248       ; ... 620 Hz then 830 Hz, in the SID's units (PAL)
HIGH_NOTE       = 830 * 16777216 / 985248
PULSE           = $40                   ; a square wave (pulse, half and half), the gate bit 0 or 1

                .section gap_code       ; (where there is room: waiting.asm)
; A frame of it (watch, with the siren on; own_alone), from the low note when it starts.
wailing         ldx wail
                inx
                cpx #WAIL_TIME
                bcc +
                ldx #0
+               stx wail
                ldy #0                  ; the tone
                cpx #2 * NOTE
                bcs +
                iny
                cpx #NOTE
                bcc +
                iny
+               sty tone
                lda note_lo,y
                sta SID
                lda note_hi,y
                sta SID + 1
                lda gate,y
                sta SID + 4
                rts
note_lo         .byte 0, <LOW_NOTE, <HIGH_NOTE
note_hi         .byte 0, >LOW_NOTE, >HIGH_NOTE
gate            .byte PULSE, PULSE | 1, PULSE | 1
                .send

                .section radio_code     ; (where there is room: main.asm)
; The siren stops, or stays off (quiet): the border black, and the voice's gate off, but only once, as it stops:
; while the siren is quiet, voice 1 is the car radio's.
siren_off       jsr hush
                lda tone
                beq +
                lda #PULSE
                sta SID + 4
+               lda #0
                sta wail
                sta tone
                rts
                .send

; ---------- ramming ----------
; From RAM_HEAT, with the player at the wheel, a police car right behind them charges (the design's "Ramming, from
; heat 3").
RAM_HEAT        = 3                     ; from this heat
RAM_AHEAD       = 36                    ; the player's car this far in front of a police car: it charges
RAM_REACH       = 18                    ; this far: it knocks it
RAM_SIDE        = 9                     ; at most this far to its side
KNOCK           = 176                   ; the knock, 1/256 pixel a frame: under traffic.HARD, so it wrecks nothing

                .section extra_late     ; (waiting past HIGH_CODE: waiting.asm)
; watch, for police car X, chasing: with the player's car's middle up to RAM_AHEAD pixels in front of it and at
; most RAM_SIDE to its side, it charges (it does not slow for them: traffic.look sets blocked, cleared here after
; it); within RAM_REACH, it knocks the player's car, KNOCK faster its way, and stops dead, to charge again.
; The traffic is lane-bound: the police car keeps to its lane, and drives through a car between them. X kept.
shove_out       rts
shove           lda patrol,x            ; (a car on patrol does not)
                bne shove_out
                lda status.heat
                cmp #RAM_HEAT
                bcc shove_out
                lda foot.on
                bne shove_out
                sec                     ; from the police car to the player, across and down
                lda traffic.pl + SLOTS
                sbc traffic.pl,x
                sta rd
                lda traffic.ph + SLOTS
                sbc traffic.ph,x
                sta rd + 1
                sec
                lda traffic.pl + SLOTS + N1
                sbc traffic.pl + N1,x
                sta rd + 2
                lda traffic.ph + SLOTS + N1
                sbc traffic.ph + N1,x
                sta rd + 3
                lda traffic.dir,x       ; rm: $ff going back (west or north), else 0
                and #2
                beq +
                lda #$ff
+               sta rm
                lda traffic.dir,x       ; across its way, rd,y (0 across, 2 down): at most RAM_SIDE
                and #1
                eor #1
                asl
                tay
                lda #RAM_SIDE
                jsr rd_near
                bcc no_shove
                tya                     ; along it: in front, up to RAM_AHEAD
                eor #2
                tay
                lda #RAM_AHEAD
                jsr rd_near
                bcc no_shove
                lda rd,y
                eor rm                  ; (in front: 0-36 forward, or -1 to -36 back, turned round 0-35)
                bmi no_shove
                lda #0                  ; it charges
                sta traffic.blocked,x
                lda rd,y
                eor rm
                cmp #RAM_REACH
                bcs no_shove
                jsr damage.rammed       ; and knocks them (which hurts both cars, if it is fast enough): it
                lda #0                  ; stops dead, and the player's car goes KNOCK faster
                sta traffic.sp,x        ; its way, along it (car.vel_x, then vel_y; going back, -KNOCK - 1)
                clc
                lda #<KNOCK
                eor rm
                adc car.vel_x,y
                sta car.vel_x,y
                lda #>KNOCK
                eor rm
                adc car.vel_x + 1,y
                sta car.vel_x + 1,y
no_shove        rts
; C set if rd,y (two bytes) is within A either way. Keeps X and Y.
rd_near         sta rk
                clc
                adc rd,y
                sta rk + 1
                lda rd + 1,y
                adc #0
                bne +
                lda rk
                asl
                cmp rk + 1
                rts
+               clc
                rts
                .send

; Scratch. shove's variables are written before they are read, so they take no room in the program file: they are
; in the room left at the ends of places copied there at start (waiting.asm). Others share the bytes, as none of
; them runs while another is using them: chasing's and shoot_io's gaps (negate), make_banner's and backup's are
; rd's, and on_foot's are rk's.
                .virtual stack_end
rd              .fill 4                 ; shove: from the police car to the player's car, across and down
                .endv
                .cerror stack_end + 4 > $0200 - STACK_KEPT, "shove's rd reaches the stack"
dxl             = rd                    ; chasing, shoot_io: from the car or the officer to the player, across
dxh             = rd + 1
dyl             = rd + 2                ; ... and down
dyh             = rd + 3
column          = rd                    ; make_banner: the title's column
columns         = rd + 1                ; ... how many
shifts          = rd + 2                ; ... the bits it shifts in a row
glyph_bits      = rd + 3                ; ... and a row of the glyph
b_left          = rd                    ; backup: how many cars are still to send
                .virtual panel_end
rk              .fill 2                 ; rd_near: how near, and the sum (shove's, which is done before on_foot)
slow_car        = rk                    ; on_foot: 1 if the player's car is slow enough to be arrested in
windowed        = rk + 1                ; ... and 1 with an officer at its window this frame
first           .byte ?                 ; chasing, shoot_io: the ways that close the gaps, the longer's first
second          .byte ?
bullet          .byte ?                 ; shoot_io: the gun's bullet
                .endv
                .cerror panel_end + 5 > PANEL_CLEAR, "rd_near's rk, first, second and bullet are where video.init clears"
                .virtual gap_end
rm              .fill 1                 ; shove: $ff for a police car going back, else 0
                .endv
                .cerror gap_end + 1 > video.COLOUR_11, "shove's rm is in the first colour routine"

; ---------- boxed in ----------
; In a car going slower than SLOW either way, with a police car that is not a wreck within BOXED pixels either way,
; for BUSTED_AFTER frames on end, the player is busted.
SLOW            = 61                    ; slower than this, in 1/256 pixel a frame (12 pixels a second) ...
BOXED           = 24                    ; ... with a police car this near either way ...
BUSTED_AFTER    = 100                   ; ... for this many frames (2 seconds)

                .section panel_code     ; (where there is room: waiting.asm)
; Once a frame with heat (watch).
boxed_in        lda foot.on             ; in a car ...
                bne not_boxed
                lda #SLOW               ; ... slow either way ...
                jsr car_slow
                bcs not_boxed
                lda #BOXED
                sta reach
                ldx #SLOTS - 1          ; ... with a police car near
each_boxer      stx looked
                lda traffic.on,x
                beq next_boxer
                lda cop,x
                beq next_boxer
                lda traffic.wreck,x
                bne next_boxer
                sec
                lda traffic.pl,x
                sbc traffic.pl + SLOTS
                tay
                lda traffic.ph,x
                sbc traffic.ph + SLOTS
                jsr close
                bcs next_boxer
                ldx looked
                sec
                lda traffic.pl + N1,x
                sbc traffic.pl + SLOTS + N1
                tay
                lda traffic.ph + N1,x
                sbc traffic.ph + SLOTS + N1
                jsr close
                bcc boxed_now
next_boxer      ldx looked
                dex
                bpl each_boxer
not_boxed       lda #0
                sta boxed_for
                rts
boxed_now       inc boxed_for
                lda boxed_for
                cmp #BUSTED_AFTER
                bcc +
                lda #R_BOXED
                jmp busted
+               rts
; C clear if the player's car goes slower than A (1/256 pixel a frame) either way.
car_slow        sta how_slow
                lda car.vel_x
                ldx car.vel_x + 1
                jsr slower
                bcs +
                lda car.vel_y
                ldx car.vel_y + 1
                jmp slower
+               rts
; C clear if X (high), A (low), signed, is less than how_slow either way.
slower          cpx #0
                beq +
                inx
                bne no_slow
                clc                     ; (-how_slow + 1 or more: A + how_slow is over 256)
                adc how_slow
                beq no_slow
                bcs is_slow
no_slow         sec
                rts
+               cmp how_slow
                rts
is_slow         clc
                rts
; C clear if the difference A (high), Y (low) is reach (below 128) or less either way. X lost.
close           tax
                tya
                clc
                adc reach
                tay
                txa
                adc #0
                bne +
                lda reach
                asl
                adc #1
                sta span
                cpy span
                rts
+               sec
                rts

reach           .byte 0                 ; close: how near
span            .byte 0
how_slow        .byte 0                 ; slower: how slow
                .send

; ---------- a stolen police car ----------
; The player's car is a stolen police car (`stolen`) from when they take it (take_cop) till they get out
; (foot.out_here). Driving it where the police are around, or a patrol car is near, puts the heat at 2 if it was
; below.
                .section tile_room5     ; (room for a police car's frame at $0800: COP_FRAMES)
; Once a frame with heat, or in a stolen police car (watch; with heat, after boxed_in). It is no crime, so the
; heat goes straight to level 2's start, and the panel says the police know the car. Again whenever that holds; but
; not in the frame that goes down (paused), busted or wasted with the car still the player's: the heat stays gone.
cruiser         lda paused
                bne +
                lda stolen
                beq +
                lda around
                ora patrol_near
                beq +
                lda status.heat
                cmp #2
                bcs +
                sec
                lda status.level_lo + 2
                sbc status.points
.if C128 != 0
                jsr add_flat            ; (Sleazeburg128: no crime, so no camera's boost)
.else
                jsr status.add_heat
.endif
                ldx #status.MSG_CRUISER
                jmp status.say
+               rts
                .send
.if C128 != 0
; A top-up to a level (officer_down's, cruiser's): flat, with no camera's boost (status.asm's boost).
                .section radio_data     ; (where there is room: main.asm)
add_flat        inc status.cam_flat
                jmp status.add_heat
                .send
.endif

; ---------- the gates ----------
; What runs from under the I/O area (main.asm, IO_CODE) is reached through a gate, which has all RAM in while it
; runs, with interrupts off. The police have one gate for all their own, with X for which.
                .section police_extra   ; (where there is room: waiting.asm)
; Police car X (looked), with an officer at the wheel, sent by a radio call (backup, officer_down): one on patrol
; answers it, its lights and siren on at once and marked as answering (lit_on bit 7: heard from twice as far,
; hear), till they go off (lit_switch, lit_shade) or the player takes it (take_cop); then, like one chasing
; already, it chases (join_io).
respond         lda patrol,x
                beq gate_join
                lda #$81
                sta lit_on,x
; The gates (main.asm's io_gate, but one for them all): X = which, for io_jump. Flags kept
; as the io_gate's are but for N, V and Z (no caller reads them).
gate_join       ldx #0
                .byte $2c               ; (bit: skips the next ldx)
gate_shoot      ldx #1
                .byte $2c
gate_pave       ldx #2
                .byte $2c
gate_paint      ldx #3
                .byte $2c
gate_down       ldx #4
                .byte $2c
gate_back       ldx #5
                .byte $2c
gate_officer    ldx #6
                php
                jsr io_open
                jsr io_jump
                jmp io_close
                .send
                .section io_more        ; (under the I/O area too: main.asm)
; On to target X of io_targets, with all RAM in (gate_join and on): its address less one is pushed, for rts.
io_jump         lda io_hi,x
                pha
                lda io_lo,x
                pha
                rts
io_targets      = (join_io, shoot_io, pave_io, paint_io, down_io, back_io, seat_officer)
io_lo           .byte <(io_targets - 1)
io_hi           .byte >(io_targets - 1)
                .send

; The two halves of every gate but the fast one (io_gate, main.asm): the caller has pushed the flags.
io_open_code    .segment                ; (a macro whose labels are police's own)
io_open         sei
                #all_ram
                rts
                .endm
.if C128 != 0
                .section radio_code     ; (where there is room: main.asm)
                #io_open_code
                .send
.else
                .section tile_room2     ; (where there is room: main.asm; low_code has none in the autopilot build)
                #io_open_code
                .send
.endif
                .section low_code
io_close        #io_in
                plp
                rts
                .send

; ---------- lights and siren ----------
; Whose lights and siren are on (the design's "Lights and siren"): each police car has a switch, lit_on, that the
; police turn, and the police car the player drives has one of its own, mine_on, that Space turns. How the lights
; are shown is the light bar's, at the end of the file.
                .section low_more       ; (where there is room: main.asm)
space_down      .byte 0                 ; own_switch: $10 if Space was down last time (here for room)
lit_now         .byte 0                 ; lit_switch: 1 if switched on this frame
lit_x           .byte 0                 ; lit_switch: the car looked at's switch (bit 7, answering a call: hear)
                .send
                .section police_extra
; Once a frame with heat (watch): each police car's switch. The police switch it on in a chasing car, and from
; heat 3 in one on patrol with an officer at the wheel; switching on wins over switching off. It stays as it is
; with the officer out (traffic.wreck 2); it goes off for good when the car floods (and for a wreck, traffic.wreck
; 1, which shows none); and it goes off with the heat below 3 and the player too far to hear it (hear), or with
; the heat at 0 (lit_shade). lit_near: a car with its switch on is near enough to be heard, for the siren, the
; player's own included (own_switch). This is also where `around` starts afresh, for watch's cars and on_foot's
; officers to set.
lit_switch      jsr backup_tick         ; (first: the wait before an officer may radio for backup)
                lda stolen
                beq +
                jsr own_switch          ; (the player's own: every frame, so that no press of Space is missed)
                lda mine_on
+               ldx busy                ; in a frame of colour memory, nothing more: the cars' switches wait for
                beq +                   ; the next, and lit_near and `around` stay as they were (#247, watch)
                rts
+               stx around              ; (X = 0) none near yet: watch's cars and on_foot's officers say
                sta lit_near
                ldx #SLOTS - 1
lit_each        lda traffic.on,x
                beq lit_next
                lsr lit_now             ; (0)
                lda traffic.sink,x      ; flooded: off for good
                bne lit_off
                ldy traffic.wreck,x
                cpy #1                  ; a wreck: off
                beq lit_off
                lda cop,x               ; chasing: on
                bne lit_set
                lda patrol,x            ; on patrol, with an officer at the wheel, from heat 3: on
                beq lit_kept
                tya
                bne lit_kept
                lda status.heat
                cmp #3
                bcc lit_kept
lit_set         lda #1
                sta lit_now
                ora lit_on,x            ; (keeping the mark: respond)
                sta lit_on,x
lit_kept        lda lit_on,x
                beq lit_next
                sta lit_x               ; on: is the player near? (heard from twice as far, answering a call: hear)
                sec
                lda traffic.pl,x
                sbc traffic.pl + SLOTS
                tay
                lda traffic.ph,x
                sbc traffic.ph + SLOTS
                jsr hear
                bcs lit_far
                sec
                lda traffic.pl + N1,x
                sbc traffic.pl + SLOTS + N1
                tay
                lda traffic.ph + N1,x
                sbc traffic.ph + SLOTS + N1
                jsr hear
                bcs lit_far
                lda #1
                sta lit_near
                bne lit_next
lit_far         lda lit_now             ; (switched on this frame: it stays on)
                bne lit_next
                lda status.heat
                cmp #3
                bcs lit_next
lit_off         lda #0
                sta lit_on,x
lit_next        dex
                bpl lit_each
                rts
; The border black and the counts to an arrest afresh, as with none of the police near nobody can arrest the
; player (watch, siren_off).
hush            lda #0
                sta siren
                sta flash
                sta boxed_for
                sta window_for
                sta VIC_BORDER          ; (black)
                rts
; Once a frame at the wheel of a police car (lit_switch with heat, own_alone without): Space is its switch, the
; horn button of the design's "The player's own" (the C64 reads only the joystick in port 2, whose fire gets in and
; out and is the handbrake). Pressed, the switch turns over and the panel says so. The police do not touch it (the
; player's car is no slot of theirs); take_cop sets it from the car's, and left_car leaves it in the car.
own_switch      php                     ; Space: row 7 (port A bit 7 low), column 4 (port B bit 4 low if down)
                sei                     ; (no interrupt sees port A as outputs)
                lda #$7f
                sta CIA1_PORT_A
                lda #$ff
                sta CIA1_DDR_A
                lda CIA1_PORT_B
                ldx #0
                stx CIA1_DDR_A          ; (port A back to inputs, for the joystick)
                plp
                and #$10
                eor #$10                ; $10: down
                cmp space_down
                beq no_press            ; (no change)
                sta space_down
                tax
                beq no_press            ; (let go)
                lda mine_on             ; pressed: switched over (0 or 1)
                eor #1
                sta mine_on
                eor #1                  ; on: MSG_SIREN_ON, off: the next
                clc
                adc #status.MSG_SIREN_ON
                tax
                jmp status.say
                .cerror status.MSG_SIREN_OFF != status.MSG_SIREN_ON + 1, "own_switch's messages"
no_press        rts
; foot.take: car X becomes the player's. A police car, chasing or on patrol, driven is a stolen one (cruiser),
; and its switch is the player's now (own_switch). X kept.
take_cop        lda cop,x
                ora patrol,x
                sta stolen
                lda lit_on,x
                and #1                  ; (no longer answering a call: respond)
                sta mine_on
                rts
; With no heat, at the wheel of a police car (watch): its switch, which alone sounds the siren then.
own_alone       jsr own_switch
                lda mine_on
                bne +
                jmp quiet
+               jmp wailing
; foot.out_here: car X, left by the player. A police car is one still, empty (traffic.wreck 2), its switch as
; the player left it (lit_switch cools it down from there); with no heat, off, and the siren quiet (nothing
; sounds it then). X kept.
left_car        lda cop,x
                beq +
                inc traffic.wreck,x     ; (from 1)
                lda status.heat
                beq ++
                lda mine_on
                sta lit_on,x
+               rts
+               jmp quiet
mine_on         .byte 0                 ; 1: the switch of the police car the player is driving is on
lit_on          .fill SLOTS, 0          ; 1: police car X's lights and siren are switched on
lit_near        .byte 0                 ; 1: one switched on is near enough to be heard, this frame (hear)
                .send

; ---------- officers on foot ----------
; With a police car slower than CAR_STILL and the player slower than STILL (or on foot), within OUT_NEAR of each
; other either way, an officer gets out and stands to the car's side, up to OFFICERS of them, each in a passer-by's
; place. people.asm walks them at the player. The car is left empty: a car that goes nowhere (traffic.wreck 2) and
; keeps its cop mark. An officer near enough arrests the player, on foot or at the window of a slow car, and shoots
; from SHOOT_HEAT.
OUT_NEAR        = 36                    ; an officer gets out: a police car this near the player either way ...
CAR_STILL       = 77                    ; ... going slower than this (30 pixels a second, in the traffic's units) ...
STILL           = 154                   ; ... and the player too, in 1/256 pixel a frame (or on foot)
OFFICERS        = 4                     ; at most this many on foot
BESIDE          = 12                    ; where: this far to the car's side (the design's, beside a door)
FOOT_NOTICE     = 120                   ; an officer this near either way is the police around
ARREST          = 7                     ; an officer this near either way arrests the player on foot ...
AT_WINDOW       = 13                    ; ... or this near the player's car ...
WINDOW_SLOW     = 113                   ; ... going slower than this (22 pixels a second) ...
WINDOW_AFTER    = 35                    ; ... for this many frames on end (0.7 seconds)
SHOOT_HEAT      = 3                     ; officers shoot from this heat ...
SHOOT_RANGE     = 95                    ; ... at the player this near either way ...
AIM_MIN         = 55                    ; ... every 55 to 86 frames (the design's 1.1 to 1.7 seconds)

                .section tile_room5     ; (where there is room: main.asm)
; watch, for police car X (= looked; not empty), with heat: an officer gets out of it if it and the player are both
; slow and near each other, and there is a place for one (seat_officer).
get_out         lda traffic.sp,x
                cmp #CAR_STILL
                bcs no_officer
                lda foot.on
                bne +
                lda #STILL
                jsr car_slow
                bcs no_officer
+               lda #OUT_NEAR
                sta reach
                ldx looked
                sec
                lda traffic.pl,x
                sbc player_at
                tay
                lda traffic.ph,x
                sbc player_at + 1
                jsr close
                bcs no_officer
                ldx looked
                sec
                lda traffic.pl + N1,x
                sbc player_at + 2
                tay
                lda traffic.ph + N1,x
                sbc player_at + 3
                jsr close
                bcs no_officer
                jmp gate_officer        ; (seat_officer, from under the I/O area: main.asm)
no_officer      rts
                .send

                .section io_code        ; (under the I/O area: main.asm, run through a gate there)
; An officer gets out of car looked (get_out, all else holding), with fewer than OFFICERS on foot and a place for
; one among the passers-by's: a free one, or that of a passer-by out of sight, who goes. They stand beside the car,
; in the middle of the tile there, on one side or, if that is a wall, the other; with a wall on both, nobody does.
seat_officer    ldy #0                  ; how many are out, and a place
                ldx #CROWD - 1
-               lda people.on,x
                beq free_place
                lda people.officer,x
                beq +
                iny
+               dex
                bpl -
                cpy #OFFICERS
                bcs none_out
                ldx #CROWD - 1          ; none free: a passer-by out of sight (in no part of the window or 12
-               lda people.officer,x    ; pixels round it)
                bne next_seat
                lda people.down,x
                bne next_seat
unseen          stx people.who
                sec
                lda people.xl,x
                sbc cam_lo
                tay
                lda people.xh,x
                sbc cam_hi
                ldx #0
                jsr people.in_sight
                bcs out_of_sight
                ldx people.who
                sec
                lda people.yl,x
                sbc cam_lo + 1
                tay
                lda people.yh,x
                sbc cam_hi + 1
                ldx #1
                jsr people.in_sight
out_of_sight    ldx people.who
                bcs free_place
next_seat       dex
                bpl -
none_out        rts
free_place      stx people.who
                ldx looked              ; beside the car: across its way, one side, else the other
                lda traffic.pl,x
                sta people.nx
                lda traffic.ph,x
                sta people.nx + 1
                lda traffic.pl + N1,x
                sta people.ny
                lda traffic.ph + N1,x
                sta people.ny + 1
                lda traffic.dir,x
                and #1
                eor #1
                asl
                tax                     ; 0: nx, 2: ny
                lda #BESIDE
                jsr side_by
                bne officer_out
                lda #-2 * BESIDE
                jsr side_by
                beq none_out
; The officer stands at people.nx, ny, in place people.who; police car looked is left empty.
officer_out     jsr people.set_up
                lda #LIGHT_BLUE
                sta people.col,x
                lda #people.COP_PACE
                sta people.spd,x
                lda #1
                sta people.officer,x
                lda #0
                sta aim,x               ; (ready to shoot)
                ldx looked
                sta traffic.cruise,x
                lda #2                  ; (empty, not a wreck: its lights stay as they are)
                sta traffic.wreck,x
                jmp foot.park           ; (standing)

; people.nx (X = 0) or ny (X = 2) moved by A, a signed byte; A = the kind of tile there, Z set if a wall. X kept.
side_by         ldy #0
                cmp #$80
                bcc +
                dey
+               clc
                adc people.nx,x
                sta people.nx,x
                tya
                adc people.nx + 1,x
                sta people.nx + 1,x
                stx reach               ; (spare)
                jsr people.kind
                ldx reach
                cmp #WALL
                rts
                .send

                .section stack_code     ; (where there is room: waiting.asm)
; Once a frame with heat (watch): the officers on foot who are not down. One within FOOT_NOTICE is the police
; around; one within ARREST of the player on foot arrests them; one within AT_WINDOW of the player's car going
; slower than WINDOW_SLOW, for WINDOW_AFTER frames on end, however many, arrests them too.
on_foot         ldy #0                  ; (1: the car is slow enough)
                lda foot.on
                bne +
                lda #WINDOW_SLOW
                jsr car_slow
                bcs +
                iny
+               sty slow_car
                lda #0
                sta windowed
                ldx #CROWD - 1
each_officer    stx looked
                lda people.on,x
                beq next_officer
                lda people.officer,x
                beq next_officer
                lda people.down,x
                bne next_officer
                lda aim,x               ; (the time to their next shot)
                beq +
                dec aim,x
+               lda #FOOT_NOTICE
                jsr officer_near
                bcs next_officer
                jsr backup              ; (the police are around)
                jsr may_shoot
                lda foot.on
                beq at_car
                lda #ARREST
                jsr officer_near
                bcs next_officer
                lda #R_BUSTED
                jmp busted
at_car          lda slow_car
                beq next_officer
                lda #AT_WINDOW
                jsr officer_near
                bcs next_officer
                lda #1
                sta windowed
next_officer    ldx looked
                dex
                bpl each_officer
                lda windowed
                bne +
                sta window_for
                rts
+               inc window_for
                lda window_for
                cmp #WINDOW_AFTER
                bcc +
                lda #R_WINDOW
                jmp busted
+               rts
                .send

                .section panel_code
; Officer looked, near (on_foot): with heat SHOOT_HEAT or more, within SHOOT_RANGE, and ready, they shoot.
may_shoot       lda status.heat
                cmp #SHOOT_HEAT
                bcc +
                ldx looked
                lda aim,x
                bne +
                lda #SHOOT_RANGE
                jsr officer_near
                bcs +
                jmp gate_shoot
+               rts
; C clear if officer looked is within A of the player either way.
officer_near    sta reach
                ldx looked
                sec
                lda people.xl,x
                sbc player_at
                tay
                lda people.xh,x
                sbc player_at + 1
                jsr close
                bcs +
                ldx looked
                sec
                lda people.yl,x
                sbc player_at + 2
                tay
                lda people.yh,x
                sbc player_at + 3
                jmp close
+               rts
                .send

                .section io_code
; Officer looked shoots (may_shoot, the gate), unless in the water: a bullet, an officer's (gun.own), from
; their middle at the gun's speed, the one of eight ways nearest the player's; and the next shot in AIM_MIN to
; AIM_MIN + 31 frames. With all the gun's bullets flying, no shot yet.
shoot_io        ldx looked
                jsr people.at_person    ; (where they are: people.cx, cy, for car.px, py)
                ldx #3
-               lda people.cx,x
                sta car.px,x
                dex
                bpl -
                .cerror people.cy - people.cx != 2 || car.py - car.px != 2, "shoot_io copies cx, cy to px, py"
                jsr car.kind_at
                cmp #WATER_KIND
                beq no_shot
                ldy #gun.BULLETS - 1    ; a place for it
-               lda gun.ticks,y
                beq +
                dey
                bpl -
no_shot         rts
+               sty bullet
                ldx looked
                lda #1
                sta gun.own,y
                lda #gun.LIFE
                sta gun.ticks,y
                lda #$80
                sta gun.xf,y
                sta gun.yf,y
                lda people.xl,x
                sta gun.xl,y
                lda people.xh,x
                sta gun.xh,y
                lda people.yl,x
                sta gun.yl,y
                lda people.yh,x
                sta gun.yh,y
                sec                     ; the way to the player: across, down or a diagonal
                lda player_at
                sbc people.xl,x
                sta dxl
                lda player_at + 1
                sbc people.xh,x
                sta dxh
                sec
                lda player_at + 2
                sbc people.yl,x
                sta dyl
                lda player_at + 3
                sbc people.yh,x
                sta dyh
                sta second              ; (the signs, kept)
                bpl +
                ldx #2
                jsr negate
+               lda dxh
                sta first
                bpl +
                ldx #0
                jsr negate
+               lda dyl                 ; |dx| over twice |dy|: across, east (0) or west (4)
                asl
                bcs +
                cmp dxl
                bcs +
                ldy #0
                lda first
                bcc signed              ; (always)
+               lda dxl                 ; |dy| over twice |dx|: down, south (2) or north (6)
                asl
                bcs +
                cmp dyl
                bcs +
                ldy #2
                lda second
signed          bpl aimed
                tya
                ora #4
                tay
                bne aimed               ; (always)
+               ldy #1                  ; else a diagonal
                lda first
                bpl +
                ldy #3
+               lda second
                bpl aimed
                tya
                eor #6                  ; (1 to 7, 3 to 5)
                tay
aimed           ldx bullet
                jsr gun.set_v
                jsr people.rnd          ; the next shot
                and #31
                clc
                adc #AIM_MIN
                ldx looked
                sta aim,x
                rts
                .send

; ---------- the radio ----------
; An officer can call the others: for backup, or when one of them is killed. A police car with an officer at the
; wheel (unit) then chases the player, and the panel says what the radio said.
BACKUP_CARS     = 2                     ; backup: an officer on foot calls this many police cars ...
RADIO_WAIT      = 750                   ; ... and none calls again for this many frames (15 seconds)

                .section extra_late     ; (where there is room: waiting.asm)
; C clear if car X is a police car with an officer at the wheel: on, cop or patrol, not a wreck, not going down.
; X kept.
unit            lda traffic.on,x
                beq +
                lda traffic.wreck,x
                ora traffic.sink,x
                bne +
                lda cop,x
                ora patrol,x
                beq +
                clc
                rts
+               sec
                rts
                .send
                .section low_code       ; (where there is room: main.asm)
; on_foot, officer `looked` on foot, not down, within FOOT_NOTICE of the player, with heat: the police are around,
; and they radio for backup (the design's "Backup") unless an officer did in the last RADIO_WAIT frames with heat.
; BACKUP_CARS police cars with an officer at the wheel that are not chasing yet (unit, on patrol) chase the
; player, and the radio says so (no districts to name). With none to send, nobody calls. Not the nearest, as in
; the design: the later in the tables first. (There are at most CARS cars, and few of them on patrol, ON_PATROL in
; 256: more than BACKUP_CARS on patrol at once is rare, and else all of them is the same.) X lost.
backup          lda #1
                sta around
                lda backup_wait
                ora backup_wait + 1
                bne b_out
                lda looked              ; (the officer calling, kept)
                pha
                lda #BACKUP_CARS
                sta b_left
                ldx #SLOTS - 1
b_each          stx looked
                jsr unit
                bcs b_next
                lda patrol,x            ; (not chasing: join_io clears it)
                beq b_next
                jsr respond
                dec b_left
                beq +
b_next          ldx looked
                dex
                bpl b_each
+               pla
                sta looked
                lda b_left
                cmp #BACKUP_CARS
                beq b_out
                lda #<RADIO_WAIT
                sta backup_wait
                lda #>RADIO_WAIT
                sta backup_wait + 1
                ldx #status.MSG_BACKUP
                jmp status.say
b_out           rts
; lit_switch, once a frame with heat, before on_foot: the wait before an officer may radio for backup again.
backup_tick     lda backup_wait
                bne +
                lda backup_wait + 1
                beq ++
                dec backup_wait + 1
+               dec backup_wait
+               rts
backup_wait     .word 0                 ; frames with heat before an officer may radio for backup again
                .send
                .section police_extra
; Officer down (the design's "Officer down"): police officer X killed by the player (people.crime, after its 28
; heat). Another officer sees it if they are on foot, standing, within FOOT_NOTICE of the one killed either way,
; or at the wheel of a police car (unit) within NOTICE: then the heat goes up to at least 3, every police car with
; an officer at the wheel chases the player, and the radio says so (no banner: no sprites to spare for one, and
; no districts to name). X kept.
officer_down    txa
                pha
                jsr people.at_person    ; (where they fell)
                ldx #CROWD - 1          ; an officer on foot (the one killed is down already)
-               lda people.on,x
                beq +
                lda people.officer,x
                beq +
                lda people.down,x
                bne +
                lda #FOOT_NOTICE
                ldy #0
                jsr people.beside
                bcc seen
+               dex
                bpl -
                ldx #SLOTS - 1          ; or a police car with an officer at the wheel (unit) within NOTICE either
each_car        stx looked              ; way of people.cx, cy
                jsr unit
                bcs next_car
                jsr off_x
                bcs next_car
                jsr off_y
                bcc seen
next_car        ldx looked
                dex
                bpl each_car
                bmi not_seen            ; (always)
seen            lda status.heat         ; at least 3, with the 28 added already (one rise more at most)
                cmp #3
                bcs +
                sec                     ; (below 3, the points are less than a page)
                lda status.level_lo + 3
                sbc status.points
.if C128 != 0
                jsr add_flat            ; (Sleazeburg128: not boosted by a camera, as the 28 may have been)
.else
                jsr status.add_heat
.endif
+               ldx #SLOTS - 1          ; every police car with an officer at the wheel chases the player: one on
-               stx looked              ; patrol answers the call (respond)
                jsr unit
                bcs +
                jsr respond
+               ldx looked
                dex
                bpl -
                ldx #status.MSG_DOWN    ; (said over what the rise said)
                jsr status.say
not_seen        pla
                tax
                rts
; C clear if car looked is within NOTICE either way of people.cy (off_y) or cx (off_x). X = looked.
off_y           txa
                clc
                adc #N1
                tax
                ldy #people.cy - people.cx
                bne +
off_x           ldy #0
+               sec
                lda traffic.pl,x
                sbc people.cx,y
                pha
                lda traffic.ph,x
                sbc people.cx + 1,y
                tax
                pla
                tay
                txa
                jsr within
                ldx looked
                rts
                .send

; ---------- on the pavement ----------
; Driving on a pavement or a plaza faster than PAVE_FAST either way, where the police see it, is a crime.
PAVE_FAST       = 77                    ; faster than this (15 pixels a second) ...
PAVE_AGAIN      = 150                   ; ... at most every 3 seconds

                .section police_high
; Once a frame with heat, on the pavement or in a stolen police car (watch): is the player at it, with the police
; around or a patrol car near to see it? PAVE_AGAIN counts only the frames that look.
pave_look       lda pave_wait
                beq +
                dec pave_wait
                rts
+               lda foot.on
                bne +
                lda car.ground
                cmp #PAVEMENT
                bne +
                lda around
                ora patrol_near
                beq +
                lda #PAVE_FAST
                jsr car_slow
                bcc +
                jmp gate_pave
+               rts
                .send
                .section io_code
; The crime (pave_look, the gate): 4 heat, and one of the police's four lines, unless the heat goes up a level,
; whose own announcement is the line then. On Sleazeburg128 the line first, then the crime, as the browser has it
; (js/heat.js): a GAGGLE camera's line, or the rise's, says over it.
pave_io         lda #PAVE_AGAIN
                sta pave_wait
.if C128 != 0
                jsr people.rnd
                and #3
                clc
                adc #status.MSG_PAVE
                tax
                jsr status.say
                lda #2 * 4
                jmp status.heat_a
.else
                lda status.heat
                pha
                lda #2 * 4
                jsr status.heat_a
                pla
                cmp status.heat
                bne +
                jsr people.rnd
                and #3
                clc
                adc #status.MSG_PAVE
                tax
                jmp status.say
+               rts
.endif
                .send

; ---------- the paint shop ----------
; PAINT & PRAY: driving up to it with heat, or in a damaged car, $200 buys the heat away, a repair and a new colour.
PAINT_X         = (1 * 12 + 7) * 16     ; where the browser game has it (its PAINT)
PAINT_Y         = (6 * 12 + 2) * 16 + 8
PAINT_NEAR      = 16                    ; driving this near it either way with heat ...
PAINT_COST      = $0200                 ; ... costs $200 (binary-coded decimal) ...
PAINT_AGAIN     = 200                   ; ... at most every 4 seconds

                .section tile_room6     ; (where there is room: main.asm)
; Once a frame with heat, or in a car that needs it (watch; damage.mend_look): at the wheel within PAINT_NEAR of the
; paint shop, no sooner than PAINT_AGAIN frames after the last time, the paint shop (paint_io).
paint_look      lda paint_wait
                beq +
                dec paint_wait
                rts
+               lda foot.on
                bne +
                lda #PAINT_NEAR
                sta reach
                sec
                lda player_at
                sbc #<PAINT_X
                tay
                lda player_at + 1
                sbc #>PAINT_X
                jsr close
                bcs +
                sec
                lda player_at + 2
                sbc #<PAINT_Y
                tay
                lda player_at + 3
                sbc #>PAINT_Y
                jsr close
                bcs +
                jmp gate_paint
+               rts
paint_wait      .byte 0                 ; frames before the paint shop can be used again
                .send
                .section tile_room4
; The end of what watch does with heat: the paint shop, then the helicopter (together, as one jsr there).
paint_heli      jsr paint_look
                jmp heli.update
                .send
                .section io_code
; The paint shop (paint_look, the gate): with $200 or more, $200 less, no heat, the car repaired, and a new colour,
; at random, unless the car is a police car; else nothing but the line that says so.
paint_io        lda #PAINT_AGAIN
                sta paint_wait
                lda #>PAINT_COST        ; $200 or more? Then $200 less
                jsr spend
                bcs +
                ldx #status.MSG_NO_CASH
                jmp status.say
+               jsr cool_off
                lda stolen              ; (a police car stays one)
                bne painted
                jsr people.rnd
-               and #7
                tax
                lda traffic.colours,x
                cmp car.colour          ; (a new colour: not the one it has, else the next, the colours being
                bne +                   ; all different)
                inx
                txa
                bcs -                   ; (always)
+               sta car.colour
painted         lda #damage.WHOLE       ; and as good as new, any fire out
                sta traffic.hp + SLOTS
                ldx #status.MSG_PAINTED
                jmp status.say
                .send

; ---------- on patrol ----------
; A police car on patrol is a car in ordinary traffic that notices things: it sees a stolen police car, and driving
; on the pavement, with no heat too, and with heat it joins the chase. It does not keep the heat from cooling, nor
; set the siren off.
PATROL_NOTICE   = 127                   ; it notices the player this near either way (the design's 130; 127 is the
                                        ; most that `close` takes)

                .section police_high
; Once a frame with heat, on the pavement or in a stolen police car (watch): whether a patrol car, not a wreck,
; notices the player (patrol_near); with heat it joins the chase.
patrols         lda #0
                sta patrol_near
                lda #PATROL_NOTICE
                sta reach
                ldx #SLOTS - 1
each_patrol     stx looked
                lda traffic.on,x
                beq next_patrol
                lda patrol,x
                beq next_patrol
                lda traffic.wreck,x
                bne next_patrol
                sec
                lda traffic.pl,x
                sbc player_at
                tay
                lda traffic.ph,x
                sbc player_at + 1
                jsr close
                bcs next_patrol
                ldx looked
                sec
                lda traffic.pl + N1,x
                sbc player_at + 2
                tay
                lda traffic.ph + N1,x
                sbc player_at + 3
                jsr close
                bcs next_patrol
                lda #1
                sta patrol_near
                lda status.heat
                beq next_patrol
                jsr gate_join
next_patrol     ldx looked
                dex
                bpl each_patrol
                rts
                .send
                .section io_code
; Patrol car looked joins the chase (gate_join): a chasing police car from here on, at COP_CRUISE.
join_io         ldx looked
                lda #1
                sta cop,x
                lsr patrol,x            ; (1 or 0: now 0)
                lda #COP_CRUISE
                sta traffic.cruise,x
                rts
                .send

; ---------- the player hurt ----------
; By a car while on foot, or by an officer's shot. At no health left, the player is wasted.
HURT_FAST       = 115                   ; a car going faster than this (45 pixels a second, the traffic's units) ...
HURT_LONG       = 12                    ; ... with its body this near the player's middle on foot, along it ...
HURT_SHORT      = 7                     ; ... and across (its length and width and their shoulders) hurts them,
HURT_WAIT       = 20                    ; ... and nothing more does for this many frames (0.4 seconds)
SHOT_HURT       = 11                    ; a shot that hits takes this much health

                .section low_more
; On foot, once a frame (foot.update): a car on the move hits the player, for its speed * 0.28 (in pixels a
; second: the traffic's speed * 7/64), unless one has in the last HURT_WAIT frames; at no health left, wasted.
; Its body is turned to the axis it faces nearer (the design turns it all the way: the cars turn only at
; crossings).
hits            lda hit_wait
                beq +
                dec hit_wait
                rts
+               ldx #SLOTS - 1
each_hitter     stx looked
                lda traffic.on,x
                beq next_hitter
                lda traffic.sp,x
                cmp #HURT_FAST + 1
                bcc next_hitter
                lda traffic.face,x      ; (C set: + 2) 4 if it faces nearer north or south
                adc #1
                and #4
                beq +
                lda #HURT_LONG ^ HURT_SHORT
+               eor #HURT_LONG          ; HURT_LONG east or west, else HURT_SHORT
                sta reach
                sec
                lda traffic.pl,x
                sbc player_at
                tay
                lda traffic.ph,x
                sbc player_at + 1
                jsr close
                bcs next_hitter
                lda reach               ; the other way
                eor #HURT_LONG ^ HURT_SHORT
                sta reach
                ldx looked
                sec
                lda traffic.pl + N1,x
                sbc player_at + 2
                tay
                lda traffic.ph + N1,x
                sbc player_at + 3
                jsr close
                bcc struck
next_hitter     ldx looked
                dex
                bpl each_hitter
                rts
struck          ldx looked
                lda traffic.sp,x        ; speed / 8 - speed / 64
                lsr
                lsr
                lsr
                sta hurt
                lsr
                lsr
                lsr
                eor #$ff
                sec
                adc hurt
                ldx #HURT_WAIT
                stx hit_wait
; A health less; at none left, wasted: by an officer's shot if `shot` is set, else by a car.
harm            sta hurt
                lda status.hp
                sec
                sbc hurt
                beq +
                bcs survived
+               lda #R_CAR
                ldx shot
                beq +
                lda #R_SHOT
+               jmp wasted
survived        sta status.hp
                lda #1
                sta status.changed
                rts
hit_wait        .byte 0                 ; frames before a car can hurt the player again
hurt            .byte 0
                .send
                .section low_code       ; (where there is room: main.asm)
; Bullet gun.who, an officer's, not spent on a wall (gun.hits): it hits the player if it is within
; gun.HIT_PERSON of their middle either way: on foot, SHOT_HURT, and wasted by it, the police take the weapons; at
; the wheel, their car takes it (damage.shot_at).
cop_bullet      lda #gun.HIT_PERSON
                sta reach
                ldx gun.who
                sec
                lda gun.xl,x
                sbc player_at
                tay
                lda gun.xh,x
                sbc player_at + 1
                jsr close
                bcs +
                ldx gun.who
                sec
                lda gun.yl,x
                sbc player_at + 2
                tay
                lda gun.yh,x
                sbc player_at + 3
                jsr close
                bcs +
                jsr damage.shot_at
                jmp gun.spent
+               rts
                .send

; ---------- going down ----------
; Busted, or wasted: the police take what they take at once, the banner says what happened, and everything stands
; still for DOWN_TIME frames. Then the player is back on foot somewhere: at the police station, or at the hospital,
; which bills them. Without the money for the fine it is jail, where the game is over, and fire starts a new one.
; With $25000 the game is won (status.update), and ends the same way: everything stands still under the last words,
; till fire starts a new game.
; During the pause the main loop's `ready` calls downed in place of input.read.
DOWN_TIME       = 160                   ; the pause, frames (the design's 3.2 seconds)
R_BUSTED        = 0                     ; the reasons under the banner's title, by what happened: arrested on foot,
R_BOXED         = 1                     ; ... boxed in,
R_JAIL          = 2                     ; ... jailed (the jail ending's lines: down_kind 2 too, down_io),
R_CAR           = 3                     ; ... hit by a car,
R_SHOT          = 4                     ; ... shot,
R_WINDOW        = 5                     ; ... arrested in the car,
R_BOOM          = 6                     ; ... blown up in the car;
R_WON           = 7                     ; and not down at all: the game won (the winning end's lines)
WON             = 4                     ; (down_kind then: status.update)

                .section low_code       ; (where there is room: main.asm)
; The game is won (status.update).
game_won        lda #R_WON
                ldx #WON
                jmp go_down
                .send
                .section tile_room2     ; (where there is room: main.asm)
; Busted, or wasted, for the reason A (R_...).
busted          ldx #0
                .byte $2c               ; (bit: skips the ldx)
wasted          ldx #1
; What goes now (down_io: the weapons, the police, the heat; the banner), and the siren off. downed does the rest.
go_down         sta down_reason
                stx down_kind
                jsr gate_down
                lda #<downed            ; (ready: jsr downed, for the pause)
                sta ready + 1
                lda #>downed
                sta ready + 2
                lda #DOWN_TIME
                sta paused
                ldx #BAND_ROWS * 40     ; the band's text in white (as a character's own colour: 0-7)
                lda #WHITE
-               dex
                sta COLOUR_RAM + BAND * 40,x
                bne -                   ; (dex's: sta leaves the flags)
                jmp quiet
                .send
                .section tile_room3     ; (where there is room: main.asm)
; A frame of the pause (from ready): only the banner's sprites, the picture still; at the end, back (back_io),
; and on with the frame as ever. In jail or with the game won (down_kind 2 or 4), the end waits for fire: a new game.
downed          dec paused
                bne +
                lda down_kind
                lsr
                beq back
                jsr input.read
                and #JOY_FIRE
                bne back
                inc paused
                bne +
back            jsr gate_back           ; (back_io: ready as it was)
                jmp input.read          ; (and back to ready, as input.read would be)
+               pla                     ; (not back to ready)
                pla
                ldx banner_n            ; (none in jail)
                beq planned
-               dex
                txa                     ; its x: 24 a sprite along
                asl
                asl
                asl
                sta sprites.sx
                asl
                adc sprites.sx          ; (24 x, no carry: at most 5 * 24)
                adc banner_x
                sta sprites.sx
                lda #0
                adc #0
                sta sprites.sx + 1
                lda #TITLE_Y
                sta sprites.sy
                lda banner_colour
                sta sprites.sc
                txa                     ; (no carry: adc #0 above)
                adc banner_sprite
                sta sprites.sp
                txa
                pha
                jsr sprites.add
                pla
                tax
                bne -
planned         jsr sprites.plan
                jsr video.follow        ; (and published)
                jmp radio.frame         ; (the car radio plays on, and goes on to main_loop)
paused          .byte 0                 ; frames of the pause left; 0: playing
                .send
                .section bss            ; (set by go_down and make_banner before they are read)
down_kind       .byte ?                 ; 0 busted, 1 wasted, 2 jail (less than the fine: down_io), 4 won
down_reason     .byte ?                 ; R_...
banner_x        .byte ?                 ; the title: its left edge (sprite x) ...
banner_n        .byte ?                 ; ... how many sprites ...
banner_sprite   .byte ?                 ; ... the first's frame (a pointer, the other screen's) ...
banner_colour   .byte ?                 ; ... and their colour
                .send

; ---------- coming back ----------
; Under the I/O area. back_io is where to start; what it needs stands before it.
STATION_X       = (6 * 12 + 7) * 16     ; the police station: where the browser game has it (its COPS)
STATION_Y       = (2 * 12 + 2) * 16 + 8
HOSPITAL_X      = (1 * 12 + 7) * 16     ; the hospital: where the browser game has it (its HOSP)
HOSPITAL_Y      = (1 * 12 + 2) * 16 + 8
BILL            = $0500                 ; the most the hospital bills, in binary-coded decimal

                .section io_code
; With at least A hundred dollars (binary-coded decimal), that much less, and carry set; else carry clear
; (paint_io, back_io).
spend           sta less + 1
                sed
                sec
                lda status.money + 1
less            sbc #0
                tax
                lda status.money + 2
                sbc #0
                cld
                bcc spent
                stx status.money + 1
                sta status.money + 2
spent           rts
; The player out of the car, as getting out does, where it is, into a free place (busted_io, awake): not
; on foot already, and not with none free (wasted in a car: as wasted is). Busted, one is free: a police car has
; gone.
step_out        lda foot.on
                bne spent
                jsr water.free_place
                bmi spent
                stx foot.slot
                lda car.angle + 1
                clc
                adc #8
                lsr
                lsr
                lsr
                lsr
                sta foot.k
                lda #0
                sta foot.sinking
                jmp water.at_car
; fresh_city's end (here, where there is room): out of the car, on foot at the hospital, and the message.
awake           jsr step_out
                ldx #status.MSG_WAKE
                bne hospital            ; (always)
billed          ldx said
hospital        ldy #10
                bne put_at              ; (always)
; In jail, or with the game won, after fire, a new game in a fresh city, as a game starts (back_io): busted (out of
; the car, which then goes with the rest), then no money, no weapons, no traffic and no one about (they come as ever),
; and the rest in io_late (fresh_city).
jail_io         jsr busted_io
                lda #0
.if people.on + SLOTS <= people.yf
                ldx #SLOTS - 1
-               sta traffic.on,x
                sta status.money,x      ; (the money, the ammo, the knife, and the heat)
                sta people.on,x         ; (and past them, people.down: no one lies anywhere now; with more cars,
                                        ; where they are across too, which set_up sets for someone new)
                dex
                bpl -
.else
                ldx #SLOTS - 1
-               sta traffic.on,x
                dex
                bpl -
                ldx #CROWD - 1
-               sta people.on,x
                dex
                bpl -
.endif
.if C128 != 0
                stx CAMS_FRESH          ; ($ff) and on Sleazeburg128, bank 1 puts the cameras up again (cams.renew)
.endif
                txa
                ldx #pickups.DROPS - 1
-               sta pickups.dkind,x     ; nothing dropped (AWAY) ...
                dex
                bpl -
                inx
                stx foot.on             ; ... in fresh_city's car, to get out of, not spinning ...
                stx car.spin
.if C128 != 0
                stx radio.car_assist    ; ... with no driver assistance (radio.park gives it the car) ...
.endif
                inx
                stx foot.fire_was       ; ... fire counted as held (the press that started it gets no one out) ...
                jsr pickups.place_all   ; ... and the pickups somewhere new; then the start (fresh_city)
                jmp fresh_city
; Back from the pause (downed, the gate): busted, at the police station; wasted, full health, and the
; hospital's bill of $500, at the hospital, or with less than the bill, at the police station, the hospital
; having handed them to the police; and in jail or with the game won, after fire, a new game: full health, at
; the hospital (jail_io). First, ready as it was (jsr input.read), which
; the pause had call downed (go_down); on with the frame as ever after it (downed's back).
back_io         lda #<input.read
                sta ready + 1
                lda #>input.read
                sta ready + 2
                lda down_kind
                beq busted_io
                ldx #100
                stx status.hp
                lsr
                bcc jail_io             ; (jail, or won)
                lda #>BILL
                jsr spend
                bcs billed
busted_io       jsr step_out            ; (out of the car, if in one)
station_at      ldy #0                  ; and on foot at the police station, the window there
                ldx #status.MSG_BUSTED
; On foot at place Y of places (0 the police station, 10 the hospital), the window there; message X.
put_at          stx said
                ldx #0
-               lda places,y
                cpx #4
                bcs +
                sta cam_lo,x
                bcc ++                  ; (always)
+               sta foot.pos - 4,x
+               iny
                inx
                cpx #10
                bne -
                jsr foot.at_foot        ; (and where the window follows them to, this frame too)
                ldx said
                jmp status.say
place           .function px, py        ; cam_lo to cam_hi + 1, then pos to + 5 (pos and pos + 3, fractions: 0)
                .endf (<(px - CENTRE_X), <(py - CENTRE_Y), >(px - CENTRE_X), >(py - CENTRE_Y), 0, <px, >px, 0, <py, >py)
places          .byte place(STATION_X, STATION_Y), place(HOSPITAL_X, HOSPITAL_Y)
                .cerror cam_hi - cam_lo != 2, "put_at expects cam_hi two bytes after cam_lo"
said            .byte 0
; No heat (calm, paint_io). A = 1.
cool_off        lda #0
                sta status.heat
                tax
                jsr status.level_at     ; (A = 1)
                sta status.changed
                rts
                .send

; ---------- what going down takes ----------
; Busted, the police take the ammo, the knife and the fine (the design's "civil asset forfeiture"), by the heat at
; the arrest (mselin/gta-c64#144). The car is left where it is, as when the player gets out.
                .section io_code
; Going down (go_down, the gate), busted or wasted; or the game won, which costs nothing (it goes as wasted with the
; bill paid does). Busted, or wasted with less than the hospital's bill: the
; fine, by the heat; with less than that, jail, with no money (down_kind 2: the game is over). The police take the
; weapons (busted, always; wasted, with the police about, a patrol car near, or shot by an officer); the police
; and the heat go; and the banner.
down_io         ldx #status.MSG_WASTED
                lda down_kind
                beq fined
cant_pay        lda status.money + 1    ; (wasted with less than the bill: as busted; C clear with less, and
                cmp #>BILL              ; set with any thousands: + $ff)
                lda status.money + 2
                adc #$ff
                bcc fined
                lda around
                ora patrol_near
                ora shot
                beq said_it
                bne seized
fined           ldx status.heat         ; (before calm takes it)
                sed
                sec
                lda status.money
                sbc fine_lo,x
                sta status.money
                lda status.money + 1
                sbc fine_hi,x
                sta status.money + 1
                lda status.money + 2
                sbc #0
                sta status.money + 2
                cld
                bcs seized
                ldx #R_JAIL             ; less than the fine: jail (downed waits for fire), and no money
                stx down_reason
                stx down_kind
                lda #0
-               sta status.money,x
                dex
                bpl -
seized          lda #0
                sta status.ammo
                sta status.knife
                ldx #status.MSG_SEIZED
said_it         stx said
; Busted or wasted: the police go, and the heat, and the count to being boxed in. (A = 0)
calm            sta boxed_for
                ldx #SLOTS - 1          ; the police cars ...
-               ldy cop,x
                beq +
                sta cop,x
                sta traffic.on,x
+               dex
                bpl -
                jsr cool_off            ; ... and the heat
                lsr                     ; (A = 1: now 0)
                ldx #CROWD - 1          ; and the officers on foot
-               ldy people.officer,x
                beq +
                sta people.on,x
+               dex
                bpl -
                jsr heli.gone           ; and the helicopter
                jmp jobs.lost           ; (the job lost too, then the banner)
; The fine by the heat, 0 to 5, in binary-coded decimal: $100, $100, $250, $500, $750, $1000.
fine_lo         .byte $00, $00, $50, $00, $50, $00
fine_hi         .byte $01, $01, $02, $05, $07, $10
                .send

; ---------- a new game ----------
; A new game after jail starts in a fresh city, as the browser game starts every game, and so does the first game
; with WAKE: on foot outside St. Invoice hospital, a car standing beside it.
                .section io_code
; What fresh_city puts in the car and Big Honk: the car beside the hospital, as car.place has a car but there,
; facing east, light blue (the browser game's colour 14), and Big Honk as honk.init has him, but for try, tries
; and nx's low byte, which pick and ahead set before they are read (here, the car's first three).
START_BYTES     = 14
  .if WITH_HONK
honk_start      .byte 0, <HONK_START_X, >HONK_START_X, 0, <HONK_START_Y, >HONK_START_Y, 1, 1, 0, 0, $5a
  .endif
car_start       .byte 0, <WAKE_CAR_X, >WAKE_CAR_X, 0, <HOSPITAL_Y, >HOSPITAL_Y, 0, 0, 0, 0, 0, 0, 1, LIGHT_BLUE
                .send
                .section io_late        ; (under the I/O area too: main.asm)
; The rest of jail_io's new game, and with WAKE the first game's (main.asm's inits): the player on foot outside
; the hospital, the window there, facing the car beside it, 40 pixels east (WAKE_CAR_X): parked, standing, with no
; driver assistance (jail_io; radio.init at the start), and the car the player left (traffic.mine); and Big Honk
; back where he starts (honk.init), facing south. In the car first (foot.on 0: jail_io, foot.init), which step_out
; gets them out of.
fresh_city      lda #damage.WHOLE
                sta traffic.hp + SLOTS
                ldx #START_BYTES - 1
-               lda car_start,x
                sta car.pos_x,x
  .if WITH_HONK
                lda honk_start,x
                sta honk.pos,x
  .endif
                dex
                bpl -
                jmp awake               ; (out of it, at the hospital: places + 10)
WAKE_CAR_X      = HOSPITAL_X + 40
                .cerror car.colour - car.pos_x != 13, "fresh_city expects the car's bytes in a row"
  .if WITH_HONK
                .cerror honk.nx - honk.pos != 13, "fresh_city expects Big Honk's bytes in a row"
  .endif
                .send

; ---------- a police car taken from its officer ----------
                .section io_late
; The heat for a police car taken from its officer (foot.take_io, through the gate): 16, and with heat below 2,
; enough for 2 in the one rise (mselin/gta-c64#126). In A. On Sleazeburg128, 16 for heat_a to boost if a camera
; sees it, and the least it adds, boosted or not, in cam_least (status.asm's boost).
jack_heat       lda status.heat
                cmp #2
                bcs jack_16
                sec                     ; (below 2, the points are less than a page)
                lda status.level_lo + 2
                sbc status.points
.if C128 != 0
                sta status.cam_least
.else
                cmp #2 * 16
                bcs jack_more
.endif
jack_16         lda #2 * 16
jack_more       rts
                .send

; ---------- the banner ----------
; What the pause shows: BUSTED or FLATLINED along the top of the view, and the reason under it, ending above the
; player in the middle of it (the design's "Banners"). Of the screen's first row the fine scroll leaves 1 to 8 lines in
; sight, so nothing is written there: it is only blank, or a strip of the city would show above the band.
BAND            = 0                     ; its rows of the screen, from this one ...
BAND_ROWS       = 6                     ; ... this many: the first blank, the title's sprites over the next two
TITLE_Y         = 50 + (BAND + 1) * 8 + 1 ; their top (as sprite registers have it)

                .section io_more        ; (under the I/O area too: main.asm)
; Called with all RAM in, by down_io through jobs.lost. The title, BUSTED in light blue or FLATLINED in red, in
; letters twice the font's size, is made into sprites 24 pixels wide in the screen not shown (nothing scrolls in
; the pause: video.ahead does not run), centred. Across the screen shown goes the band: its rows blank, the reason
; in the middle ones. In jail there is no title, and the lines fill the band.
text_at         = video.mp_loop         ; (a zero page word only start uses: free once it has run)
make_banner     ldx video.front         ; the band, across the screen shown: blank, and its lines in it
                lda video.screen_hi,x
                clc
                adc #>(BAND * 40)
                sta band_at + 2
                sta text_at + 1         ; (and where the lines go: status.unpack's `to`)
                .cerror status.to != text_at, "make_banner unpacks its lines to text_at"
                lda #<(BAND * 40)
                sta text_at
                ldx #BAND_ROWS * 40
                lda #' '
-               dex
band_at         sta @w BAND * 40,x      ; (on the screen: the high byte is written above, so never the short form)
                bne -                   ; (dex's: sta leaves the flags)
                ldx #status.MSG_LINES   ; the lines (reasons, below), unpacked as the panel's messages are
                jsr status.aim
                ldy down_reason
                ldx reason_at,y
each_line       ldy reasons,x           ; where in the band it starts ...
                lda reasons + 1,x       ; ... and ends
                sta status.up_to
                inx
                inx
                jsr status.unpack       ; (X: past its text)
                lda reasons,x           ; after the last of an end's, 0: fire's line
                bne +
                ldx #fire_line - reasons
                bne each_line           ; (always)
+               cmp status.up_to        ; on to the next if it starts past this one's end (the next reason's
                bcs each_line           ; first starts before it)
                ldx down_kind           ; the title (none in jail, nor for the game won)
                lda title_n,x
                sta banner_n
                bne +
                rts
+
                lda title_x,x
                sta banner_x
                lda title_colour,x
                sta banner_colour
                lda title_lo,x
                sta letter + 1
                lda title_hi,x
                sta letter + 2
                lda title_columns,x
                sta columns
                ldx video.front         ; the other screen: its sprites' frames (the one after the front's)
                lda video.screen_hi + 1,x
                sta clear_at + 2
                sta text_at + 1         ; (and the letters' first column, there)
                tax
                inx
                stx clear_next + 2
                asl                     ; (its pointer: the address / 64)
                asl
                sta banner_sprite
                ldy #0                  ; their frames clear (two pages: six sprites need 384 bytes)
                tya
clear_at        sta $ff00,y             ; (the high bytes are written above)
clear_next      sta $ff00,y
                iny
                bne clear_at
; The letters, each 16 pixels across, by columns of 8 pixels, two a letter: a column's byte of each row of the
; glyph is its left or right half, each pixel doubled, in two rows of the sprite (3 bytes apart). Sprite
; frames are 64 bytes apart: column c is byte c % 3 of sprite c / 3.
                sty text_at             ; (Y = 0)
                ldx #0
each_column     stx column
                txa                     ; the half: bits shifted in, 4 for the left, 4 more first for the right
                and #1
                asl
                asl
                adc #4                  ; (no carry)
                sta shifts
                txa
                lsr
                tay
letter          lda $ffff,y             ; (the title: written above)
                asl                     ; its glyph: charset + 8 * the screen code
                asl
                asl
                sta glyph + 1
                lda #0
                rol
                adc #>charset
                sta glyph + 2
                ldy #0                  ; each row of it, two of the sprite's
glyph           lda $ffff               ; (written above)
                inc glyph + 1
                sta glyph_bits
                ldx shifts
-               asl glyph_bits          ; each bit twice (only the last 8 shifted in are kept)
                php
                rol
                plp
                rol
                dex
                bne -
                sta (text_at),y
                iny
                iny
                iny
                sta (text_at),y
                iny
                iny
                iny
                cpy #8 * 6
                bne glyph
                inc text_at             ; the next column: the next byte, or the next sprite's first
                lda text_at
                and #63
                cmp #3
                bne +
                lda text_at
                adc #64 - 3 - 1         ; (C set)
                sta text_at
                bcc +
                inc text_at + 1
+               ldx column
                inx
                cpx columns
                bne each_column
                rts
                .enc "screen"
title_flat      .text "flatlined"
title_busted    .text "busted"
title_n         .byte 4, 6, 0, 0, 0             ; sprites: 16 pixels a letter, 24 a sprite (none in jail, nor won)
; The lines of the band, by reason (R_...): each its text and its row under the blank one, centred there; in reasons,
; where it starts and ends in the band, then its text packed as the panel's messages are (status.packed). A
; reason's lines go down the band, and the next reason's first starts before its last ends (make_banner).
BAND_LINES      = ((("you have the right to remain broke", 3),), (("boxed in. like your career prospects.", 3),), (("busted and broke", 0), ("no money. no bail. no lawyer.", 2), ("the system works. for somebody.", 3)), (("a pedestrian. in this economy?", 3),), (("resisting arrest. allegedly.", 3),), (("please step out of the stolen vehicle", 3),), (("your no-claims bonus is gone. so are you.", 3),), (("election purchased", 0), ("you are now mayor of sleazeburg.", 2), ("nothing will change. cheers.", 3)))
LAST_LINE       = ("fire: new game", 4)        ; (and after the two ends', this, which both share)
ENDS            = (R_JAIL, R_WON)
                .cerror len(BAND_LINES) != 8 || R_JAIL != 2 || R_WON != 7, "a reason's lines for each R_"
from_of         .function l                     ; where line l starts in the band
                .endf (l[1] + 1) * 40 + (40 - len(l[0])) / 2
reason_at                                       ; where each reason's lines are in reasons
o               := 0
                .for i = 0, i < len(BAND_LINES), i += 1
                .byte o
                .for l in BAND_LINES[i]
o               := o + 2 + status.packed_len(l[0])
                .next
o               += i in ENDS ? 1 : 0
                .next
reasons
ended           := 256
                .for i = 0, i < len(BAND_LINES), i += 1
r               := BAND_LINES[i]
                .cerror from_of(r[0]) >= ended, "a reason's first line starts before the last reason's ends"
                .for j = 0, j < len(r), j += 1
                .cerror j != 0 && from_of(r[j]) < ended, "a reason's lines go down the band"
                .byte from_of(r[j]), from_of(r[j]) + len(r[j][0])
                #status.packed r[j][0]
ended           := from_of(r[j]) + len(r[j][0])
                .next
                .if i in ENDS
                .byte 0                         ; (fire's line next)
                .endif
                .next
fire_line       .byte from_of(LAST_LINE), from_of(LAST_LINE) + len(LAST_LINE[0])
                #status.packed LAST_LINE[0]
                .byte 1                         ; (after the last line: a line that starts before it ends)
                .cerror * - reasons > 256, format("%d over: ", * - reasons - 256) .. "reasons is read by X"
                .cerror fire_line - reasons != o, "reason_at"
                .enc "none"
                .send
                .section heli_font      ; (the rest of the title's, where there is room: main.asm; make_banner
title_lo        .byte <title_busted, <title_flat        ; reads them with all RAM in)
title_hi        .byte >title_busted, >title_flat
title_columns   .byte 2 * 6, 2 * 9
title_x         .byte 24 + (320 - 6 * 16) / 2, 24 + (320 - 9 * 16) / 2
title_colour    .byte LIGHT_BLUE, RED           ; (hi-res sprites: bit 7 clear)
                .send

; ---------- the light bar ----------
; How a police car's lights are shown (the design's "Lights and siren"): with heat, on every car whose switch is
; on (lit_switch). The car stays white; a second sprite at the same place, listed after it and so in front of it
; (sprites.plan), shows the light bar across its roof, all light red or all light blue, swapping every 8 frames (6
; times a second). The bar's frames are made from bar (tools/assets.mjs) into three slots, COP_FRAME_0 and
; COP_FRAMES (main.asm), one for each of three ways (the bar is the same for a way and its opposite, face and
; face + 8). A frame is made for a way a lit car faced with none made (lit_want), at most one a frame and only in a
; frame with time to spare, into one the frame on the screen does not show (lit_used); till then the car shows
; without its bar.
;
; traffic.show calls lit_shade in place of water.shade (SHADE: on Sleazeburg128, radio.shade, which lists an
; alarmed car's hazard lights) only from a frame with heat (make_lit puts it there): lit_shade puts SHADE back
; once the heat is 0.
                .section tile_room2     ; (where there is room: main.asm)
; traffic.show: car X's colour (A), listed as sprite Y, and its bar as sprite Y + 1 if it is lit and one is
; made. X, Y kept.
lit_shade       lda status.heat
                beq unhook
                lda lit_on,x            ; (its switch: lit_switch)
                beq plain
lit             stx traffic.t0
                lda traffic.face,x
                and #7
                ldx #2
-               cmp lit_dir,x
                bne +
                jmp lit_hit
+               dex
                bpl -
                sta lit_want
                ldx traffic.t0
plain           jmp SHADE
unhook          stx traffic.t0          ; with no heat, every switch off
                ldx #SLOTS - 1
                lda #0
-               sta lit_on,x
                dex
                bpl -
                ldx traffic.t0
                lda #<SHADE
                sta traffic.shade_at + 1
                lda #>SHADE
                sta traffic.shade_at + 2
                jmp SHADE
                .send
                .section tile_room4     ; (where there is room: main.asm)
lit_hit         lda lit_bit,x
                ora lit_used
                sta lit_used
                lda lit_pointer,x
                sta sprites.u_p + 1,y
                lda sprites.u_y,y
                sta sprites.u_y + 1,y
                lda sprites.u_xl,y
                sta sprites.u_xl + 1,y
                lda sprites.u_xh,y
                sta sprites.u_xh + 1,y
                lda lit_blink
                and #8
                lsr
                ora #LIGHT_RED | $40    ; (and LIGHT_BLUE = LIGHT_RED | 4; $40: over the car, sprites.wrap)
                sta sprites.u_c + 1,y
                inc sprites.n
                ldx traffic.t0
                jmp SHADE
                .cerror LIGHT_BLUE != (LIGHT_RED | 4), "the lights' colours"
                .cerror SLOTS <= 6 && 3 + 2 * SLOTS > MAX_SPRITES, "no room in the list for the helicopter (listed first), every car and its bar"
                .send
                .section zp             ; (set by init)
lit_want        .byte ?                 ; a way wanted ($ff: none)
lit_used        .byte ?                 ; which of lit_pointer's frames the frame worked out shows (bits 0-2)
lit_blink       .byte ?                 ; frames with heat, for the flashing
                .send
                .section tile_room1     ; (where there is room: main.asm)
; Once a frame with heat (watch, before traffic.show): the hook, the flashing, and a frame for a way wanted, if
; there is time.
make_lit        inc lit_blink
                lda #<lit_shade
                sta traffic.shade_at + 1
                lda #>lit_shade
                sta traffic.shade_at + 2
                ldy lit_want
                bmi lit_none
                lda busy
                bne lit_none
                jsr screen_moves
                bcs lit_none
                ldx #2                  ; one the screen does not show now
-               lda lit_bit,x
                and lit_used
                bne +
                jmp lit_make
+               dex
                bpl -
lit_done        lda #$ff                ; (lit_make: none wanted now)
                sta lit_want
lit_none        lda #0                  ; (traffic.show says which the next shows)
                sta lit_used
                rts
lit_dir         .byte $ff, $ff, $ff     ; the way (face & 7) each of lit_pointer's frames is for ($ff: none
                                        ; made yet)
                .send
                .section tile_room3     ; (where there is room: main.asm)
; Make frame X, for way Y (0-7): empty but for the bar, rows 6-14, from bar's column 1 (column 2 is its
; bit 7, where the bar lying across reaches x 16; column 0 is empty).
lit_make        tya
                sta lit_dir,x
                lda lit_pointer,x
                sta traffic.cx + 1      ; (free until traffic.show, as traffic.cy)
                lda #0
                lsr traffic.cx + 1
                ror
                lsr traffic.cx + 1
                ror
                sta traffic.cx
                sty traffic.cy
                lda #0
                ldy #62
-               sta (traffic.cx),y
                dey
                bpl -
                lda traffic.cy
                ora #8 * 8              ; row 14's
                ldy #14 * 3 + 1
-               sta traffic.cy
                cmp #BAR_HALF
                bcc +
                eor #$ff                ; (past the half kept, the same as 72 - it: the carry set)
                adc #72
+               tax
                lda bar,x
                sta (traffic.cx),y
                iny
                and #$80
                sta (traffic.cx),y
                dey
                dey
                dey
                dey
                lda traffic.cy
                sec
                sbc #8                  ; the row above (none above row 6: the carry clear)
                bcs -
                jmp lit_done
lit_pointer     .byte COP_FRAME_0 / 64, COP_FRAMES / 64, COP_FRAMES / 64 + 1
lit_bit         .byte 1, 2, 4
                .send
; The bar's bytes, by row 6-14, then by way 0-7: the first BAR_HALF of them, as the rest are the same as 72 minus
; where they would be (tools/assets.mjs).
BAR_HALF        = 37
; (In the test build with more cars, which never has heat, nor the room for them, the bar's bytes are left out.)
.if SLOTS <= 6
                .section police_high    ; (where there is room: waiting.asm)
bar             .binary "bar.bin"
                .cerror * - bar != BAR_HALF, "the light bar's table"
                .send
.else
bar             = lit_make
.endif
                .bend
