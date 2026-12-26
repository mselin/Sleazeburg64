; SPDX-License-Identifier: GPL-2.0-or-later
; Sleazeburg128's emergency braking on modern (the design's "Cursed driver assistance"). A car that has it brakes by
; itself for what is in its way, and stops 3 pixels short of it. After that the gas does nothing until it is let go of
; and pressed again. What stands still, a wall too, it sees only one time in three.
;
; This is the half that looks and decides, in RAM bank 1 (src/bank1.asm includes it). The game's half is
; src/dial.asm's engine, which brakes the car as hard as this says (way_on, brake) and holds the gas after it (latch).
; The bytes the two share are in the common RAM that both banks see (src/c128.asm), as is all of the game this reads.
;
; There are two entry points. init is run once, at the start (src/c128.asm's mover), and makes the tables. frame is
; called once a pass of the main loop by src/assist.asm's frame, and is where to start reading.
;
; ---------- what it does ----------
; In a car that has it (bit 6 of its driver assistance, src/assist.asm's roll), going forward faster than 30 pixels a
; second (154/256 a frame) or backwards faster than 10 (52), it looks the way the car goes, from where car.update left
; it, for the nearest of:
;
; - people (walking, or lying) in its lane: ahead of the car, less than its reach (below) past its bumper and
;   less than 8.5 pixels to the side of its middle; the distance is how far ahead less 11.5 pixels;
; - a wall: the car moved straight ahead, the box round its point that leads (its front going forward, its back
;   going backwards: the C64's box test, car.box, 4 pixels each way) touching one, unless the car is in a wall
;   already (any of its three points' boxes);
; - a car: one of the bumper's three points (its middle and its corners) in a traffic car's box, one more than
;   half its length and width each way; not one that has flooded.
;
; Its reach ahead is as far as the car would take to stop braking one and a half times as hard as it can, with time to
; react and a gap, at least twice its length (40 pixels) and at most 76 (reach_tab); behind it, its length (20).
;
; A person or a car that is moving it always sees. One standing still, or a wall, it sees one time in three (rnd <
; STILL), and it stays with that answer until it has seen nothing for a second. When it sees it, it brakes and says so
; (src/assist.asm's MSG_BRAKE), just as hard as it must to stop 3 pixels short. Each pass it looks again for how far
; that is, or if nothing is there any more, takes how far it was less what the car has gone since. At less than 3/256
; a frame it has stopped, and then the gas that way does nothing until it is let go of and pressed again
; (src/dial.asm's latched; held on, it says so: MSG_LIFT).
;
; ---------- how it finds the time ----------
; It runs in the bottom interrupt at 2 MHz, after the car radio and before the main loop's next pass, so the time it
; takes is the main loop's. If a look runs on past raster line GUARD_LINE it gives up for this pass, as if nothing
; were there, and counts that (aborts). Nearly everything that looks roundabout here is there so that no look has to:
;
; - What depends only on the direction is in tables, made at the start for all 256 of them (d_cols).
; - The wall test is one bit of a bitmap here in bank 1 (cells, made at the start from the map), a bit for each 8
;   pixels square where the box's corner can be.
; - It tries the car 2 pixels on, then every 8 up to its reach and 2. From the first try that hits it finds the spot
;   to the pixel, halving the step 3 times.
; - People, and cars, that cannot be in the way are thrown out by a few compares before any sums (r_tab, prune_by),
;   and the bumper's points are only tried against cars where one can be hit (s_first, s_last).
; - Products come from quarter squares: a b = q(a + b) - q(a - b), where q(n) = n * n / 4 (g_mul, h_mul, mul8).
; - The tests on the way are written out in the loops, in more than one copy, not called.
;
; It is the browser game's js/adas.js, made to fit a C64: whole pixels, people as points, the traffic cars' boxes
; along the streets, the car's look by the way its sprite points (car.angle + 1) as car.update worked it out,
; and walls by the one point that leads (the design's "a few steps of the wall test"). tests/e2e/brakes-model.mjs is
; the model of this that the tests hold it to, and the shortest way to see what is worked out here: it does the same
; whole-number sums without most of the tables.
;
; ---------- how it is written ----------
; Memory decided the order, as all of bank 1 is one piece of code, so init comes before frame: pass it by at first.
;
;   Numbers              what it shares with the game, and what it goes by
;   At the start         init: the quarter squares, the cells, the shifts, the directions
;   Once a pass          frame: what it does about what it sees
;   The look             look: people, then walls and cars, tried along the way; then the spot, to the pixel
;   The look's macros    what the look above has in more than one place
;   The look's tests     walled, verify, hit, cars_q, between, box, guard: and two of init's, offsets and step_of
;   Arithmetic           the products, and brake_for: how hard
;   Data, variables      and the tables past the end of the code
;
; The words used all through it: distances are in 1/256 pixel unless it says pixels. k is a direction, 256 to a round
; (dk the look's). f is the way it looks: 256 cos k across and 256 sin k down, so f is one pixel on, and x and y are
; the bytes 0 and 1 of f_lo, f_hi and the like. sd is how many pixels on a try is. ox, oy is how far the car has then
; moved, from the pixel it is on, and lx, ly the top left corner of the box round the point that leads, before it
; moves. maj is the axis, 0 x or 1 y, that f goes most along.

brakes          .block

; ---------- the numbers ----------
; What it shares with the game, and what it reads of it.
WAY_ON          = game.BRAKES_WAY_ON
BRAKE           = game.BRAKES_BRAKE
LATCH           = game.BRAKES_LATCH
RELEASED        = game.BRAKES_RELEASED
TELL            = game.BRAKES_TELL
SPEED_LO        = game.BRAKES_SPEED_LO
LOOK_DIR        = game.BRAKES_LOOK_DIR
POS_X           = game.BRAKES_POS_X     ; the car's position: fraction, pixel low and high
POS_Y           = game.BRAKES_POS_Y
SINE            = game.BRAKES_SINE
AXIS_X          = game.BRAKES_AXIS_X
AXIS_Y          = game.BRAKES_AXIS_Y
T_ON            = game.BRAKES_T_ON      ; traffic's
T_PL            = game.BRAKES_T_PL
T_PH            = game.BRAKES_T_PH
T_FACE          = game.BRAKES_T_FACE
T_DLO           = game.BRAKES_T_DLO
T_DHI           = game.BRAKES_T_DHI
T_SINK          = game.BRAKES_T_SINK
N1              = game.N1               ; from a place's x to its y in T_PL, T_PH
P_ON            = game.BRAKES_P_ON      ; people's
P_DOWN          = game.BRAKES_P_DOWN
P_XL            = game.BRAKES_P_XL
P_XH            = game.BRAKES_P_XH
P_YL            = game.BRAKES_P_YL
P_YH            = game.BRAKES_P_YH
P_STALL         = game.BRAKES_P_STALL
CROWD           = game.BRAKES_CROWD
MAP_SIZE        = game.MAP_SIZE
FAST            = assist.FAST
CAR             = assist.CAR
FOOT            = assist.FOOT
SLOTS           = assist.SLOTS
CELLS_ACROSS    = 2 * MAP_SIZE          ; the cells across the map (and down), 8 pixels square ...
CELL_PAGES      = (CELLS_ACROSS + 7) / 8 ; ... and pages of them, 8 across a byte
LOW             = $2000                 ; bank 1's own RAM, from the common 8K to its code (src/c128.asm's BANK1_AT):
                                        ; out of reach while alarm.asm and cams.asm have RCR_16K, which never read it

; What it goes by.
AHEAD           = 154                   ; it looks ahead going forward at this or faster (30 pixels a second) ...
BACK            = 52                    ; ... and behind going backwards at this (10)
GOING           = 3                     ; it brakes until the car goes slower than this
STEP            = 8                     ; pixels between tries
STILL           = 90                    ; it sees something standing still if rnd < this (0.35)
SEEN_FRAMES     = 50                    ; it forgets what it saw after this many passes with nothing
REACH_BACK      = 20                    ; its reach behind (the car's length)
FROM_AHEAD      = 3200                  ; how far the bumper is from the middle, in 1/256 pixel: ahead ...
FROM_BACK       = 2560                  ; ... and behind
ACROSS          = $0880                 ; less than this to the side of the car's middle, in 1/256 pixel
BEHIND          = 2944                  ; and the distance is how far ahead less this (bumper and foot)
SHORT           = 768                   ; it stops this far short of it, in 1/256 pixel (3 pixels) ...
LEAST           = 64                    ; ... or this, nearer than that
SLOW            = 26                    ; at less than this a frame it lets the car roll out
HARD_AHEAD      = 60                    ; how hard at most: 1.5 times the car's brakes (car.asm BRAKE) ...
HARD_BACK       = 27                    ; ... and its acceleration, braking backwards (ACCEL)
GUARD_LINE      = 296                   ; the raster line a look gives up at. The main loop's budget: don't raise it
                                        ; to fit more in (docs/NOTES.md, "2 MHz in the border")
MSG_BRAKE       = assist.MSG_BRAKE
MSG_LIFT        = assist.MSG_LIFT

; Everything of the game's that is used here is in the common RAM.
COMMON_BYTES    = (WAY_ON, BRAKE, LATCH, RELEASED, TELL, SPEED_LO, LOOK_DIR, POS_X, POS_X + 2, POS_Y, POS_Y + 2)
COMMON_CAR      = (SINE, AXIS_X, AXIS_X + 15, AXIS_Y, AXIS_Y + 15)
COMMON_TRAFFIC  = (T_ON, T_ON + N1 - 1, T_PL, T_PL + 2 * N1 - 1, T_PH, T_PH + 2 * N1 - 1, T_FACE, T_FACE + SLOTS - 1)
COMMON_MOVES    = (T_DLO, T_DLO + SLOTS - 1, T_DHI, T_DHI + SLOTS - 1, T_SINK, T_SINK + SLOTS - 1)
COMMON_PEOPLE   = (P_ON, P_ON + CROWD - 1, P_DOWN, P_DOWN + CROWD - 1, P_XL, P_XL + CROWD - 1, P_XH, P_XH + CROWD - 1)
COMMON_PEOPLE2  = (P_YL, P_YL + CROWD - 1, P_YH, P_YH + CROWD - 1, P_STALL, P_STALL + CROWD - 1)
COMMON          = COMMON_BYTES .. COMMON_CAR .. COMMON_TRAFFIC .. COMMON_MOVES .. COMMON_PEOPLE .. COMMON_PEOPLE2
                .for where in COMMON
                .cerror !assist.common(where), format("emergency braking uses $%04x, outside the common RAM", where)
                .next

; The directions' tables. init works out DIR_VARS for each k, and keeps each of these bytes in a page of its own in
; d_cols, by k. The look copies only the first DIR_LOOK of them (f). The rest it reads where they are, by dk:
;
;   COL_STEP    4 columns: STEP f, a try on (step_x, step_y)
;   COL_OFF     12: the bumper's points (offx_lo, offx_hi, offy_lo, offy_hi, 3 each)
;   COL_PRUNE   4: the car scan's (maj, m_eor, mn_mag, mn_sig: prune_by)
;   COL_HV4     4: 4 f, for the bisect (x low, x high, y low, y high) ...
;   COL_HV2     4: ... and 2 f
;   COL_QW      1: how far the bumper's side points are from its middle one along maj (cars_q's w)
DIR_LOOK        = 4
DIR_VARS        = (f_lo, f_lo + 1, f_hi, f_hi + 1) .. (step_x, step_x + 1, step_y, step_y + 1) .. (offx_lo + range(12)) .. (maj, m_eor, mn_mag, mn_sig) .. (hv4_lo, hv4_hi, hv4_lo + 1, hv4_hi + 1, hv2_lo, hv2_hi, hv2_lo + 1, hv2_hi + 1, qw)
COL_STEP        = d_cols + 256 * DIR_LOOK
COL_OFF         = COL_STEP + 256 * 4
COL_PRUNE       = COL_OFF + 256 * 12
COL_HV4         = COL_PRUNE + 256 * 4
COL_HV2         = COL_HV4 + 256 * 4
COL_QW          = COL_HV2 + 256 * 4
                .cerror DIR_VARS[DIR_LOOK] != step_x || DIR_VARS[DIR_LOOK + 4] != offx_lo || DIR_VARS[DIR_LOOK + 16] != maj, "d_cols' columns are not COL_STEP's, COL_OFF's, COL_PRUNE's"
                .cerror DIR_VARS[DIR_LOOK + 20] != hv4_lo || DIR_VARS[DIR_LOOK + 24] != hv2_lo || DIR_VARS[DIR_LOOK + 28] != qw || len(DIR_VARS) != DIR_LOOK + 29, "d_cols' columns are not COL_HV4's, COL_HV2's, COL_QW's"
                .cerror offy_hi + 2 != offx_lo + 11, "the bumper's points are not 12 bytes on end"

; ---------- at the start: the tables ----------
; Once, in RAM bank 1 (src/c128.asm's mover, with the game in place, as this reads its car.sine and axes). The tables
; are not in the program file: they go in bank 1's RAM past the end of the code (d_cols on), and below it (LOW).
;
; First the quarter squares, q(n) = n * n / 4, rounded down: for n from 0 to 511 (q_lo, q_hi, for mul8 and for
; src/alarm.asm's add_q), and again from -383 to 383 (qs, for g_mul and h_mul).
init            lda #0                  ; q(n) = q(n - 1) + n / 2 ...
                sta q_lo
                sta q_hi
                ldx #1
-               txa
                lsr a
                clc
                adc q_lo - 1,x
                sta q_lo,x
                lda q_hi - 1,x
                adc #0
                sta q_hi,x
                inx
                bne -
-               txa                     ; ... and q(256 + n) = q(n) + 128 n + 16384
                lsr a
                sta t_lo
                lda #0
                ror a                   ; (C clear)
                adc q_lo,x
                sta q_lo + 256,x
                lda q_hi,x
                adc t_lo
                adc #64                 ; (C clear: at most 191 before)
                sta q_hi + 256,x
                inx
                bne -
                ldy #$ff                ; qs: q(n) at n + 384 for n from -383 to 383, q(-n) being q(n): n from 0 to
-               lda q_lo,x              ; 255 ...
                sta qs_lo + 384,x
                sta qs_lo + 129,y
                lda q_hi,x
                sta qs_hi + 384,x
                sta qs_hi + 129,y
                dey
                inx
                bne -
                ldy #128                ; ... and from 256 to 383
-               lda q_lo + 256,x
                sta qs_lo + 640,x
                sta qs_lo,y
                lda q_hi + 256,x
                sta qs_hi + 640,x
                sta qs_hi,y
                dey
                inx
                bpl -

; Then the cells: bit Qx & 7 of byte Qy of page Qx / 8 set if the box with its top left corner in cell Qx, Qy (8
; pixels square: the point less 4 each way, by 8) touches a wall or the city's edge. Its 9 pixels across touch
; tiles Qx / 2 and (Qx + 1) / 2, and down, rows Qy / 2 and (Qy + 1) / 2 (car.box's, from the tiles' walls,
; wall_bits, unpacked first from walls_rle). A page at a time: its 8 cells across touch 5 tiles, 4 page to
; 4 page + 4.
;
; After them, for the time: where a cell across is in them (qx_page, qx_bit), and a byte shifted by 3 and by 5
; (shr3, shr5, shl3, shl5).
unpack          jsr rle_get
                cmp #RLE_ESC
                bne rle_lit
                jsr rle_get             ; a run: its length (0: the end) ...
                tax
                beq unpacked
                jsr rle_get             ; ... and its byte
-               jsr rle_put
                dex
                bne -
                beq unpack
rle_lit         jsr rle_put             ; a byte as it is
                jmp unpack
rle_get         lda walls_rle           ; (the next packed byte)
                inc rle_get + 1
                bne +
                inc rle_get + 2
+               rts
rle_put         sta wall_bits           ; (A to the next of wall_bits; A and X kept)
                inc rle_put + 1
                bne +
                inc rle_put + 2
+               rts
unpacked        lda #0
                sta page_g
cell_page       lsr a                   ; the walls' bytes for the page's tiles, 8 tiles to a byte
                tax
                lda wall_lo,x
                sta tw_a + 1
                sta tw_c + 1
                lda wall_hi,x
                sta tw_a + 2
                sta tw_c + 2
                lda wall_lo + 1,x
                sta tw_b + 1
                lda wall_hi + 1,x
                sta tw_b + 2
                ldx #MAP_SIZE - 1       ; five: the 5 tiles' walls, row by row ...
                lda page_g
                lsr a
                bcs tw_b
tw_a            lda wall_bits,x         ; (an even page: bits 0-4 of its byte)
                and #$1f
                sta five,x
                dex
                bpl tw_a
                bmi rows
tw_b            lda wall_bits,x         ; (an odd one: bits 4-7, and bit 0 of the next byte)
                lsr a
tw_c            lda wall_bits,x
                ror a
                lsr a
                lsr a
                lsr a
                sta five,x
                dex
                bpl tw_b
rows            lda #$1f                ; ... and off the map below
                sta five + MAP_SIZE
                lda page_g
                clc
                adc #>cells
                sta cell_even + 2
                sta cell_odd + 2
                ldx #0                  ; Qy
                stx row_r
-               ldy row_r               ; Qy = 2 r: row r's tiles
                lda five,y
                sta five_r
                tay
                lda spread,y
cell_even       sta cells,x
                inx
                inc row_r               ; Qy = 2 r + 1: rows r's and r + 1's
                ldy row_r
                lda five,y
                ora five_r
                tay
                lda spread,y
cell_odd        sta cells,x
                inx
                cpx #CELLS_ACROSS
                bne -
                inc page_g
                lda page_g
                cmp #CELL_PAGES
                beq +
                jmp cell_page
+               ldx #0                  ; qx_page, qx_bit
-               txa
                lsr a
                lsr a
                lsr a
                clc
                adc #>cells
                sta qx_page,x
                txa
                and #7
                tay
                lda bit_of,y
                sta qx_bit,x
                inx
                cpx #CELLS_ACROSS
                bne -
                ldx #0                  ; shr3, shr5, shl3, shl5: a byte's bits 3 and 5 down and up (wc, ox_from,
-               txa                     ; lo_from, hit)
                lsr a
                lsr a
                lsr a
                sta shr3,x
                lsr a
                lsr a
                sta shr5,x
                txa
                asl a
                asl a
                asl a
                sta shl3,x
                asl a
                asl a
                sta shl5,x
                inx
                bne -

; Last the directions, by k: the way the car looks (LOOK_DIR), turned round (+ 128) going backwards, as car.sine's
; sin(k + 128) is -sin(k) and its axis -the axis (the model's back f, back a: tests/e2e/brakes-model.mjs). For
; each, what the look wants of it: f, |f| and its sign (fmag, fbig, fsig), the bumper's points (offsets), STEP f
; (step_of), the car scan's (maj, m_eor, mn_mag, mn_sig) and the axis to the point that leads.
                ldx #0
dir_each        stx dk
                txa                     ; f: x, cos k ...
                clc
                adc #64
                tax
                jsr SINE
                sta f_lo
                sty f_hi
                ldx #0
                jsr set_f
                ldx dk                  ; ... and y, sin k
                jsr SINE
                sta f_lo + 1
                sty f_hi + 1
                ldx #1
                jsr set_f
                jsr offsets
                jsr step_of
                ldx #0                  ; maj: the axis f goes most along (x if |fx| is |fy|) ...
                lda fbig
                bne +
                inx
                lda fbig + 1
                bne +
                dex
                lda fmag
                cmp fmag + 1
                bcs +
                inx
+               stx maj
                lda fsig,x              ; ... m_eor: $ff if f goes back along it, else 0 ...
                beq +
                lda #$ff
+               sta m_eor
                txa                     ; ... and the other's |f| and sign (fbig 0: f is 256 only along maj)
                eor #1
                tax
                lda fmag,x
                sta mn_mag
                lda fsig,x
                sta mn_sig
                ldx #1                  ; hv2, hv4: 2 f and 4 f, x and y (the bisect's, probe_by) ...
-               lda f_lo,x
                asl a
                sta hv2_lo,x
                lda f_hi,x
                rol a
                sta hv2_hi,x
                lda hv2_lo,x
                asl a
                sta hv4_lo,x
                lda hv2_hi,x
                rol a
                sta hv4_hi,x
                dex
                bpl -
                lda #0                  ; ... and qw: 5 |f| across over 256, rounded up (how far the side points of
                sta qw                  ; the bumper are from the middle one along maj, in pixels: cars_q)
                lda mn_mag
                asl a
                rol qw
                asl a
                rol qw
                clc
                adc mn_mag
                bcc +
                inc qw
+               cmp #1                  ; (C set if 5 |f| across has a fraction)
                lda qw
                adc #0
                sta qw
                ldx dk
                .for i := 0, i < len(DIR_VARS), i += 1
                lda DIR_VARS[i]
                sta d_cols + 256 * i,x
                .next
                txa                     ; the axis less 4 (lx, ly: the corner of the box round the point that
                clc                     ; leads): AXIS_X, AXIS_Y by (k + 8) / 16
                adc #8
                lsr a
                lsr a
                lsr a
                lsr a
                tay
                lda AXIS_X,y
                sec
                sbc #4
                sta d_axm,x
                lda AXIS_Y,y
                sec
                sbc #4
                sta d_aym,x
                inx
                beq +
                jmp dir_each
+               stx q_dk                ; g_mul and h_mul for k 0 (the look points them at its own f)
                .for i := 0, i < 4, i += 1
                lda d_cols + 256 * i,x
                sta DIR_VARS[i]
                .next
                jmp set_q

; ---------- once a pass ----------
; It is in one of two states. Not braking (WAY_ON 0), it looks if the car goes fast enough, and starts to brake when
; it sees something (detect, saw). Braking (WAY_ON 1 forward, $ff backwards), it works out how hard again each pass,
; until the car has stopped; then it holds the gas that way (stop_it) and goes on as not braking.
;
; What it leaves for src/dial.asm's engine is WAY_ON, BRAKE (how hard) and LATCH. TELL is the engine's: the gas is
; held on after it stopped, so say to let go of it, once.
frame           lda FOOT
                beq +
                lda #0                  ; on foot: none of it, and afresh in the next car
                sta WAY_ON
                sta BRAKE
                sta LATCH
                sta RELEASED
                sta TELL
                sta seen
                sta forget
                sta told
                sta left
                sta left + 1
                rts
+               lda CAR                 ; a car without it
                and #$40
                beq done
                lda FAST                ; car.update has not run since the last look
                cmp #$80
                beq done
                lda TELL                ; the gas held on after it: say to let go of it, once
                beq +
                lda #0
                sta TELL
                lda told
                bne +
                inc told
                lda #MSG_LIFT
                sta assist.msg
+               lda SPEED_LO            ; u: the forward speed, 1/256 pixel a frame
                sta ulo
                lda FAST
                sta uhi
                lda WAY_ON
                beq detect
                sta way                 ; braking: until it has stopped ...
                jsr set_v
                lda vhi
                bmi stop_it
                bne +
                lda vlo
                cmp #GOING
                bcc stop_it
+               jsr look                ; ... to where it is now, or to where it was going to stop
                lda found
                beq +
                lda dist
                sta left
                lda dist + 1
                sta left + 1
                jmp brake_it
+               sec
                lda left
                sbc vlo
                sta left
                lda left + 1
                sbc vhi
                sta left + 1
                bcs brake_it
                lda #0
                sta left
                sta left + 1
brake_it        jsr brake_for
                sta BRAKE
done            rts
stop_it         lda WAY_ON              ; stopped: the gas that way held until let go of
                sta LATCH
                lda #0
                sta WAY_ON
                sta BRAKE
                sta RELEASED
                sta told
detect          lda uhi                 ; forward, fast enough ...
                bmi +
                bne look_ahead
                lda ulo
                cmp #AHEAD
                bcs look_ahead
                bcc nothing
+               cmp #$ff                ; ... or backwards
                bne look_behind
                lda ulo
                cmp #256 - BACK + 1
                bcs nothing
look_behind     lda #$ff
                bne +
look_ahead      lda #1
+               sta way
                jsr set_v
                jsr look
                lda found
                bne saw
nothing         lda forget              ; what it saw is forgotten after a second of nothing
                beq +
                dec forget
                bne done
+               lda #0
                sta seen
                rts
saw             lda what                ; whether it sees it: decided once for each thing it comes up to
                cmp seen
                beq ++
                sta seen
                ldx #1
                lda moving
                bne +
                jsr assist.rnd
                cmp #STILL
                bcc +
                dex
+               stx sees
+               lda #SEEN_FRAMES
                sta forget
                lda sees
                beq done
                lda way                 ; it brakes
                sta WAY_ON
                lda #0
                sta LATCH
                lda dist
                sta left
                lda dist + 1
                sta left + 1
                lda #MSG_BRAKE
                sta assist.msg
                jmp brake_it

; v = the speed the way it looks: u, or -u for way negative.
set_v           lda ulo
                ldx uhi
                bit way
                bpl +
                eor #$ff
                clc
                adc #1
                pha
                txa
                eor #$ff
                adc #0
                tax
                pla
+               sta vlo
                stx vhi
                rts

; ---------- how far it looks ----------
; For the tables by speed at the end (reach_tab, r_tab): the reach in pixels at speed v, and r, how far from the car,
; each way, a person can be who is in the way with lim l. As along^2 + aside^2 is (dx^2 + dy^2) |f|^2, a person
; further off than r is past one of the two limits, whatever the direction. r_short is true if r_by gives an r that is
; too small.
clamp           .function v, lo, hi
                .endf v < lo ? lo : (v > hi ? hi : v)
reach_of        .function v             ; (tests/e2e/brakes-model.mjs reachOf)
                .endf clamp(v * v / 30720 + 3 * v / 256 + 4, 40, 76)
sine_of         .function n             ; car.sine's (src/car.asm sin_lo)
                .endf int(round(256 * sin(n * pi / 128)))
MIN_F2          := 2 * 65536            ; the least |f|^2 (fx^2 + fy^2) over the directions
                .for k := 0, k < 256, k += 1
F2              := sine_of(k) ** 2 + sine_of((k + 64) % 256) ** 2
MIN_F2          := F2 < MIN_F2 ? F2 : MIN_F2
                .next
r_by            .function l             ; how far each way a person can be in the way with lim l: at most 89 (the
                .endf clamp(int(sqrt(((l - 1) ** 2 + (ACROSS - 1) ** 2) / MIN_F2)), 0, 89) ; model's), and r^2 MIN_F2
r_short         .function l             ; ... at most (l - 1)^2 + (ACROSS - 1)^2: else r_tab's error
                .endf r_by(l) < 89 && (r_by(l) + 1) ** 2 * MIN_F2 <= (l - 1) ** 2 + (ACROSS - 1) ** 2

; ---------- the look ----------
; What is nearest in the way the car goes (way, vlo, vhi)? It gives found, 1 if there is something, how far it is
; (dist, 1/256 pixel), what (people 1-4, cars $10 + their place, a wall $ff) and moving, 1 if it moves. Whoever runs
; out of time in here, however deep, goes to abort, which comes back from this with found 0.
look            tsx                     ; (for abort)
                stx look_sp
                lda way                 ; k: the way it looks, turned round going backwards; f from it (init)
                and #$80
                eor LOOK_DIR
                sta dk
                tax
                .for i := 0, i < DIR_LOOK, i += 1
                lda d_cols + 256 * i,x
                sta DIR_VARS[i]
                .next
                lda way                 ; its reach: ahead by the speed ...
                bmi reach_behind
                lda vhi
                cmp #8
                lda #63
                bcs reach_at
                lda vlo
                lsr a
                lsr a
                lsr a
                lsr a
                lsr a
                sta t_lo
                lda vhi
                asl a
                asl a
                asl a
                ora t_lo
reach_at        tax
                lda r_tab,x             ; (people within r)
                sta near_rp
                eor #$ff
                clc
                adc #2
                sta neg_rp
                lda reach_tab,x
                sta reach
                clc
                adc #>FROM_AHEAD
                sta lim + 1
                lda #<FROM_AHEAD
                sta lim
                jmp looked
reach_behind    lda #REACH_BACK         ; ... and behind, its length
                sta reach
                lda #<(FROM_BACK + REACH_BACK * 256)
                sta lim
                lda #>(FROM_BACK + REACH_BACK * 256)
                sta lim + 1
                lda #r_by(FROM_BACK + REACH_BACK * 256) + 1
                sta near_rp
                lda #256 - r_by(FROM_BACK + REACH_BACK * 256)
                sta neg_rp
looked          lda #0
                sta found

; ---------- the look: people ----------
; The nearest of the people in its lane. Only one within r of the car each way can be in it (r_by), and r is at most
; the model's 89; that throws out most of them before any products. For the rest, along is how far ahead they are and
; aside how far to the side: their place from the car turned by f. Of two as near, the first from the end counts.
                ldx #CROWD - 1
person          lda P_ON,x              ; (X the person's place, in idx once it is near)
                beq far_p
                sec                     ; dx, dy: from the car, in pixels, within r each way; as v + 128 (Y for
                lda P_XL,x              ; g_mul and h_mul)
                sbc POS_X + 1
                tay
                lda P_XH,x
                sbc POS_X + 2
                beq +
                cmp #$ff
                bne far_p
                cpy neg_rp
                bcs ++
far_p           dex
                bpl person
                jmp walls_at
+               cpy near_rp
                bcs far_p
+               tya
                eor #$80
                sta dx
                sec
                lda P_YL,x
                sbc POS_Y + 1
                tay
                lda P_YH,x
                sbc POS_Y + 2
                beq +
                cmp #$ff
                bne far_p
                cpy neg_rp
                bcs ++
                bcc far_p
+               cpy near_rp
                bcs far_p
+               tya
                eor #$80
                sta dy
                stx idx
                lda dk                  ; (g_mul and h_mul for this f)
                cmp q_dk
                beq +
                sta q_dk
                jsr set_q
+               ldy dx                  ; along = dx fx + dy fy
                jsr g_mul
                sta along + 1
                lda plo
                sta along
                ldy dy
                jsr h_mul
                clc
                lda plo
                adc along
                sta along
                lda phi
                adc along + 1
                sta along + 1
                bpl not_behind
                jmp next_person         ; ahead ...
not_behind
                bne +
                lda along
                bne in_front
                jmp next_person
in_front
+               lda along               ; ... and within reach of the bumper
                cmp lim
                lda along + 1
                sbc lim + 1
                bcc in_reach
                jmp next_person
in_reach
                ldy dy                  ; across = dy fx - dx fy
                jsr g_mul
                sta aside + 1
                lda plo
                sta aside
                ldy dx
                jsr h_mul
                sec
                lda aside
                sbc plo
                sta aside
                lda aside + 1
                sbc phi
                bmi +
                sta aside + 1           ; less than ACROSS to the side
                lda aside
                cmp #<ACROSS
                lda aside + 1
                sbc #>ACROSS
                bcs next_person
                bcc in_lane
+               tay
                lda aside
                clc
                adc #<(ACROSS - 1)
                tya
                adc #>(ACROSS - 1)
                bmi next_person
in_lane         sec                     ; d = how far ahead, less BEHIND, at least 0
                lda along
                sbc #<BEHIND
                sta d
                lda along + 1
                sbc #>BEHIND
                sta d + 1
                bcs +
                lda #0
                sta d
                sta d + 1
+               lda found               ; the nearest (the first of the nearest, from the last)
                beq +
                lda d
                cmp dist
                lda d + 1
                sbc dist + 1
                bcs next_person
+               lda #1
                sta found
                lda d
                sta dist
                lda d + 1
                sta dist + 1
                ldx idx
                ldy #0                  ; moving: not lying, not stood still
                lda P_DOWN,x
                ora P_STALL,x
                bne +
                iny
+               sty moving
                inx
                stx what
next_person     ldx idx
                dex
                bmi walls_at
                jmp person

; ---------- the look: ready for walls ----------
; The corner of the box round the point that leads, lx, ly: the car's pixel, the axis and less 4. Whether the car is
; in a wall already, in which case walls do not count, it looks at only once a box hits one (verify).
;
; And lim1, where the tries end: no further than its reach, nor than where nothing could be nearer than the person
; found.
walls_at        ldx dk
                ldy #0
                lda d_axm,x
                bpl +
                dey
+               clc
                adc POS_X + 1
                sta lx
                tya
                adc POS_X + 2
                sta lx + 1
                ldy #0
                lda d_aym,x
                bpl +
                dey
+               clc
                adc POS_Y + 1
                sta ly
                tya
                adc POS_Y + 2
                sta ly + 1
                lda #1
                sta walls
                lda #0
                sta wv
                lda reach               ; lim1: on while sd < reach + 3 and, with someone found, dist + STEP + 1
                clc
                adc #3
                sta lim1
                lda found
                beq +
                lda dist + 1
                clc
                adc #STEP + 1
                cmp lim1
                bcs +
                sta lim1
+

; ---------- the look: ready for cars ----------
; The cars that might be in the way: not flooded, and within lim1 + 22 pixels each way (no nearer than 110, the
; model's: a point is at most lim1 - 1 + 12 from the car, and a box is at most 11 from its middle), and of those the
; ones the bumper can reach before lim1 (prune_by, below).
;
; It keeps ncand of them: their boxes from the car (cxl, cxh, cyl, cyh), offset by 128 so that unsigned compares do,
; and which they are (cid) and whether they move (cmov). And over all of them: s_first and s_last, as no car is hit by
; a try before the one or from the other on, and qlo and qhi, the boxes along maj taken together.
                ldx dk                  ; maj, m_eor ...
                lda COL_PRUNE,x
                sta maj
                lda COL_PRUNE + 256,x
                sta m_eor
                lda COL_PRUNE + 512,x   ; ... and sw_lo, sw_hi: (lim1 - 1) f across, its sign ...
                sta m2
                ldy lim1
                dey
                sty m1
                jsr mul8
                ldx dk
                lda COL_PRUNE + 768,x
                bpl +
                sec
                lda #0
                sbc plo
                sta plo
                lda #0
                sbc phi
                sta phi
+               lda phi                 ; ... and from there or the car, 13 on (offset by 128, as the boxes)
                bpl +
                sec
                sbc #13
                eor #$80
                sta sw_lo
                lda #14 ^ $80
                sta sw_hi
                bne ++
+               clc
                adc #14
                eor #$80
                sta sw_hi
                lda #(256 - 13) ^ $80
                sta sw_lo
+               lda lim1
                clc
                adc #22
                tax
                inx
                stx near_r
                eor #$ff
                clc
                adc #1
                sta neg_r
                lda #$ff                ; (none: no tries for cars)
                sta s_first
                sta qlo
                lda #0
                sta s_last
                sta ncand
                sta qhi
                tax
                beq each_car            ; (always)
to_next         inx
                cpx #SLOTS
                bne each_car
                jmp tries
each_car        lda T_ON,x              ; (X the car's place, in idx_car once it is kept)
                beq to_next
                lda T_SINK,x
                bne to_next
                sec                     ; cx, cy: within near_r - 1 each way
                lda T_PL,x
                sbc POS_X + 1
                tay
                lda T_PH,x
                sbc POS_X + 2
                beq +
                cmp #$ff
                bne to_next
                cpy neg_r
                bcs ++
                bcc to_next
+               cpy near_r
                bcs to_next
+               sty cx
                sec
                lda T_PL + N1,x
                sbc POS_Y + 1
                tay
                lda T_PH + N1,x
                sbc POS_Y + 2
                beq +
                cmp #$ff
                bne to_next
                cpy neg_r
                bcs ++
                bcc to_next
+               cpy near_r
                bcs to_next
+               sty cy
                lda T_FACE,x            ; (how it lies, 0-15 from east: nearer south or north?)
                clc
                adc #2
                lsr a
                lsr a
                lsr a
                lda #11                 ; along the street 11 each way, across 6
                ldy #6
                bcc +
                lda #6
                ldy #11
+               sta hx
                sty hy
                lda maj                 ; can the bumper reach it?
                bne p_y
p_x             #prune_by cx, hx, cy, hy
p_y             #prune_by cy, hy, cx, hx
keep            stx idx_car
                ldy ncand
                lda cx
                sec
                sbc hx
                eor #$80
                sta cxl,y
                lda cx
                clc
                adc hx
                eor #$80
                sta cxh,y
                lda cy
                sec
                sbc hy
                eor #$80
                sta cyl,y
                lda cy
                clc
                adc hy
                eor #$80
                sta cyh,y
                txa
                ora #$10
                sta cid,y
                lda T_DHI,x             ; moving: more than 10 pixels a second (51/256 a frame)
                bne car_moves
                lda T_DLO,x
                cmp #52
                lda #0
                bcc car_moving
car_moves       lda #1
car_moving      sta cmov,y
                ldx maj                 ; qlo, qhi: the boxes along maj, all of them together (cars_q)
                bne +
                lda cxl,y
                ldx cxh,y
                bne ++                  ; (always: a box is within -121 and 121)
+               lda cyl,y
                ldx cyh,y
+               cmp qlo
                bcs +
                sta qlo
+               cpx qhi
                bcc +
                stx qhi
+               inc ncand
next_car        ldx idx_car
                inx
                cpx #SLOTS
                beq tries
                jmp each_car
tries

; ---------- the look: the tries ----------
; The car moved 2 pixels on, then every STEP, as far as its reach and 2, or till nothing could be nearer than what it
; has found (lim1).
;
; Most tries have only walls to look for (try_a, in phase_a). They are the ones before s_first and from s_last on, and
; they need no more than the cell the corner of the box is in: it is kept as wcx, wcy, in 1/256 pixel over 8, so that
; a try on, STEP f, moves it by f exactly, and its high bytes are the cell. The tries between (try_b, in phase_b) look
; for cars too, with the bumper's points from ox, oy. In a wall already, it goes over the walls-only tries without
; looking. The first try that hits goes to hit_at from try_a, or to hit_b from try_b.
;
; The time is looked at once a try: guard's test, written out for the usual case, a line past 255.
                ldy maj                 ; cars_q's way: by maj, and one car or more
                lda ncand
                cmp #2
                bcs +
                iny
                iny
+               lda q_at_lo,y
                sta cars_q + 1
                lda q_at_hi,y
                sta cars_q + 2
                ldx dk                  ; qlo less w, qhi w and 1 more (cars_q: w by dk, COL_QW)
                lda qlo
                sec
                sbc COL_QW,x
                sta qlo
                lda qhi
                sec
                adc COL_QW,x
                sta qhi
                clc                     ; ox, oy: the fraction and 2 f (and their low 3 bits, which STEP f keeps)
                lda COL_HV2,x
                adc POS_X
                sta ox
                and #7
                sta low3
                lda COL_HV2 + 256,x
                adc #0
                sta ox + 1
                clc
                lda COL_HV2 + 512,x
                adc POS_Y
                sta oy
                and #7
                sta low3 + 1
                lda COL_HV2 + 768,x
                adc #0
                sta oy + 1
                #wc ox, lx, wcx         ; wcx, wcy
                #wc oy, ly, wcy
                lda #2
                sta sd
                lda s_first             ; walls only, until the cars
                sta s_next
phase_a         lda s_next              ; s_stop: s_next or lim1, the nearer
                cmp lim1
                bcc +
                lda lim1
+               sta s_stop
                lda walls
                bne try_a
a_bare          lda s_next              ; in a wall: on to the cars, if any, with no tries till then
                cmp #$ff
                bne skip_a
                jmp look_end
skip_a          lda sd
                cmp s_stop
                bcs a_out
                adc #STEP               ; (C clear)
                sta sd
                clc
                lda wcx
                adc f_lo
                sta wcx
                lda wcx + 1
                adc f_hi
                sta wcx + 1
                clc
                lda wcy
                adc f_lo + 1
                sta wcy
                lda wcy + 1
                adc f_hi + 1
                sta wcy + 1
                jmp skip_a
a_out           cmp lim1                ; past its reach and 2, or past what it found and STEP: done; else the cars
                bcs +
                jmp phase_b
+               jmp look_end
try_a           lda sd
                cmp s_stop
                bcs a_out
                ldx wcx + 1             ; (the cell: X, Y)
                ldy wcy + 1
                lda $d011               ; out of time?
                bpl a_late
                lda $d012
                cmp #GUARD_LINE - 256
                bcc a_test
                jmp abort
a_late          jsr guard
                bcc a_test
                jmp abort
a_test          cpx #CELLS_ACROSS       ; the cell (none past the city's edge, either way: wcx, wcy wrap past it)
                bcs a_wall
                lda qx_page,x
                sta a_cell + 2
                lda qx_bit,x
                sta a_bit + 1
                cpy #CELLS_ACROSS
                bcs a_wall
a_cell          lda cells,y
a_bit           and #0
                bne a_wall
                lda sd                  ; the next: sd (C clear), and on to a_out past s_stop ...
                adc #STEP
                sta sd
                cmp s_stop
                bcs a_end
                lda wcy                 ; ... and wcx, wcy (as try_a, with the cell in X, Y)
                adc f_lo + 1
                sta wcy
                lda wcy + 1
                adc f_hi + 1
                sta wcy + 1
                tay
                clc
                lda wcx
                adc f_lo
                sta wcx
                lda wcx + 1
                adc f_hi
                sta wcx + 1
                tax
                lda $d011
                bpl a_late
                lda $d012
                cmp #GUARD_LINE - 256
                bcc a_test
                jmp abort
a_wall          jsr walled
                bcs +
                jmp a_bare              ; (in a wall)
+               jmp hit_at
a_end           clc                     ; (past s_stop: wcx, wcy too, then a_out with A sd)
                lda wcy
                adc f_lo + 1
                sta wcy
                lda wcy + 1
                adc f_hi + 1
                sta wcy + 1
                clc
                lda wcx
                adc f_lo
                sta wcx
                lda wcx + 1
                adc f_hi
                sta wcx + 1
                lda sd
                jmp a_out
phase_b         lda sd                  ; the cars: ox, oy from wcx, wcy (at sd 2, as they are)
                cmp #2
                beq +
                #ox_from wcx, 0, lx, ox
                #ox_from wcy, 1, ly, oy
+               lda s_last              ; s_stop: s_last or lim1, the nearer
                cmp lim1
                bcc +
                lda lim1
+               sta s_stop
try_b           lda sd
                cmp s_stop
                bcc ++
                cmp lim1                ; past lim1: done; else past the cars, walls only, on
                bcc +
                jmp look_end
+               lda #$ff
                sta s_next
                jmp phase_a
+               lda $d011
                bpl b_late
                lda $d012
                cmp #GUARD_LINE - 256
                bcc b_walls
                jmp abort
b_late          jsr guard
                bcc b_walls
                jmp abort
b_walls         lda walls
                beq b_cars
                ldx wcx + 1
                cpx #CELLS_ACROSS
                bcs b_wall
                lda qx_page,x
                sta b_cell + 2
                lda qx_bit,x
                sta b_bit + 1
                ldy wcy + 1
                cpy #CELLS_ACROSS
                bcs b_wall
b_cell          lda cells,y
b_bit           and #0
                beq b_cars
b_wall          jsr walled
                bcc b_cars
                jmp hit_b
b_cars          jsr cars_q
                bcc +
                jmp hit_b
+               clc                     ; the next: ox, oy (STEP f by dk: cars_q's X), sd, wcx, wcy
                lda ox
                adc COL_STEP,x
                sta ox
                lda ox + 1
                adc COL_STEP + 256,x
                sta ox + 1
                clc
                lda oy
                adc COL_STEP + 512,x
                sta oy
                lda oy + 1
                adc COL_STEP + 768,x
                sta oy + 1
                lda sd
                clc
                adc #STEP
                sta sd
                clc
                lda wcx
                adc f_lo
                sta wcx
                lda wcx + 1
                adc f_hi
                sta wcx + 1
                clc
                lda wcy
                adc f_lo + 1
                sta wcy
                lda wcy + 1
                adc f_hi + 1
                sta wcy + 1
                jmp try_b

; ---------- the look: the spot, to the pixel ----------
; Something is hit at sd and was not at the try before, so where it is first hit is between the two. The bisect halves
; that: probes 4, 2 and 1 pixel on from lo_s, the furthest place taken to be free (hi_s is the nearest known not to
; be, and what_hi, mov_hi say what is there). A probe is the whole test (hit), but for walls that cannot be there
; (between).
hit_b           lda #1                  ; from try_b, with ox, oy at sd ...
                bne +
hit_at          lda #0                  ; ... or from try_a, without
+               sta at_b
                lda walls
                sta pwalls
                lda hit_what
                sta what_hi
                lda hit_mov
                sta mov_hi
                lda sd
                sta hi_s
                sec
                sbc #STEP
                bcs +
                lda #0
+               sta lo_s
                bne +                   ; lo_x, lo_y: ox, oy at lo_s, the fraction at 0 ...
                lda POS_X
                sta lo_x
                lda POS_Y
                sta lo_y
                lda #0
                sta lo_x + 1
                sta lo_y + 1
                jmp lo_set
+               lda at_b                ; ... else ox, oy less STEP f (try_b's) ...
                beq +
                ldx dk
                sec
                lda ox
                sbc COL_STEP,x
                sta lo_x
                lda ox + 1
                sbc COL_STEP + 256,x
                sta lo_x + 1
                sec
                lda oy
                sbc COL_STEP + 512,x
                sta lo_y
                lda oy + 1
                sbc COL_STEP + 768,x
                sta lo_y + 1
                jmp ++
+               #lo_from wcx, 0, lx, lo_x ; ... or from wcx, wcy less f
                #lo_from wcy, 1, ly, lo_y
+               lda what_hi             ; a car at sd, not a wall: neither there nor at lo_s (tried) ...
                cmp #$ff
                beq lo_set
                lda walls
                beq lo_set
                jsr between             ; ... so walls in the probes only if a cell between is one
lo_set          #probe_by 4, COL_HV4, COL_HV4 + 256, COL_HV4 + 512, COL_HV4 + 768
probe2          #probe_by 2, COL_HV2, COL_HV2 + 256, COL_HV2 + 512, COL_HV2 + 768
probe1          #probe_by 1, d_cols, d_cols + 512, d_cols + 256, d_cols + 768
bisected        lda found               ; nearer than the nearest person in its lane?
                beq +
                lda lo_s
                cmp dist + 1
                bcc +
                bne look_end
                lda dist
                beq look_end
+               lda #1
                sta found
                lda #0
                sta dist
                lda lo_s
                sta dist + 1
                lda what_hi
                sta what
                lda mov_hi
                sta moving
look_end        rts
abort           ldx look_sp             ; out of time: nothing, this pass (from look's level, whatever called this)
                txs
                lda #0
                sta found
                inc aborts
                bne look_end
                dec aborts
                bne look_end

; ---------- the look's macros ----------
; Pieces of the look above, written out there wherever they are used, for the time.

; Can the bumper reach a car before lim1? If not, on to the next (to_next); if so, s_first and s_last take it in, and
; on to keep. \1, \2 are the car's middle and half its box along maj, \3, \4 across it.
;
; Along maj f goes 181/256 of a pixel a pixel or more, and a point is at most 12 pixels on from sd |f| / 256 (the
; fraction, and the bumper's 10 ahead and 5 aside). So it is at a car's near side, less 13, no sooner than sd = that,
; and past its far side, and 13, by sd = that 256/181, under 1.5 times it. Across, the points are within 13 of where
; (lim1 - 1) f takes the car, or of the car (and the 1 to round down): sw_lo to sw_hi.
prune_by        .macro
                lda \3                  ; across: where no point can be?
                clc
                adc \4
                eor #$80
                cmp sw_lo
                bcc _off
                lda \3
                sec
                sbc \4
                eor #$80
                cmp sw_hi
                beq +
                bcs _off
+               lda \1                  ; along, the way f goes (c_a: the middle, that way)
                eor m_eor
                sec
                sbc m_eor
                sta c_a
                sec                     ; s_lo: its near side less 14, or 0; none to try from lim1: off
                sbc \2
                bmi _zero
                sec
                sbc #14
                bcs +
_zero           lda #0
+               cmp lim1
                bcs _off
                sta c_near
                lda c_a                 ; its far side and 14: none past 0 (past 135, wrapped)
                clc
                adc \2
                clc
                adc #14
                beq _off
                cmp #136
                bcs _off
                sta c_tt                ; s_hi: 1.5 times it, rounded up
                adc #1                  ; (C clear)
                lsr a
                clc
                adc c_tt
                cmp s_last
                bcc +
                sta s_last
+               lda c_near
                cmp s_first
                bcs +
                sta s_first
+               jmp keep
_off            jmp to_next
                .endm

; The corner of the box round the point that leads, and the car's way on, in each other's terms. wcx, wcy is that
; corner in 1/256 pixel over 8, so its high byte is the cell; ox, oy is what the bumper's points go from. The two hold
; the same, but for the low 3 bits, which a try leaves as they are (STEP f is 8 f): they are in low3. The shifts are
; by tables (shr3 ...).
wc              .macro                  ; \3 (wcx, wcy) = (\2 256 + \1) / 8, \1 ox or oy, \2 lx or ly: its high byte
                ldy #0                  ; is box's Qx (Qy), and only its sum's bits 0-10 are in it (as the truth
                lda \1 + 1              ; stays within -3000 and 53000: lx within -5 and 1564, ox within 83 pixels,
                bpl +                   ; off the city either way it is CELLS_ACROSS or more)
                dey
+               clc
                adc \2
                tax
                tya
                adc \2 + 1
                and #7
                tay
                lda shr3,x
                ora times32,y
                sta \3 + 1
                lda shl5,x
                ldx \1
                ora shr3,x
                sta \3
                .endm
ox_from         .macro                  ; \4 (ox, oy) at sd = \1 (wcx, wcy) 8 - \3 (lx, ly) 256, and the low 3 bits
                ldx \1                  ; (\2: 0 x, 1 y)
                lda shl3,x
                ora low3 + \2
                sta \4
                lda shr5,x
                ldx \1 + 1
                ora shl3,x
                sec
                sbc \3
                sta \4 + 1
                .endm
lo_from         .macro                  ; \4 (lo_x, lo_y) = ox, oy STEP back from sd: (\1 - f) 8 - \3 256, and the
                sec                     ; low 3 bits
                lda \1
                sbc f_lo + \2
                tax
                lda \1 + 1
                sbc f_hi + \2
                tay
                lda shl3,x
                ora low3 + \2
                sta \4
                lda shr5,x
                ora shl3,y
                sec
                sbc \3
                sta \4 + 1
                .endm

                .cerror STEP != 8, "the bisect's probes are 4, 2 and 1 pixel on: COL_HV4's, COL_HV2's and f's"
; Of the bisect: the probe \1 pixels on from lo_s, if that is short of hi_s. One that hits becomes the nearer end, one
; that does not the further. \1 f is columns \2 to \5 by dk (x low, x high, y low, y high).
probe_by        .macro
                lda lo_s
                clc
                adc #\1
                cmp hi_s
                bcs _done
                sta m
                lda $d011               ; out of time?
                bpl _late
                lda $d012
                cmp #GUARD_LINE - 256
                bcc _go
                jmp abort
_late           jsr guard
                bcc _go
                jmp abort
_go             ldx dk                  ; ox, oy: lo's and \1 f
                clc
                lda lo_x
                adc \2,x
                sta ox
                lda lo_x + 1
                adc \3,x
                sta ox + 1
                clc
                lda lo_y
                adc \4,x
                sta oy
                lda lo_y + 1
                adc \5,x
                sta oy + 1
                jsr hit
                bcc _miss
                lda m                   ; there: the nearer end
                sta hi_s
                lda hit_what
                sta what_hi
                lda hit_mov
                sta mov_hi
                jmp _done
_miss           lda m                   ; not there: the further end
                sta lo_s
  .if \1 > 1
                lda ox
                sta lo_x
                lda ox + 1
                sta lo_x + 1
                lda oy
                sta lo_y
                lda oy + 1
                sta lo_y + 1
  .endif
_done
                .endm

; ---------- init's: the bumper's points, and a try on ----------
; The bumper's points from the car, offx, offy: 10 f, and 5 f across to each side (t 0: 10 fx + 5 fy, 10 fy - 5 fx;
; t 2: 10 fx - 5 fy, 10 fy + 5 fx).
offsets         ldx #1                  ; a5 = 5 f, a10 = 10 f
-               lda f_hi,x
                sta a5_hi,x
                lda f_lo,x
                asl a
                rol a5_hi,x
                asl a
                rol a5_hi,x
                clc
                adc f_lo,x
                sta a5_lo,x
                lda a5_hi,x
                adc f_hi,x
                sta a5_hi,x
                lda a5_lo,x
                asl a
                sta a10_lo,x
                lda a5_hi,x
                rol a
                sta a10_hi,x
                dex
                bpl -
                lda a10_lo              ; t 1
                sta offx_lo + 1
                lda a10_hi
                sta offx_hi + 1
                lda a10_lo + 1
                sta offy_lo + 1
                lda a10_hi + 1
                sta offy_hi + 1
                clc                     ; t 0
                lda a10_lo
                adc a5_lo + 1
                sta offx_lo
                lda a10_hi
                adc a5_hi + 1
                sta offx_hi
                sec
                lda a10_lo + 1
                sbc a5_lo
                sta offy_lo
                lda a10_hi + 1
                sbc a5_hi
                sta offy_hi
                sec                     ; t 2
                lda a10_lo
                sbc a5_lo + 1
                sta offx_lo + 2
                lda a10_hi
                sbc a5_hi + 1
                sta offx_hi + 2
                clc
                lda a10_lo + 1
                adc a5_lo
                sta offy_lo + 2
                lda a10_hi + 1
                adc a5_hi
                sta offy_hi + 2
                rts

; step_x, step_y = STEP f.
step_of         lda f_lo
                sta step_x
                lda f_hi
                asl step_x
                rol a
                asl step_x
                rol a
                asl step_x
                rol a
                sta step_x + 1
                lda f_lo + 1
                sta step_y
                lda f_hi + 1
                asl step_y
                rol a
                asl step_y
                rol a
                asl step_y
                rol a
                sta step_y + 1
                rts

; ---------- the look's tests: is the car in a wall already? ----------
; A box round the point that leads hit a wall. Does it count? C set if so, and hit_what, hit_mov a wall's;
; unless the car is in a wall already (verify, the first time), and then C clear and no walls from here on.
walled          lda wv
                bne +
                jsr verify
                bcc ++
+               lda #$ff
                sta hit_what
                lda #0
                sta hit_mov
                sec
+               rts

; C set if none of the car's three points' boxes (car.hits's: its middle, and the axis each way; the corners vx,
; vy, lx, ly and 2 vx - lx, 2 vy - ly) touches a wall; else walls and pwalls 0. Once a look (wv).
verify          jsr guard
                bcc +
                jmp abort
+               lda #1
                sta wv
                sec                     ; the middle's: the car's pixel less 4
                lda POS_X + 1
                sbc #4
                sta bx
                sta vx
                lda POS_X + 2
                sbc #0
                sta bx + 1
                sta vx + 1
                sec
                lda POS_Y + 1
                sbc #4
                sta by
                sta vy
                lda POS_Y + 2
                sbc #0
                sta by + 1
                sta vy + 1
                jsr box
                bcs in_wall
                lda lx                  ; the one that leads
                sta bx
                lda lx + 1
                sta bx + 1
                lda ly
                sta by
                lda ly + 1
                sta by + 1
                jsr box
                bcs in_wall
                lda vx                  ; the other
                asl a
                tax
                lda vx + 1
                rol a
                tay
                txa
                sec
                sbc lx
                sta bx
                tya
                sbc lx + 1
                sta bx + 1
                lda vy
                asl a
                tax
                lda vy + 1
                rol a
                tay
                txa
                sec
                sbc ly
                sta by
                tya
                sbc ly + 1
                sta by + 1
                jsr box
                bcs in_wall
                sec                     ; (none)
                rts
in_wall         lda #0
                sta walls
                sta pwalls
                clc
                rts

; ---------- the look's tests: a probe ----------
; C set if the car at ox, oy from its pixel, m on, hits something (hit_what, hit_mov). Walls if pwalls: the box round
; the point that leads, its corner lx, ly from the car's pixel (box's test, by the tables); cars if m is from s_first
; to s_last.
hit             lda pwalls
                beq h_cars
                ldy #0                  ; Qx: none if bx is negative or past 2047, or past the last cell
                lda ox + 1
                bpl +
                dey
+               clc
                adc lx
                tax
                tya
                adc lx + 1
                cmp #8
                bcs h_wall
                tay
                lda shr3,x
                ora times32,y
                cmp #CELLS_ACROSS
                bcs h_wall
                tax
                lda qx_page,x
                sta h_cell + 2
                lda qx_bit,x
                sta h_bit + 1
                ldy #0                  ; Qy the same
                lda oy + 1
                bpl +
                dey
+               clc
                adc ly
                tax
                tya
                adc ly + 1
                cmp #8
                bcs h_wall
                tay
                lda shr3,x
                ora times32,y
                cmp #CELLS_ACROSS
                bcs h_wall
                tay
h_cell          lda cells,y
h_bit           and #0
                beq h_cars
h_wall          jsr walled
                bcc h_cars
                rts                     ; (C set: a wall)
h_cars          lda ncand
                beq h_none
                lda m
                cmp s_first
                bcc h_none
                cmp s_last
                bcc cars_q              ; (cars_q's test holds for a probe's ox, oy as for a try's)
h_none          clc
                rts

; ---------- the look's tests: cars ----------
; Does one of the bumper's points hit a car? A try's or a probe's: from ox, oy, C set if so (hit_what, hit_mov), and X
; dk if not. The entry is cars_q, further down. It looks along maj first, for all the cars at once, and then goes on
; to a version of the test written for the case, one of four: by maj, and for one car or for more.
;
; The macros of the test first: the points t 0-2 (ox, oy and COL_OFF's by dk) in turn, each against the cars' boxes in
; order (cars_n), or the one car's (cars_1); across f's major axis first (maj's other), where a miss most often is:
; the test at cars_q has already found the middle point within the boxes along maj.
cars_n          .macro                  ; \1 first (ox or oy), \2 its COL_OFF column, \3 \4 its box; \5-\8 the other's
                .for t := 0, t < 3, t += 1
                .block
                clc
                lda \1
                adc COL_OFF + 256 * (\2 + t),x
                lda \1 + 1
                adc COL_OFF + 256 * (\2 + 3 + t),x
                eor #$80
                sta ptx
                ldy #0
_car            cmp \3,y
                bcc _next
                cmp \4,y
                beq +
                bcs _next
+               clc                     ; (in: the other way)
                lda \5
                adc COL_OFF + 256 * (\6 + t),x
                lda \5 + 1
                adc COL_OFF + 256 * (\6 + 3 + t),x
                eor #$80
                cmp \7,y
                bcc _back
                cmp \8,y
                beq +
                bcs _back
+               jmp car_in
_back           lda ptx
_next           iny
                cpy ncand
                bne _car
                .bend
                .next
                clc                     ; (X: dk, for try_b)
                rts
                .endm
cars_1          .macro                  ; as cars_n, for the one car (its box at index 0)
                .for t := 0, t < 3, t += 1
                .block
                clc
                lda \1
                adc COL_OFF + 256 * (\2 + t),x
                lda \1 + 1
                adc COL_OFF + 256 * (\2 + 3 + t),x
                eor #$80
                cmp \3
                bcc _next
                cmp \4
                beq +
                bcs _next
+               clc                     ; (in: the other way)
                lda \5
                adc COL_OFF + 256 * (\6 + t),x
                lda \5 + 1
                adc COL_OFF + 256 * (\6 + 3 + t),x
                eor #$80
                cmp \7
                bcc _next
                cmp \8
                beq +
                bcs _next
+               ldy #0
                jmp car_in
_next
                .bend
                .next
                clc                     ; (X: dk, for try_b)
                rts
                .endm

; And the test before it: none, and not a point tried, if the middle point is further along maj from all their
; boxes than the other two can be (qlo, qhi: the boxes along maj together, w wider each way: floor((a + d) / 256)
; is within ceil(|d| / 256) of floor(a / 256), and the points along maj are 5 f across from the middle one).
q_x             .macro                  ; (maj x)
                ldx dk
                clc
                lda ox
                adc COL_OFF + 256 * 1,x
                lda ox + 1
                adc COL_OFF + 256 * 4,x
                eor #$80
                cmp qlo
                bcc +
                cmp qhi
                bcc ++
+               clc                     ; (none: X dk, for try_b)
                rts
+
                .endm
q_y             .macro                  ; (maj y)
                ldx dk
                clc
                lda oy
                adc COL_OFF + 256 * 7,x
                lda oy + 1
                adc COL_OFF + 256 * 10,x
                eor #$80
                cmp qlo
                bcc +
                cmp qhi
                bcc ++
+               clc                     ; (none: X dk, for try_b)
                rts
+
                .endm
cars_q          jmp q_xn                ; (the address of one of the four: tries sets it, from q_at_lo, q_at_hi)
q_xn            #q_x
                #cars_n oy, 6, cyl, cyh, ox, 0, cxl, cxh
q_x1            #q_x
                #cars_1 oy, 6, cyl, cyh, ox, 0, cxl, cxh
q_yn            #q_y
                #cars_n ox, 0, cxl, cxh, oy, 6, cyl, cyh
q_y1            #q_y
                #cars_1 ox, 0, cxl, cxh, oy, 6, cyl, cyh
q_at_lo         .byte <q_xn, <q_yn, <q_x1, <q_y1
q_at_hi         .byte >q_xn, >q_yn, >q_x1, >q_y1
car_in          lda cid,y
                sta hit_what
                lda cmov,y
                sta hit_mov
                sec
                rts

; ---------- the look's tests: walls ----------
; pwalls 0 if the box at lo_s and at sd (tried: no wall) is in no wall's cell on the way between: there, it is
; in a cell from lo_s's to sd's each way (it moves 8 pixels at most, so by 1 cell at most), so if neither of
; the two cells off that corner is a wall's, none is.
between         sec                     ; Qx, Qy at lo_s: wcx, wcy less f
                lda wcx
                sbc f_lo
                lda wcx + 1
                sbc f_hi
                tax
                ldy wcy + 1             ; (Qx at lo_s, Qy at sd)
                jsr cell_wall
                bcs +
                sec
                lda wcy
                sbc f_lo + 1
                lda wcy + 1
                sbc f_hi + 1
                tay
                ldx wcx + 1             ; (Qx at sd, Qy at lo_s)
                jsr cell_wall
                bcs +
                lda #0
                sta pwalls
+               rts

; C set if the box with its corner in cell X, Y touches a wall or the city's edge (past it, either way).
cell_wall       cpx #CELLS_ACROSS
                bcs +
                lda qx_page,x
                sta cw_cell + 2
                lda qx_bit,x
                sta cw_bit + 1
                cpy #CELLS_ACROSS
                bcs +
cw_cell         lda cells,y
cw_bit          and #0
                cmp #1
+               rts

; C set if the box with its top left corner at bx, by (9 pixels square: a point less 4 each way) touches a wall
; or the city's edge (car.box's test), from the cells.
box             ldy bx + 1              ; Qx = bx / 8: none if bx is negative or past 2047 ...
                cpy #8
                bcs off_box
                ldx bx
                lda shr3,x
                ora times32,y
                cmp #CELLS_ACROSS       ; ... or past the last cell
                bcs off_box
                tax
                lda qx_page,x
                sta cell_at + 2
                lda qx_bit,x
                sta cell_bit + 1
                ldy by + 1              ; Qy the same
                cpy #8
                bcs off_box
                ldx by
                lda shr3,x
                ora times32,y
                cmp #CELLS_ACROSS
                bcs off_box
                tax
cell_at         lda cells,x
cell_bit        and #0
                cmp #1                  ; (C set if its bit is)
                rts
off_box         sec
                rts

; ---------- the look's tests: the time ----------
; C set past GUARD_LINE (or on into the next frame): give up.
guard           lda $d011
                bpl +
                lda $d012               ; lines 256 on
                cmp #GUARD_LINE - 256
                rts
+               lda $d012
                cmp #250                ; (the bottom interrupt's, on: else the next frame)
                bcs +
                sec
                rts
+               clc
                rts

; ---------- the arithmetic ----------
; fmag, fbig, fsig X (0 x, 1 y) from car.sine's A (low), Y (high): |f| (fbig 1 for 256) and its sign ($80 if
; negative).
set_f           cpy #0
                beq +
                bmi ++
                lda #0                  ; 256
                sta fmag,x
                lda #1
                sta fbig,x
                lda #0
                beq +++
+               sta fmag,x
                lda #0
                sta fbig,x
                beq ++
+               eor #$ff                ; negative
                clc
                adc #1
                sta fmag,x
                lda #0
                adc #0                  ; (-256)
                sta fbig,x
                lda #$80
+               sta fsig,x
                rts

; g_mul and h_mul pointed at f (q_dk's): v c = q(v + c) - q(v - c) (q(n) = n * n / 4, rounded down: v + c and
; v - c are both odd or both even), for v within 89 (Y = v + 128) and c fx (g_mul) or fy (h_mul), from -256 to
; 256. qs_lo + 384 is q(0), so q(v + c) is at qs_lo + 256 + c + Y. X kept.
set_q           ldy f_hi                ; + fx
                lda f_lo
                #q_at g_p, g_ph
                sec                     ; - fx
                lda #0
                sbc f_lo
                sta t_lo
                lda #0
                sbc f_hi
                tay
                lda t_lo
                #q_at g_m, g_mh
                ldy f_hi + 1            ; + fy
                lda f_lo + 1
                #q_at h_p, h_ph
                sec                     ; - fy
                lda #0
                sbc f_lo + 1
                sta t_lo
                lda #0
                sbc f_hi + 1
                tay
                lda t_lo
                #q_at h_m, h_mh
                rts

q_at            .macro                  ; c (A low, Y high) at \1 (qs_lo's) and \2 (qs_hi's)
                sta \1 + 1
                sta \2 + 1
                tya
                clc
                adc #>(qs_lo + 256)     ; (> takes all of what follows)
                sta \1 + 2
                tya
                clc
                adc #>(qs_hi + 256)     ; (> takes all of what follows)
                sta \2 + 2
                .endm

; plo, phi (and A) = v fx (g_mul) or v fy (h_mul), Y = v + 128, v within 89: 1/256 pixel. X kept.
g_mul           sec
g_p             lda qs_lo,y             ; (set_q's: q(v + fx) ...
g_m             sbc qs_lo,y             ; ... less q(v - fx))
                sta plo
g_ph            lda qs_hi,y
g_mh            sbc qs_hi,y
                sta phi
                rts
h_mul           sec
h_p             lda qs_lo,y
h_m             sbc qs_lo,y
                sta plo
h_ph            lda qs_hi,y
h_mh            sbc qs_hi,y
                sta phi
                rts

; plo, phi = m1 * m2 (unsigned): q(m1 + m2) - q(|m1 - m2|).
mul8            lda m1
                sec
                sbc m2
                bcs +
                eor #$ff
                adc #1                  ; (C clear)
+               tay
                lda m1
                clc
                adc m2
                tax
                bcs +
                sec
                lda q_lo,x
                sbc q_lo,y
                sta plo
                lda q_hi,x
                sbc q_hi,y
                sta phi
                rts
+               sec
                lda q_lo + 256,x
                sbc q_lo,y
                sta plo
                lda q_hi + 256,x
                sbc q_hi,y
                sta phi
                rts

; ---------- how hard ----------
; A = how hard to brake (the speed less this a frame), going v the way it looks, left (1/256 pixel) to stop:
; v * v / 2 (left - SHORT) (at least LEAST), less the drag the car has anyway (car.drag's v / 128), from 1 to
; HARD_AHEAD (or HARD_BACK backwards); 0 below SLOW, to roll out.
brake_for       lda vhi
                bne +
                lda vlo
                cmp #SLOW
                bcs +
                lda #0
                rts
+               lda vhi                 ; vc = v, at most 2047
                cmp #8
                bcc +
                lda #$ff
                sta vcl
                lda #7
                sta vch
                bne ++
+               sta vch
                lda vlo
                sta vcl
+               sec                     ; dv = 2 * max(LEAST, left - SHORT)
                lda left
                sbc #<SHORT
                sta dv
                lda left + 1
                sbc #>SHORT
                sta dv + 1
                bcc +
                bne ++
                lda dv
                cmp #LEAST
                bcs ++
+               lda #LEAST
                sta dv
                lda #0
                sta dv + 1
+               asl dv
                rol dv + 1
                lda vcl                 ; n = vc * vc: l * l ...
                sta m1
                sta m2
                jsr mul8
                lda plo
                sta n0
                lda phi
                sta nn
                lda #0
                sta n2
                lda vch
                beq +
                sta m1                  ; ... + 2 h l * 256 ...
                lda vcl
                sta m2
                jsr mul8
                asl plo
                rol phi
                clc
                lda nn
                adc plo
                sta nn
                lda n2
                adc phi
                sta n2
                lda vch                 ; ... + h * h * 65536
                sta m1
                sta m2
                jsr mul8
                clc
                lda n2
                adc plo
                sta n2
+               lda #0                  ; t = dv * 128
                sta t0
                lda dv
                sta t1
                lda dv + 1
                sta t2
                lsr t2
                ror t1
                ror t0
                jsr sub_t
                lda #127                ; n / dv: 128 or more, as hard as it goes
                bcs +
                lda #0
                sta qt
                ldx #7
-               lsr t2
                ror t1
                ror t0
                jsr sub_t
                rol qt
                dex
                bne -
                lda vcl                 ; less the drag
                asl a
                lda vch
                rol a
                sta t0
                lda qt
                sec
                sbc t0
                bcc at_least
                beq at_least
+               ldx way
                bmi +
                cmp #HARD_AHEAD
                bcc hard
                lda #HARD_AHEAD
                rts
+               cmp #HARD_BACK
                bcc hard
                lda #HARD_BACK
                rts
at_least        lda #1
hard            rts

; n = n - t if that is not negative, C set; else C clear.
sub_t           sec
                lda n0
                sbc t0
                sta r0
                lda nn
                sbc t1
                sta r1
                lda n2
                sbc t2
                bcc +
                sta n2
                lda r1
                sta nn
                lda r0
                sta n0
+               rts

; ---------- the tables by speed, and small ones ----------
reach_tab                               ; by the speed's 32nds of a pixel a frame, the top of each
                .for i := 0, i < 64, i += 1
                .byte reach_of(i * 32 + 31)
                .next
r_tab                                   ; and r + 1 for its reach (people within r)
                .for i := 0, i < 64, i += 1
                .byte r_by(FROM_AHEAD + reach_of(i * 32 + 31) * 256) + 1
                .cerror r_short(FROM_AHEAD + reach_of(i * 32 + 31) * 256), "r_tab: a person further than r could be in the way"
                .next
                .cerror r_short(FROM_BACK + REACH_BACK * 256), "r behind: a person further than it could be in the way"
bit_of          .byte 1, 2, 4, 8, 16, 32, 64, 128
times32         .byte range(8) * 32
wall_lo         .byte <(wall_bits + range(14) * MAP_SIZE) ; (one more: an even page reads it, unused)
wall_hi         .byte >(wall_bits + range(14) * MAP_SIZE)
spread_of       .function w             ; a page's 8 cells across from its 5 tiles' walls (bits 0-4 of w): cell 2 j
                .endf ((w & 1) | (((w | (w >> 1)) & 1) << 1) | (((w >> 1) & 1) << 2) | ((((w >> 1) | (w >> 2)) & 1) << 3) | (((w >> 2) & 1) << 4) | ((((w >> 2) | (w >> 3)) & 1) << 5) | (((w >> 3) & 1) << 6) | ((((w >> 3) | (w >> 4)) & 1) << 7))
spread                                  ; touches tile j, cell 2 j + 1 tiles j and j + 1
                .for w := 0, w < 32, w += 1
                .byte spread_of(w)
                .next

; ---------- the walls of the city ----------
; The tiles' walls: bit j of byte k * 98 + r set for the tile in row r, column 8 k + j, if it is a wall (car.asm's
; tile_kind, WALL, from the map and tiles the game is built from: main.asm's CITY_MAP_FILE and CITY_TILES_FILE,
; Sleazeburg128's) or off the map.
MAP             = binary(game.CITY_MAP_FILE)
KIND            = binary(game.CITY_TILES_FILE, game.BRAKES_KIND_AT, 256)
off_map         .function tr, tc
                .endf tr < 0 || tr >= MAP_SIZE || tc < 0 || tc >= MAP_SIZE
wall            .function tr, tc
                .endf off_map(tr, tc) ? true : KIND[MAP[tr * MAP_SIZE + tc]] == game.WALL
bit_at          .function tr, tc, j     ; bit j, for the tile in row tr, column tc + j
                .endf wall(tr, tc + j) ? 1 << j : 0
four            .function tr, tc        ; four tiles' bits, from column tc
                .endf bit_at(tr, tc, 0) | bit_at(tr, tc, 1) | bit_at(tr, tc, 2) | bit_at(tr, tc, 3)
; They are run-length packed here, to save room in the program file, as only init needs their 1274 bytes (it unpacks
; them to wall_bits, past the end of the code): a run of 3 to 255 of a byte, or the byte RLE_ESC itself, as RLE_ESC,
; its length, the byte; other bytes as they are; RLE_ESC, 0 at the end.
RLE_ESC         = $ff
WALL_LIST       := []
                .for k := 0, k < 13, k += 1
                .for r := 0, r < MAP_SIZE, r += 1
WALL_LIST       ..= [four(r, 8 * k) | four(r, 8 * k + 4) << 4]
                .next
                .next
WALL_LIST_END   := WALL_LIST .. [-1]    ; (no byte is -1: the end of a run)
walls_rle
rle_i           := 0
                .while rle_i < len(WALL_LIST)
rle_v           := WALL_LIST[rle_i]
rle_n           := 1
                .while WALL_LIST_END[rle_i + rle_n] == rle_v && rle_n < 255
rle_n           += 1
                .next
                .if rle_n >= 3 || rle_v == RLE_ESC
                .byte RLE_ESC, rle_n, rle_v
                .else
                .byte WALL_LIST[rle_i:rle_i + rle_n]
                .endif
rle_i           += rle_n
                .next
                .byte RLE_ESC, 0
                .cerror 4 * (CELL_PAGES - 1) + 4 >= 13 * 8, "the tiles' walls are too narrow for the cells"

; ---------- the variables ----------
; The tests read the 18 bytes from way to reach as one block (tests/e2e/assist-model.mjs readAssist).
way             .byte 0                 ; 1 looking ahead, $ff behind
ulo             .byte 0                 ; u: the forward speed
uhi             .byte 0
vlo             .byte 0                 ; v: the speed the way it looks
vhi             .byte 0
seen            .byte 0                 ; what it saw last (0 nothing), whether it sees it, and the passes to
sees            .byte 0                 ; forgetting it
forget          .byte 0
told            .byte 0                 ; 1: it has said to let go of the gas
left            .word 0                 ; how far to stop in, 1/256 pixel
aborts          .byte 0                 ; looks given up, out of time (for the tests)
found           .byte 0                 ; the look's
dist            .word 0
what            .byte 0
moving          .byte 0
reach           .byte 0
lim             .word 0
idx             .byte 0
idx_car         .byte 0
dx              .byte 0
dy              .byte 0
along           .word 0
aside           .word 0
d               .word 0
walls           .byte 0                 ; walls to try: 0 once verify finds the car in one ...
wv              .byte 0                 ; ... which it looks at once (1)
dk              .byte 0                 ; the look's direction (k), and init's
look_sp         .byte 0                 ; the stack at look (abort)
s_next          .byte 0                 ; where the walls-only tries stop for the cars ($ff: none)
s_stop          .byte 0                 ; where these tries stop: s_next (or s_last) or lim1, the nearer
at_b            .byte 0                 ; a hit from try_b (ox, oy at sd)
vx              .word 0                 ; the middle's box's corner (verify)
vy              .word 0
lx              .word 0                 ; the corner of the box round the point that leads
ly              .word 0
bx              .word 0                 ; box's
by              .word 0
page_g          .byte 0                 ; init's
row_r           .byte 0
five_r          .byte 0
ncand           .byte 0
cx              .byte 0
cy              .byte 0
hx              .byte 0
hy              .byte 0
cxl             .fill SLOTS, 0
cxh             .fill SLOTS, 0
cyl             .fill SLOTS, 0
cyh             .fill SLOTS, 0
cid             .fill SLOTS, 0
cmov            .fill SLOTS, 0
a5_lo           .fill 2, 0              ; 5 f and 10 f: x, y
a5_hi           .fill 2, 0
a10_lo          .fill 2, 0
a10_hi          .fill 2, 0
near_r          .byte 0                 ; cars within this less 1 each way ...
neg_r           .byte 0                 ; ... and -it
offx_lo         .fill 3, 0
offx_hi         .fill 3, 0
offy_lo         .fill 3, 0
offy_hi         .fill 3, 0
step_x          .word 0
step_y          .word 0
f_lo            .fill 2, 0              ; f: x, y
f_hi            .fill 2, 0
wcx             .word 0                 ; the cell of the point that leads, in 256ths (wc)
wcy             .word 0
lim1            .byte 0
low3            .fill 2, 0              ; ox, oy's low 3 bits
maj             .byte 0                 ; the car scan's (prune_by)
m_eor           .byte 0
mn_mag          .byte 0                 ; (init's)
mn_sig          .byte 0
sw_lo           .byte 0
sw_hi           .byte 0
s_first         .byte 0
s_last          .byte 0
c_a             .byte 0
c_near          .byte 0
c_tt            .byte 0
lo_x            .word 0                 ; the bisect's
lo_y            .word 0
hv2_lo          .fill 2, 0              ; (init's: 2 f and 4 f, x and y)
hv2_hi          .fill 2, 0
hv4_lo          .fill 2, 0
hv4_hi          .fill 2, 0
qw              .byte 0
qlo             .byte 0                 ; cars_q's
qhi             .byte 0
sd              .byte 0
lo_s            .byte 0
hi_s            .byte 0
m               .byte 0
what_hi         .byte 0
mov_hi          .byte 0
hit_what        .byte 0
pwalls          .byte 0                 ; walls in the probes
hit_mov         .byte 0
ox              .word 0
oy              .word 0
ptx             .byte 0
pty             .byte 0
t_lo            .byte 0
fmag            .fill 2, 0
fbig            .fill 2, 0
fsig            .fill 2, 0
near_rp         .byte 0                 ; people within this less 1 each way ...
neg_rp          .byte 0                 ; ... and -it
q_dk            .byte 0                 ; the k g_mul and h_mul are for
m1              .byte 0
m2              .byte 0
plo             .byte 0
phi             .byte 0
vcl             .byte 0
vch             .byte 0
dv              .word 0
n0              .byte 0
nn              .byte 0
n2              .byte 0
t0              .byte 0
t1              .byte 0
t2              .byte 0
r0              .byte 0
r1              .byte 0
qt              .byte 0

; ---------- the tables init makes ----------
                .virtual LOW            ; the quarter squares (init), in bank 1's own RAM below its code (LOW's)
q_lo            .fill 512
q_hi            .fill 512
qs_lo           .fill 768               ; q(n) for n from -384 (n + 384), for g_mul and h_mul
qs_hi           .fill 768
low_end
                .endv
                .virtual (* + 255) & $ff00 ; the rest (init), past what src/c128.asm copies
d_cols          .fill len(DIR_VARS) * 256 ; the directions' tables: DIR_VARS, a page each, by k ...
d_axm           .fill 256               ; ... and the axis less 4, x and y
d_aym           .fill 256
cells           .fill CELL_PAGES * 256  ; (from a page)
five            .fill MAP_SIZE + 1
qx_page         .fill CELLS_ACROSS      ; by the cell across: its page of the cells ...
qx_bit          .fill CELLS_ACROSS      ; ... and its bit
                .fill (256 - (* & 255)) & 255
shr3            .fill 256               ; the shifts, by the byte (from a page)
shr5            .fill 256
shl3            .fill 256
shl5            .fill 256
wall_bits       .fill 13 * MAP_SIZE     ; the tiles' walls (unpacked from walls_rle)
virtual_end
                .endv
                .cerror virtual_end > $d000, "the quarter squares, the cells, the shifts and the walls run into I/O"
                .bend
