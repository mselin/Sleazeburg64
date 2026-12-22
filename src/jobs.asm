; SPDX-License-Identifier: GPL-2.0-or-later
; The jobs, by the browser game's design (specs/design.md there, "Jobs"): so far the deliveries and SKATE OR DIE.
; A job starts at one of five J markers. A delivery's drop is an X on a pavement 650-1300 pixels away; reaching
; it within the time pays. SKATE OR DIE pays for 3 skaters killed by the player within the time (rider): no X,
; no arrow, and while it runs half the passers-by who come are skaters (people.odds).
; The markers are pickups (pickups.asm): the J's are its slots J_FIRST on, the X the slot after (DROP), so they
; are looked at, shown and reached as pickups are. They share the paint shop's marker frame, its letter written
; in when another is wanted (letter). The arrow is the paint shop's (pickups.arrow_round), pointed here when it
; is not pointing there (target). Row 2 of the panel says the job and its time (tick).
;
; Where the C64 differs: the jobs come in turn, PIZZA? SURE., SKATE OR DIE and CONSULTING FEE, the others
; between them still to come, and a lap is once round the three; the skaters counted are on row 2, after the
; title (0/3, 1/3 ...), not above where each fell; the drop is a pavement or plaza tile picked by a distance within about 6 % (big + small / 2 in
; tiles, 41 to 81); markers are at a tile's middle (a J 8 pixels east of the browser's); JOB DONE and JOB
; BOTCHED are messages on the message row (the banners along the top are #187); no sounds yet.
jobs            .block
J_FIRST         = pickups.COUNT         ; the J's slots ...
DROP            = J_FIRST + 5           ; ... and the X's
KIND_J          = 5                     ; (pickups' kinds 0-4 are what can be picked up)
KIND_X          = 6
JOBS            = 3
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
shown           = CAR_FRAMES + 9 * 64 + 63      ; the letter in the marker's frame: 0 P, 1 J, 2 X
tries           = CAR_FRAMES + 10 * 64 + 63
dist            = CAR_FRAMES + 11 * 64 + 63     ; (pick: the bigger distance, then the sum)
flip            = CAR_FRAMES + 12 * 64 + 63     ; the arrow's flash, a round each
best            = CAR_FRAMES + 13 * 64 + 63     ; (target: the nearest J so far)
pay_lo          = CAR_FRAMES + 14 * 64 + 63
pay_hi          = CAR_FRAMES + 15 * 64 + 63
HALL_COL        = 31                    ; the drop when no pavement is found: city hall (496, 1000)
HALL_ROW        = 62
NEAR            = 41                    ; the drop's distance in tiles: 650 / 16 ...
FAR             = 81                    ; ... to 1300 / 16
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

; Done (the X reached: taken; the last skater: pickups.rider), paid by the job and the lap (half as much again each
; lap), and the next job.
done            ldx next
                lda j_pay_lo,x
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
pick            lda #0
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
                lda video.row_lo,x
                sta car.mp
                lda video.row_hi,x
                sta car.mp + 1
                ldy pickups.col + DROP
                lda (car.mp),y
                tax
                lda tile_kind,x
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
                cmp #NEAR
                bcc again
                cmp #FAR + 1
                bcs again
                rts
hall            lda #HALL_COL
                sta pickups.col + DROP
                lda #HALL_ROW
                sta pickups.row + DROP
                rts
; How far tile A is from the player's, across (Y 0) or down (1), either way.
apart           sec
                sbc pickups.p_col,y
                bcs +
                eor #$ff
                adc #1
+               rts
                .send

                .section io_code        ; (under the I/O area, where there is room: main.asm)
; A J or the X reached (pickups.take_io, under the I/O area): kind A.
taken           cmp #KIND_X
                bne +
                jmp done
+               lda #pickups.AWAY       ; a J: the J's go ...
                jsr j_kinds
                ldx next
                lda j_odds,x            ; ... a kill job has more skaters ...
                sta people.odds + 1
                bmi +
                jsr pick                ; ... a delivery its X ...
                lda #KIND_X
                sta pickups.kind + DROP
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
botched         ldx #status.MSG_BOTCHED
                jsr status.say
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
mark            sbc #KIND_J - 1         ; (the carry is set) 1 J, 2 X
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
flash           .byte PURPLE | $80, RED | $80
; Four pixel pairs by eight lines each, '#' the sprite's colour (10), else black (01): tools/assets.mjs's.
glyphs          .byte $a9, $96, $96, $a9, $95, $95, $95, $55    ; P
                .byte $6a, $56, $56, $56, $56, $96, $69, $55    ; J
                .byte $96, $96, $69, $69, $69, $96, $96, $55    ; X

                .send
; The marker's frame with letter A (0 P, 1 J, 2 X), if it has not. X, Y kept.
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
                lda pickups.mid_x
                sta pickups.t_lo + 2
                lda pickups.mid_x + 1
                sta pickups.t_hi + 2
                lda pickups.mid_y
                sta pickups.t_lo + 3
                lda pickups.mid_y + 1
                sta pickups.t_hi + 3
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

                .section low_code       ; (where there is room: main.asm)
; The jobs: time, pay and half of it, the title (row 2) and the words (a message).
j_mins          .byte 1, 1, 1                   ; PIZZA? SURE. 70 seconds; SKATE OR DIE 110; CONSULTING FEE 60
j_secs          .byte $10, $50, $00
j_pay_lo        .byte $00, $00, $00             ; $1500, $2000, $2500 ...
j_pay_hi        .byte $15, $20, $25
j_half_lo       .byte $50, $00, $50             ; ... and half of each: $750, $1000, $1250
j_half_hi       .byte $07, $10, $12
j_title         .byte title_0 - lines, title_2 - lines, title_1 - lines
j_msg           .byte status.MSG_JOB_0, status.MSG_JOB_2, status.MSG_JOB_1
j_odds          .byte people.RIDER_ODDS, KILL_ODDS, people.RIDER_ODDS
                .enc "screen"
lines
no_job          .null 'no job. follow the arrow to a "j".'
title_0         .null "pizza? sure."
title_1         .null "consulting fee"
title_2         .null "skate or die   0/3"   ; (as long as "scooter season ": title-page.asm)
                .enc "none"
                .send
                .bend
