; SPDX-License-Identifier: GPL-2.0-or-later
; The player's car: how it handles, along the lines of the browser game's, what walls and other cars do to it, and
; its sprite.
;
; Once a frame, while the player is in the car, foot.update calls update with the joystick (on Sleazeburg128
; through radio.drive, dial.asm), and foot.show calls show, once the window has moved. The water, the police, the
; passers-by, the bullets and the player on foot ask here too what is under a point or in the way (kind_at, tile_of,
; row_check, survey).
;
; The idea is the browser game's, with frames for seconds. The car has a velocity and a direction, and the two need
; not agree. Each frame the velocity is split into a forward and a sideways part along the car. The car steers. The
; throttle, brake, handbrake, drag and coasting push the forward part, and the tyres' grip wears the sideways part
; down: that is what makes the car slide when it turns fast. Then the car moves one axis at a time, and an axis that
; would put it into a wall bounces back at a quarter of the speed.
;
; The two parts' changes are put back into the velocity, rather than the whole velocity rebuilt from them, so the
; rounding of the sine table never makes the car speed up or slow down by itself.
;
; Steering is faster the faster the car goes, up to a limit, and never sharper than the tyres hold: the turn asks
; them for the speed times it sideways, so it is kept to grip / speed, which holds only the fastest, above 3.2
; pixels a frame on the road.
;
; To read it, start at update, which calls the rest in the order they stand here:
;
;   One frame          update, here
;   The direction      trig
;   Steering           steer, way, hold_turn, settle
;   The engine         engine, drag
;   The tyres          tyres, grip_of, and less_6, less_7, shrink_nf, shrink_nl
;   Moving             move_x, move_y, spin_hit
;   Walls              lead, survey, hits, box, row_check, kind_at
;   Multiplying        mul_c, mul_s, init
;   Tables             sine, axis_x, axis_y
;   Its sprite         show
;   At start           place
;
; Units. Position in 1/256 pixel (three bytes: fraction, then the pixel as 16 bits). Velocity in 1/256
; pixel a frame, signed. Direction as 1/65536 of a turn, the high byte being the 256 directions the tables
; know: 0 is east, 64 south (the screen's y grows downwards), so angles go clockwise on screen.
;
; Unlike the browser game: in a frame that works out colour memory (`busy`) there is no time for the handling
; (#233). The car neither steers nor settles onto a line, and the sideways part is left as it is (the grip is still
; looked up, for the spin). `owed` says so, and the next frame turns twice as far, settles twice its step and wears
; the sideways part down twice. Flat out the screen moves every other frame, so there the car handles in steps of
; two frames.
;
; tests/e2e/car-model.mjs does the same sums in JavaScript, and the tests hold the two to each other exactly.

; ---------- its numbers ----------
; Per frame at 50 frames a second, from the browser game's sports car. Acceleration 18 is its 180 pixels a second a
; second. The top speed is 4 pixels a frame, as fast as the screen can scroll; the browser's is 4.3. On grass the
; grip is about half (grip_of). Drag takes 1/128 of the speed a frame, and on grass 1/64 more (the design's 0.8 of
; it a second): there the car gets up to 3 pixels a frame at most.
WALL            = 1                     ; tile kinds, from tools/assets.mjs
GRASS           = 2
ACCEL           = 18
BRAKE           = 40
REVERSE         = 11
HANDBRAKE       = 22
COAST           = 5
TOP             = 1024
TOP_BACK        = 410
BRAKING         = 26                    ; forward faster than this, and down means brake, not reverse
GRIP            = 50
GRIP_BRAKING    = 30
GRIP_HAND       = 14
TURN_SPEED      = 280                   ; steering is fastest from this forward speed up
SETTLE_NEAR     = $0800                 ; settling (settle): within this of one of the eight ways (0.196 rad), ...
SETTLE_SLOW     = 58                    ; ... at a steering rate (2m + m / 4) of this or more: faster than 5 px/s,
SETTLE_LEAST    = 17                    ; ... it turns |off| / 16 a frame (3 times |off| a second), no less than
SETTLE_MOST     = 104                   ; 0.08 rad/s and no more than 0.5 or the steering's rate
EDGE            = 8                     ; how near the edge of the city the centre can go, in pixels, west and north
FAR_EDGE        = 11                    ; and east and south: the sprite's 21 lines must not reach the black band
                                        ; under the city (the player on foot: foot.SOUTH), so the same both ways

car             .block

; ---------- what is remembered ----------
                .section zp
pos_x           .byte ?, ?, ?           ; fraction, pixel low, pixel high
pos_y           .byte ?, ?, ?
vel_x           .word ?
vel_y           .word ?
angle           .word ?                 ; fraction, direction
inside          .byte ?                 ; 1: look whether the car is inside a wall; 0: it is known not to be
colour          .byte ?                 ; its sprite's colour
thr             .byte ?                 ; 1 accelerate, $ff brake or reverse, 0 neither
turn            .byte ?                 ; 1 clockwise, $ff anticlockwise
hand            .byte ?                 ; 1 handbrake
cs              .word ?                 ; cosine and sine of the direction, 256 for 1
sn              .word ?
fwd             .word ?
lat             .word ?
nf              .word ?
nl              .word ?
mv              .word ?                 ; mul_c, mul_s: scratch (|v|); traffic.hit: v, for spin_hit
mr              .word ?
msign           .byte ?
ta              .byte ?
tb              .byte ?
prod            .word ?
sum             .word ?
px              .word ?                 ; hits: the centre and direction to try
py              .word ?
dir             .byte ?
                                        ; qx to mp: written before they are read, wherever they are used, as the
qx              .word ?                 ; paint shop's arrow works there too (pickups.asm)
qy              .word ?
t16             .word ?
tx0             .byte ?
tx1             .byte ?
ty0             .byte ?
ty1             .byte ?
mp              .word ?
kinds           = qx                    ; survey: a mark for each tile kind, 0-4 (tools/assets.mjs, KIND_OF),
                .cerror t16 != kinds + 4 ; on qx to t16 (no caller of it keeps anything there across it)
size_lo         .byte ?, ?, ?           ; |cs| and |sn|, low bytes at 0 and 2 (as cs and sn are) ...
size_hi         .byte ?, ?, ?           ; ... and high bytes (1 for 256)
sign_of         .byte ?, ?, ?           ; and their signs
nx              .byte ?, ?, ?
d16             .byte ?
held_grip       .byte ?
owed            .byte ?                 ; 1: the last frame had no steering or tyres (colour memory): twice now
ground          .byte ?                 ; the kind of tile under the car's middle this frame
open_col        .byte ?                 ; survey: the tile last asked about, and whether it is walled
open_row        .byte ?
open_walled     .byte ?                 ; (bit 0 a wall near, bit 1 water)
other_col       .byte ?                 ; and the tile asked about before that
other_row       .byte ?
other_walled    .byte ?
pos_off         .byte ?                 ; axis_move: 0 or 3 into pos_x, and 0 or 2 into vel_x
vel_off         .byte ?
along           .byte ?, ?, ?           ; lead: the three points' offsets along the moving axis ...
across          .byte ?, ?, ?           ; ... and across it: middle, back, front
mo              .word ?
mn              .word ?
oth             .word ?
reach           .byte ?
point           .byte ?
moves           .byte ?
                .send

; ---------- 16-bit sums ----------
mov16           .macro from, to
                lda \from
                sta \to
                lda \from + 1
                sta \to + 1
                .endm
neg16           .macro v
                sec
                lda #0
                sbc \v
                sta \v
                lda #0
                sbc \v + 1
                sta \v + 1
                .endm
add16           .macro a, b, to
                clc
                lda \a
                adc \b
                sta \to
                lda \a + 1
                adc \b + 1
                sta \to + 1
                .endm
sub16           .macro a, b, to
                sec
                lda \a
                sbc \b
                sta \to
                lda \a + 1
                sbc \b + 1
                sta \to + 1
                .endm
asr16           .macro v                ; arithmetic shift right: rounds down, as JavaScript's >> does
                lda \v + 1
                cmp #$80
                ror \v + 1
                ror \v
                .endm
mul             .macro v, s, to         ; to = v * s / 256, rounded towards 0, for s = cs or sn
                ldx \v
                lda \v + 1
.if \s == cs
                jsr mul_c
.else
                jsr mul_s
.endif
.if \to != mr
                #mov16 mr, \to
.endif
                .endm


; ---------- one frame ----------
; One frame of driving. In: A = joystick bits. It leaves the car where the frame puts it; show makes that seen.
update          tay
                and #JOY_UP | JOY_DOWN  ; thr: 1 up, $ff down, 0 neither or both (stick)
                tax
                lda stick,x
                sta thr
                tya
                lsr
                lsr
                and #(JOY_LEFT | JOY_RIGHT) >> 2
                eor #3                  ; turn: $ff left, 1 right (stick's ways the other way round)
                tax
                lda stick,x
                sta turn
                tya
                and #JOY_FIRE
                sta hand
                jsr here                ; what it is on, for the grip and the drag (hits leaves px, py)
                lda inside              ; put inside a wall: free to move until it is out
                beq +
                lda angle + 1
                sta dir
                jsr hits
                lda #0
                rol
                sta inside
+               jsr kind_at
                sta ground
                lda #0                  ; the grip: not worked out yet this frame
                sta held_grip
                sta fwd_set
                lda busy                ; steering: not in a frame of colour memory, twice in the next (owed)
                bne +
                jsr steer
+               jsr trig
                lda fwd_set             ; forward = vx cos + vy sin: as steer worked it out, if the direction
                beq +                   ; is still the one it was for
                lda fwd_dir
                cmp angle + 1
                bne +
                #mov16 fwd0, fwd
                jmp ++
+               #mul vel_x, cs, fwd
                #mul vel_y, sn, mr
                #add16 fwd, mr, fwd
+
.if C128 != 0
                jsr radio.engine        ; (engine, and anti-theft: dial.asm)
.else
                jsr engine
.endif
                jsr tyres               ; (the sideways speed, and its change into the velocity)
                #sub16 nf, fwd, nf      ; the change ...
                lda nf                  ; ... back into the velocity (what is multiplied by 0 adds nothing):
                ora nf + 1              ; vx += dF cos, vy += dF sin
                beq +
                #mul nf, cs, mr
                #add16 vel_x, mr, vel_x
                #mul nf, sn, mr
                #add16 vel_y, mr, vel_y
+
                lda spin                ; spinning after a crash (spin_hit): the tyres slow it by the grip,
                beq still               ; d = (grip + 4) / 8 a frame (the design's grip / 80 rad/s^2), and it
                lda held_grip           ; turns the car by 4 * spin, unless that would swing it into a wall
                lsr
                lsr
                lsr
                adc #0
                eor #$ff
                sec
                adc spin
                bcs +
                lda #0
+               sta spin
                ldx #0
                stx fwd + 1
                asl
                rol fwd + 1
                asl
                rol fwd + 1
                sta fwd
                lda spin_way
                jsr way
still           jsr traffic.nearby      ; the traffic it could run into
                jsr move_x
                jmp move_y

; What update keeps from frame to frame outside zero page, and its table for the stick.
                .section tile_room3     ; (where there is room: main.asm)
spin            .byte 0                 ; spinning: 4 * spin angle units a frame ...
spin_way        .byte 0                 ; ... anticlockwise if bit 7 is set
stick           .char 0, 1, -1, 0       ; update: thr from up and down, turn from left and right
                .send

; px, py = the car's centre in pixels.
here            #mov16 pos_x + 1, px
                #mov16 pos_y + 1, py
                rts

; ---------- the direction ----------
trig_dir        .byte 0                 ; trig: the direction cs, sn and the tables are set for ...
trig_set        .byte 0                 ; ... if this is 1
fwd_dir         .byte 0                 ; steer: the direction it worked out the forward speed for ...
fwd_set         .byte 0                 ; ... if this is 1 (this frame only) ...
fwd0            .word 0                 ; ... and that speed

; cs, sn for the car's direction, and what multiplying by them needs: their sizes (0-256) and signs, and the
; addresses in mul_c and mul_s, which it writes into their code (see the multiplying, below). Nearly everything here
; multiplies by the same two numbers, so that is done once for a direction, and not at all while it stays the same.
trig            ldx angle + 1
                lda trig_set            ; set for this direction already
                beq +
                cpx trig_dir
                bne +
                rts
+               stx trig_dir
                lda #1
                sta trig_set
                jsr sine                ; (X kept)
                sta sn
                sty sn + 1
                txa                     ; cos = sin a quarter turn on
                clc
                adc #64
                tax
                jsr sine
                sta cs
                sty cs + 1
                ldx #2
-               lda cs + 1,x            ; sign: $00 or $ff
                sta sign_of,x
                bpl +
                sec
                lda #0
                sbc cs,x
                sta size_lo,x
                lda #0
                sbc cs + 1,x
                sta size_hi,x
                bpl ++                  ; (always: 0 or 1)
+               lda cs,x
                sta size_lo,x
                lda cs + 1,x
                sta size_hi,x
+               dex
                dex
                bpl -
                .cerror sn - cs != 2, "trig expects sn two bytes after cs"
                lda size_lo             ; and the multiplications' table, moved along by |cs| and |sn| ...
                sta mul_c.p1 + 1
                sta mul_c.p3 + 1
                sta mul_c.p5 + 1
                sta mul_c.p7 + 1
                lda #0                  ; ... and back by them (into the page before, but for 0)
                sec
                sbc size_lo
                sta mul_c.p2 + 1
                sta mul_c.p4 + 1
                sta mul_c.p6 + 1
                sta mul_c.p8 + 1
                lda #>SQUARES - 1       ; (the carry is set for 0)
                adc #0
                sta mul_c.p2 + 2
                sta mul_c.p6 + 2
                adc #(>SQUARES_HI) - (>SQUARES) ; (the carry is clear)
                sta mul_c.p4 + 2
                sta mul_c.p8 + 2
                lda size_lo + 2
                sta mul_s.p1 + 1
                sta mul_s.p3 + 1
                sta mul_s.p5 + 1
                sta mul_s.p7 + 1
                lda #0
                sec
                sbc size_lo + 2
                sta mul_s.p2 + 1
                sta mul_s.p4 + 1
                sta mul_s.p6 + 1
                sta mul_s.p8 + 1
                lda #>SQUARES - 1
                adc #0
                sta mul_s.p2 + 2
                sta mul_s.p6 + 2
                adc #(>SQUARES_HI) - (>SQUARES)
                sta mul_s.p4 + 2
                sta mul_s.p8 + 2
                rts

; ---------- steering ----------
; Turn by up to 2.46 directions a frame, scaled down below TURN_SPEED forward, a quarter more on the handbrake, and
; the other way round when going backwards. With the wheel straight, settle instead. update does not call it in a
; frame of colour memory. It leaves the forward speed it worked out in fwd0, for update to use again.
steer           lda turn
                bne +
                lda angle + 1           ; the wheel straight: off the eight ways it may settle (settle)
                and #$1f
                ora angle
                bne +
steer_done      rts
+               jsr trig
                #mul vel_x, cs, fwd     ; the forward speed before turning
                #mul vel_y, sn, mr
                #add16 fwd, mr, fwd
                #mov16 fwd, fwd0        ; (for update, if the direction stays the same)
                lda angle + 1
                sta fwd_dir
                lda #1
                sta fwd_set
                lda fwd
                ora fwd + 1
                beq steer_done          ; standing still: no turning
                jsr grip_of             ; what the tyres hold, from the speed before turning, as the design
                lda fwd + 1             ; m = min(|fwd|, TURN_SPEED)
                php                     ; N: going backwards
                bpl +
                #neg16 fwd
+               lda fwd + 1             ; the speed in sixteenths of a pixel a frame, at most 64, for the limit
                cmp #4
                bcc +
                lda #64
                bne ++
+               asl
                asl
                asl
                asl
                sta tb
                lda fwd
                lsr
                lsr
                lsr
                lsr
                ora tb
+               pha
                lda fwd
                cmp #<TURN_SPEED
                lda fwd + 1
                sbc #>TURN_SPEED
                bcc +
                lda #<TURN_SPEED
                sta fwd
                lda #>TURN_SPEED
                sta fwd + 1
+               lda fwd + 1             ; rate = 2m + m / 4 (m / 4 is at most 70: one byte)
                lsr
                lda fwd
                ror
                lsr
                sta mr
                asl fwd
                rol fwd + 1
                lda fwd
                clc
                adc mr
                sta fwd
                bcc +
                inc fwd + 1
+               pla
                ldx turn
                bne +
                jmp settle
+               ldx hand                ; handbrake: a quarter more, and no limit
                bne +
                ldx held_grip           ; else never sharper than the tyres hold: at full grip that can only
                cpx #GRIP               ; be from 52 sixteenths up (and this is the busiest part of the
                bne hold                ; busiest frames)
                cmp #52
                bcc ++
hold            jsr hold_turn
                jmp ++
+               #mov16 fwd, mr
                lsr mr + 1
                ror mr
                lsr mr + 1
                ror mr
                #add16 fwd, mr, fwd
+               lda owed                ; twice the turn after a frame of colour memory, which had none
                beq +
                asl fwd
                rol fwd + 1
+               lda turn                ; which way: the stick's, the other way when going backwards
                plp
                bpl way
                eor #$fe                ; 1 and $ff swap
; Turn by fwd, anticlockwise if A is negative; update turns a spinning car by this too. A turn that would put the car
; into a wall is refused. So is one in a frame of colour memory that would turn the car's picture a step, which is
; when the walls have to be looked at: only a spin asks for one there, and it goes on in the next frame.
way             ora #0
                bpl +
                #neg16 fwd
+               #add16 angle, fwd, nf   ; the new direction, tried
                lda inside
                bne take
                lda nf + 1              ; same sprite direction: the same shape in the same place, still clear
                clc
                adc #8
                sta tb
                lda angle + 1
                clc
                adc #8
                eor tb
                and #$f0
                beq take
                lda busy                ; a frame of colour memory has no time to look: the picture turns a
                bne no_turn             ; step in the next frame instead (a fiftieth of a second later)
                jsr here
                lda nf + 1
                sta dir
                jsr hits
                bcc take
                lda #0                  ; a spin that would swing the car into a wall stops (and so does one
                sta spin                ; when the steering would: the car is against the wall)
no_turn         rts
take            #mov16 nf, angle
                rts

                .section car_extra
; The limit on a turn (steer): fwd, the rate, no more than the tyres hold. In: A = the speed in sixteenths of a pixel
; a frame, 0-64; held_grip. Turning at a rate asks the tyres for the speed times it sideways, so
; rate <= grip * 10430 / speed (10430 = 65536 / 2 pi: a radian in the angle's units). With the speed in sixteenths,
; by the table: rate <= grip * most_turn[A] / 4.
hold_turn       tax                     ; nf = grip * most_turn, by quarter squares (see init):
                lda most_turn,x         ; (t + g)^2 / 4 - (t - g)^2 / 4
                sta mr
                clc
                adc held_grip
                tax
                bcs +
                lda SQUARES,x
                sta nf
                lda SQUARES_HI,x
                sta nf + 1
                bpl ++                  ; (always: under 255 * 255 / 4)
+               lda SQUARES + 256,x
                sta nf
                lda SQUARES_HI + 256,x
                sta nf + 1
+               lda mr
                sec
                sbc held_grip
                bcs +
                eor #$ff
                adc #1
+               tax
                sec
                lda nf
                sbc SQUARES,x
                sta nf
                lda nf + 1
                sbc SQUARES_HI,x
                sta nf + 1
                lsr nf + 1              ; / 4
                ror nf
                lsr nf + 1
                ror nf
                lda nf                  ; rate = min(rate, that)
                cmp fwd
                lda nf + 1
                sbc fwd + 1
                bcs +
                #mov16 nf, fwd
+               rts
; 4 * 10430 / the middle of each sixteenth, no more than 255 (which never limits: the turn is slower there).
most_turn
.for n = 0, n < 65, n += 1
                .byte 4 * 10430.378 / (16 * n + 8) + 0.5 > 255 ? 255 : int(4 * 10430.378 / (16 * n + 8) + 0.5)
.next
                .send

; The wheel straight, from steer (which has put fwd at the steering's rate for the speed, 2m + m / 4, and left which
; way the car is going on the stack). A car let go a little off a street's line would drift across the street. So
; within SETTLE_NEAR of one of the eight ways (the axes and the diagonals), not on the handbrake and faster than
; 5 px/s, it eases onto the way and then keeps to it (the design's "Settling on a straight line"). The sprite's
; direction stays the way's all the while, as SETTLE_NEAR is half a step, so the turn is always clear of walls.
; Only the player's car settles: the police drive the lanes here.
settle          plp                     ; (which way it is going: not wanted)
                lda hand                ; (and not while it spins)
                ora spin
                bne settled
                lda fwd + 1             ; the most: the steering's rate, at most SETTLE_MOST
                bne +
                lda fwd
                cmp #SETTLE_SLOW
                bcc settled
                cmp #SETTLE_MOST
                bcc ++
+               lda #SETTLE_MOST
+               sta tb
                lda angle + 1           ; nl = how far off: r, the angle past the way below, if under half way,
                and #$1f
                cmp #$10
                bcs +
                sta nl + 1
                lda angle
                sta nl
                bcc ++
+               sta nl + 1              ; else $2000 - r, to the way above
                sec
                lda #0
                sbc angle
                sta nl
                lda #$20
                sbc nl + 1
                sta nl + 1
+               lda nl + 1
                cmp #>SETTLE_NEAR
                bcs settled
                asl                     ; the rate: nl / 16, from SETTLE_LEAST to the most
                asl
                asl
                asl
                sta lat
                lda nl
                lsr
                lsr
                lsr
                lsr
                ora lat
                cmp #SETTLE_LEAST
                bcs +
                lda #SETTLE_LEAST
+               cmp tb
                bcc +
                lda tb
+               ldx owed                ; twice after a frame of colour memory (at most 208)
                beq +
                asl
+               ldx nl + 1              ; or the rest of the way, if no more
                bne +
                cmp nl
                bcc +
                lda nl
+               sta fwd
                lda #0
                sta fwd + 1
                lda angle + 1           ; below the way: back (A negative), with the turns (way)
                and #$10
                sec
                sbc #1
                jmp way
settled         rts

; ---------- the engine ----------
; nf = the forward speed fwd after the engine, brakes and drag, by thr and hand: at most TOP forwards and TOP_BACK
; backwards, less in the water. drag is the same from the drag on, for nf; Sleazeburg128's brakes come in there too
; (dial.asm).
engine          #mov16 fwd, nf
                lda thr
                beq coasting
                bmi down
                ldy water.wet           ; accelerate: less in the water
                clc
                lda nf
                adc water.accel,y
                sta nf
                bcc drag
                inc nf + 1
                jmp drag
down            lda fwd + 1             ; brake while going forward faster than BRAKING, else reverse
                bmi do_reverse
                bne do_brake
                lda fwd
                cmp #BRAKING + 1
                bcc do_reverse
do_brake        sec
                lda nf
                sbc #BRAKE
                sta nf
                bcs drag
                bcc borrow
do_reverse      sec
                lda nf
                sbc #REVERSE
                sta nf
                bcs drag
borrow          dec nf + 1
coasting
drag            lda hand
                beq +
                ldx #HANDBRAKE
                jsr shrink_nf
+               ldx #0                  ; nf -= nf >> 7
                jsr less_7
                lda thr
                bne +
                ldx #COAST
                jsr shrink_nf
+               jsr water.drag          ; and more drag in the water
                lda ground              ; and on grass, hard going: nf -= nf >> 6, the design's 0.8 of the
                cmp #GRASS              ; speed a second
                bne +
                ldx #0
                jsr less_6
+
                ldy water.wet           ; no faster than TOP forwards or TOP_BACK backwards, less in the water
                lda nf + 1
                bmi backwards
                lda water.top_lo,y
                cmp nf
                lda water.top_hi,y
                sbc nf + 1
                bcs limited             ; top >= nf
                lda water.top_lo,y
                sta nf
                lda water.top_hi,y
                sta nf + 1
                rts
backwards       lda nf
                cmp water.back_lo,y
                lda nf + 1
                sbc water.back_hi,y
                bcs limited             ; both negative: an unsigned compare will do
                lda water.back_lo,y
                sta nf
                lda water.back_hi,y
                sta nf + 1
limited         rts

; ---------- the tyres ----------
; The sideways speed (lat) after the tyres' grip (nl): towards 0 by the grip, then 1/64 less; and the change goes
; into the velocity. Not in a frame of colour memory, but twice in the next (owed), as steer turns.
tyres           lda held_grip           ; (worked out already if the car turned)
                bne +
                jsr grip_of             ; (the spin wants it in every frame)
+               lda busy
                beq +
                sta owed
                rts
+               #mul vel_y, cs, lat     ; sideways = vy cos - vx sin
                #mul vel_x, sn, mr
                #sub16 lat, mr, lat
                #mov16 lat, nl
-               ldx held_grip
                jsr shrink_nl
                ldx #nl - nf            ; nl -= nl >> 6
                jsr less_6
                lsr owed                ; once more if owed (and paid)
                bcs -
                #sub16 nl, lat, nl      ; the change ...
                lda nl                  ; ... into the velocity: vx -= dL sin, vy += dL cos
                ora nl + 1
                beq +
                #mul nl, sn, mr
                #sub16 vel_x, mr, vel_x
                #mul nl, cs, mr
                #add16 vel_y, mr, vel_y
+               rts

                .section top_low        ; (where there is room, below $ff00: waiting.asm)
; held_grip = what the tyres hold sideways now, for the forward speed in fwd: less on the handbrake, braking,
; on grass and in the water.
grip_of         ldx #GRIP
                lda hand
                beq not_hand
                ldx #GRIP_HAND
                bne gripped
not_hand        lda thr                 ; braking: down, going forward faster than BRAKING
                bpl gripped
                lda fwd + 1
                bmi gripped
                bne is_braking
                lda fwd
                cmp #BRAKING + 1
                bcc gripped
is_braking      ldx #GRIP_BRAKING
gripped         stx held_grip
                lda ground              ; on grass: 9/16 of it
                cmp #GRASS
                bne grip_set
                lda #GRIP * 9 / 16      ; (X: held_grip)
                cpx #GRIP
                beq on_grass
                lda #GRIP_BRAKING * 9 / 16
                cpx #GRIP_BRAKING
                beq on_grass
                lda #GRIP_HAND * 9 / 16
on_grass        sta held_grip
grip_set        jmp water.grip          ; and less in the water

                .send

; What wears a speed down by a share of itself: nf (X = 0) or nl (X = nl - nf) -= itself >> 7 (less_7), or >> 6
; (less_6), the shift keeping the sign. Shifting left is quicker: v as 24 bits, shifted left 8 - n times, the top
; two bytes kept.
less_6          ldy #2
                .byte $2c               ; (bit: skips the next)
less_7          ldy #1
                lda #0
                sta mr + 1
                lda nf + 1,x
                bpl +
                dec mr + 1
+               sta mr
                lda nf,x
-               asl
                rol mr
                rol mr + 1
                dey
                bne -
                sec
                lda nf,x
                sbc mr
                sta nf,x
                lda nf + 1,x
                sbc mr + 1
                sta nf + 1,x
                rts
                .cerror nl != nf + 2

; What wears a speed down by an amount: nf (shrink_nf) or nl (shrink_nl) towards 0 by X, no further.
shrink_nf       stx tb
                lda nf + 1
                bmi neg_nf
                bne +
                lda nf
                cmp tb
                bcc zero_nf
+               sec
                lda nf
                sbc tb
                sta nf
                bcs +
                dec nf + 1
+               rts
neg_nf          cmp #$ff
                bne +
                lda nf
                beq +                   ; -256 and below
                clc
                adc tb
                bcs zero_nf
+               clc
                lda nf
                adc tb
                sta nf
                bcc +
                inc nf + 1
+               rts
zero_nf         lda #0
                sta nf
                sta nf + 1
                rts

shrink_nl       stx tb
                lda nl + 1
                bmi neg_nl
                bne +
                lda nl
                cmp tb
                bcc zero_nl
+               sec
                lda nl
                sbc tb
                sta nl
                bcs +
                dec nl + 1
+               rts
neg_nl          cmp #$ff
                bne +
                lda nl
                beq +
                clc
                adc tb
                bcs zero_nl
+               clc
                lda nl
                adc tb
                sta nl
                bcc +
                inc nl + 1
+               rts
zero_nl         lda #0
                sta nl
                sta nl + 1
                rts

; ---------- moving ----------
; Move across by vel_x, or down by vel_y; into a wall or a traffic car the car bounces back instead, at a quarter of
; the speed. A traffic car hit hard goes off ahead of it (traffic.hit), and it goes on at a quarter of the speed: the
; design's share of the push, for a sports car, leaves it 0.30 of its speed after an ordinary car, 0.27 after a police
; car and 0.17 after the limo. One axis at a time, so a car that meets a wall at a slant goes on along it.
move_x          ldx #0                  ; X: the position's offset from pos_x
                ldy #0                  ; Y: the velocity's offset from vel_x
                beq axis_move           ; (always)
move_y          ldx #3
                ldy #2
                .cerror pos_y - pos_x != 3 || vel_y - vel_x != 2, "axis_move expects this layout"
axis_move       stx pos_off
                sty vel_off
                clc
                lda pos_x,x
                adc vel_x,y
                sta nx
                lda pos_x + 1,x
                adc vel_x + 1,y
                sta nx + 1
                lda vel_x + 1,y         ; sign extended
                and #$80
                beq +
                lda #$ff
+               adc pos_x + 2,x
                sta nx + 2
                lda inside              ; inside a wall: anywhere goes
                bne go
                lda nx + 1              ; the same pixel: still clear
                cmp pos_x + 1,x
                bne look
                lda nx + 2
                cmp pos_x + 2,x
                beq go
look            jsr lead
                bcs bounce
                jsr traffic.bump        ; no wall: a traffic car?
                bcc go
                jsr spin_hit            ; a wreck, if that was hard, and a spin
                jmp quarter
bounce          lda #0                  ; (off a wall)
                sta traffic.knocked
quarter         ldx vel_off             ; bounce: v = -(v >> 2), or on after a car hit hard: v >> 2
                ldy #2
-               lda vel_x + 1,x
                cmp #$80
                ror vel_x + 1,x
                ror vel_x,x
                dey
                bne -
                lda traffic.knocked
                bne kept
                sec
                lda #0
                sbc vel_x,x
                sta vel_x,x
                lda #0
                sbc vel_x + 1,x
                sta vel_x + 1,x
kept            rts
go              ldx pos_off             ; and no nearer the edge than EDGE, or FAR_EDGE
                lda nx
                sta pos_x,x
                lda nx + 2
                bmi low
                lda nx + 1
                cmp #<(MAP_PIXELS - FAR_EDGE)
                lda nx + 2
                sbc #>(MAP_PIXELS - FAR_EDGE)
                bcs high
                lda nx + 1
                cmp #<EDGE
                lda nx + 2
                sbc #>EDGE
                bcc low
                lda nx + 1
                sta pos_x + 1,x
                lda nx + 2
                sta pos_x + 2,x
                rts
low             lda #<EDGE
                ldy #>EDGE
                beq at_edge             ; (always)
high            lda #<(MAP_PIXELS - FAR_EDGE)
                ldy #>(MAP_PIXELS - FAR_EDGE)
at_edge         sta pos_x + 1,x
                sty pos_x + 2,x
                lda #0
                sta pos_x,x
                rts
                .cerror EDGE > 255, "low expects EDGE under 256"

                .section low_more       ; (where there is room)
; The car has run into traffic car X at point Y of the player's (0 the middle, 1 the back, 2 the front), moving along
; pos_off: a wreck if that was hard (traffic.hit), and a spin, by the design's "Spin" (Car against car).
;
; The turn the push gives it is r x dv over 3.5 (L^2 + W^2) / 12, the sedan's 20 by 11 pixels. With r 6 pixels along
; it (axis_x) and dv the bounce's 5/4 of v, that is twice v sin (moving across) or v cos (down) angle units a
; frame (mr = v * s / 256), so spin = |mr| / 2, no more than 255. After a hard knock dv is 3/4 of v, as the car goes on
; at a quarter: |mr| / 4 (0.3 by the sum). Hit in the middle, it hardly turns: none.
spin_hit        tya
                pha
                jsr traffic.hit         ; (and mv = v)
                pla
                beq spun
                eor pos_off             ; which way: clockwise (bit 7 clear) for v s > 0 at the front moving
                pha                     ; across, or at the back moving down; else the other way
                ldx mv
                lda mv + 1
                ldy vel_off
                bne +
                jsr mul_s
                jmp ++
+               jsr mul_c
+               pla
                lsr
                ror
                eor mr + 1
                sta spin_way
                ldx traffic.knocked     ; |mr| / 2, or / 4 after a hard knock: mr shifted (the sign kept), and not
-               lda mr + 1              ; that if negative
                cmp #$80
                ror mr + 1
                ror mr
                dex
                bpl -
                ldx mr + 1
                lda mr
                inx
                beq spin_less
                dex
                beq +
                lda #$ff                ; (512 and more)
                .byte $2c
spin_less       eor #$ff
+               sta spin
spun            rts
                .send

; ---------- walls ----------
; Asked in three ways, from the quickest to the most thorough: survey, whether there is any wall or water near at
; all, which settles it for most of the streets; lead, for a car that is clear now and moves along one axis; and
; hits, for a car anywhere, facing any way.
                .section car_more       ; (from here to kind_at: where there is room, MORE_CODE)
; C set if moving along one axis, from where the car is to nx, runs it into a wall. In: pos_off = 0 across or 3
; down. It leaves along, across, mo, mn and oth for traffic.bump, which looks at the traffic next.
;
; Where the car is now is known to be clear, so only the tiles that the leading edge of each of its three boxes
; moves into need looking at: a box is narrower than a tile, so that is at most one new column (or row) of two
; tiles for each box, and usually none. This gives the same answer as hits for the new place, for far less work.
; Before that, the 3 by 3 tiles round where it is (survey): a move is at most 4.3 pixels, so every point looked at
; is within 14 pixels of its middle now, and if none of those tiles is a wall, none is in the way.
lead            lda angle + 1           ; the three points' offsets: middle, back, front
                clc
                adc #8
                lsr
                lsr
                lsr
                lsr
                tax
                ldy pos_off             ; along the axis moving, and across it
                bne +
                lda axis_x,x
                sta along + 2
                lda axis_y,x
                sta across + 2
                jmp ++
+               lda axis_y,x
                sta along + 2
                lda axis_x,x
                sta across + 2
+               lda along + 2
                eor #$ff
                clc
                adc #1
                sta along + 1
                lda across + 2
                eor #$ff
                clc
                adc #1
                sta across + 1
                lda #0
                sta along
                sta across
                ldx pos_off             ; mo: where the moving axis is now, mn: where it goes, oth: the other
                lda pos_x + 1,x
                sta mo
                lda pos_x + 2,x
                sta mo + 1
                lda nx + 1
                sta mn
                lda nx + 2
                sta mn + 1
                txa
                eor #3
                tax
                lda pos_x + 1,x
                sta oth
                lda pos_x + 2,x
                sta oth + 1
                jsr here                ; (traffic.bump uses all of the above; the walls only what follows)
                jsr survey
                lsr
                bcs +
                rts                     ; (C clear: clear)
+               lda #4                  ; the leading edge: 4 pixels ahead, either way
                sta reach
                lda mn
                cmp mo
                lda mn + 1
                sbc mo + 1
                bcs +
                lda #$fc
                sta reach
+               sec                     ; how far it moves: -4 to 4 pixels, the same for every point
                lda mn
                sbc mo
                sta moves
                ldy #2
next_point      sty point
                lda along,y             ; a new tile only if where the edge is in its tile, moved that far,
                clc                     ; is outside it (and where the car is now is clear, so in the city):
                adc reach               ; the edge's pixel, low byte, is mo + along + reach
                clc
                adc mo
                and #15
                clc
                adc moves
                cmp #16
                bcs +
                jmp next                ; no new tiles for this box
+               lda along,y             ; e0 = mo + along + reach, e1 = mn + along + reach
                clc
                adc reach
                sta t16                 ; (along + reach is from -10 to 10)
                and #$80
                beq +
                lda #$ff
+               sta t16 + 1
                clc
                lda mo
                adc t16
                sta qx
                lda mo + 1
                adc t16 + 1
                sta qx + 1
                clc
                lda mn
                adc t16
                sta qy
                lda mn + 1
                adc t16 + 1
                sta qy + 1
                bpl +
                jmp stopped             ; off the west or north edge
+               lda qy
                ldx qy + 1
                jsr tile_of
                cmp #MAP_SIZE
                bcs stopped             ; off the east or south edge
                sta tx1
                lda qx
                ldx qx + 1
                jsr tile_of
                cmp tx1
                beq next                ; no new tiles for this box
                ldy point               ; the box's extent across: its two tiles
                lda across,y
                sta t16
                and #$80
                beq +
                lda #$ff
+               sta t16 + 1
                clc
                lda oth
                adc t16
                sta qx
                lda oth + 1
                adc t16 + 1
                sta qx + 1
                lda qx                  ; the tile under the point across, and the ones under its edges
                ldx qx + 1
                jsr tile_of
                sta ty0
                sta ty1
                lda qx
                and #15
                cmp #4
                bcs +
                dec ty0
+               cmp #12
                bcc +
                inc ty1
+               lda pos_off             ; look at the new tiles: (tx1, ty0) and (tx1, ty1), or the other way round
                bne down_move
                lda tx1                 ; moving across: column tx1, rows ty0 and ty1
                sta tx0
                ldx ty0
                jsr one_tile
                bcs stopped
                ldx ty1
                jsr one_tile
                bcs stopped
                jmp next
down_move       lda ty0                 ; moving down: row tx1, columns ty0 and ty1
                sta tx0
                ldx tx1
                jsr one_tile
                bcs stopped
                lda ty1
                sta tx0
                ldx tx1
                jsr one_tile
                bcs stopped
next            ldy point
                dey
                bmi +
                jmp next_point
+               clc
                rts
stopped         sec
                rts

; C set if tile tx0 of map row X is a wall.
one_tile        lda video.row_lo,x
                sta mp
                lda video.row_hi,x
                sta mp + 1
                ldy tx0
                lda (mp),y
                tax
                lda tile_kind,x
                cmp #WALL
                beq stopped
                clc
                rts

; What the 3 by 3 tiles round the tile (px, py) is in hold. Out: A bit 0 set if any is a wall, bit 1 if any is
; water, both if they are not all in the city. The answer is kept for the last two tiles asked about (open_col,
; open_row, and other_col, other_row), which are usually the same ones. A new tile reads its 9 from one pointer,
; marking each one's kind in kinds.
city_edge       lda #3                  ; (up here, in reach of the branches below)
                rts
survey          lda px + 1              ; (well inside the city: a high byte of 6 or less)
                cmp #7
                bcs city_edge
                lda py + 1
                cmp #7
                bcs city_edge
                lda px
                ldx px + 1
                jsr tile_of
                sta tx0
                lda py
                ldx py + 1
                jsr tile_of
                sta ty0
                lda tx0                 ; not on the city's edge
                beq city_edge
                cmp #MAP_SIZE - 1
                bcs city_edge
                lda ty0
                beq city_edge
                cmp #MAP_SIZE - 1
                bcs city_edge
                lda tx0
                cmp open_col
                bne +
                lda ty0
                cmp open_row
                bne +
                lda open_walled         ; the same tile: as before
                rts
+               lda tx0                 ; or the one before that (the car's middle before and after a move)
                cmp other_col
                bne +
                lda ty0
                cmp other_row
                bne +
                lda other_walled
                rts
+               lda open_col            ; neither: the last becomes the one before
                sta other_col
                lda open_row
                sta other_row
                lda open_walled
                sta other_walled
                lda tx0
                sta open_col
                lda ty0
                sta open_row
                lda #0                  ; kinds: whether any of the 9 is a wall, and whether any is water
                sta kinds + WALL
                sta kinds + WATER_KIND
                ldx ty0                 ; mp: the tile above it and to the left (the map's rows are MAP_SIZE
                ldy tx0                 ; apart, so the 9 are all within 2 * MAP_SIZE + 2 of it)
                dey
                tya
                clc
                adc video.row_lo - 1,x
                sta mp
                lda video.row_hi - 1,x
                adc #0
                sta mp + 1              ; (C clear)
                ldy #0
-               lda (mp),y              ; a row's three: each marks its kind
                tax
                lda tile_kind,x
                tax
                sta kinds,x             ; (the kind's own number: not 0 for a wall or water)
                iny
                lda (mp),y
                tax
                lda tile_kind,x
                tax
                sta kinds,x
                iny
                lda (mp),y
                tax
                lda tile_kind,x
                tax
                sta kinds,x
                iny
                cpy #2 * MAP_SIZE + 3
                bcs +
                tya                     ; (C clear) the next row
                adc #MAP_SIZE - 3
                tay
                bcc -                   ; (always)
+               lda kinds + WATER_KIND
                and #2
                ora kinds + WALL
                sta open_walled
                rts
                .cerror WALL != 1 || WATER_KIND != 3 || 2 * MAP_SIZE + 2 > 255, "survey expects these"

; C set if the car, centred at (px, py) and facing dir, touches a wall or the edge of the city: three points
; along it (the middle, and 6 pixels to the front and back), each with a 9 by 9 box, as the browser game does.
; Every point of those is within 10 pixels of the middle, so within the 3 by 3 tiles round the middle's tile:
; if none of those is a wall, none touches one, which is what the streets mostly are, and much quicker (survey).
hits            jsr survey              ; C clear if none of those is a wall (and all are in the city)
                lsr
                bcs +
                rts                     ; (C clear: clear)
+               lda dir
                clc
                adc #8
                lsr
                lsr
                lsr
                lsr
                sta d16                 ; the sprite direction, 0-15
                #mov16 px, qx
                #mov16 py, qy
                jsr box
                bcs hit_done
                lda d16                 ; the back: the axis the other way, half a turn on (axis_x and axis_y
                eor #8                  ; are their own negatives there)
                jsr box_at
                bcs hit_done
                lda d16                 ; and the front
box_at          tax                     ; the box 6 pixels along sprite direction A from (px, py)
                clc
                lda px
                adc axis_x,x
                sta qx
                lda axis_x,x            ; sign of the offset, for the high byte
                and #$80
                beq +
                lda #$ff
+               adc px + 1
                sta qx + 1
                clc
                lda py
                adc axis_y,x
                sta qy
                lda axis_y,x
                and #$80
                beq +
                lda #$ff
+               adc py + 1
                sta qy + 1
                jmp box
hit_done        rts

; C set if the 9 by 9 box around (qx, qy) touches a wall or the edge. The box is narrower than a tile, so
; its edges are in the point's own tile or the next one: the one before if the point is less than 4 pixels
; into its tile, the one after if it is more than 11.
box             ldx #2                  ; down (qy: ty0, ty1), then across (qx: tx0, tx1)
                .cerror qy != qx + 2 || ty0 != tx0 + 2 || ty1 != tx1 + 2, "box expects these two bytes apart"
-               lda qx + 1,x            ; off the west or north edge: below 0 ...
                bmi blocked
                bne +
                lda qx,x                ; ... or below 4
                cmp #4
                bcc blocked
+               ldy qx + 1,x            ; the tile, and the tiles of the box's two edges (tile_of)
                lda qx,x
                lsr
                lsr
                lsr
                lsr
                ora times16,y
                sta tx0,x
                sta tx1,x
                lda qx,x
                and #15
                cmp #4
                bcs +
                dec tx0,x
+               cmp #12
                bcc +
                inc tx1,x
+               lda tx1,x
                cmp #MAP_SIZE
                bcs blocked             ; off the east or south edge
                dex
                dex
                bpl -
                ldx ty0
                jsr row_check
                bcs blocked
                ldx ty1
                cpx ty0
                beq clear
                jmp row_check
clear           clc
                rts
blocked         sec
                rts

; A = the tile under pixel (A low, X high), for pixels below 4096.
tile_of         lsr
                lsr
                lsr
                lsr
                ora times16,x
                rts

; C set if tile tx0 or tx1 of map row X is a wall.
row_check       lda video.row_lo,x
                sta mp
                lda video.row_hi,x
                sta mp + 1
                ldy tx0
                lda (mp),y
                tax
                lda tile_kind,x
                cmp #WALL
                beq blocked
                ldy tx1
                cpy tx0
                beq clear
                lda (mp),y
                tax
                lda tile_kind,x
                cmp #WALL
                beq blocked
                clc
                rts

times16         .byte range(16) * 16

; A = the kind of the tile under (px, py).
kind_at         lda py
                ldx py + 1
                jsr tile_of
                tax
                lda video.row_lo,x
                sta mp
                lda video.row_hi,x
                sta mp + 1
                lda px
                ldx px + 1
                jsr tile_of
                tay
                lda (mp),y
                tax
                lda tile_kind,x
                rts

                .send

; ---------- multiplying ----------
; mr = v * s / 256, rounded towards 0, for v in X (low byte) and A (high), and s = cs (mul_c) or sn (mul_s), as trig
; left them.
;
; By quarter squares: a * b = (a + b)^2 / 4 - (a - b)^2 / 4, from a table of n * n / 4 (init). trig moves the
; table's addresses along by |s| (the low bytes of p1, p3, p5, p7) and back by it (p2, p4, p6, p8, both bytes: the
; table goes on below), which leaves a * |s| = p1[a] - p2[a], 16 bits. mv + 1 is left |v|'s high byte, unless
; |s| is 256.
times           .macro at
                ldy size_hi + \at       ; |s| = 256: mr = v, or -v
                beq ++
                stx mr
                sta mr + 1
                lda sign_of + \at
                bpl +
                #neg16 mr
+               rts
+               sta mv + 1
                eor sign_of + \at
                sta msign
                bit mv + 1
                bpl +
                stx mv                  ; |v|
                sec
                lda #0
                sbc mv
                tax
                lda #0
                sbc mv + 1
                sta mv + 1
+               sec                     ; the low byte (X) times |s|: the high byte of that, the low only for
p1              lda SQUARES,x           ; its borrow
p2              cmp SQUARES,x
p3              lda SQUARES_HI,x
p4              sbc SQUARES_HI,x
                sta mr
                lda #0
                sta mr + 1
                ldx mv + 1              ; plus the high byte times |s|
                beq +
                sec
p5              lda SQUARES,x
p6              sbc SQUARES,x
                tay
p7              lda SQUARES_HI,x
p8              sbc SQUARES_HI,x
                sta mr + 1
                tya
                clc
                adc mr
                sta mr
                bcc +
                inc mr + 1
+               lda msign
                bpl +
                #neg16 mr
+               rts
                .endm
mul_c           #times 0
mul_s           #times 2

                .section late_once      ; (run once, last at start, from where the police cars' frames go: main.asm)
; Build the quarter square table: n * n / 4, rounded down, for n = -255..511, the low bytes at SQUARES + n and the
; high bytes at SQUARES_HI + n. One table does for a + b and a - b: a second one for the negative half, moved along
; by 255, would be 1K for what is 510 bytes. Also: nothing worked out yet for trig and steer.
init            lda #0
                sta trig_set
                sta fwd_set
                sta sum
                sta sum + 1
                sta prod                ; n * n, 24 bits: prod, prod + 1, ta
                sta prod + 1
                sta ta
                tax                     ; n, low byte; tb is its high bit
                sta tb
-               lda ta                  ; store (n * n) >> 2
                sta sum + 1
                lda prod + 1
                sta sum
                lda prod
                lsr sum + 1
                ror sum
                ror
                lsr sum + 1
                ror sum
                ror
                ldy tb
                bne +
                sta SQUARES,x
                lda sum
                sta SQUARES_HI,x
                jmp ++
+               sta SQUARES + 256,x
                lda sum
                sta SQUARES_HI + 256,x
+               txa                     ; n * n + 2n + 1 = (n + 1) * (n + 1)
                asl
                sta mp
                lda tb
                rol
                sta mp + 1
                sec                     ; + 1 by the carry
                lda prod
                adc mp
                sta prod
                lda prod + 1
                adc mp + 1
                sta prod + 1
                bcc +
                inc ta
+               inx
                bne -
                inc tb
                lda tb
                cmp #2
                bne -
                ldx #1                  ; and -n the same as n, for n = 1..255
-               txa
                eor #$ff
                tay
                iny                     ; 256 - n
                lda SQUARES,x
                sta SQUARES - 256,y
                lda SQUARES_HI,x
                sta SQUARES_HI - 256,y
                inx
                bne -
                rts
                .send

; ---------- tables ----------
; A (low byte), Y (high) = sin(direction X) * 256, rounded: from the table of low bytes, the high byte being 1
; within 2 directions of a quarter turn (256, rounded), $ff past half a turn (negative) and 0 otherwise.
sine            cpx #129
                bcs sine_neg
                lda sin_lo,x
                ldy #0
                cpx #62
                bcc +
                cpx #67
                bcs +
                iny                     ; 256
+               rts
sine_neg        lda #0                  ; past half a turn: -sin(X - 128) (the carry is set), the low byte of
                sbc sin_lo - 128,x      ; -256 being 0 as 256's is
                ldy #$ff
                rts
sin_lo                                  ; (only the first half turn, 0-128: the rest is that, negative)
                .for i := 0, i < 256, i += 1
v               := int(round(256 * sin(i * pi / 128)))
.if i <= 128
                .byte (v + $10000) & 255
.else
                .cerror ((v + $10000) & 255) != ((256 - int(round(256 * sin((i - 128) * pi / 128)))) & 255), "sine"
.endif
                .cerror (i >= 62 && i <= 66 ? 1 : 0) != (v > 255 ? 1 : 0), "sine: 256 at 62-66 only"
                .cerror (i > 128 ? 1 : 0) != (v < 0 ? 1 : 0), "sine: negative past 128 only"
                .next

; 6 pixels along the car in each of the 16 sprite directions: where the front and back points are.
six_along       .sfunction k, int(round(6 * cos(k * pi / 8)))
axis_y                                  ; (sin = cos a quarter turn back: axis_x 4 back)
                .for k := 12, k < 16, k += 1
                .char six_along(k)
                .next
axis_x
                .for k := 0, k < 16, k += 1
                .char six_along(k)
                .cerror int(round(6 * sin(k * pi / 8))) != six_along((k + 12) % 16), "axis_y is not axis_x 4 back"
                .cerror six_along(k) != -six_along((k + 8) % 16), "hits: axis_x half a turn on is not its negative"
                .next

; ---------- its sprite ----------
                .section car_extra      ; (where there is room)
; The sprite registers for the next frame, from where the car and the window will be.
show            sec                     ; x: 31 is the window's left edge, the car's centre is sprite pixel 12
                lda pos_x + 1
                sbc cam_lo
                tax
                lda pos_x + 2
                sbc cam_hi
                tay
                txa
                clc
                adc #31 - 12
                sta frame.next_sx
                tya
                adc #0
                and #1
                sta frame.next_sxh
                sec                     ; y: the window starts on line 55, the centre is sprite line 10, and a
                lda pos_y + 1           ; sprite shows from the line after its y
                sbc cam_lo + 1
                clc
                adc #55 - 10 - 1
                sta frame.next_sy
                lda angle + 1
                clc
                adc #8
                lsr
                lsr
                lsr
                lsr
                clc
                adc #CAR_SPRITE
                sta frame.next_sp
                lda colour
                sta frame.next_sc
                lda #1
                sta frame.next_d015
                rts
                .send

; ---------- at start ----------
; Put the car at pixel (A low, X high) across and (Y low, sum high) down, facing east, standing still.
; The tests do the same through memory, then set `inside` to 1. (Only start does: it runs once, from boot.)
                .section boot
place           sta pos_x + 1
                stx pos_x + 2
                sty pos_y + 1
                lda sum
                sta pos_y + 2
                lda #0
                sta pos_x
                sta pos_y
                sta vel_x
                sta vel_x + 1
                sta vel_y
                sta vel_y + 1
                sta angle
                sta angle + 1
                sta owed                ; (zero page is not cleared at start)
                lda #1
                sta inside
                lda #RED
                sta colour
                rts
                .send

                .bend
