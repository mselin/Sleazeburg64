; SPDX-License-Identifier: GPL-2.0-or-later
; Passers-by: a few people walking the pavements, the plazas and the grass, by the browser game's design
; (specs/design.md there, "People on foot", and js/peds.js). They walk about, cross a road now and then, step round
; cars, and are run over, pushed aside, punched and stabbed by the player; some run from it. One in seven or so is a
; rider, a skater, and a police officer on foot is one of them too.
;
; The idea is that they are all the same thing: a person is a column of the tables at the end, CROWD of them, and
; what differs is a few bytes: their colour and speed, whether they lie (down), run (flee) or are an officer
; (officer). A person asks one question of the city, what kind of ground is some pixels ahead (ahead), and what they
; do next follows from the answer.
;
; To read it, start at update, called once a frame, and walk, a person's turn. show, called later in the frame,
; puts them on the screen, and sees there whether the player's car has run into them. The parts come in this order:
;
;   Once a frame          init, update
;   Someone new           arrive, set_up
;   The cult              gather
;   A person's turn       walk, steps
;   A car in the way      held_up, car_in_way
;   Walking               far_off, stride, pick, likes, ahead
;   On the screen         show
;   The player's car      car_under, push_io (pushed aside), struck (run over), and the sums they share
;   Punched and stabbed   punch, scare_all, crime
;   Running               flee_way; and chase_way, a police officer after the player
;   What is remembered
;
; Memory decided some of it: the code is in several .sections, each where there was room. car_under and push_io run
; under the I/O area, through their own gate (car_io), so nothing they call may touch a chip.
;
; Time. They move, and new ones appear, only in a frame that neither moves the screen nor works out colour
; memory, which have no time to spare; in those they stand still for a frame. And only half of them walk in
; such a frame, by turns, two frames' worth at once: a step with the look ahead and the test for a car in the
; way costs about 25 raster lines. Listing them for the multiplexer (about 300 cycles a frame for someone in
; sight) happens every frame, as it must.
;
; Where the C64 differs from the browser game:
;   - four at once (CROWD in main.asm), where it keeps 24 within 400 pixels: four is
;     what the frame time allows here;
;   - someone run over leaves no stain, which the city's characters cannot show.
;
; Traffic runs nobody over: it stops for someone in its lane up to 26 pixels ahead and 9 to the side (traffic.look,
; the design's distances), as it does for a car.
;
; Its random numbers are its own. tests/e2e/people-model.mjs does the same in JavaScript, and the tests hold the two
; to each other exactly.

PEOPLE_SPRITE   = PEOPLE_FRAMES / 64    ; frames way * 5 + pose (tools/assets.mjs)
PAVEMENT        = 4                     ; a tile's kind (tools/assets.mjs): pavements and plazas

people          .block
REACH           = 9                     ; how far ahead they look to choose a way
RUN_OVER        = 154                   ; the player's car runs someone over going this fast on either axis,
                                        ; in 1/256 pixel a frame (30 pixels a second), with their shoulders
BODY_LONG       = 64 * 25 / 2           ; touching its body: half its length (10) and 2.5 more, along it,
BODY_SHORT      = 64 * 8                ; and half its width (5.5) and 2.5, across it, in 1/64 pixel (struck)
MOVING          = 5                     ; slower, but at least this (1 pixel a second), it pushes them aside
PUSH_LONG       = 64 * 23 / 2           ; when its body (10 pixels) and their footprint (1.5) reach them, along
PUSH_OUT        = 8                     ; it; to this far out across it (push_io)
DOWN_TIME       = 200                   ; frames they lie, 4 seconds, then gone
DOWN_FRAME      = 20                    ; their picture lying (tools/assets.mjs)
RIDER_SPRITE    = RIDER_FRAMES / 64     ; a rider's (a skater's), the way they go; then lying
RIDER_ODDS      = 36                    ; a random byte below this: someone new is a rider (14 %)
SKATER          = LIGHT_GREY            ; the riders, skaters: a light grey hoodie (which marks them out) ...
SKATE_SPEED     = 235                   ; ... 46 pixels a second
.if C128 != 0                           ; Sleazeburg128 on modern: scooter riders (title-page.asm sets it)
SCOOTER         = LIGHT_GREEN           ; light green (no one else is) ...
SCOOT_SPEED     = 255                   ; ... 50 pixels a second (the design's 52 is more than a byte holds)
RIDER_COL       = $ff                   ; the riders' colour, SKATER or SCOOTER: the difficulty, read where it
                                        ; matters (zero page, as fast and small as the colour itself; and in the
                                        ; RAM common to both banks, for bank 1's code)
                .cerror RIDER_COL < heli_zp_end, "the riders' colour is in the helicopter's or arrow's zero page"
                .cerror TITLE == 0, "Sleazeburg128's riders' colour is set by the title page (title-page.asm)"
.endif
TREAD           = 4                     ; and to take a step
ARRIVE_GAP      = 16                    ; frames with time to spare between looking for a place for someone
FAR             = $180                  ; 384: further than this from the player, they go
BACK_ODDS       = 205                   ; the way back is left for last when a random byte is below this: 0.8
JAY_ODDS        = 26                    ; ready to cross a road when a random byte is below this: 0.1
PUNCH_WAIT      = 18                    ; frames between punches (0.35 seconds)
PUNCH_REACH     = 7                     ; a punch: the first passer-by within PUNCH_LIM of the point this far
PUNCH_LIM       = 7                     ; ahead of the player is knocked down
STAB_REACH      = 10                    ; a stab: the same, from the point this far ahead ...
STAB_WAIT       = 14                    ; ... and 0.28 seconds between
SCARE           = 60                    ; and anyone this near them runs
FLEE_TURNS      = 50                    ; for 2 seconds (in their turns, every other frame), twice as fast
HALT            = 10                    ; a car in the way: they stand this many of their turns (0.4 seconds) ...
TURN_AFTER      = 75                    ; ... then step round it, and turn another way after 3 seconds in all
CAR_LONG        = 13                    ; a traffic car's body, as traffic.bump has it, and their 3 pixels: along
CAR_SHORT       = 8                     ; its way, and across
CAR_SQUARE      = 10                    ; the player's car, which turns any way: this far either way
ROADWAY         = 0                     ; a tile's kind: a road or a car park (tools/assets.mjs)
CULTIST         = 1                     ; the speed that marks a member of the cult, who stands still (gather)
COP_PACE        = 241                   ; a police officer's: 47 pixels a second

; ---------- once a frame ----------
; Nobody about, at start.
                .section once_sq        ; (run once, at start, from where the multiplications' table goes: main.asm)
init            lda #0
                ldx #CROWD - 1
-               sta on,x
                dex
                bpl -
                lda #$5d
                sta seed
                lda #1
                sta lull
                rts
                .send

; A random byte: an 8-bit linear feedback shift register, as honk.rnd.
rnd             lda seed
                asl
                bcc +
                eor #$1d
+               sta seed
                rts

; Once a pass, after the window has moved: in a frame with time to spare, a new face, and everyone walks.
update          lda busy                ; (the cheaper test first: a frame of colour memory is the busiest)
                bne idle
                jsr screen_moves
                bcc quiet
                dec by_turns            ; a frame that moves the screen: one of them, by turns, goes if far off,
                ldx by_turns            ; as in walk (at speed there may be no frames with time to spare)
                bpl +
                ldx #CROWD - 1
                stx by_turns
+               lda on,x
                beq idle
                lda down,x
                bne idle
                jsr far_off
                bcc idle
gone            lda #0                  ; (walk too)
                sta on,x
idle            rts
quiet
.if SPAWN != 0
                dec lull
                bne +
                lda #ARRIVE_GAP
                sta lull
                jsr arrive
+
.endif
                jsr gather
                lda half                ; half of them in each such frame, by turns, two frames' worth at once
                eor #1
                sta half
                ldx #CROWD - 1
-               lda on,x
                beq +
                txa
                and #1
                cmp half
                bne +
                stx who
                jsr walk
                ldx who
+               dex
                bpl -
                lda #0                  ; how many are on a road, for the traffic, which looks for them only then
                sta crossing
                ldx #CROWD - 1
-               lda on,x
                beq +
                lda road,x
                beq +
                inc crossing
+               dex
                bpl -
                rts

; ---------- someone new ----------
; In a frame with time to spare, every ARRIVE_GAP frames, a free place looks at a point at random within 256
; pixels of the player each way. If that is out of sight and on a pavement or a plaza, someone starts walking there,
; in the middle of its tile. While there is heat nobody new arrives: the places are kept for the police.
                .section people_high    ; (where there is room: waiting.asm)
arrive          lda status.heat
                bne none
                ldx #CROWD - 1
-               lda on,x
                beq +
                dex
                bpl -
                rts
+               stx who
                ldx #0                  ; nx, ny = the player's position + 2 * (r - 128) each way, r a random byte
-               jsr rnd                 ; (which keeps X)
                asl                     ; 2 * r - 256: the low byte, and the high, $ff or (with r over 127) 0
                pha
                lda #$ff
                adc #0
                tay
                pla
                clc
                adc player_at,x
                sta nx,x
                tya
                adc player_at + 1,x
                sta nx + 1,x
                inx
                inx
                cpx #4
                bne -
                jsr unseen
                bcc none                ; in sight
                jsr kind
                cmp #PAVEMENT
                beq set_up
none            rts
; C set if the point nx, ny is out of sight: not within 12 pixels of the window down, or across.
unseen          ldx #1
-               txa
                asl
                tay                     ; (ny or nx)
                sec
                lda nx,y
                sbc cam_lo,x
                pha
                lda nx + 1,y
                sbc cam_hi,x
                sta first
                pla
                tay
                jsr sight_first
                bcs none
                dex
                bpl -
                rts                     ; (C clear)
; Person who starts in the middle of the tile at nx, ny, walking, as someone new (police.get_out too).
set_up          ldx who                 ; in the middle of its tile
                lda #0
                sta xf,x
                sta yf,x
                sta phl,x
                sta phh,x
                lda nx
                and #$f0
                ora #8
                sta xl,x
                lda nx + 1
                sta xh,x
                lda ny
                and #$f0
                ora #8
                sta yl,x
                lda ny + 1
                sta yh,x
                jsr rnd
                and #31
                clc
                adc #77                 ; 15 to 21 pixels a second
                sta spd,x
                jsr rnd
                and #7
                tay
                lda shirts,y
                sta col,x
                jsr rnd
                and #3
                sta way,x
                jsr rnd                 ; one time in seven or so, a rider: a skater, in their colour and at
odds            cmp #RIDER_ODDS         ; their speed (half the time with a kill job: jobs.asm writes it)
                bcs +
.if C128 != 0
                lda RIDER_COL           ; (or a scooter rider, on modern)
                sta col,x
                lda rider_spd
.else
                lda #SKATER
                sta col,x
                lda #SKATE_SPEED
.endif
                sta spd,x
+               jsr unstick             ; (A = 0)
                sta jay,x
                sta road,x
                sta ko,x
                sta flee,x
                sta officer,x
                lda #1                  ; and they pick a way at once
                sta wait,x
                sta on,x
nobody          rts
; C clear if the difference A (high), Y (low) from the window's corner is within 12 pixels of the window across
; (X = 0) or down (X = 1): plus 12, under its size plus 24 (below -12 it is a big number: out of sight). X kept.
in_sight        sta first
sight_first     tya                     ; (or with the high byte in first)
                clc
                adc #12
                tay
                lda first
                adc #0
                cmp sight_hi,x
                bne +
                tya
                cmp sight_lo,x
+               rts
sight_lo        .byte <(VIEW_W + 24), VIEW_H + 24
sight_hi        .byte >(VIEW_W + 24), 0
                .cerror VIEW_H + 24 > 255, "in_sight expects the window's height + 24 under 256"
                .send
                .section tile_room2     ; (where there is room: main.asm; people_high was full)
shirts          .byte PURPLE, ORANGE, CYAN, RED, LIGHT_RED, BROWN, GREEN, WHITE
.if C128 != 0
rider_spd       .byte SKATE_SPEED       ; the riders' speed (SCOOT_SPEED on modern: title-page.asm)
.endif
                .send

; ---------- the cult ----------
; While the job THE CULT OF 6-7 runs (jobs.asm) and the player is within CULT_NEAR tiles of its meeting, the crowd is
; the cult: person k is member k, on the tile east, south, west or north of the middle, facing in. One is looked at in
; each frame with time to spare, by turns. They take the place of a passer-by who is out of sight, or a free one, and
; only while their own place is out of sight too, so nobody is seen to come or go. A member is someone whose
; speed is CULTIST, which walk takes as standing still; as the job ends they get a real one (jobs.break_up).
                .section gap_code       ; (after the map: waiting.asm)
CULT_NEAR       = 22                    ; (so that a member is never further off than FAR)
                .cerror CULT_NEAR * 16 + 15 + 16 >= FAR, "the cult's members would be too far off to stay"
gather          lda pickups.kind + jobs.DROP
                cmp #jobs.KIND_CULT
                bne +
                dec member
                lda member
                and #CROWD - 1
                sta who
                tax
                lda on,x
                beq free_place
                lda spd,x               ; there already
                cmp #CULTIST
                beq +
                lda officer,x
                bne +
                lda xl,x
                sta nx
                lda xh,x
                sta nx + 1
                lda yl,x
                sta ny
                lda yh,x
                sta ny + 1
                jsr unseen
                bcc +
free_place      lda #jobs.CULT_COL
                ldy #0
                jsr jobs.apart
                cmp #CULT_NEAR + 1
                bcs +
                lda #jobs.CULT_ROW
                iny
                jsr jobs.apart
                cmp #CULT_NEAR + 1
                bcs +
                ldx who
                lda member_xl,x
                sta nx
                lda member_xh,x
                sta nx + 1
                lda member_yl,x
                sta ny
                lda member_yh,x
                sta ny + 1
                jsr unseen
                bcc +
                jsr set_up              ; (standing: the first pose of the walk)
                lda #PURPLE
                sta col,x
                lda #CULTIST
                sta spd,x
                txa
                eor #2
                sta way,x
+               rts
member          .byte 0                 ; whose turn
MEMBER_X        = jobs.CULT_COL * 16 + 8 + [16, 0, -16, 0]
MEMBER_Y        = jobs.CULT_ROW * 16 + 8 + [0, 16, 0, -16]
member_xl       .byte <MEMBER_X
member_xh       .byte >MEMBER_X
member_yl       .byte <MEMBER_Y
member_yh       .byte >MEMBER_Y
                .cerror len(MEMBER_X) != CROWD || (CROWD & (CROWD - 1)) != 0, "a place for each of the crowd, a power of two"
                .send

; ---------- a person's turn ----------
; Person X: gone if far off; else pick a way if it is time or what is ahead is not to their liking, a step
; if they can, and on through the walk. They step forward only if what is TREAD pixels ahead is not a wall. Running,
; or an officer with heat on, the way is picked by flee_way or chase_way, which come back in at step_on.
;
; They walk at 15 to 21 pixels a second (77 to 108 in 1/256 pixel a frame). The walk goes through the poses 2, 3, 4,
; 3, 2, 1, 0, 1, a pose every 1.6 pixels walked (the design's 0.15 steps a pixel, four poses a step).
walk            lda down,x              ; lying: no more walking
                bne idle
                jsr far_off
                bcs gone
                lda spd,x               ; at the cult's meeting: nothing moves them (gather)
                cmp #CULTIST
                beq idle
                lda officer,x           ; a police officer, with heat: at the player (chase_way)
                beq +
                lda status.heat
                beq +
                jmp chase_way
+               lda flee,x              ; running: away from the player (flee_way)
                beq +
                jmp flee_way
+               dec wait,x
                beq +
                lda way,x
                ldy #REACH
                jsr ahead
                jsr likes
                bcc ++
+               jsr pick
step_on
+               ldx who
                lda way,x
                ldy #TREAD
                jsr ahead
                cmp #WALL
                beq phase
                jsr car_in_way          ; a car's body there (not one they are under already)?
                bcs held_up
                ldx who                 ; no: on, and no longer held up
                lda #0
                sta stuck,x
                sta stall,x
                sta aside,x
                jsr steps
phase           ldx who                 ; phase += spd * 5/8, a pose every 1.6 pixels, for each of the two frames
                lda spd,x
                lsr
                lsr
                sta try                 ; (spare: spd / 4)
                lsr
                clc
                adc try                 ; spd * 3/8
                eor #$ff                ; spd - that
                sec
                adc spd,x
                sta try
                ldy #2
                lda flee,x              ; (running: twice that)
                beq +
                ldy #4
+
-               clc
                lda try
                adc phl,x
                sta phl,x
                bcc +
                inc phh,x
+               dey
                bne -
                rts

; Two frames' steps for person who the way X has, and whether that leaves them on a road.
steps           jsr stride              ; (which keeps X)
                jsr stride
                lda flee,x              ; running: as far again
                beq +
                jsr stride
                jsr stride
+               jsr ground
                ldx who
                cmp #ROADWAY + 1        ; (C clear: on a road)
                lda #0
                rol
                eor #1
                sta road,x
                rts
                .cerror ROADWAY != 0, "steps and pick expect a road to be kind 0"

; ---------- a car in the way ----------
; They stand HALT frames, then step to the side away from its middle, so round its nearer end, until their way is
; clear; with no way round, or after TURN_AFTER frames, they turn another way.
held_up         ldx who
                lda stuck,x
                bne +
                lda #TURN_AFTER         ; just come up to it
                sta stuck,x
                lda #HALT
                sta stall,x
+               dec stuck,x
                beq give_up
                lda stall,x
                beq +
                dec stall,x             ; standing
                rts
+               lda aside,x             ; which way round: decided once
                bne go_round
                lda way,x
                and #1
                bne +
                sec                     ; going across: down if they are no higher than its middle, else up
                lda yl,x
                sbc by
                lda yh,x
                sbc by + 1
                lda #1 + 1
                bne ++                  ; (always)
+               sec                     ; going up or down: right if they are no further left, else left
                lda xl,x
                sbc bx
                lda xh,x
                sbc bx + 1
                lda #0 + 1
+               bcs side_set
                adc #2                  ; (C clear) the other way: up, or left
side_set        sta aside,x
go_round        sec
                sbc #1
                ldy #TREAD
                jsr ahead
                cmp #WALL
                beq give_up             ; no way round
                jsr car_in_way
                bcs give_up
                ldx who                 ; a step that way
                lda way,x
                pha
                lda aside,x
                sec
                sbc #1
                sta way,x
                jsr steps               ; (which leaves X = who)
                pla
                sta way,x
                jmp phase
give_up         jmp pick                ; (which starts them afresh)

                .section people_high    ; (where there is room: waiting.asm)
; C set if the difference A (high), Y (low) is more than CAR_LONG either way.
far_car         sta body_x              ; (spare)
                tya
                clc
                adc #CAR_LONG
                tay
                lda body_x
                adc #0
                bne +
                cpy #2 * CAR_LONG + 1
                rts
+               sec
                rts
; The point nx, ny to qx, qy (car_in_way, and back after each car).
q_is_n
                lda nx
                sta qx
                lda nx + 1
                sta qx + 1
                lda ny
                sta qy
                lda ny + 1
                sta qy + 1
                rts
; C set if a car's body takes in the point nx, ny (as ahead leaves it), unless person who is under that car
; already (then they can walk out); bx, by its middle. A car that flooded is out of the way.
car_in_way      jsr q_is_n
                ldx #SLOTS - 1
next_car        stx car_no
                lda traffic.on,x
                beq no_car
                lda traffic.sink,x
                bne no_car
                sec                     ; (most are far: more than CAR_LONG away either way, which is quick
                lda qx                  ; to see)
                sbc traffic.pl,x
                tay
                lda qx + 1
                sbc traffic.ph,x
                jsr far_car
                bcs no_car
                sec
                lda qy
                sbc traffic.pl + N1,x
                tay
                lda qy + 1
                sbc traffic.ph + N1,x
                jsr far_car
                bcs no_car
                lda traffic.pl,x
                sta bx
                lda traffic.ph,x
                sta bx + 1
                lda traffic.pl + N1,x
                sta by
                lda traffic.ph + N1,x
                sta by + 1
                ldy #CAR_SHORT          ; its body along its way
                lda traffic.face,x      ; (as it lies: a wreck may slide sideways)
                clc
                adc #2
                lsr
                lsr
                lsr
                lda #CAR_LONG
                bcc +
                lda #CAR_SHORT
                ldy #CAR_LONG
+               jsr in_body
                bcc in_way
no_car          ldx car_no
                dex
                bpl next_car
                lda foot.on             ; and the player's car, while they drive it
                bne clear_way
                lda car.pos_x + 1
                sta bx
                lda car.pos_x + 2
                sta bx + 1
                lda car.pos_y + 1
                sta by
                lda car.pos_y + 2
                sta by + 1
                lda #CAR_SQUARE
                tay
                jsr in_body
                bcs clear_way
                jsr under
                bcs blocked_way
clear_way       clc
                rts
in_way          jsr under               ; under this one: it is not in the way
                bcc no_car
blocked_way     rts                     ; (C set)
                .send
                .section people_more    ; (and here: waiting.asm)
; C set if person who is not within the same body as the point was (limits in body_x, body_y).
under           ldx who
                lda xl,x
                sta qx
                lda xh,x
                sta qx + 1
                lda yl,x
                sta qy
                lda yh,x
                sta qy + 1
                lda body_x              ; (body_y as it is)
                jsr in_lim
                php                     ; and the point back, for the next car
                jsr q_is_n
                plp
                rts
; C clear if qx, qy is within A across and Y down of bx, by.
in_body         sta body_x
                sty body_y
in_lim          sta lim
                sec
                lda qx
                sbc bx
                sta d
                lda qx + 1
                sbc bx + 1
                jsr within
                bcs +
                lda body_y
                sta lim
                sec
                lda qy
                sbc by
                sta d
                lda qy + 1
                sbc by + 1
                jmp within
+               rts
qx              .word 0
qy              .word 0
bx              .word 0
by              .word 0
body_x          .byte 0
body_y          .byte 0
car_no          .byte 0
                .send

; ---------- walking ----------
; C set if person X is further than FAR from the player on either axis.
far_off         sec
                lda xl,x
                sbc player_at
                tay
                lda xh,x
                sbc player_at + 1
                jsr too_far
                bcs +
                sec
                lda yl,x
                sbc player_at + 2
                tay
                lda yh,x
                sbc player_at + 3
                jmp too_far
+               rts
; C set if the difference A (high), Y (low) is FAR or more either way.
too_far         bpl +
                eor #$ff                ; -d - 1, near enough
                pha
                tya
                eor #$ff
                tay
                pla
+               cmp #>FAR
                bcc +                   ; under $100 (C clear)
                bne +                   ; (C set)
                cpy #<FAR               ; C set if $1xx >= $180
+               rts

; Step person X spd/256 of a pixel the way they go.
stride          lda way,x
                cmp #2
                bcs back
                and #1
                bne south
                clc                     ; east
                lda xf,x
                adc spd,x
                sta xf,x
                bcc +
                inc xl,x
                bne +
                inc xh,x
+               rts
south           clc
                lda yf,x
                adc spd,x
                sta yf,x
                bcc +
                inc yl,x
                bne +
                inc yh,x
+               rts
back            and #1
                bne north
                sec                     ; west
                lda xf,x
                sbc spd,x
                sta xf,x
                bcs ++
                lda xl,x
                bne +
                dec xh,x
+               dec xl,x
+               rts
north           sec
                lda yf,x
                sbc spd,x
                sta yf,x
                bcs ++
                lda yl,x
                bne +
                dec yh,x
+               dec yl,x
+               rts

; Pick a way for person who, and how long until they pick again: every so often, and whenever what is REACH pixels
; ahead is not a pavement, a plaza or grass (or a road, for someone ready to cross one). Each time, they are ready to
; cross a road if they are on one, or else one time in ten, as the browser game's jaywalkers. Then the four ways are
; tried in turn from a random one, the way back usually last, for the first that leads somewhere they like; if none
; does, any way that is not into a wall.
pick            jsr ground              ; ready to cross a road: on one already, or one time in ten
                cmp #ROADWAY + 1        ; (C clear: on a road)
                bcc +
                jsr rnd
                cmp #JAY_ODDS
+               lda #0                  ; (C clear: ready)
                rol
                eor #1
                ldx who
                sta jay,x
                jsr rnd                 ; the four ways in turn from a random one ...
                sta try
                lda #4
                sta tries
-               lda try
                and #3
                sta try
                ldx who
                eor #2                  ; ... the way back, mostly, left for last
                cmp way,x
                bne +
                jsr rnd
                cmp #BACK_ODDS
                bcc next
+               lda try
                ldy #REACH
                jsr ahead
                jsr likes
                bcc chosen
next            inc try
                dec tries
                bne -
                lda #4                  ; none they like: the first that is not into a wall
                sta tries
-               lda try
                and #3
                sta try
                ldy #REACH
                jsr ahead
                cmp #WALL
                bne chosen
                inc try
                dec tries
                bne -
                beq +                   ; walled in: as they were
chosen          ldx who
                lda try
                sta way,x
+               jsr rnd
                lsr                     ; 16-127 of their turns, every other frame: 0.6 to 5.1 seconds
                ora #16
                ldx who
                sta wait,x
; Person X not held up by a car. A = 0 after (set_up too).
unstick         lda #0
                sta stuck,x
                sta stall,x
                sta aside,x
                rts

; C clear if person who likes ground of kind A: a pavement, a plaza or grass, or a road when ready to cross one.
likes           cmp #PAVEMENT
                beq +
                cmp #GRASS
                beq +
                cmp #ROADWAY
                bne no_liking
                ldx who
                lda jay,x
                bne +
no_liking       sec
                rts
+               clc
                rts

; A = the kind of ground where person who is (ahead, 0 pixels).
ground          lda #0
                tay
; A = the kind of ground Y pixels ahead of person who the way A, or WALL off the city; nx, ny the point.
ahead           sty first               ; (spare: the distance)
                tay
                ldx who
                lda xl,x
                sta nx
                lda xh,x
                sta nx + 1
                lda yl,x
                sta ny
                lda yh,x
                sta ny + 1
                ldx axis_of,y
                cpy #2
                bcs minus
                clc
                lda nx,x
                adc first
                sta nx,x
                bcc kind
                inc nx + 1,x
                bcs kind                ; (always)
minus           sec
                lda nx,x
                sbc first
                sta nx,x
                bcs kind
                dec nx + 1,x
; A = the kind of ground at nx, ny, or WALL off the city.
kind            lda nx
                cmp #<MAP_PIXELS
                lda nx + 1
                sbc #>MAP_PIXELS
                bcs off_city
                lda ny
                cmp #<MAP_PIXELS
                lda ny + 1
                sbc #>MAP_PIXELS
                bcs off_city
                jmp car.kind_at         ; (nx, ny are its px, py)
off_city        lda #WALL
                rts
axis_of         .byte 0, 2, 0, 2        ; nx or ny, by way
                .cerror ny - nx != 2, "ahead expects ny two bytes after nx"
nx              = car.px                ; ahead: the point looked at, where car.kind_at looks (in zero page)
ny              = car.py

; ---------- on the screen ----------
; Each is a multicolour sprite shared through the multiplexer like the traffic: the player's figure in four
; directions and five walking poses (tools/assets.mjs), in a shirt of one of the design's eight colours, which is the
; sprite's own; hair, feet and outline black and hands and face yellow, the colours all multicolour sprites share.
; No white outline, which is the player's alone. Someone lying is one picture, whichever way they went.
;
; List everyone in sight for the multiplexer, after traffic.show (which leaves the window's corner, moved by
; where a sprite can start, in traffic.cx and cy) and Big Honk, as he is listed. Whether the player's car has run
; into someone is looked at here too, as this is done in every frame: so a fast car never crosses someone unseen.
show            lda punch_left          ; (the time until the player can punch again)
                beq +
                dec punch_left
+               clc                     ; the player's car: going fast enough to run someone over, or slow
                jsr car_io              ; enough to push them aside (car_under)
                ldx #CROWD - 1
each            lda on,x
                bne +
                jmp hidden
+               lda down,x              ; lying: for DOWN_TIME frames, then gone, or up and running if knocked
                beq +                   ; down by a punch (got_up)
                dec down,x
                bne listed
                jsr got_up
                bcc listed
                jmp hidden
+               lda chasing             ; walking: run over? Only if within 15 pixels of the car down (its
                beq listed              ; body and their shoulders reach at most 14.2 from its middle), which
                sec                     ; most are not, so that is looked at first
                lda yl,x
                sbc car.pos_y + 1
                sta d
                lda yh,x
                sbc car.pos_y + 2
                sta d + 1
                clc
                lda d
                adc #15
                sta d
                lda d + 1
                adc #0
                bne listed
                lda d
                cmp #31
                bcs listed
                bit chasing             ; slow: pushed aside, not run over
                bpl +
                sec
                jsr car_io              ; (push_io: the carry comes back set)
                bcs listed
+               jsr struck
                bcs listed
                lda #DOWN_TIME
                sta down,x
                jsr killed
listed          sec                     ; down: 0 to LOWEST - 1 from cy
                lda yl,x
                sbc traffic.cy
                tay
                lda yh,x
                sbc traffic.cy + 1
                beq +
                jmp hidden
+               cpy #LOWEST
                bcs hidden
                sec                     ; across: 0-326 from cx
                lda xl,x
                sbc traffic.cx
                sta sprites.sx
                lda xh,x
                sbc traffic.cx + 1
                beq +
                cmp #1
                bne hidden
                lda sprites.sx
                cmp #326 - 256 + 1
                bcs hidden
                lda #1
+               sta sprites.sx + 1
                tya                     ; the sprite registers, as for a car (traffic.show)
                clc
                adc #55 - 10 - 1 - 10
                sta sprites.sy
                clc
                lda sprites.sx
                adc #31 - 12 - 11
                sta sprites.sx
                bcc +
                inc sprites.sx + 1
+               lda col,x               ; a rider: on the deck or the board, the way they go; or lying
.if C128 != 0
                cmp RIDER_COL           ; (their frames are the difficulty's: title-page.asm)
.else
                cmp #SKATER
.endif
                bne walker
                lda down,x
                beq +
                lda #RIDER_SPRITE + 4
                bne picture
+               lda way,x
                clc
                adc #RIDER_SPRITE
                bne picture
walker          lda down,x
                beq walking
                lda #PEOPLE_SPRITE + DOWN_FRAME
                bne picture
walking         lda phh,x               ; the pose, through the walk
                and #7
                tay
                lda way,x
                asl
                asl
                adc way,x               ; way * 5 (the carry is clear)
                adc cycle,y
                adc #PEOPLE_SPRITE
picture         sta sprites.sp
                lda col,x
                ora #$80                ; multicolour
                sta sprites.sc
                stx who
                jsr sprites.add
                ldx who
hidden          dex
                bmi +
                jmp each
+               rts
cycle           .byte 2, 3, 4, 3, 2, 1, 0, 1

; ---------- the player's car ----------
; Going at least 30 pixels a second on either axis, it runs someone over when their shoulders (2.5 pixels) touch
; its body, its length and width turned the way its picture points (struck: the design's whole body,
; mselin/gta-c64#110). They lie flat for 4 seconds in the design's picture of someone knocked down, then are gone.
; Slower, but moving at least 1 pixel a second, it pushes aside someone it covers (push_io): out to the side they
; were nearer, else the other, else they are knocked down.
;
; The gate to car_under and push_io, under the I/O area (C clear: car_under; set: push_io, person X, and the carry
; comes back set).
car_io          #io_gate_fast car_under ; (every frame: the fast gate)

; The way the car's picture points, 0-15 (as car.show has it), worked out once a frame, the first time it is
; needed. chasing goes from 1 to 2.
points          inc chasing
                jmp foot.way16          ; (car_way is foot.k)

                .section io_more        ; (under the I/O area: main.asm, through car_io)
car_under       bcs push_io
; chasing = 1 if the player's car is going RUN_OVER or more along either axis (as Big Honk's speedy); else
; $81 if it is going MOVING or more along one (push_io); else 0.
                lda #0
                sta chasing
                ldy #2                  ; down, then across
-               lda car.vel_x + 1,y
                beq forward
                cmp #$ff
                bne quick               ; 256 or more either way
                lda car.vel_x,y         ; -256 to -1: |v| - 1
                eor #$ff
                cmp #RUN_OVER - 1
                bcs quick
                cmp #MOVING - 1
                bcs creeping
                bcc slow
forward         lda car.vel_x,y         ; 0 to 255
                cmp #RUN_OVER
                bcs quick
                cmp #MOVING
                bcc slow
creeping        lda #$81
                sta chasing
slow            dey
                dey
                bpl -
                rts
quick           lda #1                  ; (the points only when someone in sight is to be looked at: points)
                sta chasing
no_push         rts

; The design's slow car, which never rolls through anyone: person X, walking, within 15 pixels of the car
; down, whose footprint (1.5 pixels) its body takes in, along it (|u| <= PUSH_LONG) and across it (|v|
; rounded to whole pixels at most 7, the design's 7), is moved across it to PUSH_OUT pixels out (the design's
; half its width, the footprint and half a pixel), the side they were nearer first (from the middle line: that
; side), then the other: to the first not into a wall nor another car's body (car_in_way). With neither free,
; they are knocked down, as by a punch. u and v as struck has them. X is kept.
push_io         lda chasing
                cmp #$82
                beq +
                jsr points              ; (chasing $81 to $82)
+               jsr near_car            ; within 15 across?
                bcs no_push             ; (X as it was)
                lda #<PUSH_LONG         ; along: dx cos + dy sin, from -PUSH_LONG
                sta sum
                lda #>PUSH_LONG
                sta sum + 1
                ldy #0
                jsr uv
                lda sum
                cmp #<(2 * PUSH_LONG + 1)
                lda sum + 1
                sbc #>(2 * PUSH_LONG + 1)
                bcs clear
                jsr half_sum            ; across: dx (-sin) + dy cos, rounded to pixels
                ldy #2
                jsr uv
                jsr in_pixels
                sta across
                clc
                adc #PUSH_OUT - 1
                cmp #2 * PUSH_OUT - 1
                bcs clear               ; not within 6
                ldy #PUSH_OUT           ; the nearer side
                lda across
                bpl +
                ldy #-PUSH_OUT
+               sty to_side
                jsr try_side
                bcc clear
                lda #0                  ; the other
                sec
                sbc to_side
                sta to_side
                jsr try_side
                bcc clear
                ldx who                 ; neither: knocked down, and who is near them runs
                lda #DOWN_TIME
                sta down,x
                lda #1
                sta ko,x
                lda #2 * 3              ; a crime, as a punch's (crime; but here, under the I/O area, its
                ldy officer,x           ; heat goes straight to status.heat_a)
                beq +
                lda #2 * 14
+               jsr status.heat_a
                ldx who
                jsr scatter
clear           ldx who
                rts
; C clear if person who is moved across the car to to_side (PUSH_OUT or -PUSH_OUT): by to_side - across pixels
; along (-sin, cos), rounded; C set, and not moved, if that is into a wall or a car's body.
try_side        sec
                lda to_side
                sbc across
                sta m
                ldy #8                  ; across: -sin
                jsr moved
                clc
                adc xl,x
                sta nx
                tya
                adc xh,x
                sta nx + 1
                ldy #4                  ; down: cos
                jsr moved
                clc
                adc yl,x
                sta ny
                tya
                adc yh,x
                sta ny + 1
                jsr kind
                cmp #WALL
                beq +
                lda foot.on             ; (the player's car, which pushes them, is not looked at: it is not
                pha                     ; in the way once they are clear of it)
                lda #1
                sta foot.on
                jsr car_in_way
                pla
                sta foot.on
                bcs +
                ldx who
                lda nx
                sta xl,x
                lda nx + 1
                sta xh,x
                lda ny
                sta yl,x
                lda ny + 1
                sta yh,x
                clc
+               rts
; A, Y = m times turns + car_way + Y, in pixels (16 bits, rounded); X = who.
moved           tya
                clc
                adc car_way
                tax
                jsr half_sum
                lda turns,x
                ldx m
                jsr pixels
                ldy #0
                cmp #$80
                bcc +
                dey
+               ldx who
                rts
; sum = 32, half a pixel: to round to whole pixels (push_io, moved). X, Y kept.
half_sum        lda #32
                sta sum
                lda #0
                sta sum + 1
                rts
; A = the high byte of 4 * (sum + A * X): (sum + A * X) / 64, rounded down (term).
pixels          jsr term
in_pixels       asl sum                 ; (or of sum alone)
                rol sum + 1
                asl sum
                rol sum + 1
                lda sum + 1
                rts
to_side         .byte 0                 ; try_side: PUSH_OUT or -PUSH_OUT
across          .byte 0                 ; ... from the car's middle line, in pixels (push_io)
m               .byte 0                 ; ... and how far to move
                .send

; C clear if person X is run over: their shoulders (2.5 pixels) touch the car's body, its length and width
; turned the way its picture points. From the car's middle to theirs (dx, dy: they are at most 15 apart down,
; as show has it), along the car u = dx cos + dy sin and across it v = dx (-sin) + dy cos, in 1/64 pixel (the
; cosines and sines from turns); run over if |u| <= BODY_LONG and |v| <= BODY_SHORT. (The box takes in the
; corners whole, a little more than the design's rounded ones.) X is kept.
struck          lda chasing
                cmp #2
                beq +
                jsr points
+               jsr near_car            ; within 15 across?
                bcs missed
                ldy #2                  ; across, then along
axis            sty of_axis
                lda reach_of,y          ; the sum of the two products, from the reach on
                sta sum
                lda reach_of + 1,y
                sta sum + 1
                jsr uv
                ldy of_axis
                lda sum                 ; within twice the reach
                cmp width_of,y
                lda sum + 1
                sbc width_of + 1,y
                bcs missed
                dey
                dey
                bpl axis
missed          ldx who
                rts
; sum += dx cos + dy sin along the car (Y = 0), or dx (-sin) + dy cos across it (Y = 2): from turns, at car_way
; and 4 more across (sin k = cos (k - 4) = turns + k, and -sin k = sin (k + 8)).
uv              tya
                asl
                adc car_way             ; (the carry is clear)
                tax
                sta uv_at + 1
                lda turns + 4,x         ; dx times cos, or -sin across
                ldx dx
                jsr term
uv_at           ldx #0                  ; (the same place: above)
                lda turns,x             ; dy times sin, or cos across
                ldx dy
                jmp term
; C clear if person X is within 15 pixels of the car's middle across (struck, push_io: show has them within 15
; down), with dx and dy from it to them. who = X, and X kept.
near_car        stx who
                sec
                lda xl,x
                sbc car.pos_x + 1
                sta d
                lda xh,x
                sbc car.pos_x + 2
                ldy #15
                sty lim
                jsr within
                bcs +
                lda d
                sbc #15 - 1             ; (the carry is clear)
                sta dx
                sec
                lda yl,x
                sbc car.pos_y + 1
                sta dy
                clc
+               rts
reach_of        .word BODY_LONG, BODY_SHORT
width_of        .word 2 * BODY_LONG + 1, 2 * BODY_SHORT + 1
; sum += A * X, signed bytes with |A + X| and |A - X| below 128: (A + X)^2 / 4 - (A - X)^2 / 4 from the
; quarter squares (car.init), which come out whole either way as A + X and A - X are both odd or both even.
term            stx pb
                sta pa
                clc
                adc pb
                eor #$80                ; n + 128 for n = -128..127
                tax
                lda pa
                sec
                sbc pb
                eor #$80
                tay
                clc
                lda sum
                adc SQUARES - 128,x
                sta sum
                lda sum + 1
                adc SQUARES_HI - 128,x
                sta sum + 1
                sec
                lda sum
                sbc SQUARES - 128,y
                sta sum
                lda sum + 1
                sbc SQUARES_HI - 128,y
                sta sum + 1
                rts
                .section tile_room1     ; (room for a police car's frame at $0800: COP_FRAMES)
turns
                .for k := -4, k < 20, k += 1
                .char int(round(64 * cos(k * pi / 8)))
                .next
                .send
; C clear if person X is within A of the point at cx + Y (cx, cy, or fx, fy) on both axes.
beside          sta lim
                sec
                lda xl,x
                sbc cx,y
                sta d
                lda xh,x
                sbc cx + 1,y
                jsr within
                bcs +
                sec
                lda yl,x
                sbc cy,y
                sta d
                lda yh,x
                sbc cy + 1,y
                jmp within
+               rts
; C clear if the difference A (high), d (low) is lim or less either way.
within          sta d + 1
                clc
                lda d
                adc lim
                sta d
                lda d + 1
                adc #0
                bne far_from
                lda lim
                asl
                cmp d                   ; C set if 2 * lim >= d
                bcc far_from
                clc
                rts
far_from        sec
                rts

                .section people_high
; ---------- punched and stabbed ----------
; Fire on foot with no ammo (foot.update): a punch, or with a knife a stab, unless the last was under PUNCH_WAIT
; frames ago (STAB_WAIT with the knife). A punch knocks down the first passer-by within PUNCH_LIM of the point
; PUNCH_REACH ahead of the player: they lie DOWN_TIME frames, then get up and run (got_up). A stab, at the point
; STAB_REACH ahead, kills, even someone knocked down already: they lie, then are gone, as when run over. Anyone
; within SCARE of them runs now.
punch           lda punch_left
                bne +
                ldy status.knife        ; (Y: 0 fists, 1 the knife)
                lda wait_of,y
                sta punch_left
                lda #ARM_OUT            ; the arm goes out, whether it lands or not
                sta foot.arm
                tya                     ; the point: by 2 * the way they face + Y
                lsr
                lda foot.face
                rol
                tax
                lda reach_y,x
                sta try
                lda reach_x,x
                jsr nudge_both
                ldx #CROWD - 1
-               lda on,x
                beq next_one
                lda down,x
                beq +
                lda status.knife        ; down already: only the knife, and not someone already dead
                beq next_one
                lda ko,x
                beq next_one
+               lda #PUNCH_LIM
                ldy #0
                jsr beside
                bcc knock
next_one        dex
                bpl -
+               rts
knock           lda #DOWN_TIME
                sta down,x
                lda status.knife        ; knocked down by a punch (ko 1); killed by the knife (0)
                eor #1
                sta ko,x
.if ITEMS != 0
                bne +
                jsr pickups.drop        ; killed: what they drop
+
.endif
                ldy status.knife        ; heat: 3, half a kill, for a punch; 6, a kill, for a stab
                lda heat_of,y
                jsr crime
scatter         jsr at_person           ; who is near them runs (push_io too)
                lda #SCARE
                ldy #FLEE_TURNS
; Anyone up and about within A of cx, cy runs for Y turns (scatter, gun.fire).
scare_all       sta scare_lim + 1
                sty scare_turns + 1
                ldx #CROWD - 1
-               lda on,x
                beq +
                lda down,x
                bne +
scare_lim       lda #SCARE              ; (A, as scare_all was called)
                ldy #0
                jsr beside
                bcs +
scare_turns     lda #FLEE_TURNS         ; (Y, as scare_all was called)
                sta flee,x
+               dex
                bpl -
                rts
; cx, cy = where person X is. X kept.
at_person       lda xl,x
                sta cx
                lda xh,x
                sta cx + 1
                lda yl,x
                sta cy
                lda yh,x
                sta cy + 1
                rts
; Heat A (in halves: 6 half a kill, 12 a kill) for what was done to person X; for a police officer, 14 and 28,
; and a kill may be officer down (police.officer_down). X kept.
crime           ldy officer,x
                beq heat_for
                cmp #2 * 6
                lda #2 * 14
                bcc heat_for
                lda #2 * 28
                jsr heat_for
                jmp police.officer_down
heat_for        tay
                txa
                pha
                tya
                jsr status.add_heat
                pla
                tax
                rts
wait_of         .byte PUNCH_WAIT, STAB_WAIT
heat_of         .byte 2 * 3, 2 * 6
; cx, cy = the player's position + A across and try down, signed bytes (punch, gun.fire).
nudge_both      ldy #0
                jsr nudge_point
                lda try
                ldy #2
; cx (Y = 0) or cy (Y = 2) = the player's position on that axis + A, a signed byte.
nudge_point     sta d
                and #$80
                beq +
                lda #$ff
+               sta d + 1
                tya                     ; (the position's x, or y three bytes on)
                beq +
                lda #3
+               tax
                clc
                lda foot.pos + 1,x
                adc d
                sta cx,y
                lda foot.pos + 2,x
                adc d + 1
                sta cx + 1,y
                rts
; By the way they face, east first, clockwise, each for a punch then a stab: how far ahead the point is, across
; (reach_x) and down (reach_y). Down is across a quarter turn on (two ways, four bytes), so reach_y starts with
; reach_x's last four and runs on into it.
reach_y         .char 0, 0, 5, 7
reach_x         .char PUNCH_REACH, STAB_REACH, 5, 7, 0, 0, -5, -7
                .char -PUNCH_REACH, -STAB_REACH, -5, -7, 0, 0, 5, 7
                .cerror cy - cx != 2, "punch expects cy two bytes after cx"
                .cerror yl - xl != 3 * CROWD || yh - xh != 3 * CROWD, "away expects yl, yh 3 * CROWD after xl, xh"

; Person X has been run over, a kill: heat 6, and what they drop. X kept.
killed          lda #2 * 6
                jsr crime               ; (which keeps X)
.if ITEMS != 0
                jmp pickups.drop        ; and what they drop
.else
                rts
.endif

; Person X's DOWN_TIME is up: C set if they are gone (run over), else (knocked down by a punch) up and running.
got_up          lda ko,x
                bne +
                sta on,x
                sec
                rts
+               dec ko,x                ; (1 to 0)
                lda #FLEE_TURNS
                sta flee,x
                clc
                rts

; ---------- running from the player, and at them ----------
; A police officer on foot (police.get_out puts them here) is light blue and goes at COP_PACE. With heat they walk at
; the player, which is running away turned round (chase_way, and turned), and with none as anyone else.
;
; A turn of running (person who, flee set): away from the player, along the axis they are further from them on
; (the other if that way is a wall), ready to cross roads, and without stopping before a car.
chase_way       lda #0                  ; an officer: the same, towards the player, at their own pace
                sta flee,x
                lda #2
                bne +
flee_way        dec flee,x
                lda #0
+               sta turned
run_way         lda #1
                sta jay,x
                lda #0
                sta stall,x
                ldy #0                  ; |dx| and |dy|, and which way is away on each (away)
; For person who on axis Y (0 across, 2 down): the way away from the player, turned round if turned is 2, in
; f_x + Y; how far, in a_x + Y.
away            ldx who
                cpy #0
                beq +
                txa                     ; down: yl, yh
                adc #yl - xl - 1        ; (the carry is set)
                tax
+               sec
                lda xl,x
                sbc player_at,y
                sta a_x,y
                lda xh,x
                sbc player_at + 1,y
                sta a_x + 1,y
                bmi +
                tya                     ; no further left or up: east (0) or south (1)
                lsr
                bpl ++                  ; (always)
+               sec                     ; further left or up: west (2) or north (3), and the size
                lda #0
                sbc a_x,y
                sta a_x,y
                lda #0
                sbc a_x + 1,y
                sta a_x + 1,y
                tya
                lsr
                ora #2
+               eor turned
                sta f_x,y
                iny
                iny
                cpy #4
                bne away
                lda a_x + 1             ; the further first (across, if neither)
                cmp a_y + 1
                bne +
                lda a_x
                cmp a_y
+               lda f_x
                ldy f_y
                bcs +
                lda f_y
                ldy f_x
+               sty f_other
                ldx who
                sta way,x
                ldy #TREAD
                jsr ahead
                cmp #WALL
                bne +
                lda f_other             ; a wall that way: the other, if that is not one too
                ldy #TREAD
                jsr ahead
                cmp #WALL
                beq +
                ldx who
                lda f_other
                sta way,x
+               jmp step_on
ko              .fill CROWD, 0          ; 1: knocked down by a punch (they get up); 0: run over (gone)
flee            .fill CROWD, 0          ; turns left running away
officer         .fill CROWD, 0          ; 1: a police officer on foot (police.get_out)
punch_left      .byte 0                 ; frames until the player can punch again
a_x             .word 0                 ; away: how far across ...
a_y             .word 0                 ; ... and down
f_x             .byte 0                 ; and which way is away: across, ...
f_other         .byte 0                 ; (run_way: the other way)
f_y             .byte 0                 ; ... down
                .cerror a_y - a_x != 2 || f_y - f_x != 2, "away expects a_y and f_y two bytes on"
turned          .byte 0                 ; 0 running from the player, 2 going at them
                .send

; ---------- what is remembered ----------
; Here with the code (the panel screen's room for variables is full with sixteen cars).
on              .fill CROWD, 0          ; 1 for someone walking, or lying
down            .fill CROWD, 0          ; frames left lying, once run over; 0 walking
xf              .fill CROWD, 0          ; x: fraction, pixel low and high
xl              .fill CROWD, 0
xh              .fill CROWD, 0
yf              .fill CROWD, 0          ; y the same
yl              .fill CROWD, 0
yh              .fill CROWD, 0
way             .fill CROWD, 0          ; 0 east, 1 south, 2 west, 3 north
stuck           .fill CROWD, 0          ; a car in the way: frames left before they turn another way, or 0
stall           .fill CROWD, 0          ; frames left standing before they step round it
aside           .fill CROWD, 0          ; the way they step round it, + 1, or 0
jay             .fill CROWD, 0          ; 1: ready to cross a road
road            .fill CROWD, 0          ; 1: on a road, as of their last step
half            .byte 0                 ; which half of them walks this frame: those with this as bit 0
by_turns        .byte 0                 ; who is looked at next, far off or not, in a frame that moves the screen
crossing        .byte 0                 ; how many are on a road (update)
spd             .fill CROWD, 0          ; 1/256 pixel a frame
col             .fill CROWD, 0          ; shirt
wait            .fill CROWD, 0          ; frames until they pick a way again
phl             .fill CROWD, 0          ; how far through the walk: 1/256 pose
phh             .fill CROWD, 0
seed            .byte 0
chasing         .byte 0                 ; show: 1 if the player's car can run someone over
cx              .word 0                 ; punch: the point
cy              .word 0
car_way         = foot.k                ; ... and the way its picture points (points: foot.way16)
dx              .byte 0                 ; struck: from the car's middle to someone's, across and down
dy              .byte 0
of_axis         .byte 0                 ; ... the axis (2 across, 0 along) ...
sum             .word 0                 ; ... and how far along it, from minus its reach, in 1/64 pixel
pa              .byte 0                 ; term
pb              .byte 0
lim             .word 0                 ; beside
d               .word 0
lull            .byte 0                 ; frames with time to spare until the next look for a place
who             .byte 0                 ; the one being moved
try             .byte 0                 ; pick
tries           .byte 0
first           .byte 0

                .bend
