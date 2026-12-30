; SPDX-License-Identifier: GPL-2.0-or-later
; The jobs: what there is to do in the city for money, by the browser game's design (specs/design.md there,
; "Jobs"). There are nine, and they come in turn:
;
;   PIZZA? SURE.          a delivery: reach the X, a pavement tile across town, in time
;   SKATE OR DIE          a kill job: kill 3 skaters in time
;   EXECUTIVE TRANSPORT   take the limo that is parked somewhere, and bring it to the chop shop
;   PARKING DISPUTE       blow up 3 cars, or have them blow up
;   THE CULT OF 6-7       find where a cult meets, by counting streets
;   CONSULTING FEE        another delivery
;   GOING VIRAL           have heat 2 or more for 30 seconds in all
;   GNARLY AUDIT          another kill job, 5 skaters
;   ASSET RELOCATION      another limo
;
; With no job on, five J markers stand in the city, and any of them starts the next one. Doing it pays, more on
; every lap of the nine; running out of time, or being busted or wasted, loses the job, and it is next again.
;
; The idea is that a job is mostly made of what the game has already. Its markers are pickups (pickups.asm): the
; J's are the slots from J_FIRST and the job's own marker is the slot after them, DROP, so the pickups' code finds
; them, shows them and says when one is reached. Their picture is the paint shop's marker with another letter
; written into it, their arrow is the arrow to the paint shop, and the limo is a car in the traffic's tables. What
; is here is what is left: which job, how long, where its marker goes and what it pays. A job is a column of the
; tables at the end, so another delivery is another column.
;
; To read it, start at marker_reached, where a job starts, then tick, its clock, called once a frame, and
; x_reached and done, where it ends well. The parts come in this order:
;
;   No job             reset, ended, lost
;   A job starts       marker_reached
;   Its clock          tick
;   Its end            each_second, x_reached, end_next_tick, done
;   Its marker         pick_drop, show_drop
;   What is seen       show_marker, target
;   The limo           car_taken, limo_put, said_got, car_left, chop
;   The cult           clock_on, break_up, crossing, cult_sign; people.gather brings the members
;   What it pays       settle
;   The tables
;
; Memory decided some of it: code runs on from one routine into the next, and a .section goes where there is
; room for it. Two things follow that a caller has to know. marker_reached and x_reached run under the I/O area,
; behind the pickups' gate, so nothing they call may touch a chip, and what a limo's end needs (foot.leave) does:
; so it is only noted there (end_next_tick), and tick does it.
;
; Where the C64 differs from the browser game:
;   - a job pays at most $9999, as the message has four digits for it (the cult's $6700 would pass it on lap 2);
;   - the cult has four members (people.CROWD), not seven, in passers-by's figures in purple, on the four tiles round
;     the middle of the meeting; a member killed is replaced once out of sight;
;   - their 6 and 7 are not chanted above their heads: a sign in the middle of them shows one and then the other, a
;     half second each;
;   - the middle is that of a tile, 8 pixels south-east of the browser's, and 44 pixels from it are by big + small / 2;
;   - when the meeting breaks up they run from the player, not from the middle;
;   - the player's own crossing on row 2 is looked at every half second;
;   - the skaters killed are counted on row 2 (0/3, 1/3 ...), 7 characters left of the browser's place, and not above
;     where each fell; the cars of PARKING DISPUTE too;
;   - GOING VIRAL counts whole seconds: each at whose end the heat is 2 or more;
;   - a drop's distance is big + small / 2, within about 6 % of the true one, and it is on pavement or plaza;
;   - markers are at a tile's middle, so a J is 8 pixels east of the browser's;
;   - the limo is a car like any other, white, as the C64 has one picture for every car; its ! is a tile north of
;     it, and it is delivered within 11 pixels, not 18;
;   - JOB DONE and JOB BOTCHED are messages on the message row (the banners along the top are #187), and there are
;     no sounds yet.
jobs            .block
J_FIRST         = pickups.COUNT         ; the J's slots ...
DROP            = J_FIRST + 5           ; ... and the X's
KIND_J          = 5                     ; (pickups' kinds 0-4 are what can be picked up)
KIND_X          = 6
KIND_LIMO       = 7                     ; the ! over the limo, which is not reached: the limo is got into
KIND_CULT       = 8                     ; the sign in the middle of the cult's meeting, a 6 or a 7
JOB_COUNT       = 9
KILL_ODDS       = 128                   ; a kill job: a random byte below this, someone new is a skater (half)
COUNT_AT        = 20                    ; row 2: the skaters counted, after the title (0/3), or the seconds of
                                        ; GOING VIRAL (" 0/30s"), or the player's own
                                        ; crossing, for the cult ("6-7")
KILL_JOB        = 1                     ; SKATE OR DIE and GNARLY AUDIT: their words and titles are swapped for the
AUDIT_JOB       = 7                     ; scooter riders' on Sleazeburg128's modern (title-page.asm)
WRECK_JOB       = 3                     ; PARKING DISPUTE: cars that blow up count (damage.count_wreck)
CULT_JOB        = 4                     ; THE CULT OF 6-7: found within CULT_REACH pixels of the middle of the meeting
CULT_REACH      = 44
VIRAL_JOB       = 6                     ; GOING VIRAL: heat 2 or more, for 30 seconds in all
VIRAL_HEAT      = 2

; ---------- what is remembered ----------
; In the last byte of each of the car's sprite frames, and the pickups', which the video chip does not show.
on              = CAR_FRAMES + 0 * 64 + 63      ; 1 while a job runs
next            = CAR_FRAMES + 1 * 64 + 63      ; the job a J starts: 0 to JOB_COUNT - 1
lap             = CAR_FRAMES + 2 * 64 + 63      ; times round them
mins            = CAR_FRAMES + 3 * 64 + 63      ; the time left: minutes ...
secs            = CAR_FRAMES + 4 * 64 + 63      ; ... and seconds, in binary-coded decimal
ticks           = CAR_FRAMES + 5 * 64 + 63      ; frames to the next half second
half            = CAR_FRAMES + 6 * 64 + 63      ; 1 in a second's second half
ink             = CAR_FRAMES + 7 * 64 + 63      ; row 2's colour, to be ...
inked           = CAR_FRAMES + 8 * 64 + 63      ; ... and as it is
shown           = CAR_FRAMES + 9 * 64 + 63      ; the letter in the marker's frame: 0 P, 1 J, 2 X, 3 !
tries           = CAR_FRAMES + 10 * 64 + 63
dist            = CAR_FRAMES + 11 * 64 + 63     ; (pick_drop: the bigger distance, then the sum)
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
got             = PICKUP_FRAMES + 4 * 64 + 63   ; 1: NICE LIMO to say, after the car's hint (car_taken, said_got)
HALL_COL        = 31                    ; the drop when no pavement is found: city hall (496, 1000)
HALL_ROW        = 62
NEAR            = 41                    ; the drop's distance in tiles: 650 / 16 ...
FAR             = 81                    ; ... to 1300 / 16
NEAR_LIMO       = 31                    ; the limo's: 500 / 16 ...
FAR_LIMO        = 69                    ; ... to 1100 / 16
CHOP_COL        = 6 * 12 + 7            ; the chop shop (the browser's CHOP, 1264, 1192), in tiles
CHOP_ROW        = 6 * 12 + 2
CULT_COL        = 5 * 12 + 7            ; the meeting: the middle of the block south-east of where avenue 6 crosses
CULT_ROW        = 6 * 12 + 7            ; street 7 (the browser's CULT_SPOT), a car park
LIMO_HEAT       = 2 * 10                ; getting into the limo: a crime of 10 (heat_a counts halves)
TIME_COL        = 35                    ; row 2: the time m:ss
J_COL           = (2 * 12 + 7, 5 * 12 + 7, 3 * 12 + 7, 7 * 12 + 7, 0 * 12 + 7) ; the five J's: the browser
J_ROW           = (2 * 12 + 2, 4 * 12 + 2, 7 * 12 + 2, 0 * 12 + 2, 4 * 12 + 2) ; game's JOBPTS, in tiles
DONE_AT         = 12                    ; where the pay's digits go in MSG_DONE and MSG_WELCOME

; ---------- no job ----------
; The city with no job on: the J's are out, row 2 says so in grey, and nothing counts down.
                .section top_low        ; where there is room: TOP_CODE, waiting.asm
; A new game: the first job is next, on the first lap; then as at any job's end.
reset           lda #0
                sta next
                sta lap
; No job, however the last one ended. All that a job changed is put back here, so no end can forget some of it.
ended           jsr break_up
                lda #0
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
                ldx #no_job - words
; Row 2 says text X of words in colour A, blank after it. The text shows at once, and the colour in the next tick:
; colour memory is a chip's, and this is called under the I/O area too.
row2            sta ink
                txa
                pha
                ldx #status.MSG_WORDS   ; (packed as the messages are: a text's length, then its codes)
                jsr status.aim
                lda #<(status.PANEL + status.ROW2)
                sta status.to
                lda #>(status.PANEL + status.ROW2)
                sta status.to + 1
                pla
                tax
                lda words,x
                sta status.up_to
                inx
                ldy #0
                jmp status.unpack_row

; Busted or wasted (police.down_io, under the I/O area). The job is lost, and it is the next one again.
lost            jsr ended
                jmp police.make_banner
                .send

                .section low_more       ; where there is room: main.asm
; The five J's all become kind A: out (KIND_J) or away.
j_kinds         ldx #4
-               sta pickups.kind + J_FIRST,x
                dex
                bpl -
                rts
                .send

; ---------- a job starts ----------
                .section io_code        ; under the I/O area, where there is room: main.asm
; A marker of the jobs' is reached (pickups.take_io): kind A. The job's own is x_reached's. A J starts the next
; job: the J's go, a kill job brings out the skaters, any other but GOING VIRAL puts its marker down, and the clock
; starts.
marker_reached  cmp #KIND_X
                bcc +
                jmp x_reached
+               lda #pickups.AWAY       ; a J: the J's go ...
                jsr j_kinds
                ldx next
                lda j_odds,x            ; ... a kill job has more skaters ...
                sta people.odds + 1
                lda j_steal,x
                bmi +
                jsr pick_drop           ; ... a delivery its X, or the limo and its ! ...
                ldx next
+                                       ; ... and the job's time, title and words
                lda j_mins,x
                sta mins
                lda j_secs,x
                sta secs
                jsr clock_on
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

; ---------- its clock ----------
                .section police_high    ; where there is room: HIGH_CODE, waiting.asm
; Once a frame (main.asm). Row 2's colour first, if it is to change; then, with a job on, its time. It counts in
; half seconds, as the time flashes red by halves when little is left.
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
                jsr each_second         ; a second gone: none left is botched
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
show_time       jsr crossing
                lda mins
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
said_end        jsr status.say
                jmp ended
                .send

; ---------- its end ----------
                .section top_low
; Once a second of a job, from tick, with no gate open. A limo job that ended behind one is seen to now (end_as), and
; GOING VIRAL counts the second on row 2 if the heat is 2 or more: at 30 it is done. If the job has ended, back to
; tick's caller; else Z set when no time is left.
each_second     ldx end_as
                beq +
                pla
                pla
                txa
                jmp chop
+               lda next
                cmp #VIRAL_JOB
                bne time_left
                lda status.heat
                cmp #VIRAL_HEAT
                bcc time_left
                inc SECONDS + 1
                lda SECONDS + 1
                cmp #'9' + 1
                bcc time_left
                lda #'0'
                sta SECONDS + 1
                lda SECONDS             ; (blank, "1" or "2")
                and #15
                adc #'0'                ; (and the carry: one more)
                sta SECONDS
                cmp #'3'
                bne time_left
                pla
                pla
                jmp paid
time_left       lda secs
                ora mins
                rts
SECONDS         = status.PANEL + status.ROW2 + COUNT_AT ; (two digits)
; The job's own marker is reached (marker_reached), of kind A. A delivery's X, or the cult's sign: done.
; The chop shop's X, at the wheel of the limo: done too, but in the next tick. On foot or in another car it is
; nothing, and so is the ! over the limo, which only shows where to go.
x_reached       cmp #KIND_CULT
                beq done
                cmp #KIND_X
                bne nothing
                lda steal
                beq done
                lda in_limo
                beq nothing
                lda #$ff
; The job ends in the next tick, as end_as A says (chop): the clock is set to run out of its half second then.
end_next_tick   sta end_as
                lda #1
                sta ticks
                sta half
nothing         rts
; Done: from x_reached, pickups.counted (the last skater or car), chop and cult_sign. The player is paid (settle), and the next
; job is next.
done            jsr settle
                inc next
                lda next
                cmp #JOB_COUNT
                bcc +
                lda #0
                sta next
                inc lap
+               jmp ended

; ---------- its marker ----------
; A place for the job's marker: a pavement or plaza tile, picked at random until one is far enough from the
; player (pickups.p_col, p_row) and not too far, by the job's own limits. The distance is big + small / 2, which
; needs no multiplying. It must be out of sight of the paint shop, whose marker shares its one picture. After 255
; tries it is city hall.
pick_drop       ldx next                ; (the job's distances, and whether it is the limo's)
                ldy j_steal,x
                sty steal
                lda near_by,y
                sta near_at + 1
                lda far_by,y
                sta far_at + 1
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
far_at          cmp #FAR + 1            ; (the operands: the job's, pick_drop)
                bcs again
                bcc show_drop
hall            lda #HALL_COL
                sta pickups.col + DROP
                lda #HALL_ROW
                sta pickups.row + DROP
; The marker is put there: an X. For the limo job it is the limo, with a ! a tile north of it.
show_drop       lda #KIND_X
                ldx steal
                beq +
                jsr limo_put
                dec pickups.row + DROP
                lda #KIND_LIMO
+               sta pickups.kind + DROP
                rts
                .send

; ---------- what is seen: the markers and the arrow ----------
                .section low_code       ; in the main code, which is not packed: main.asm
; A marker of the jobs' is in sight (pickups.sight, Y = A = its kind): the one picture gets its letter, and it
; flashes, yellow and the colour of its kind. (The cult's sign is all yellow.)
show_marker     sbc #KIND_J - 1         ; (the carry is set) 1 J, 2 X, 3 !
                cpy #KIND_CULT
                bne +
                jsr cult_sign           ; (4 or 5: a 6 or a 7)
+               jsr show_letter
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
flash           .byte PURPLE | $80, RED | $80, BLACK | $80, YELLOW | $80
                .send

                .section police_high
; The marker's picture gets letter A (their order in glyphs), unless it has it: there is one picture for them all, as
; no two kinds are ever in sight together. X, Y kept.
show_letter     cmp shown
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

; Where the arrow points when it is not to the paint shop (pickups.arrow_round). With a job, its marker, white and
; yellow by turns; with none, the nearest J, white; on a job with no marker, or the cult's, there is none, and this
; returns past its caller.
; C clear, A the arrow's colour, and pickups.t_lo + 2 on the place.
target          lda on
                beq nearest
                ldx #DROP
                lda pickups.kind + DROP ; no marker, a kill job or GOING VIRAL: no arrow
                bmi no_arrow
                cmp #KIND_CULT          ; (nor to the cult: that is the job)
                bne +
no_arrow        pla
                pla
                jmp pickups.arrow_off
+
                lda flip
                eor #1
                sta flip
                lsr
                lda #WHITE
                bcc aim
                lda #YELLOW
                bcs aim                 ; (always)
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
; How far J X is from the player: the bigger of its distances across and down, in tiles. X kept.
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

; ---------- the limo ----------
                .section io_more
; The player gets into car X (foot.take_io, under the I/O area). If it is the limo, it is being driven from now.
; The first time that is a crime, the X goes to the chop shop, and NICE LIMO waits to be said (said_got). X kept.
car_taken       jsr damage.got_in
                lda #0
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
                inc got                 ; (0: to 1)
in_it           lda #1
+               sta in_limo
                rts
                .send

                .section police_high
; Where the limo goes in the traffic's tables (show_drop). One place has to stay free for the player's own car
; (traffic.asm), so: a free one if there are two; else that of a car that is not the player's nor the police's;
; else the one that is free after all, or with none, that of the car the player left.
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

                .section extra_late     ; where there is room: waiting.asm
; The limo in place X, standing in the middle of the drop's tile: facing east, white, with nobody in it. It is a
; car as the player leaves one (wreck 1), which is what keeps the traffic's code from driving it away.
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

                .section io_code        ; under the I/O area, where there is room: main.asm
; NICE LIMO, if the limo was just got into: after the car's own hint, which it would else be lost under
; (foot.take_io).
said_got        lsr got                 ; (1: to 0)
                bcc +
                ldx #status.MSG_LIMO
                jmp status.say
+               rts
                .send

                .section low_more       ; where there is room: main.asm
; The player has left a car in place X (damage.got_out), Y foot.sinking. If it is the limo, it is still the limo
; there; and if it flooded, the job is botched in the next tick. X kept.
car_left        lsr in_limo             ; (1: to 0)
                bcc +
                stx limo
                tya
                beq +
                lda #status.MSG_SUBMARINE
                jmp end_next_tick
+               rts
                .send

                .section car_more       ; where there is room: MORE_CODE, waiting.asm
; A limo job's end, in the tick after end_next_tick, by end_as in A. The message of a job botched: the limo sank.
; $ff: it is at the chop shop, so the player steps out beside it, it is gone, and the job is done. With no room to
; step out, the player keeps it, and is paid.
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

                .section car_more
; How far tile A is from the player's, across (Y 0) or down (Y 1), whichever way (pick_drop, far_j).
apart           sec
                sbc pickups.p_col,y
                bcs +
                eor #$ff
                adc #1
+               rts
                .send
                .section extra_late
; done, for chop and each_second: through a gate, as pickups.pay is under the I/O area.
paid            #io_gate done
                .send

; ---------- the cult ----------
; THE CULT OF 6-7 meets in a car park that nothing points to: the job's words say which crossing it is by, and row 2
; which one the player is at. The members are passers-by who stand still (people.gather), and the marker in
; the middle of them is a pickup like the others.
                .section top_low
; The clock starts (marker_reached, X the job), and the cult's sign is put in the middle of its meeting. X kept.
clock_on        lda #1
                sta on
                sta ticks
                cpx #CULT_JOB
                bne +
                lda #CULT_COL
                sta pickups.col + DROP
                lda #CULT_ROW
                sta pickups.row + DROP
                lda #KIND_CULT
                sta pickups.kind + DROP
+               rts

; Any job's end (ended): whoever has been standing at the meeting walks on as a passer-by, running at first.
break_up        ldx #CROWD - 1
-               lda people.spd,x
                cmp #people.CULTIST
                bne +
                lda #BREAK_UP_SPEED
                sta people.spd,x
                lda #BREAK_UP_TURNS
                sta people.flee,x
+               dex
                bpl -
                rts
BREAK_UP_SPEED  = 92                    ; 18 pixels a second
BREAK_UP_TURNS  = 37                    ; 1.5 seconds, in their turns, every other frame
                .send

                .section gap_code       ; after the map: waiting.asm
; Every half second of a job (tick): on the cult's, the crossing nearest the player goes on row 2, avenue-street.
crossing        lda next
                cmp #CULT_JOB
                bne +
                lda pickups.p_col
                jsr streets
                sta status.PANEL + status.ROW2 + COUNT_AT
                lda pickups.p_row
                jsr streets
                sta status.PANEL + status.ROW2 + COUNT_AT + 2
+               rts
; The digit of the avenue or street nearest tile A, from 1: they are 12 tiles apart, each 2 wide.
streets         clc
                adc #5
                jsr traffic.div12       ; (the carry is clear after it)
                adc #'1'
                rts

; The cult's sign is in sight (show_marker, its middle at pickups.mid_x, mid_y). If the player is within CULT_REACH
; of it, they have found the cult: paid, and back to show_marker's caller, with no sign. Else A = its letter, a 6 or
; a 7, and Y = KIND_CULT.
cult_sign       lda busy                ; (not in a frame of colour memory: the next does it)
                bne not_found
                ldy #2                  ; how far off, down and then across
-               sec
                lda pickups.mid_x,y
                sbc player_at,y
                sta off,y
                lda pickups.mid_x + 1,y
                sbc player_at + 1,y
                beq +
                cmp #$ff
                bne not_found
                lda off,y               ; -1 to -256: one less, near enough
                eor #$ff
                sta off,y
+               dey
                dey
                bpl -
                lda off                 ; the bigger and half the smaller: both ways round, as that is the
                ldy off + 2             ; bigger sum
                jsr within_reach
                bcs not_found
                lda off + 2
                ldy off
                jsr within_reach
                bcs not_found
                pla
                pla
                jmp paid
not_found       ldy #KIND_CULT
                lda half
                clc
                adc #KIND_CULT - KIND_J + 1
                rts
; C clear if A / 2 + Y is CULT_REACH or less.
within_reach    sty off + 1
                lsr
                clc
                adc off + 1
                bcs +
                cmp #CULT_REACH + 1
+               rts
off             .fill 3, 0              ; across, (spare), and down

                .send

; ---------- what it pays ----------
                .section gap_code
; The job is done: it pays its pay and half of that again for each lap, to at most $9999, and says so. All in decimal,
; as the money is.
settle          ldx next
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
                bcc -
                lda #$99
                sta pay_lo
                sta pay_hi
+               cld
                lda pay_lo
                ldy pay_hi
                jsr pickups.pay
                lda #1
                sta status.changed
                ldx #status.MSG_DONE
                lda next
                cmp #CULT_JOB
                bne +
                ldx #status.MSG_WELCOME ; (the pay's digits are at the same place in it)
+               jsr status.say
                lda pay_hi              ; its digits into the message: "+$1500"
                ldx #0
                jsr digits
                lda pay_lo
; The pay's two digits in A go into the message JOB DONE, at DONE_AT + X (settle). X on to the next.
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

; The letters, eight lines of four pixel pairs: 10 is the sprite's own colour, and 01 is black.
glyphs          .byte $a9, $96, $96, $a9, $95, $95, $95, $55    ; P
                .byte $6a, $56, $56, $56, $56, $96, $69, $55    ; J
                .byte $96, $96, $69, $69, $69, $96, $96, $55    ; X
                .byte $69, $69, $69, $69, $69, $55, $69, $55    ; !
                .byte $69, $95, $95, $a9, $96, $96, $69, $55    ; 6
                .byte $aa, $56, $56, $59, $59, $65, $65, $55    ; 7
                .send

; ---------- the tables ----------
; A job in each column: PIZZA? SURE., SKATE OR DIE, EXECUTIVE TRANSPORT, PARKING DISPUTE, THE CULT OF 6-7, CONSULTING
; FEE, GOING VIRAL, GNARLY AUDIT, ASSET RELOCATION.
                .section gap_code
j_mins          .byte 1, 1, 2, 2, 2, 1, 2, 2, 2         ; the time: minutes ...
j_secs          .byte $10, $50, $40, $10, $47, $00, $40, $20, $30 ; ... and seconds, in decimal
j_pay_hi        .byte $15, $20, $40, $30, $67, $25, $35, $35, $45 ; the pay, in whole hundreds: $1500 is $15 ...
j_half_lo       .byte $50, $00, $00, $00, $50, $50, $50, $50, $50 ; ... and half of it, for each lap ...
j_half_hi       .byte $07, $10, $20, $15, $33, $12, $17, $17, $22
; What row 2 says while it runs.
j_title         .byte title_0 - words, title_2 - words, title_3 - words, title_8 - words, title_7 - words
                .byte title_1 - words, title_4 - words, title_5 - words, title_6 - words
; Its marker: 0 a delivery's X, 1 the limo's !, $ff none (or the cult's, which clock_on puts down).
j_steal         .byte 0, $ff, 1, $ff, $ff, 0, $ff, $ff, 1
; Who comes as a skater: a random byte below this. Bit 7 set makes it a kill job.
j_odds          .byte people.RIDER_ODDS, KILL_ODDS, people.RIDER_ODDS, people.RIDER_ODDS, people.RIDER_ODDS
                .byte people.RIDER_ODDS, people.RIDER_ODDS, KILL_ODDS, people.RIDER_ODDS
                .send
                .section car_more
; How far off each marker is (by j_steal), from and to (the byte after), in tiles.
near_by         .byte NEAR, NEAR_LIMO
far_by          .byte FAR + 1, FAR_LIMO + 1
                .send
                .section low_code       ; in the main code, which is not packed: the title page changes these
; The message it starts with.
j_msg           .byte status.MSG_JOB_0, status.MSG_JOB_2, status.MSG_JOB_4, status.MSG_JOB_10, status.MSG_JOB_9
                .byte status.MSG_JOB_1, status.MSG_JOB_5, status.MSG_JOB_6, status.MSG_JOB_7
                .cerror * - j_msg != JOB_COUNT, "a message for each job"
                .enc "screen"
; The texts of row 2, packed as the panel's messages are, each after its length. The kill jobs' two, with their
; counts at COUNT_AT, are in one piece, which Sleazeburg128's title page swaps for modern's (title-page.asm): there
; each has the room of the longer of the two.
KILL_TEXTS      = (("skate or die        0/3", "scooter season      0/3"), ("gnarly audit        0/5", "micromobility audit 0/5"))
row_text        .macro m
                .byte len(\m)
                #status.packed \m
                .endm
kill_text       .macro of, which        ; kill job `of`'s, classic's (0) or modern's (1)
                #jobs.row_text jobs.KILL_TEXTS[\of][\which]
.if C128 != 0
room            := status.packed_len(jobs.KILL_TEXTS[\of][0]) >? status.packed_len(jobs.KILL_TEXTS[\of][1])
                .fill room - status.packed_len(jobs.KILL_TEXTS[\of][\which]), 0
.endif
                .endm
words
no_job          #row_text 'no job. follow the arrow to a "j".'
title_0         #row_text "pizza? sure."
title_1         #row_text "consulting fee"
kill_titles
title_2         #kill_text 0, 0
title_5         #kill_text 1, 0
KILL_SIZE       = * - kill_titles
title_3         #row_text "executive transport"
title_4         #row_text "going viral          0/30s"
title_6         #row_text "asset relocation"
title_7         #row_text "the cult of 6-7      -"
title_8         #row_text "parking dispute     0/3"
                .cerror * - words > 256, "words is read by X"
                .enc "none"
                .send
                .bend
