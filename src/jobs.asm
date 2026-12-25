; SPDX-License-Identifier: GPL-2.0-or-later
; The jobs, by the browser game's design (specs/design.md there, "Jobs"): so far the deliveries, SKATE OR DIE and
; EXECUTIVE TRANSPORT. A job starts at one of five J markers. A delivery's drop is an X on a pavement 650-1300
; pixels away; reaching it within the time pays. SKATE OR DIE pays for 3 skaters killed by the player within the
; time (rider): no X, no arrow, and while it runs half the passers-by who come are skaters (people.odds).
; EXECUTIVE TRANSPORT parks a white car with no driver, the limo, facing east on a pavement 500-1100 pixels
; away (limo_put), a flashing ! over it; getting in (taking) is 10 heat and puts the X at the chop shop; reaching
; that at the wheel of the limo (at_x), the player steps out and the limo is gone (chop). Sinking it botches the
; job (left). Both happen in the next frame's tick (soon), outside the I/O area's gates.
; The markers are pickups (pickups.asm): the J's are its slots J_FIRST on, the X the slot after (DROP), so they
; are looked at, shown and reached as pickups are. They share the paint shop's marker frame, its letter written
; in when another is wanted (letter). The arrow is the paint shop's (pickups.arrow_round), pointed here when it
; is not pointing there (target). Row 2 of the panel says the job and its time (tick).
;
; Where the C64 differs: the jobs come in turn, PIZZA? SURE., SKATE OR DIE, EXECUTIVE TRANSPORT and CONSULTING
; FEE, the others between them still to come, and a lap is once round the four; the limo is a car like any
; other, white (the C64 has one picture for every car), and its ! is a marker a tile north of it; it is
; reached as the X is, within 11 pixels, not 18; with no car damage yet it cannot blow up; the skaters counted are on row 2, after the
; title (0/3, 1/3 ...), not above where each fell; the drop is a pavement or plaza tile picked by a distance within about 6 % (big + small / 2 in
; tiles, 41 to 81); markers are at a tile's middle (a J 8 pixels east of the browser's); JOB DONE and JOB
; BOTCHED are messages on the message row (the banners along the top are #187); no sounds yet.
jobs            .block
J_FIRST         = pickups.COUNT         ; the J's slots ...
DROP            = J_FIRST + 5           ; ... and the X's
KIND_J          = 5                     ; (pickups' kinds 0-4 are what can be picked up)
KIND_X          = 6
KIND_LIMO       = 7                     ; the ! over the limo, which is not reached: the limo is got into
JOBS            = 4
KILL_ODDS       = 128                   ; a kill job: a random byte below this, someone new is a skater (half)
COUNT_AT        = 15                    ; row 2: the skaters counted, after the title (0/3)
KILL_JOB        = 1                     ; SKATE OR DIE: its words and title are swapped for SCOOTER SEASON's on
                                        ; Sleazeburg128's modern (title-page.asm)

; Variables, in the car's sprite frames' last bytes, which the video chip does not show.
on              = CAR_FRAMES + 0 * 64 + 63      ; 1 while a job runs
next            = CAR_FRAMES + 1 * 64 + 63      ; the job a J starts: 0 to JOBS - 1
lap             = CAR_FRAMES + 2 * 64 + 63      ; times round them
mins            = CAR_FRAMES + 3 * 64 + 63      ; the time left: minutes ...
secs            = CAR_FRAMES + 4 * 64 + 63      ; ... and seconds, in binary-coded decimal
ticks           = CAR_FRAMES + 5 * 64 + 63      ; frames to the next half second
half            = CAR_FRAMES + 6 * 64 + 63      ; 1 in a second's second half
ink             = CAR_FRAMES + 7 * 64 + 63      ; row 2's colour, to be ...
inked           = CAR_FRAMES + 8 * 64 + 63      ; ... and as it is
shown           = CAR_FRAMES + 9 * 64 + 63      ; the letter in the marker's frame: 0 P, 1 J, 2 X, 3 !
tries           = CAR_FRAMES + 10 * 64 + 63
dist            = CAR_FRAMES + 11 * 64 + 63     ; (pick: the bigger distance, then the sum)
flip            = CAR_FRAMES + 12 * 64 + 63     ; the arrow's flash, a round each
best            = CAR_FRAMES + 13 * 64 + 63     ; (target: the nearest J so far)
pay_lo          = CAR_FRAMES + 14 * 64 + 63
pay_hi          = CAR_FRAMES + 15 * 64 + 63
limo            = PICKUP_FRAMES + 0 * 64 + 63   ; the limo's place in the traffic's tables, kept; or $ff (none, or
                                                ; the player is in it)
steal           = PICKUP_FRAMES + 1 * 64 + 63   ; 1 while a limo job runs
in_limo         = PICKUP_FRAMES + 2 * 64 + 63   ; 1 while the player drives the limo
end_as          = PICKUP_FRAMES + 3 * 64 + 63   ; 0; or in the next tick, $ff the limo at the chop shop (chop), or
                                                ; the message of a job botched (the limo sunk)
got             = PICKUP_FRAMES + 4 * 64 + 63   ; 1: NICE LIMO to say, after the car's hint (taking, said_got)
HALL_COL        = 31                    ; the drop when no pavement is found: city hall (496, 1000)
HALL_ROW        = 62
NEAR            = 41                    ; the drop's distance in tiles: 650 / 16 ...
FAR             = 81                    ; ... to 1300 / 16
NEAR_LIMO       = 31                    ; the limo's: 500 / 16 ...
FAR_LIMO        = 69                    ; ... to 1100 / 16
CHOP_COL        = 6 * 12 + 7            ; the chop shop (the browser's CHOP, 1264, 1192), in tiles
CHOP_ROW        = 6 * 12 + 2
LIMO_HEAT       = 2 * 10                ; getting into the limo: a crime of 10 (heat_a counts halves)
TIME_COL        = 35                    ; row 2: the time m:ss
J_COL           = (2 * 12 + 7, 5 * 12 + 7, 3 * 12 + 7, 7 * 12 + 7, 0 * 12 + 7) ; the five J's: the browser
J_ROW           = (2 * 12 + 2, 4 * 12 + 2, 7 * 12 + 2, 0 * 12 + 2, 4 * 12 + 2) ; game's JOBPTS, in tiles
DONE_AT         = 12                    ; where the pay's digits go in MSG_DONE

                .section top_low        ; (where there is room: TOP_CODE, waiting.asm)
; A new game: the first job next, the J's in their places; then as at a job's end.
reset           lda #0
                sta next
                sta lap
; No job (done, botched, busted or wasted): the J's back, the X gone, row 2 says so in grey.
ended           lda #0
                sta on
                sta steal
                sta in_limo
                sta end_as
                sta got
                lda #$ff                ; a limo the player is not in is no longer kept
                sta limo
                lda #people.RIDER_ODDS  ; the skaters as many as ever
                sta people.odds + 1
                lda #pickups.AWAY
                sta pickups.kind + DROP
                lda #KIND_J
                jsr j_kinds
                lda #GREY
                ldx #no_job - lines
; Row 2: text X of lines (to a 0), in colour A, the rest of it blank.
row2            sta ink
                ldy #0
-               lda lines,x
                beq +
                sta status.PANEL + status.ROW2,y
                inx
                iny
                bne -
+               lda #' '
-               sta status.PANEL + status.ROW2,y
                iny
                cpy #40
                bne -
                rts

; The J's all of kind A.
j_kinds         ldx #4
-               sta pickups.kind + J_FIRST,x
                dex
                bpl -
                rts

; Busted or wasted (police.down_io, under the I/O area): the job is lost, the same one next.
lost            jsr ended
                jmp police.make_banner

; The X or the ! reached (taken, kind A compared with KIND_X): a delivery's X is done; the chop shop's, at the
; wheel of the limo, is in the next tick (chop); the ! is nothing.
at_x            bne no_x
                lda steal
                beq done
                lda in_limo
                beq no_x
                lda #$ff
; The job ends in the next tick, as end_as A says (tick): outside the gates, after the frame's pickups.
soon            sta end_as
                lda #1
                sta ticks
                sta half
no_x            rts
; Done (the X reached: taken; the last skater: pickups.rider; the limo at the chop shop: chop), paid by the job and the lap (half as much again each
; lap), and the next job.
done            ldx next
                lda #0                  ; (every job pays whole hundreds)
                sta pay_lo
                lda j_pay_hi,x
                sta pay_hi
                ldy lap
                sed
-               dey
                bmi +
                clc
                lda pay_lo
                adc j_half_lo,x
                sta pay_lo
                lda pay_hi
                adc j_half_hi,x
                sta pay_hi
                bcc -                   ; (to $9999: a lap or two past the goal)
+               cld
                lda pay_lo
                ldy pay_hi
                jsr pickups.pay
                lda #1
                sta status.changed
                ldx #status.MSG_DONE
                jsr status.say
                lda pay_hi              ; its digits into the message: "+$1500"
                ldx #0
                jsr digits
                lda pay_lo
                jsr digits
                inc next
                lda next
                cmp #JOBS
                bcc +
                lda #0
                sta next
                inc lap
+               jmp ended
; The drop: a pavement or plaza tile NEAR to FAR tiles from the player's (pickups.p_col, p_row), as the
; distance big + small / 2 has it, and out of sight of the paint shop; city hall if none in 255 tries.
pick            ldx next                ; (the job's distances, and whether it is the limo's)
                lda j_near,x
                sta near_at + 1
                lda j_far,x
                sta far_at + 1
                lda j_steal,x
                sta steal
                lda #0
                sta tries
again           dec tries
                beq hall
                jsr pickups.rnd
                cmp #MAP_SIZE
                bcs again
                sta pickups.col + DROP
                jsr pickups.rnd
                cmp #MAP_SIZE
                bcs again
                sta pickups.row + DROP
                tax
                ldy pickups.col + DROP
                jsr pickups.kind_of
                cmp #pickups.PAVEMENT
                bne again
                lda pickups.col + DROP  ; not in sight with the paint shop's P (the two share a frame): not
                cmp #pickups.PAINT_COL + 20     ; within 19 columns and 10 rows of it
                bcs +
                lda pickups.row + DROP
                sbc #pickups.PAINT_ROW - 10 - 1 ; (the carry clear: row - (PAINT_ROW - 10))
                cmp #21
                bcc again
+
                lda pickups.col + DROP  ; the two distances: the bigger in dist, the smaller in A
                ldy #0
                jsr apart
                sta dist
                lda pickups.row + DROP
                iny
                jsr apart
                cmp dist
                bcc +
                ldy dist
                sta dist
                tya
+               lsr
                clc
                adc dist
near_at         cmp #NEAR
                bcc again
far_at          cmp #FAR + 1            ; (the operands: the job's, pick)
                bcs again
                bcc placed
hall            lda #HALL_COL
                sta pickups.col + DROP
                lda #HALL_ROW
                sta pickups.row + DROP
; The X there; or the limo, and the ! a tile north of it.
placed          lda #KIND_X
                ldx steal
                beq +
                jsr limo_put
                dec pickups.row + DROP
                lda #KIND_LIMO
+               sta pickups.kind + DROP
                rts
; Car X got into (foot.take_io, under the I/O area): the limo is driven from now; the first time, a crime of 10,
; the X at the chop shop, and NICE LIMO to say after the car's hint (said_got). X kept.
taking          lda #0
                cpx limo
                bne +
                lda #$ff                ; (the player's car now, not in the tables)
                sta limo
                lda pickups.kind + DROP
                cmp #KIND_LIMO
                bne in_it
                txa
                pha
                lda #LIMO_HEAT
                jsr status.heat_a
                pla
                tax
                lda #CHOP_COL
                sta pickups.col + DROP
                lda #CHOP_ROW
                sta pickups.row + DROP
                lda #KIND_X
                sta pickups.kind + DROP
                sta got                 ; (not 0)
in_it           lda #1
+               sta in_limo
                rts
                .send

                .section io_code        ; (under the I/O area, where there is room: main.asm)
; A J or the X reached (pickups.take_io, under the I/O area): kind A.
taken           cmp #KIND_X
                bcc +
                jmp at_x
+               lda #pickups.AWAY       ; a J: the J's go ...
                jsr j_kinds
                ldx next
                lda j_odds,x            ; ... a kill job has more skaters ...
                sta people.odds + 1
                bmi +
                jsr pick                ; ... a delivery its X, or the limo and its ! ...
                ldx next
+                                       ; ... and the job's time, title and words
                lda j_mins,x
                sta mins
                lda j_secs,x
                sta secs
                lda #1
                sta on
                sta ticks
                lsr half                ; (0 or 1: to 0)
                lda j_msg,x
                pha
                lda j_title,x
                tax
                lda #YELLOW
                jsr row2
                pla
                tax
                jmp status.say
                .send


                .section police_high    ; (where there is room: HIGH_CODE, waiting.asm)
; Once a frame (main.asm): row 2's colour if it is to change; with a job, its time, a second at a time.
tick            lda ink
                cmp inked
                beq +
                sta inked
                ldx #TIME_COL - 1
-               sta status.COLOURS + status.ROW2,x
                dex
                bpl -
+               lda on
                beq out
                dec ticks
                bne out
                lda #25
                sta ticks
                lda half
                eor #1
                sta half
                bne show_time
                lda end_as              ; the limo at the chop shop, or sunk: now (soon)
                bne ending
                lda secs                ; a second gone: none left is botched
                ora mins
                beq botched
                sed
                sec
                lda secs
                sbc #1
                bcs +
                dec mins
                lda #$59
+               sta secs
                cld
show_time       lda mins
                ora #'0'
                sta status.PANEL + status.ROW2 + TIME_COL
                lda #':'
                sta status.PANEL + status.ROW2 + TIME_COL + 1
                lda secs
                lsr
                lsr
                lsr
                lsr
                ora #'0'
                sta status.PANEL + status.ROW2 + TIME_COL + 2
                lda secs
                and #15
                ora #'0'
                sta status.PANEL + status.ROW2 + TIME_COL + 3
                lda #YELLOW             ; under 15 seconds, red every other half second
                ldx mins
                bne +
                ldx secs
                cpx #$15
                bcs +
                ldx half
                beq +
                lda #RED
+               ldx #3
-               sta status.COLOURS + status.ROW2 + TIME_COL,x
                dex
                bpl -
out             rts
ending          jmp chop
botched         ldx #status.MSG_BOTCHED
said_end        jsr status.say
                jmp ended
; The two digits of A into the message at DONE_AT + X.
digits          pha
                lsr
                lsr
                lsr
                lsr
                jsr digit
                pla
                and #15
digit           ora #'0'
                sta msg_buf + DONE_AT,x
                inx
                rts
                .send

                .section police_high    ; (where there is room: HIGH_CODE, waiting.asm)
                .section low_code       ; (in the main code, which is not packed: main.asm)
; A J or the X in sight (pickups.sight, Y = A = its kind): the marker's frame with its letter, flashing.
mark            sbc #KIND_J - 1         ; (the carry is set) 1 J, 2 X, 3 !
                jsr letter
                lda #MARKER_FRAMES / 64
                sta sprites.sp
                lda pickups.clock
                and #8
                beq +
                lda flash - KIND_J,y
                .byte $2c               ; (bit: past the next)
+               lda #YELLOW | $80
                sta sprites.sc
                lda #0
                jmp pickups.in_view
flash           .byte PURPLE | $80, RED | $80, BLACK | $80
; Four pixel pairs by eight lines each, '#' the sprite's colour (10), else black (01): tools/assets.mjs's.
glyphs          .byte $a9, $96, $96, $a9, $95, $95, $95, $55    ; P
                .byte $6a, $56, $56, $56, $56, $96, $69, $55    ; J
                .byte $96, $96, $69, $69, $69, $96, $96, $55    ; X
                .byte $69, $69, $69, $69, $69, $55, $69, $55    ; !

                .send
; The marker's frame with letter A (0 P, 1 J, 2 X, 3 !), if it has not. X, Y kept.
letter          cmp shown
                beq +
                sta shown
                stx pickups.keep_x
                sty dist
                asl
                asl
                asl
                tax
                ldy #0
-               lda glyphs,x
                sta MARKER_FRAMES + 6 * 3 + 1,y
                inx
                iny
                iny
                iny
                cpy #8 * 3
                bne -
                ldx pickups.keep_x
                ldy dist
+               rts

; The arrow's target (pickups.arrow_round) when it is not the paint shop: the X with a job, white and yellow by
; turns; else the nearest J (the bigger distance in tiles), white. C clear, A its colour, t_lo + 2 on its place.
target          bit people.odds + 1     ; a kill job: no arrow
                bpl +
                pla
                pla
                jmp pickups.arrow_off
+               lda on
                beq nearest
                ldx #DROP
                lda flip
                eor #1
                sta flip
                beq +
                lda #YELLOW
                .byte $2c
+               lda #WHITE
                bne aim
nearest         lda #$ff
                sta dist
                ldx #J_FIRST + 4
-               jsr far_j
                cmp dist
                bcs +
                sta dist
                stx best
+               dex
                cpx #J_FIRST
                bcs -
                ldx best
                lda #WHITE
aim             pha
                jsr pickups.middle
                ldx #1                  ; (y, then x)
                ldy #2
-               lda pickups.mid_x,y
                sta pickups.t_lo + 2,x
                lda pickups.mid_x + 1,y
                sta pickups.t_hi + 2,x
                dey
                dey
                dex
                bpl -
                pla
                clc
                rts
; How far J X is from the player: the bigger of its distances in tiles. X kept.
far_j           lda pickups.col,x
                ldy #0
                jsr apart
                sta pickups.mid_hi
                lda pickups.row,x
                iny
                jsr apart
                cmp pickups.mid_hi
                bcs +
                lda pickups.mid_hi
+               rts
                .send

                .section extra_late     ; (where there is room: waiting.asm)
; The limo parked in the middle of the drop's tile, facing east, white, with no driver: in a free place in the
; traffic's tables if that leaves one for the player's car (traffic.asm), else in place of a car that is not the
; player's and not a police car; else in the one free place, or with none, the player's car left (limo_put, in HIGH_CODE): place X.
park_it         stx limo
                stx traffic.slot
                ldx #DROP
                jsr pickups.middle
                ldy #3                  ; (its middle: nx, ny)
-               lda pickups.mid_x,y
                sta traffic.nx,y
                dey
                bpl -
                iny
                sty traffic.sdir        ; (east)
                jsr traffic.place_new
                jsr foot.park           ; (standing; A = 0)
                sta traffic.cruise,x
                sta police.cop,x
                sta police.patrol,x
                sta police.lit_on,x
.if C128 != 0
                sta radio.assist,x      ; (never the cursed driver assistance)
.endif
                lda #WHITE
                sta traffic.col,x
                lda #1
                sta traffic.wreck,x     ; (as a car left: it stays put)
                rts
                .send

                .section police_high    ; (where there is room: HIGH_CODE, waiting.asm)
; The limo's place in the traffic's tables (placed): see park_it.
limo_put        ldx traffic.mine    ; (none free: the player's car left is one, and every other a police car)
                stx best
                ldy #0
                ldx #SLOTS - 1
-               lda traffic.on,x
                bne +
                iny
                stx best
+               dex
                bpl -
                cpy #2
                bcs free
                ldx #SLOTS - 1
-               cpx traffic.mine
                beq +
                lda traffic.on,x        ; (a car, not the free place, kept for the player's car)
                beq +
                lda police.cop,x
                beq found
+               dex
                bpl -
free            ldx best
found           jmp park_it
                .send

                .section io_late        ; (under the I/O area, where there is room: main.asm)
; After the car's hint (foot.take_io): NICE LIMO, if the limo was just got into.
said_got        lda got
                beq +
                lda #0
                sta got
                ldx #status.MSG_LIMO
                jmp status.say
+               rts
                .send

                .section low_more       ; (where there is room: main.asm)
; The car left in place X of the traffic's tables (foot.out_here): the one left last, kept; if it is the limo,
; kept as the limo, and if it flooded, the job is botched in the next tick.
left            stx traffic.mine
                lda in_limo
                beq +
                stx limo
                lsr in_limo             ; (1: to 0)
                lda foot.sinking
                beq +
                lda #status.MSG_SUBMARINE
                jmp soon
+               rts
                .send

                .section car_more       ; (where there is room: MORE_CODE, waiting.asm)
; The job's end in the tick after soon (end_as A): the limo sunk, botched with its message; or at the chop
; shop ($ff), the player steps out beside it, if there is room, and it is gone; then done.
chop            bmi +                   ; (A: end_as)
                tax                     ; the limo sunk: botched, with its message
                jmp said_end
+               lda #0                  ; (standing still: leave gets out only of a slow car)
                ldx #3
-               sta car.vel_x,x
                dex
                bpl -
                jsr foot.leave
                lda foot.on
                beq +                   ; (nowhere to stand: still in it)
                ldx limo                ; (left: where it went)
                lda #0
                sta traffic.on,x
                lda #$ff
                sta traffic.mine
+               jmp paid
                .send

                .section extra_late     ; (where there is room: waiting.asm)
; How far tile A is from the player's, across (Y 0) or down (1), either way.
apart           sec
                sbc pickups.p_col,y
                bcs +
                eor #$ff
                adc #1
+               rts
; Done from tick (chop), through a gate: it pays with pickups.pay, under the I/O area.
paid            #io_gate done
                .send

                .section low_code       ; (where there is room: main.asm)
; The jobs: time, pay and half of it, the title (row 2) and the words (a message).
j_mins          .byte 1, 1, 2, 1                ; PIZZA? SURE. 70 seconds; SKATE OR DIE 110; EXECUTIVE TRANSPORT
j_secs          .byte $10, $50, $40, $00        ; 160; CONSULTING FEE 60
j_pay_hi        .byte $15, $20, $40, $25        ; $1500, $2000, $4000, $2500 (whole hundreds: done) ...
j_half_lo       .byte $50, $00, $00, $50        ; ... and half of each: $750, $1000, $2000, $1250
j_half_hi       .byte $07, $10, $20, $12
j_title         .byte title_0 - lines, title_2 - lines, title_3 - lines, title_1 - lines
j_msg           .byte status.MSG_JOB_0, status.MSG_JOB_2, status.MSG_JOB_4, status.MSG_JOB_1
j_odds          .byte people.RIDER_ODDS, KILL_ODDS, people.RIDER_ODDS, people.RIDER_ODDS
j_near          .byte NEAR, 0, NEAR_LIMO, NEAR  ; (pick: the drop's distance, or the limo's)
j_far           .byte FAR + 1, 0, FAR_LIMO + 1, FAR + 1
j_steal         .byte 0, 0, 1, 0
                .enc "screen"
lines
no_job          .null 'no job. follow the arrow to a "j".'
title_0         .null "pizza? sure."
title_1         .null "consulting fee"
title_2         .null "skate or die   0/3"   ; (as long as "scooter season ": title-page.asm)
title_3         .null "executive transport"
                .enc "none"
                .send
                .bend
