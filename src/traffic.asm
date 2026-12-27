; SPDX-License-Identifier: GPL-2.0-or-later
; Traffic: a handful of cars driving the streets, by the browser game's rules but fewer of them.
;
; The streets are a grid. Every twelfth pair of tile rows and of tile columns is road, so a road is two tiles
; (32 pixels) wide and a crossing, where two meet, is a 32 by 32 pixel square every 192 pixels. Cars keep to
; the right: each direction has its lane down the middle of one of the road's two tiles, 8 or 24 pixels from
; the road's west or north edge (lanes). That is the idea everything rests on: a car is always on a lane, so it
; moves along one axis at a time, and it has something to decide only as it drives into a crossing.
;
; To read it, start at update, called once a frame. It moves every car, and then does the rest of what a car
; needs as far as there is time for it. The parts come in this order:
;
;   Its memory         zero page, the tables of the cars, init
;   Once a frame       update: every car's speed and move, then the rest in turn; far_away
;   Along the lane     along
;   Looking ahead      look, ahead
;   At a crossing      enter
;   A new car          try_spawn, place_new
;   Being run into     nearby, bump, hit: called from the player's car (car.asm)
;   On the screen      show, called once a frame after everything has moved
;   The grid's tables
;
; The player's own car is not one of these: it is the car in car.asm. But when the player gets out (foot.asm)
; it goes into these tables as a car with no driver, as a wreck is, and a car the player gets into leaves
; them. So the tables have one more place than there is traffic (SLOTS), and new cars stop appearing once
; CARS places are taken: the car the player is in always has a place to go. The player is one more row after the
; cars in the position tables, in a car or on foot, so the cars look out for the player as for each other.
; Police cars are in the tables too, and police.asm says what is different about them.
;
; Time. Every car moves every frame. The rest (deciding at a crossing, looking ahead, going, appearing) is
; done in any frame but one that works out colour memory, which has least to spare. One or two cars in such a
; frame look ahead and check whether to go, in turn, so each car does every fourth such frame, and there is one
; try at a new car every fourth such frame, and none for SPAWN_GAP of them after one has appeared. Five cars is
; what fits with the passers-by. Before there were any it was six, and the busiest frames of a rough drive were
; then done 280 raster lines after the bottom interrupt. The multiplexer could show more.
;
; Units: pixels, with a byte of 1/256 pixel for the position along the lane; speeds in 1/128 pixel a frame.
; Directions: 0 east, 1 south, 2 west, 3 north, so bit 0 is the axis (0 x, 1 y) and bit 1 the sign.
;
; tests/e2e/traffic-model.mjs does the same in JavaScript, and the tests hold the two to each other exactly.

                .weak
CARS            = 5                     ; traffic cars at most
SPAWN           = 1                     ; 0: no new cars appear (for tests that place their own)
                .endweak
                .cerror CARS > MAX_SPRITES, "more cars than the multiplexer can list"

SLOTS           = CARS + 1              ; places for cars in the tables: one more, for a car the player has left
N1              = SLOTS + 1             ; the position tables hold the cars and then the player, x then y
T_ACCEL         = 4                     ; speeding up: 70 pixels a second a second, as in the browser game
T_BRAKE         = 11                    ; slowing down: 220
CRUISE_MIN      = 120                   ; cruising speed: 120-183, 47-71 pixels a second
SLOW_SPEED      = 8                     ; slower than this (3 pixels a second) is held up
HELD_LIMIT      = 175                   ; 3.5 seconds held up ...
GHOST_TIME      = 80                    ; ... and it drives on without looking for 1.6
AHEAD_MIN       = 4
AHEAD_MAX       = 36
SIDE            = 8
P_AHEAD         = 26                    ; look: someone on foot, from the car's middle (the design's distances)
P_SIDE          = 9
FAR_X           = 400
FAR_Y           = 320
NEAR            = 37                    ; a new car: no car within this on both axes
SPAWN_GAP       = 16
SHOWN_X         = 182                   ; ... nor where it would be on screen, with 30 pixels to spare
SHOWN_Y         = 110
LOWEST          = 160                   ; show: the lowest a car's sprite can be, from 10 above the window

traffic         .block

; ---------- its memory ----------
; Zero page has what is worked on; the cars themselves are columns of the tables after it, a byte for each place.
; Other modules read and write the tables (foot.asm parks a car in them, police.asm drives some of them).
                .section zp
seed            .word ?                 ; for rnd
tick            .byte ?                 ; passes of the main loop
rot             .byte ?                 ; show: the car listed first
spawn_wait      .byte ?
i               .byte ?                 ; the car being moved
dl              .byte ?
dh              .byte ?
old             .byte ?
want            .byte ?
t0              .byte ?
t1              .byte ?
ax              .word ?                 ; look: the car's position
ay              .word ?
ka              .byte ?                 ; enter: the crossing's number along the way (and bump's)
kc              .byte ?                 ; (bump's)
ix              .byte ?
iy              .byte ?
cnt             .byte ?
straight        .byte ?
ways            .byte ?, ?, ?
r1              .byte ?                 ; try_spawn
sdir            .byte ?
slot            .byte ?
nx              .word ?
ny              .word ?                 ; (after nx: try_spawn)
first           .byte ?                 ; show
turns           .byte ?                 ; frames with time for the rest, counted
n_close         .byte ?                 ; nearby: how many
knocked         .byte ?                 ; 1: the player's car has just hit one hard (hit), else 0
cx              .word ?                 ; show: the window's corner moved by where a sprite can start
cy              .word ?
                .send
                .cerror ny != nx + 2, "try_spawn wants ny after nx"
                .section extra_late     ; (where there is room: waiting.asm)
hp              .fill N1, 0             ; how each car is (damage.asm), and the player's last
                .send

                .section bss
on              .fill N1                ; 1: a car is in this place (and the player always, after them)
pf              .fill 2 * N1            ; position: fraction, pixel low and high; x for 0..SLOTS, then y
pl              .fill 2 * N1
ph              .fill 2 * N1
dir             .fill SLOTS
sp              .fill SLOTS             ; speed
dlo             .fill SLOTS             ; and how far that is in a frame: 1/256 pixel
dhi             .fill SLOTS
entered         .fill SLOTS             ; 1: it has gone into another tile, for enter to look at
cruise          .fill SLOTS             ; the speed it likes
face            .fill SLOTS             ; the way the picture faces, 0-15 clockwise from east
col             .fill SLOTS
turn            .fill SLOTS             ; the direction it is turning into at tal/tah, or $ff
tal             .fill SLOTS
tah             .fill SLOTS
held            .fill SLOTS             ; frames held up
ghost           .fill SLOTS             ; frames left driving without looking
blocked         .fill SLOTS             ; 1: something in front, as it last looked
wreck           .fill SLOTS             ; 1: hit hard by the player's car; it rolls to a stop and stays put
close_by        .fill SLOTS             ; nearby: the cars near the player's car
sink            .fill SLOTS             ; 0, or for a car that flooded the frames since, from 1 (water.asm)
mine            .byte ?                 ; the car the player left last, which stays however far they go; or $ff
                .send

; An empty city, at start, with the random numbers from the same place every time.
                .section tile_room1     ; (run once, at start, from where the panel's message goes: main.asm)
                .section once_msg
init            ldx #SLOTS - 1
                lda #0
-               sta on,x
                sta sink,x              ; (a car put in its place by the tests is not going down)
                dex
                bpl -
                lda #1
                sta on + SLOTS
                lda #$ff
                sta mine
                lda #$a5
                sta seed
                lda #$3c
                sta seed + 1
                lda #0
                sta tick
                sta turns
                sta rot
                sta spawn_wait
                rts
                .send
                .send

; A random byte, 16-bit xorshift (7, 9, 8). Out: A, with N set from its top bit.
rnd             lda seed + 1
                lsr
                lda seed
                ror
                eor seed + 1
                sta seed + 1
                ror
                eor seed
                sta seed
                eor seed + 1
                sta seed + 1
                rts

; ---------- once a frame ----------
; One frame of traffic, after the player's car and the window have moved. First every car moves (each): it goes
; towards the speed it wants, drives on along its lane, and its picture turns after it.
;
; A car wants its cruising speed, or none while something is in front (blocked). That alone would let cars that
; wait for each other at a crossing wait forever, so one held up for HELD_LIMIT frames becomes a ghost: it drives
; on without looking for GHOST_TIME frames. It can, as traffic cars do not collide with each other.
update          inc tick
                lda player_at           ; the player, in a car or on foot, to be looked at like the cars
                sta pl + SLOTS
                lda player_at + 1
                sta ph + SLOTS
                lda player_at + 2
                sta pl + SLOTS + N1
                lda player_at + 3
                sta ph + SLOTS + N1
                ldx #0
each            lda on,x
                bne +
                jmp next_car
+               lda wreck,x             ; a wreck rolls to a stop, and that is all: once it has, and for a
                beq +                   ; car the player left, there is nothing to do but for one that
                lda sp,x                ; flooded to go down
                bne +++
                lda sink,x
                beq stood
                cmp #SINK_DONE
                bcs stood
                inc sink,x
stood           jmp next_car
+               lda ghost,x
                beq +
                dec ghost,x
+               lda blocked,x           ; the speed it wants: none if held up, unless it has stopped looking
                beq cruising
                lda ghost,x
                bne cruising
                lda #0
                beq new_want
+               lda #0                  ; (a wreck still rolling)
                beq new_want
cruising        lda sp,x                ; already at its cruising speed: the usual case, nothing to do
                cmp cruise,x
                beq moving
                lda cruise,x
new_want        sta want
                lda sp,x                ; towards it, as fast as it can
                cmp want
                beq at_speed
                bcs slower
                adc #T_ACCEL            ; (the carry is clear)
                bcs +
                cmp want
                bcc ++
+               lda want
+               jmp new_speed
slower          sbc #T_BRAKE            ; (the carry is set)
                bcc +
                cmp want
                bcs new_speed
+               lda want
new_speed       sta sp,x
                asl                     ; how far that is in a frame, in 1/256 pixel
                sta dlo,x
                lda #0
                rol
                sta dhi,x
                lda wreck,x
                bne moving
at_speed        lda sp,x                ; held up? (Never at cruising speed, which is above SLOW_SPEED.)
                cmp #SLOW_SPEED
                bcs going
                inc held,x
                lda held,x
                cmp #HELD_LIMIT
                bcc moving
                lda #GHOST_TIME
                sta ghost,x
going           lda #0
                sta held,x
moving          lda dir,x               ; along its lane
                beq go_east
                lsr
                bcc to_west             ; 2
                beq to_south            ; 1
                jmp go_north            ; 3
to_west         jmp go_west
to_south        jmp go_south
go_east         #along 0, 0, 0, 0
go_south        #along N1, 0, 0, 0
go_west         #along 0, 1, 0, go_east
go_north        #along N1, 1, 1, go_south
set_entered     lda #1                  ; (into another tile: along's)
                sta entered,x
moved           lda tick                ; the picture turns towards the way it goes, a step every other frame
                lsr
                bcs next_car
                lda wreck,x             ; (but a wreck slides as it lies)
                bne next_car
                ldy dir,x
                lda aim,y
                sec
                sbc face,x
                and #15
                beq next_car
                cmp #8
                lda face,x
                bcs +
                adc #1                  ; (the carry is clear)
                bcc ++
+               sbc #1                  ; (the carry is set)
+               and #15
                sta face,x
next_car        inx
                cpx #SLOTS
                beq +
                jmp each
+
; Then the rest, in any frame but one that works out colour memory (which has the least time to spare): deciding
; which way to go at a crossing, looking ahead and going when far away, in turn, and one try at a new car. A frame
; that works out colour memory always comes straight after one that moves the screen and before one that does not,
; so a car at a crossing never waits more than a frame for its decision. The cars on fire are first (damage.fires).
rest            lda busy                ; colour memory this frame: the rest waits
                beq +
                inc damage.since
                rts
+               lda damage.any
                beq +
                jsr damage.fires
+               lda #1
                sta damage.since
                inc turns
                ldx #0
upkeep          stx i
                lda on,x
                beq up_next
                lda entered,x           ; into a new tile: a crossing? (Or for a wreck, a wall next?)
                beq +
                lda #0
                sta entered,x
                jsr enter
                ldx i
+               txa                     ; in turn: look ahead, and go if far away
                clc
                adc turns
                and #3
                bne up_next
                lda wreck,x             ; (a wreck does not look)
                ora ghost,x
                bne +
                jsr look
                ldx i
                sta blocked,x
+               jsr far_away
up_next         inx
                cpx #SLOTS
                bne upkeep
.if SPAWN != 0
                lda spawn_wait          ; a new car: not straight after one, and only every fourth of these
                beq +                   ; frames, one in which only one car looks ahead
                dec spawn_wait
                rts
+               lda turns
                and #3
                cmp #2
                bne +
                jmp try_spawn
+
.endif
                rts

; Car X goes if it is more than FAR_X or FAR_Y from the player, which makes room for a new one nearer. Two stay
; however far away they are: the car the player left last (mine), and the job's limo (jobs.asm). Keeps X.
; On each axis, the difference + FAR as 16 bits, its low byte in Y, then compared with 2 * FAR + 1.
far_away        cpx mine
                beq kept
                cpx jobs.limo
                beq kept
                sec
                lda pl,x
                sbc pl + SLOTS
                tay
                lda ph,x
                sbc ph + SLOTS
                pha
                tya
                clc
                adc #<FAR_X
                tay
                pla
                adc #>FAR_X
                cpy #<(2 * FAR_X + 1)
                sbc #>(2 * FAR_X + 1)
                bcs +
                sec
                lda pl + N1,x
                sbc pl + SLOTS + N1
                tay
                lda ph + N1,x
                sbc ph + SLOTS + N1
                pha
                tya
                clc
                adc #<FAR_Y
                tay
                pla
                adc #>FAR_Y
                cpy #<(2 * FAR_Y + 1)
                sbc #>(2 * FAR_Y + 1)
                bcc kept
+               lda #0
                sta on,x
kept            rts

; ---------- along the lane ----------
; Move car X along its lane by its speed: on the axis whose positions start at off in the tables, backwards
; if back. If it is turning, it turns once it reaches the lane it turns into, all at once (the picture follows
; over a few frames); otherwise it is noted when it goes into another tile, for enter. A macro, so that each of the
; four directions has its own code with nothing to work out as it runs. The last of the four (last) comes just
; before set_entered and moved, and falls or branches into them. Backwards, a turn (seldom) shares the one forwards
; on the same axis (fore).
along           .macro off, back, last, fore
                lda pl + \off,x
                sta old
.if \back != 0
                sec
                lda pf + \off,x
                sbc dlo,x
                sta pf + \off,x
                lda pl + \off,x
                sbc dhi,x
                sta pl + \off,x
                bcs moved_on
                dec ph + \off,x
moved_on        lda turn,x
                bmi tile
                lda tal,x               ; at or before where it turns?
                cmp pl + \off,x
                lda tah,x
                sbc ph + \off,x
.else
                clc
                lda pf + \off,x
                adc dlo,x
                sta pf + \off,x
                lda pl + \off,x
                adc dhi,x
                sta pl + \off,x
                bcc moved_on
                inc ph + \off,x
moved_on        lda turn,x
                bmi tile
                lda pl + \off,x         ; at or past where it turns?
                cmp tal,x
                lda ph + \off,x
                sbc tah,x
.endif
.if \last != 0
                bcc moved
.else
                bcs snap
                jmp moved
.endif
.if \back == 0
snap            lda tal,x               ; turn: onto the new lane, all at once
                sta pl + \off,x
                lda tah,x
                sta ph + \off,x
                lda #0
                sta pf + \off,x
                lda turn,x
                sta dir,x
                lda #$ff
                sta turn,x
                jmp moved
.else                                   ; (backwards, the same as forwards on the axis: east's, or south's)
snap            jmp \fore.snap
.endif
tile            lda pl + \off,x         ; into another tile?
                eor old
                and #$f0
.if \last != 0
                beq moved
.else
                bne +
                jmp moved
+               jmp set_entered
.endif
                .endm

; ---------- looking ahead ----------
; Cars slow down and stop for whatever is in front of them in their lane, and drive on when it has gone: another
; car, the player in a car or on foot, and someone crossing the road.
;
; Look ahead for car X: A = 1 if a car, the player's included, is AHEAD_MIN to AHEAD_MAX pixels in front of it
; and at most SIDE to the side, or a passer-by nearer (P_AHEAD, P_SIDE); else 0. The caller puts it in blocked. A
; loop for each direction, which keeps it short, for the cars; the passers-by share one, as few are ever on a road.
; X not kept.
look            lda pl,x
                sta ax
                lda ph,x
                sta ax + 1
                lda pl + N1,x
                sta ay
                lda ph + N1,x
                sta ay + 1
                lda dir,x
                beq look_e
                lsr
                bcc to_look_w           ; 2
                beq to_look_s           ; 1
                jmp look_n              ; 3
to_look_w       jmp look_w
to_look_s       jmp look_s
look_e          #ahead 0, N1, 0, ax, ay
look_s          #ahead N1, 0, 0, ay, ax
look_w          #ahead 0, N1, 1, ax, ay
look_n          #ahead N1, 0, 1, ay, ax

; The loop for one direction: along the axis whose positions start at oa in the tables, backwards if back,
; from the car at (ma, mc) along and across.
ahead           .macro oa, oc, back, ma, mc
                ldy #SLOTS              ; the player's car, then the others
loop            cpy i
                beq next
                lda on,y
                beq next
                sec                     ; how far in front
.if \back != 0
                lda \ma
                sbc pl + \oa,y
                tax
                lda \ma + 1
                sbc ph + \oa,y
.else
                lda pl + \oa,y
                sbc \ma
                tax
                lda ph + \oa,y
                sbc \ma + 1
.endif
                bne next                ; behind, or 256 or more in front
                cpx #AHEAD_MIN
                bcc next
                cpx #AHEAD_MAX + 1
                bcs next
                sec                     ; and to the side
                lda pl + \oc,y
                sbc \mc
                tax
                lda ph + \oc,y
                sbc \mc + 1
                cpx #256 - SIDE         ; (within: the carry makes the high byte 0 for -SIDE to -1)
                adc #0
                bne next
                txa
                clc
                adc #SIDE
                cmp #2 * SIDE + 1
                bcs next
                lda #1
                rts
next            dey
                bpl loop
                jmp look_people
                .endm

; And the passers-by on a road, nearer: up to P_AHEAD in front, P_SIDE to the side.
look_people     lda people.crossing     ; (only if anyone is on a road, which is seldom)
                beq p_none
                ldy #CROWD - 1
p_loop          lda people.on,y
                beq p_next
                sec                     ; from the car to them, a byte each way if near: down in dl ...
                lda people.yl,y
                sbc ay
                sta t0
                lda people.yh,y
                sbc ay + 1
                jsr within
                bcs p_next
                lda t0
                sta dl
                sec                     ; ... and across in t0
                lda people.xl,y
                sbc ax
                sta t0
                lda people.xh,y
                sbc ax + 1
                jsr within
                bcs p_next
                ldx i                   ; A = along its lane, t0 = to the side
                lda dir,x
                tax
                lsr
                lda dl
                bcs +
                lda t0
                pha
                lda dl
                sta t0
                pla
+               cpx #2                  ; (backwards)
                bcc +
                eor #$ff
                adc #0                  ; (C set)
+               sec                     ; 1 to P_AHEAD in front?
                sbc #1
                cmp #P_AHEAD
                bcs p_next
                lda t0
                adc #P_SIDE             ; (C clear)
                cmp #2 * P_SIDE + 1
                bcc in_the_way
p_next          dey
                bpl p_loop
p_none          lda #0
                rts
in_the_way      lda #1
                rts
                .cerror P_AHEAD > NEAR_BOX || P_SIDE > NEAR_BOX, "within is too near for look_people"

; ---------- at a crossing ----------
; Car i (and Y), a wreck, has slid into another tile, or has just been hit: if the next one that way is a wall, water
; or off the city, it stops here. A tile's worth of pavement is between them then, so its picture stays off the wall.
slide           jsr tile_at
                ldy i
                ldx dir,y
                clc
                adc steps + 1,x
                sta car.tx0
                jsr tile_down
                ldy i
                ldx dir,y
                clc
                adc steps,x
                tax
                cmp #MAP_SIZE           ; (off the west or north edge: 255)
                bcs stop
                lda car.tx0
                cmp #MAP_SIZE
                bcs stop
                jsr car.one_tile
                bcs stop
                cmp #WATER_KIND
                bne +
stop            ldx i
                lda #0
                sta sp,x
+               rts
steps           .char 0, 1, 0, -1, 0    ; a tile on, down; and from the second, across: east, south, west, north

; A = the tile car i is in, down; and below, of position Y in the tables: the pixel / 16. X not kept.
tile_down       lda i
                clc
                adc #N1
                tay
tile_at         lda pl,y
                ldx ph,y
                jmp car.tile_of

; Car i has moved into another tile on its way. If that is the first tile of a crossing, decide which way to
; go from it: on, left or right, never back and never off the city. It goes straight on half the time if it can,
; and otherwise any way it can go, straight on included. A turn is only noted here, with where its lane is (turn,
; tal, tah), and along makes it when the car gets there. A police car after the player decides otherwise
; (police.chasing).
enter           ldy i
                lda wreck,y
                bne slide
                lda dir,y               ; its tile along its axis: the tables' index for that
                lsr
                tya
                bcc +
                adc #N1 - 1             ; (along y; the carry is set)
+               tay
                jsr tile_at
                tax
                ldy i
                lda dir,y               ; a crossing's first tile: its tile % 12 is 0, or backwards 1 (its
                and #2                  ; second tile is the first it comes to)
                lsr
                eor mod12,x
                beq +
                rts
+               jsr tile_at             ; which crossing, across and down ...
                jsr div12
                sta ix
                jsr tile_down
                jsr div12
                sta iy
                ldy i                   ; ... and its number along the way
                lda dir,y
                lsr
                lda ix
                bcc +
                lda iy
+               sta ka
+               lda #0                  ; the ways it can go (east, south, west, north): not back, nor off
                                        ; the city
                sta cnt
                sta straight
                ldx #0
way             txa
                eor #2
                cmp dir,y
                beq no_way
                txa
                lsr
                lda ix
                bcc +
                lda iy
+               cmp edge,x              ; east or south: not from the last crossing; west or north: not from
                beq no_way              ; the first
                txa
                ldy cnt
                sta ways,y
                inc cnt
                ldy i
                cmp dir,y
                bne no_way
                lda #1
                sta straight
no_way          inx
                cpx #4
                bne way
                ldy i                   ; a police car chasing takes the way to the player (police.asm)
                jsr police.chasing
                bcs chosen
                lda straight            ; straight on half the time if it can ...
                beq +
                jsr rnd
                bpl go_on
+               jsr rnd                 ; ... otherwise any way it can: ways[rnd * cnt / 256], the high byte in Y
                sta t0
                lda #0
                tay
                ldx cnt
-               clc
                adc t0
                bcc +
                iny
+               dex
                bne -
                lda ways,y
chosen          ldy i
                cmp dir,y
                beq go_on
                sta turn,y              ; turning: where the lane it turns into is
                tax
                lda lanes,x
                ldx ka
                clc
                adc road_lo,x
                sta tal,y
                lda road_hi,x
                adc #0
                sta tah,y
go_on           rts

; ---------- a new car ----------
.if SPAWN != 0
; One try at a new car, while there are fewer than CARS: a place picked at random on the streets round the player.
; It is given up, until the next try, unless it is inside the city, along a block and not at a crossing, off the
; screen, and with no car near.
try_spawn       jsr police.allowed      ; (with heat, only a police car, when one is due: police.asm)
                bcs +
                rts
+               ldx #SLOTS - 1          ; with CARS cars about, the cars the player has left among them, there
                ldy #0                  ; are enough: that leaves a place free for the car the player is in
-               lda on,x
                beq +
                iny
+               dex
                bpl -
                cpy #CARS
                bcs full
                ldx #CARS - 1           ; a new car never takes the last place: the first car left goes there
-               lda on,x
                beq +
                dex
                bpl -
full            rts
+               stx slot
                jsr rnd
                sta r1
                and #3                  ; bit 0: along y, bit 1: backwards
                sta sdir
                lsr                     ; the road: the nearest to the player across, (where + 80) / 192, or
                ldy #SLOTS + N1         ; the one before or after it
                bcc +
                ldy #SLOTS
+               clc
                lda pl,y
                adc #80
                sta t0
                lda ph,y
                adc #0
                tax
                lda t0
                jsr car.tile_of
                jsr div12
                lda r1
                lsr
                lsr
                and #3
                tay
                txa
                clc
                adc koff,y
                bpl +
                lda #0
+               cmp #9
                bcc +
                lda #8
+               tax
                ldy sdir                ; its lane
                lda lanes,y
                clc
                adc road_lo,x
                sta t0
                lda road_hi,x
                adc #0
                sta t1
                jsr rnd                 ; along it: within 384 pixels of the player, either way
                sta dl
                ldx #0                  ; X = its high byte, signed: also 2 * rnd's
                asl
                bcc +
                dex
+               clc
                adc dl
                sta dl
                stx dh
                txa
                adc dh
                sta dh                  ; dh:dl = rnd * 3
                lda sdir
                lsr
                ldy #SLOTS
                bcc +
                ldy #SLOTS + N1
+               clc
                lda pl,y
                adc dl
                sta dl
                lda ph,y
                adc dh
                sta dh                  ; dh:dl = where along
                lda sdir                ; as x and y: nx for along x, else ny, then the other
                and #1
                asl
                tax
                lda dl
                sta nx,x
                lda dh
                sta nx + 1,x
                txa
                eor #2
                tax
                lda t0
                sta nx,x
                lda t1
                sta nx + 1,x
                sec                     ; inside the city, 40 pixels from its edges?
                lda dl
                sbc #40
                tax
                lda dh
                sbc #0
                cpx #<(MAP_PIXELS - 80 + 1)
                sbc #>(MAP_PIXELS - 80 + 1)
                bcc +
                rts
+               lda dl                  ; not near a crossing: 48-175 pixels into a block
                ldx dh
                jsr car.tile_of
                tax
                lda mod12,x
                sec
                sbc #3
                cmp #8
                bcc +
                rts
+               sec                     ; not on screen
                lda nx
                sbc cam_lo
                tax
                lda nx + 1
                sbc cam_hi
                tay
                txa                     ; x - window - 152 + 181: on screen if 0-362
                clc
                adc #<(SHOWN_X - 1 - CENTRE_X)
                tax
                tya
                adc #>(SHOWN_X - 1 - CENTRE_X)
                cpx #<(2 * SHOWN_X - 1)
                sbc #>(2 * SHOWN_X - 1)
                bcs off_screen
                sec
                lda ny
                sbc cam_lo + 1
                tax
                lda ny + 1
                sbc cam_hi + 1
                tay
                txa
                clc
                adc #<(SHOWN_Y - 1 - CENTRE_Y)
                tax
                tya
                adc #>(SHOWN_Y - 1 - CENTRE_Y)
                cpx #<(2 * SHOWN_Y - 1)
                sbc #>(2 * SHOWN_Y - 1)
                bcs off_screen
                rts
off_screen      ldy #SLOTS              ; and no car near: on each axis the difference, high byte 0 and low
-               lda on,y                ; byte at most NEAR, or high $ff and low at least -NEAR (the carry of
                beq near_next           ; that compare makes the high byte 0 either way), then low + NEAR
                sec                     ; within 2 * NEAR
                lda pl,y
                sbc nx
                tax
                lda ph,y
                sbc nx + 1
                cpx #256 - NEAR
                adc #0
                bne near_next
                txa
                clc
                adc #NEAR
                cmp #2 * NEAR + 1
                bcs near_next
                sec
                lda pl + N1,y
                sbc ny
                tax
                lda ph + N1,y
                sbc ny + 1
                cpx #256 - NEAR
                adc #0
                bne near_next
                txa
                clc
                adc #NEAR
                cmp #2 * NEAR + 1
                bcs near_next
                rts                     ; too near
near_next       dey
                bpl -
                jsr place_new           ; a new car
                lda r1
                lsr
                lsr
                lsr
                lsr
                and #7
                tay
                lda colours,y
                sta col,x
                jsr rnd
.if C128 != 0
                jsr radio.fit           ; (police.new_car, and the car's driver assistance: dial.asm)
.else
                jsr police.new_car      ; (its cruising speed from that; a police car with heat, or on patrol)
.endif
                sta cruise,x
                sta sp,x
                asl
                sta dlo,x
                lda #0
                rol
                sta dhi,x
                lda #SPAWN_GAP
                sta spawn_wait
                rts
.endif
; A new car in place slot, at nx, ny, going sdir (try_spawn; and the job's limo, jobs.limo_put), but for its
; colour and speed. X = slot after.
place_new       ldx slot
                lda #1
                sta on,x
                lda sdir
                sta dir,x
                asl
                asl
                sta face,x
                lda #$ff
                sta turn,x
                lda #0
                sta held,x
                sta ghost,x
                sta blocked,x
                sta wreck,x
                sta pf,x
                sta pf + N1,x
                sta sink,x
                sta entered,x
                lda #damage.WHOLE
                sta hp,x
                lda nx
                sta pl,x
                lda nx + 1
                sta ph,x
                lda ny
                sta pl + N1,x
                lda ny + 1
                sta ph + N1,x
                rts

; ---------- the player's car running into traffic ----------
; A traffic car is solid (car.axis_move asks bump). By the design's "Car against car", a soft touch does not move
; it, and the player's car bounces off it as off a wall. One hit hard (HARD or faster on the axis that hits) is knocked
; off its lane: a wreck, sliding the way it was hit (push), as it lies, till it has rolled to a stop or a wall is
; next (slide). The player's car goes on after it, slower. HARD goes by the player's own speed, not by the two cars'.
;
; A traffic car is a box BOX_LONG pixels from its centre along the way it lies and BOX_SHORT across; the player's car
; is its three points with a 9 by 9 box each, as against walls. Only a move that takes the player's car nearer
; counts, so where traffic has driven into it, it can always drive out. One hit at RAM or faster is a crime (the
; design's ramming): 9 for a police car with an officer in it, 2 for a car with a driver, 0.5 for one with none.

HARD            = 180                   ; 0.7 pixels a frame
RAM             = 205                   ; 0.8 pixels a frame: the browser game's 40 a second
BOX_LONG        = 10
BOX_SHORT       = 5
NEAR_BOX        = 31                    ; nearby: within this either way

; Before the player's car moves: list the cars near it, so bump has few or none to look at.
nearby          ldy #0
                ldx #0
-               lda on,x
                beq ++
                lda sink,x              ; a car that flooded is out of the way
                bne ++
                sec
                lda pl,x
                sbc car.pos_x + 1
                sta t0
                lda ph,x
                sbc car.pos_x + 2
                jsr within
                bcs ++
                sec
                lda pl + N1,x
                sbc car.pos_y + 1
                sta t0
                lda ph + N1,x
                sbc car.pos_y + 2
                jsr within
                bcs +
                txa
                sta close_by,y
                iny
+
+               inx
                cpx #SLOTS
                bne -
                sty n_close
                rts

; C clear if the 16-bit difference in A (high) and t0 (low) is NEAR_BOX or less either way: the high byte 0 with
; the carry of low >= -NEAR_BOX (so for -NEAR_BOX to -1 and 0 to 255 - NEAR_BOX), then low + NEAR_BOX in range.
within          pha
                lda t0
                cmp #256 - NEAR_BOX
                pla
                adc #0
                bne +
                lda t0
                clc
                adc #NEAR_BOX
                cmp #2 * NEAR_BOX + 1
                rts
+               sec
                rts

; In car.axis_move, once lead has found no wall: C set if the move runs the player's car into a traffic car,
; which is then in X. Uses lead's along, across, mo, mn and oth.
bump            lda n_close
                bne +
                clc
                rts
+               lda #0
                sta dh                  ; which of the list
bump_each       ldy dh
                ldx close_by,y
                lda face,x              ; how far it reaches along the axis moving and across it, by how it lies: a
                clc                     ; wreck may be sliding sideways
                adc #2
                lsr
                lsr
                ldy car.pos_off
                beq +
                eor #1
+               and #1
                tay
                lda reach_a,y
                sta want
                lda reach_c,y
                sta old
                ldy car.pos_off         ; its centre on the axis moving (ka), and across (kc)
                beq +
                lda pl + N1,x
                sta ka
                lda pl,x
                sta kc
                jmp ++
+               lda pl,x
                sta ka
                lda pl + N1,x
                sta kc
+               sec                     ; nearer? (8 bits are enough this near)
                lda ka
                sbc car.mo              ; from where the player's car is ...
                jsr abs8
                sta ix
                sec
                lda ka
                sbc car.mn
                sta dl                  ; ... and from where it goes
                jsr abs8
                cmp ix
                bcs bump_next
                sec
                lda kc
                sbc car.oth
                sta iy                  ; across
                ldy #2
-               lda dl                  ; any of the three boxes touching?
                sec
                sbc car.along,y
                jsr abs8
                cmp want                ; (the reach + 1)
                bcs +
                lda iy
                sec
                sbc car.across,y
                jsr abs8
                cmp old
                bcc bumped
+               dey
                bpl -
bump_next       inc dh
                lda dh
                cmp n_close
                beq +
                jmp bump_each
+                clc
                rts
bumped          sec
                rts

abs8            bpl +
                eor #$ff
                clc
                adc #1
+               rts

reach_a         .byte 4 + BOX_LONG + 1, 4 + BOX_SHORT + 1       ; lying along the axis moving, or across it, + 1
reach_c         .byte 4 + BOX_SHORT + 1, 4 + BOX_LONG + 1

; The player's car has run into car X, moving along vel_off. If that was hard, it is a wreck and slides the way it was
; hit, and harder still it is a crime. Out: car.mv = v, for car.spin_hit, and knocked, for how car.axis_move leaves the
; player's car.
hit             ldy car.vel_off
                jsr how_fast
                lda t0
                cmp #<HARD
                lda t1
                sbc #>HARD
                lda #0
                rol
                sta knocked
                beq soft
                ldy #1                  ; Y: the heat for ramming it, in halves, by who is in it: none ...
                lda wreck,x
                bne +
                ldy #2 * 2              ; ... a driver ...
                lda police.cop,x
                beq +
                ldy #2 * 9              ; ... or an officer
+               jsr damage.off_lane
                lda car.vel_off         ; the way it was hit: bit 0 down, bit 1 west or north
                lsr
                bit car.mv + 1
                bpl +
                ora #2
+               sta dir,x
                lda t0                  ; harder still: a crime
                cmp #<RAM
                lda t1
                sbc #>RAM
                bcs +
                ldy #0
+               tya
                pha
                jsr damage.crash        ; (and what it does to both)
                jsr push
                stx i                   ; (and nowhere, if a wall is next)
                txa
                tay
                jsr slide
                pla
                beq soft
                jmp status.add_heat
soft            rts

; car.mv = the speed of the player's car on axis Y (0 across, 2 down), and t1:t0 = |car.mv|. X, Y kept.
how_fast        lda car.vel_x,y
                sta car.mv
                sta t0
                lda car.vel_x + 1,y
                sta car.mv + 1
                bpl +
                lda #0
                sec
                sbc t0
                sta t0
                lda #0
                sbc car.vel_x + 1,y
+               sta t1
                rts

; How fast car X slides off, hit at t1:t0, by its weight against the player's car's, which is a sports car's (0.85).
; The design gives it 1.3 * 0.85 / (0.85 + its own) of that; sp is half the pixels a frame, so half as much, in shifts:
;   an ordinary car   (1)     0.30    1/4 + 1/16
;   a police car      (1.1)   0.28    1/4 + 1/32
;   the job's limo    (1.5)   0.24    1/4
push            lda t1                  ; from 4 pixels a frame, all sp can hold
                cmp #4
                bcs fastest
                lsr
                ror t0
                lsr
                ror t0
                lda t0
                lsr
                lsr
                ldy police.cop,x
                bne +
                ldy police.patrol,x
                beq ++
+               lsr
+               cpx jobs.limo
                bne +
                lda #0
+               clc
                adc t0
                bcc +
fastest         lda #$ff
+               sta sp,x
                rts

; ---------- on the screen ----------
; List the cars on screen for the multiplexer, starting with a different one each frame. Called after the window
; has moved for the next frame. It leaves the window's corner in cx, cy, which honk, people and pickups go on to use
; for theirs.
;
; A car shows if any of its sprite is inside the window, its centre from 11 pixels left of it to 315 right and
; from 10 above, but only while all of its sprite is above the black band under the city: its centre at most 150
; below the window's top. The video chip cannot cut a sprite off part
; way down (switching it off only stops it starting), so it would carry on over the band and the panel; and
; a sprite fetched for the lines below the city takes cycles that the split's timed writes cannot spare. So
; a car going off the bottom of the window goes as its sprite reaches the edge.
show            sec
                lda cam_lo
                sbc #11
                sta cx
                lda cam_hi
                sbc #0
                sta cx + 1
                sec
                lda cam_lo + 1
                sbc #10
                sta cy
                lda cam_hi + 1
                sbc #0
                sta cy + 1
                ldx rot
                stx first
each_shown      lda on,x
                beq not_shown
                sec                     ; down: 0-160 from cy
                lda pl + N1,x
                sbc cy
                tay
                lda ph + N1,x
                sbc cy + 1
                bne not_shown
                cpy #LOWEST + 1
                bcs not_shown
                sec                     ; across: 0-326 from cx
                lda pl,x
                sbc cx
                sta t0
                lda ph,x
                sbc cx + 1
                beq +
                cmp #1
                bne not_shown
                lda t0
                cmp #326 - 256 + 1
                bcs not_shown
                lda #1
+               sta t1
                tya                     ; listed: y and x as the sprite registers want them, with the sprite's
                ldy sprites.n           ; top left corner 10 lines and 12 pixels from the car's centre, the
                clc                     ; window starting at line 55 and pixel 31, and a sprite showing from
                adc #55 - 10 - 1 - 10   ; the line after its y
                sta sprites.u_y,y
                lda t0
                adc #31 - 12 - 11       ; (the carry is clear)
                sta sprites.u_xl,y
                lda t1
                adc #0
                sta sprites.u_xh,y
                lda face,x
                adc #CAR_SPRITE         ; (the carry is clear)
                sta sprites.u_p,y
shade_at        jsr SHADE               ; its colour, or how far down it is (police.lit_shade with heat)
                sta sprites.u_c,y
                inc sprites.n
not_shown       inx
                cpx #SLOTS
                bcc +
                ldx #0
+               cpx first
                bne each_shown
                inx                     ; next frame, from the next one
                cpx #SLOTS
                bcc +
                ldx #0
+               stx rot
                rts

; ---------- the grid's tables ----------
mod12           .byte range(98) % 12    ; tile % 12: where in a block of the grid it is

; A = X = A / 12 (A a tile, under 128): which block of the grid. Keeps Y.
div12           ldx #$ff
                sec
-               inx
                sbc #12
                bcs -
                txa
                rts
road_lo         .byte <(range(9) * 192) ; where each road starts
road_hi         .byte >(range(9) * 192)
aim             .byte 0, 4, 8, 12       ; the picture for each direction
koff            .char -1, 0, 1, 0
edge            .byte 8, 8, 0, 0        ; the crossing at the city's edge, by direction (enter)
lanes_colours   .segment                ; (a macro whose labels are traffic's own)
lanes           .byte 24, 8, 8, 24      ; each direction's lane, from the road's edge
colours         .byte PURPLE, GREEN, ORANGE, LIGHT_RED, LIGHT_GREEN, LIGHT_BLUE, CYAN, YELLOW
                .endm
.if C128 != 0                           ; (Sleazeburg128: TOP_CODE is five bytes shorter, for the MMU)
                .section radio_data     ; (where there is room: main.asm)
                #lanes_colours
                .send
.else
                #lanes_colours
.endif

                .bend
