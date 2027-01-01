; SPDX-License-Identifier: GPL-2.0-or-later
; The status panel of the game, by the browser game's design (specs/design.md there, "The status panel"):
; three rows of 40 characters under the city, on black. And what it shows of the player: the money, health, weapons
; and heat are kept here, and so are the rules of heat.
;
;   0         1         2         3
;   0123456789012345678901234567890123456789
;   $000000 HEAT *****  HP##### CAR### AMMO12
;   NO JOB. FOLLOW THE ARROW TO A "J".
;   FIRE: HANDBRAKE. STANDING STILL: GET OUT
;
; Row 1: the money, light green; HEAT, and a star for each level, which flash red and yellow four times a
; second (the rest dark grey); HP and the health bar, green, red at 30 or below; CAR and the car's bar, cyan,
; red under 40, only in a car; and what fire does, at the right: AMMO and two digits in yellow, or KNIFE in
; light grey or FIST in light red once the ammo runs out. The design puts the stars, HP and CAR between
; character columns; here they are rounded to whole ones. A bar is characters filled a pixel column at a time
; (tools/assets.mjs): the health bar is 40 pixels, as the browser game fills its own, and the car's 24 rather
; than 26. A character has one colour, so the part of a bar that is not filled is dark grey only in whole
; characters, and black in the one it ends in.
;
; Row 2: the job, or that there is none. jobs.asm writes it; only its first words are put there here (init).
;
; Row 3: the latest message, in white, for max(4, 0.14 s a character + 1.5) seconds; one longer than 40
; characters scrolls left after a second and stops at its end. The design scrolls 70 pixels a second; here it
; is a character every 6 frames, 67. With no message, in a car what the radio plays (radio.idle);
; on foot, or with Sleazeburg128's radio off, ELECTION FUND: $ and the money / $25000, in dark grey.
;
; Heat (add_heat): points, kept in halves (the design has 0.5 and 1.5), at most 230; its level, the stars, from
; them: 1 from 8, 2 from 25, 3 from 60, 4 from 110, 5 from 180. A new level says so in row 3. While no police are
; near (police.around), it drops a level every 9 seconds (COOL_FRAMES), its points to that level's start, the
; time counted afresh with every crime. (On Sleazeburg128 a GAGGLE camera that sees the player holds it up too:
; cams.asm.)
;
; Others call:
;
;   update               once a frame, by the main loop
;   say                  a message, X = MSG_...
;   add_heat, heat_a     a crime: from the main code, and from code under the I/O area
;   level_at, spaces, row3_colour, fund, aim, unpack_row, unpack    parts of the work that others share
;
; Whatever changes the money, the health or the weapons (pickups, jobs, gun, police) writes them itself and sets
; `changed`, and row 1 is drawn again in the next frame that has the time; car_shown does it for the car's part.
;
; The time is why it is made so. Only what changed is written, and only in a frame that does not move the screen a
; character, which has none to spare (as for the water and Big Honk): the frame after one never moves it. In a frame
; of colour memory, the one after that, only row 3 is written, about 8 raster lines: its text, or a frame later its
; colour. The rest of the panel, row 1 whole about 25 lines and the car's part about 10, waits for a frame
; that does neither. Flat out there are none of those, so the car's part shows once the car slows.
;
; Start with update. The parts come in this order, much of it that in memory (the code runs from EXTRA_CODE, $e000,
; with the values that others share ahead of it):
;
;   A message is said      say, aim, said, unpack_row, unpack
;   Once a frame           update, row3_work, draw_row3
;   Row 1                  draw_row1, digits, draw_car
;   Heat                   add_heat, boost (Sleazeburg128), cooling, level_at
;   Row 1's parts          colour_stars, scale, bar
;   Row 3's parts          fund, digit, row3_colour
;   What it says           the rows' texts, and the messages, packed
;   A new game             init

status          .block

; ---------- where things are on it ----------
PANEL           = PANEL_SCREEN + ROWS * 40      ; its three rows on the screen ...
COLOURS         = COLOUR_RAM + ROWS * 40        ; ... and in colour memory
ROW2            = 40
ROW3            = 80
STARS_AT        = 13
HP_BAR          = 21                    ; 5 characters, 40 pixels
CAR_AT          = 27
CAR_BAR         = 30                    ; 3 characters, 24 pixels
WEAPON_AT       = 34                    ; AMMO99, KNIFE or FIST, right-aligned: columns 34-39
BAR_FIRST       = 248                   ; character 247 + n: the left n pixel columns filled (tools/assets.mjs)
BAR_FULL        = BAR_FIRST + 7
FLASH_FRAMES    = 12                    ; the stars: four times a second, to within a frame in eight
SCROLL_START    = 50                    ; a long message waits a second ...
SCROLL_FRAMES   = 6                     ; ... then moves a character every 6 frames

; ---------- what is remembered ----------
; First the values, which others read and write; then how they are shown.
                .section status         ; (the variables are full in a build with sixteen cars)
money           .fill 3                 ; binary-coded decimal, the lowest two digits first
ammo            .byte ?                 ; binary-coded decimal, 0-99
knife           .byte ?                 ; 1 with a knife
car_hp          = traffic.hp + SLOTS    ; the car's health, 0-100, or more on fire (damage.asm)
heat            .byte ?                 ; the level, 0-5
points          .word ?                 ; heat in half points, at most 2 * 230
cool            .word ?                 ; frames before it drops a level
hp              .byte ?                 ; the player's health, 0-100
                .send
                .section bss
changed         .byte ?                 ; 1: draw row 1 again
car_shown       .byte ?                 ; 1: draw the CAR part again (getting in or out)
stars_shown     .byte ?                 ; 1: colour the stars again
redraw3         .byte ?                 ; 1: draw row 3 again
row3_ink        .byte ?                 ; the colour row 3 has in colour memory now ...
want_ink        .byte ?                 ; ... and the one it is to have
ink_due         .byte ?                 ; 1: write that, in the next frame with the time
text            .word ?                 ; the message: where its text is (msg_buf) ...
most            .byte ?                 ; ... how far along it can scroll ...
left            .word ?                 ; ... frames before it goes, or 0 for none ...
offset          .byte ?                 ; ... how far it has scrolled ...
scroll_wait     .byte ?                 ; ... and frames before it does again
flash           .byte ?                 ; the stars: 0 yellow, 1 red
flash_wait      .byte ?
value           .byte ?                 ; scale
sum             .word ?
                .send
pixels          = value                 ; bar, which comes after scale
cells           = sum
ink             = sum + 1
lead            = sum                   ; fund: 0 while the money's digits are leading zeros (its byte is in value)

                .section status
; ---------- a message is said ----------
; Show message X (MSG_...) in row 3, from the next frame that has the time, in place of any there. From the main code
; or from under the I/O area. A = 1 after it (foot.asm and others count on it).
;
; The messages are packed, six bits for a character or a run of them (RUNS), and most wait under the I/O area, so
; the one to be shown is unpacked to msg_buf, which draw_row3 reads.
say             = C128 != 0 ? said128 : said    ; (said128 goes on to said)
; Message X (msg_lo, msg_hi) to be unpacked: where it waits, for unpack. X kept.
aim             lda msg_lo,x
                sta get0 + 1
                sta get1 + 1
                sta get2 + 1
                lda msg_hi,x
                sta get0 + 2
                sta get1 + 2
                sta get2 + 2
                rts
said            jsr aim                 ; its text, unpacked from under the I/O area (where it waits) to msg_buf
                lda #<msg_buf
                sta text
                sta to
                lda #>msg_buf
                sta text + 1
                sta to + 1
                lda msg_most,x
                sta most
                clc
                adc #40                 ; its length
                sta up_to
                lda #0                  ; how long it stays: frames_of, which for every message is 7 * its
                sta left + 1            ; length + 76 (a .cerror below)
                ldx #7
                lda #76
-               clc
                adc up_to
                bcc +
                inc left + 1
+               dex
                bne -
                sta left
                ldy #0                  ; (X = 0)
                jsr unpack_row
                lda #0                  ; and the message to be drawn
                sta offset
                lda #SCROLL_START + 1   ; (the same)
                sta scroll_wait
                lda #1
                sta redraw3
                rts
                .section say_more       ; (where there is room: waiting.asm)
; unpack, and the row blank after the text (Y = 0): the texts are not padded to its width.
unpack_row      jsr unpack
                lda #' '
                bne +
-               sta (to),y
                iny
+               cpy #40
                bcc -
                rts
                .send
; Unpack what aim aimed at, from its byte X, three bytes in to four codes, each a character or more, out to (to) + Y
; onwards, up to (to) + up_to (Y starts below it). X: the byte after the last read. The port kept
; as it was (as the gate does, but keeping it: say is called from under the I/O area too).
unpack          php
                sei
                lda MEMORY
                pha
                #all_ram
quad
get0            lda $ffff,x             ; (the addresses are written above)
                inx
                sta first
                lsr                     ; its top six bits
                lsr
                jsr one_more
get1            lda $ffff,x
                inx
                sta second
                lsr first               ; the first's last two, then its top four
                ror
                lsr first
                ror
                lsr
                lsr
                jsr one_more
get2            lda $ffff,x
                inx
                sta first
                asl                     ; the second's last four, then its top two
                rol second
                asl
                rol second
                lda second
                and #63
                jsr one_more
                lda first               ; its last six
                and #63
                jsr one_more
                jmp quad
; The end (one_more): the port as it was.
unpacked        pla                     ; (not back to quad)
                pla
                pla
                sta MEMORY
                plp
                rts
to              = video.mp_loop         ; (unpack's: a zero page word only start uses, free once it has run; and
                                        ; police.make_banner's)
first           .byte 0                 ; (unpack's working)
second          .byte 0
up_to           .byte 0                 ; where the text ends (said, make_banner, jobs.row2: Y at its end)

; ---------- once a frame ----------
; Once a frame, after the window has moved: count the message's time and scrolling, and the
; flashing, then write what has changed if this frame has the time.
update          lda left
                ora left + 1
                beq timed
                lda left
                bne +
                dec left + 1
+               dec left
                lda left
                ora left + 1
                bne +
                lda #1                  ; its time is up
                sta redraw3
                bne timed
+               dec scroll_wait
                bne timed
                lda #SCROLL_FRAMES
                sta scroll_wait
                lda most
                bmi timed               ; (shorter than the row)
                cmp offset
                beq timed               ; at its end
                inc offset
                lda #1
                sta redraw3
timed
                lda heat
                beq +
                lda police.around         ; (not while the police are near)
                bne no_cooling
                jsr cooling
no_cooling
                lda heat
                beq +
                dec flash_wait
                bne +
                lda #FLASH_FRAMES
                sta flash_wait
                lda flash
                eor #1
                sta flash
                lda #1
                sta stars_shown
+               jsr screen_moves
                bcs written
                lda busy                ; colour memory this frame: only row 3, the rest waits
                bne row3_work
                lda changed
                beq +
                jsr draw_row1
+               lda money + 1           ; with $25000 the game is won ...
                cmp #<GOAL
                lda money + 2
                sbc #>GOAL
                bcc +
                lda police.paused       ; ... unless the player went down in this very frame
                bne +
                jsr police.game_won
+               lda car_shown
                beq +
                jsr draw_car
+               lda stars_shown
                beq +
                jsr colour_stars
+                                       ; (on to row3_work)

; Row 3: its text if it has changed, else its colour if that has. (A new colour comes a frame after the text,
; so that no frame has to write both: 80 bytes is about 16 raster lines.)
row3_work       lda redraw3
                beq ink_work
; The message, scrolled as far as it has; or with none, in a car the radio (radio.asm), on foot the election fund.
draw_row3       lda #0
                sta redraw3
                lda left
                ora left + 1
                bne +
                jmp radio.idle
+               lda #WHITE
                jsr row3_colour
                clc
                lda text
                adc offset
                sta from + 1
                lda text + 1
                adc #0
                sta from + 2
                ldx #39
from            lda $ffff,x             ; (the address is written above)
                sta PANEL + ROW3,x
                dex
                bpl from
                rts
ink_work        lda ink_due
                bne write_ink
written         rts
write_ink       lda #0
                sta ink_due
                lda want_ink
                sta row3_ink
                ldx #39
-               sta COLOURS + ROW3,x
                dex
                bpl -
                rts

; ---------- row 1 ----------
; All of row 1: its fixed text and colours first, then the money, the stars, the two bars and the weapon over them.
draw_row1       ldx #39
-               lda row1_text,x
                sta PANEL,x
                lda row1_colours,x
                sta COLOURS,x
                dex
                bpl -
                lda #0
                sta changed
                lda #1                  ; and row 3, which may show the money
                sta redraw3
                ldx #1                  ; the money: $ and six digits
                ldy #2
-               lda money,y
                jsr digits
                inx
                inx
                dey
                bpl -
                jsr colour_stars
                lda hp                  ; health: a pixel for each 2.5
                ldx #40
                jsr scale
                ldy #GREEN
                ldx hp
                cpx #31
                bcs +
                ldy #RED
+               sty ink
                ldx #HP_BAR
                ldy #5
                jsr bar
                jsr draw_car
                lda ammo                ; what fire does
                beq +
                ldx #WEAPON_AT + 4
; The two digits of A, binary-coded decimal, at row 1's column X and X + 1. X kept.
digits          pha
                lsr
                lsr
                lsr
                lsr
                ora #'0'
                sta PANEL,x
                pla
                and #15
                ora #'0'
                sta PANEL + 1,x
                rts
+               ldy #5                  ; KNIFE, or FIST
                lda #LIGHT_RED
                ldx knife
                beq +
                ldy #11
                lda #LIGHT_GREY
+               sta ink
                ldx #5
-               lda weapon_text,y
                sta PANEL + WEAPON_AT,x
                lda ink
                sta COLOURS + WEAPON_AT,x
                dey
                dex
                bpl -
                rts

; CAR and its bar while the player is in a car; nothing there on foot.
draw_car        lda #0
                sta car_shown
                lda foot.on
                beq +
                ldx #CAR_BAR - CAR_AT + 2
                lda #' '
-               sta PANEL + CAR_AT,x
                dex
                bpl -
                rts
+               ldx #2
-               lda row1_text + CAR_AT,x
                sta PANEL + CAR_AT,x
                dex
                bpl -
                lda car_hp              ; (none left, for one on fire)
                cmp #damage.BURNT_OUT + 1
                bcc +
                lda #0
+               ldx #24
                jsr scale
                ldy #CYAN
                cmp #10                 ; (fewer pixels: under 40)
                bcs +
                ldy #RED
+               sty ink
                ldx #CAR_BAR
                ldy #3
                jmp bar

; ---------- heat ----------
; Heat for a crime, A half points: at most 230 points; a level higher says so. The work is under the I/O area, so
; this is a gate to it, and callers that are there themselves call heat_a.
add_heat        tax
                #io_gate heat_io
                .section io_late
heat_io         txa
heat_a
.if C128 != 0
                jsr boost               ; Sleazeburg128: a crime a GAGGLE camera sees counts half again (below)
.endif
                clc
                adc points
                sta points
                bcc +
                inc points + 1
+               lda points              ; no more than 2 * 230
                cmp #<(2 * 230 + 1)
                lda points + 1
                sbc #>(2 * 230 + 1)
                bcc +
                lda #<(2 * 230)
                sta points
                lda #>(2 * 230)
                sta points + 1
+               jsr afresh              ; the time to cool counted afresh
                ldx #5                  ; the level the points reach
-               lda points
                cmp level_lo,x
                lda points + 1
                sbc level_hi,x
                bcs +
                dex
                bne -
+               cpx heat
                beq +
                bcc +
                stx heat
                lda #1
                sta stars_shown
                txa                     ; and says so
                clc
                adc #MSG_HEAT - 1
                tax
                jmp say
+               rts
                .send
.if C128 != 0
; Sleazeburg128, on modern: a crime one of the GAGGLE cameras sees counts half again, A half points rounded up,
; and calls the next police car at once (mselin/gta-c64's js/cams.js reported, and what bank 1 makes of it:
; src/cams.asm). Bank 1 writes CAM_SEES, the camera that sees the player ($ff none, and always on classic), each
; fresh frame; boost leaves the camera in CAM_SAW for it, which flashes and says so. Not for a top-up to a level
; (police.asm's add_flat sets cam_flat), and police.asm's jack_heat asks for at least cam_least, boosted or not.
                .section radio_code     ; (where there is room: main.asm; bank 1 reads CAM_SEES and CAM_SAW here,
boost           lsr cam_flat            ; with $0000-$3fff common for a moment)
                bcs ++
                ldx CAM_SEES
                bmi +
                stx CAM_SAW
                sta half + 1
                lsr a                   ; (C: its last bit, for rounding up)
half            adc #0
                ldx #0
                stx police.chase_wait   ; (the browser's hurry)
+               cmp cam_least
                bcs +
                lda cam_least
+               ldx #0
                stx cam_least
+               rts
CAM_SEES        .byte $ff               ; (bank 1's)
CAM_SAW         .byte $ff               ; the camera, $ff none; bit 6 set when something said since (said128)
CAM_CRIME       .byte 0                 ; bank 1's crime, half points: radio.done adds it; bank 1 waits for a 0
cam_flat        .byte 0                 ; 1: the next heat_a is a top-up, flat
cam_least       .byte 0                 ; the least the next heat_a adds, cam's boost or not
                .cerror CAM_CRIME >= $4000, "bank 1 reaches the cameras' bytes with only $0000-$3fff common"
                .send
; say's end on Sleazeburg128: what boost left for bank 1 has been said over, by a rise in heat, say, so bank 1
; flashes the camera but leaves its line unsaid (the browser's line is said first, the crime's after it).
                .section radio_data     ; (where there is room: main.asm)
said128         lda #$40
                ora CAM_SAW
                sta CAM_SAW
                jmp said
                .send
.endif
; Once a frame with heat: a level less every COOL_FRAMES frames, the points down to its start.
cooling         lda cool
                bne +
                dec cool + 1
+               dec cool
                lda cool
                ora cool + 1
                bne +
                dec heat
                ldx heat
                jsr level_at
; The time to cool counted afresh (heat_io too).
afresh          lda #<COOL_FRAMES
                sta cool
                lda #>COOL_FRAMES
                sta cool + 1
+               rts
; The points at the start of level X, and the stars coloured again. A = 1.
level_at        lda level_lo,x
                sta points
                lda level_hi,x
                sta points + 1
                lda #1
                sta stars_shown
                rts
COOL_FRAMES     = 9 * 50
LEVELS          = (0, 8, 25, 60, 110, 180)      ; where each level starts, in points
level_lo        .byte 0, <(2 * LEVELS[1]), <(2 * LEVELS[2]), <(2 * LEVELS[3]), <(2 * LEVELS[4]), <(2 * LEVELS[5])
level_hi        .byte 0, >(2 * LEVELS[1]), >(2 * LEVELS[2]), >(2 * LEVELS[3]), >(2 * LEVELS[4]), >(2 * LEVELS[5])

; ---------- row 1's parts ----------
; The stars: one for each level of heat, flashing; the rest dark grey.
colour_stars    lda #0
                sta stars_shown
                ldx #0
-               lda #DARK_GREY
                cpx heat
                bcs +
                lda #YELLOW
                ldy flash
                beq +
                lda #RED
+               sta COLOURS + STARS_AT,x
                inx
                cpx #5
                bne -
                rts

; A = value * X / 100, to the nearest: how many pixels of a bar of X pixels a value from 0 to 100 fills.
scale           sta value
                lda #0                  ; 50 + value * X: its low byte in A, its high in sum + 1
                sta sum + 1
                lda #50
-               clc
                adc value
                bcc +
                inc sum + 1
+               dex
                bne -
-               sec                     ; and how many hundreds that is, in X (from 0)
                sbc #100
                tay
                lda sum + 1
                sbc #0
                bcc +
                sta sum + 1
                tya
                inx
                bne -
+               txa
                rts

; A bar of Y characters from column X with A pixel columns filled, in the colour `ink`; the characters not
; reached are dark grey.
bar             sta pixels
                sty cells
-               lda pixels
                beq empty
                cmp #8
                bcc part
                sbc #8                  ; (C is set)
                sta pixels
                lda #BAR_FULL
                bne inked               ; (always)
part            adc #BAR_FIRST - 1      ; (C is clear) the left A columns
                ldy #0
                sty pixels
inked           ldy ink
                bne put                 ; (always: no ink is black)
empty           lda #BAR_FULL
                ldy #DARK_GREY
put             sta PANEL,x
                tya
                sta COLOURS,x
                inx
                dec cells
                bne -
                rts

; ---------- row 3's parts ----------
GOAL            = $0250                 ; the money that wins the game, in hundreds of dollars, binary-coded decimal
; With no message and no radio: the election fund, how far the money is on the way to $25000.
fund            lda #DARK_GREY
                jsr row3_colour
                ldx #0
-               lda fund_text,x
                sta PANEL + ROW3,x
                inx
                cpx #size(fund_text)
                bne -
                lda #0                  ; the money, without its leading zeros
                sta lead
                lda #2
                sta value               ; (the byte of it)
-               ldy value
                lda money,y
                lsr
                lsr
                lsr
                lsr
                jsr digit
                ldy value               ; the last digit, even if it is 0
                bne +
                inc lead
+               lda money,y
                and #15
                jsr digit
                dec value
                bpl -
                ldy #0
-               lda goal_text,y
                sta PANEL + ROW3,x
                inx
                iny
                cpy #size(goal_text)
                bne -
spaces          lda #' '                ; and the rest of the row, from column X
-               sta PANEL + ROW3,x
                inx
                cpx #40
                bne -
                rts

; Digit A at column X of row 3, and X + 1; or nothing for a leading zero.
digit           tay
                bne +
                lda lead
                beq ++                  ; a leading zero
                tya
+               ora #'0'
                sta PANEL + ROW3,x
                inx
                sta lead                ; not 0
+               rts

; Row 3 is to be in colour A: from the next frame with the time, if it is not that already.
row3_colour     sta want_ink
                cmp row3_ink
                beq +
                lda #1
                sta ink_due
+               rts

; ---------- what it says ----------
; Row 1's text and colours, and the words that are not messages.
                .enc "screen"
row1_text       .text "$000000 heat ***** hp      car    ammo12"
ROW1_INKS       = [LIGHT_GREEN] x 7 .. [LIGHT_GREY] x 5 .. [DARK_GREY] x 6 .. [LIGHT_GREY] x 3 .. [DARK_GREY] x 6 .. [LIGHT_GREY] x 3 .. [DARK_GREY] x 4 .. [YELLOW] x 6
row1_colours    .byte ROW1_INKS
weapon_text     .text "  fist", " knife"
fund_text       .text "election fund: $"
                .section radio_data     ; (where there is room: main.asm)
goal_text       .text " / $25000"
                .send

; ---------- the messages ----------
; MSG_... is a message's place in MESSAGES. A new one goes at the end, but before Sleazeburg128's own, and its
; number in the list of a place that has room for its text, packed (IO_TEXTS and on, below).
MSG_CAR         = 0
MSG_FOOT        = 1
MSG_SUNK        = 2
MSG_HEAT        = 3                     ; and on, for heat levels 1-5
MSG_BUSTED      = 8
MSG_CRUISER     = 9
MSG_WASTED      = 10
MSG_SEIZED      = 11                    ; (wasted with the police about)
MSG_PAVE        = 12                    ; and on: the police's four lines for driving on the pavement
MSG_PAINTED     = 16
MSG_NO_CASH     = 17
MSG_DOWN        = 18                    ; officer down (police.officer_down)
MSG_SIREN_ON    = 19                    ; the player's police car's switch (police.own_switch)
MSG_SIREN_OFF   = 20
MSG_BACKUP      = 21                    ; an officer on foot radios for backup (police.backup)
MSG_HELI        = 22                    ; the police helicopter, in view (heli.tell)
MSG_WAKE        = 23                    ; a game starts at the hospital (police.fresh_city)
MSG_JOB_0       = 24                    ; the jobs (jobs.asm): the first delivery's words ...
MSG_JOB_1       = 25                    ; ... the second's ...
MSG_DONE        = 26                    ; ... one done (its pay written in: jobs.DONE_AT) ...
MSG_BOTCHED     = 27                    ; ... and one out of time
MSG_JOB_2       = 28                    ; SKATE OR DIE's words ...
MSG_JOB_4       = 29                    ; EXECUTIVE TRANSPORT's words ...
MSG_LIMO        = 30                    ; ... the limo got into ...
MSG_SUBMARINE   = 31                    ; ... and sunk
MSG_JOB_5       = 32                    ; GOING VIRAL's words ...
MSG_JOB_6       = 33                    ; ... GNARLY AUDIT's ...
MSG_JOB_7       = 34                    ; ... and ASSET RELOCATION's
MSG_JOB_9       = 35                    ; THE CULT OF 6-7's words ...
MSG_WELCOME     = 36                    ; ... and the cult found (its pay written in, as in MSG_DONE)
MSG_FIRE        = 37                    ; the player's car on fire (damage.hurt)
MSG_ART         = 38                    ; the job's limo blown up (damage.blow_up)
MSG_JOB_10      = 39                    ; PARKING DISPUTE's words
MSG_JOB_3       = 40                    ; on Sleazeburg128's modern, SCOOTER SEASON's words (title-page.asm) ...
MSG_JOB_8       = 41                    ; ... and MICROMOBILITY AUDIT's
MESSAGES        = ("fire: handbrake. standing still: get out", "stand by a car and press fire to get in", "the car is gone. swim for it. the warranty does not cover this.", "a stern letter is being drafted", "police dispatched. eventually.", "shoot first, paperwork never", "overtime has been approved", "the homeowners association has been notified", 'busted. your weapons are now evidence', "the cops know that cruiser. they do not know you.", "st. invoice hospital: ambulance ride (out of network)", "ambulance ride billed. the police kept your weapons", "officer: that is a sidewalk, not a shortcut.", "police: sidewalks are for pedestrians and parking tickets.", "the cops saw that. the pavement is not a lane.", "driving on the sidewalk. in front of the police. bold.", "paint & pray: new colour, same sins. -$200", "paint & pray: no cash, no absolution.", "radio: officer down. all units, all of them.", "siren on. traffic laws are now more of a suggestion.", "siren off. back to being a regular criminal.", "radio: foot pursuit. requesting backup.", "police helicopter overhead. smile, you are on the evening news.", "you wake up outside st. invoice hospital", 'deliver the "pizza". do not open the "pizza".', "bring the envelope to the drop. no, the other envelope.", "job done. +$0000 (undeclared)", "job botched. time is money and you have neither.", "flatten 3 skater dudes. the pavement thanks you.", "borrow the mayor's limo. bring it to the chop shop.", "nice limo. now the chop shop, before he notices.", "job botched. the limo is now a submarine.", "a streamer wants content: hold heat 2+ for 30 seconds.", "5 more skater dudes. they respawn faster than potholes.", "the mayor bought a new limo. you know what to do.", "find the numerology cult. no arrow: avenue 6 crosses street 7.", "6+7 = 13. +$0000. the cult of 6-7 welcomes you.", "your car is on fire. this is fine.", "job botched. the limo is now abstract art.", "blow up 3 cars. the insurance lobby sends regards.") .. (C128 != 0 ? ("flatten 3 e-scooter bros. the pavement thanks you.", "5 more scooter bros. they respawn faster than potholes.") : ())
                .send                   ; (the messages: in the room the tables by tile leave, main.asm)
; Each message packed: six bits a code, four codes in three bytes (said unpacks them). 0-25 are the letters, then come
; the characters of SINGLES, and then the entries of RUNS, each a character and a character or run after it, so that
; " the " is two codes. It takes a quarter off the texts. The runs are those that saved most, found by trying them on
; the texts there are; one with no use left can make way for another. A character no text uses has no code, as each
; code is worth a run.
SINGLES         = (" ", '"', "$", "&", "'", "(", ")", "+", ",", "-", ".", "/", "0", "1", "2", "3", "5", "6", "7", ":", "=", "?")
RUNS            = (("o", "n"), ("t", "h"), ("i", "n"), ("r", "e"), (".", " "), ("e", " "), ("e", "r"), ("o", "u"), ("n", "o"), ("s", " "), ("t", " "), (" ", "th"), ("y", "ou"), (" ", "a"), ("s", "t"), ("e", "d"))
SINGLE_CODE     = 26                    ; the first's code ...
RUN_CODE        = SINGLE_CODE + len(SINGLES) ; ... and the first run's
                .cerror RUN_CODE + len(RUNS) != 64, "a single or a run for each code that is not a letter's"
code_of         .function chars         ; the code of a character, or of a run that RUNS has ($100, neither: packed)
c               := $100
                .if len(chars) == 1 && (chars & 63) > 0 && (chars & 63) < 27
c               := (chars & 63) - 1
                .endif
                .for j = 0, j < len(SINGLES), j += 1
                .if SINGLES[j] == chars
c               := SINGLE_CODE + j
                .endif
                .next
                .for j = 0, j < len(RUNS), j += 1
                .if RUNS[j][0] .. RUNS[j][1] == chars
c               := RUN_CODE + j
                .endif
                .next
                .endf c
codes_of        .function m             ; the codes of text m: from its start, the longest run each time
codes           := ()
i               := 0
                .while i < len(m)
n               := 1
                .for a_pair in RUNS
run             := a_pair[0] .. a_pair[1]
                .if len(run) > n && m[i:i + len(run)] == run
n               := len(run)
                .endif
                .next
codes           ..= (code_of(m[i:i + n]),)
i               += n
                .endwhile
                .endf codes
packed_len      .function m             ; the bytes a text takes
                .endf (len(codes_of(m)) * 3 + 3) / 4
packed          .macro m
codes           = status.codes_of(\m) .. (0, 0, 0)
                .cerror $100 in codes, "a character with no code: give it an entry in SINGLES"
                .for i = 0, i < len(codes) - 3, i += 4
                .byte codes[i] << 2 | codes[i + 1] >> 4
                .if i + 1 < len(codes) - 3
                .byte (codes[i + 1] & 15) << 4 | codes[i + 2] >> 2
                .endif
                .if i + 2 < len(codes) - 3
                .byte (codes[i + 2] & 3) << 6 | codes[i + 3]
                .endif
                .next
                .endm
                .section io_text        ; (under the I/O area: say unpacks one to msg_buf; main.asm)
; A code more, in A: the letter it is, or its entry in SINGLES or RUNS, and of a run then the second as this does a
; code. It is here, not with unpack, for the room (keep_at can be written here only as unpack has all RAM in; up_to,
; which others write, cannot be). It is made for the time, as the frame a message comes in has little: X is kept only
; round an entry, and nothing calls itself. The longest message takes about 60 raster lines, as it did unpaired.
one_more        cmp #SINGLE_CODE
                bcs entry
                adc #1                  ; (the carry is clear) a letter, from 1
                sta (to),y
                iny
count_out       cpy up_to
                bcs +
                rts
+               jmp unpacked
entry           stx keep_at + 1
                tax
                lda chars - SINGLE_CODE,x
                sta (to),y
                iny
                cpx #RUN_CODE
                lda run_then - RUN_CODE,x ; (nothing of use for a single)
keep_at         ldx #0
                bcs one_more
                bcc count_out           ; (a single)
chars           .for single in SINGLES
                .byte single & 63
                .next
                .for run in RUNS
                .byte run[0] & 63
                .next
run_then        .for run in RUNS
                .byte code_of(run[1])
                .next
; Then the messages, by their numbers, in each place that has room for some.
texts_io        .bfor n in IO_TEXTS
at              #packed MESSAGES[n]
                .next
                .send
                .section heli_font      ; (in the font's blank characters 27-31: main.asm)
texts_font      .bfor n in FONT_TEXTS
at              #packed MESSAGES[n]
                .next
                .send
                .section io_more        ; (where there is room under the I/O area: main.asm)
texts_more      .bfor n in MORE_TEXTS
at              #packed MESSAGES[n]
                .next
                .send
                .section low_code       ; (where there is room in the main code: main.asm)
texts_low       .bfor n in LOW_TEXTS
at              #packed MESSAGES[n]
                .next
                .send
                .section extra_late     ; (and in these: waiting.asm)
texts_late      .bfor n in LATE_TEXTS
at              #packed MESSAGES[n]
                .next
                .send
                .section gap_code
texts_gap       .bfor n in GAP_TEXTS
at              #packed MESSAGES[n]
                .next
                .send
                .section say_more
texts_say       .bfor n in SAY_TEXTS
at              #packed MESSAGES[n]
                .next
                .send
IO_TEXTS        = (0, 1, 2, 3, 8, 9, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 28, 31, 32, 34, 37) .. (C128 != 0 ? (41,) : ())
FONT_TEXTS      = (4,)
MORE_TEXTS      = (10, 26, 27, 29)
LOW_TEXTS       = C128 != 0 ? (40,) : ()
LATE_TEXTS      = C128 != 0 ? (6,) : ()
GAP_TEXTS       = (7, 33, 35, 36, 38, 39) .. (C128 != 0 ? () : (6,))
SAY_TEXTS       = (5, 25, 30)
PLACES          = ((IO_TEXTS, texts_io), (FONT_TEXTS, texts_font), (MORE_TEXTS, texts_more), (LOW_TEXTS, texts_low), (LATE_TEXTS, texts_late), (SAY_TEXTS, texts_say), (GAP_TEXTS, texts_gap))
text_of         .function n             ; where message n is (0: nowhere)
found           := 0
                .for place in PLACES
                .for k = 0, k < len(place[0]), k += 1
                .if place[0][k] == n
found           := place[1][k].at
                .endif
                .next
                .next
                .endf found
                .section status
msg_lo          .for i = 0, i < len(MESSAGES), i += 1
                .cerror text_of(i) == 0, "a message with no place: put its number in one of the lists above"
                .byte <text_of(i)
                .next
                .byte <police.reasons, <jobs.words
msg_hi          .for i = 0, i < len(MESSAGES), i += 1
                .byte >text_of(i)
                .next
                .byte >police.reasons, >jobs.words
MSG_LINES       = len(MESSAGES)         ; (and after the messages: the banner's lines, which police.make_banner
                                        ; unpacks with aim and unpack, a line at a time) ...
MSG_WORDS       = MSG_LINES + 1         ; ... and row 2's texts (jobs.row2, the same)
msg_most                                ; how far each can scroll (said works out how long it stays from it)
                .for i = 0, i < len(MESSAGES), i += 1
                .byte most_of(MESSAGES[i])
                .cerror frames_of(MESSAGES[i]) != len(MESSAGES[i]) * 7 + 76 || len(MESSAGES[i]) > 63, "said's 7 * length + 76 frames"
                .next
most_of         .function m             ; (less than 0, for one shorter than the row: nothing to scroll)
                .endf (len(m) - 40) & $ff
frames_of       .function m             ; 50 * max(4, 0.14 * its length + 1.5), and 1 for the frame it is said
                .endf (len(m) * 7 + 75 > 200 ? len(m) * 7 + 75 : 200) + 1     ; in, which counts it down too
                .send
                .enc "none"

                .cerror len(ROW1_INKS) != 40, "row 1 is not 40 colours"
                .cerror size(row1_text) != 40, "row 1 is not 40 characters"

; ---------- a new game ----------
; The start of a game: nothing, full health, no ammo (no gun yet); and the first message. After foot.init, as the
; car's part of row 1 depends on where the player is.
                .section once_sq        ; (run once, at start, from where the multiplications' table goes: main.asm)
init            lda #0
                ldx #2
-               sta money,x
                dex
                bpl -
                sta heat
                sta points
                sta points + 1
                sta knife
                sta flash
                sta changed
                sta stars_shown
                sta car_shown
                lda #100
                sta hp
                sta car_hp
                lda #0                  ; no ammo until there is a gun: fire on foot is a punch
                sta ammo
                lda #FLASH_FRAMES
                sta flash_wait
                lda #$ff                ; row 3's colour memory: not yet any colour
                sta row3_ink
                ldx #39
-               lda row2_text,x
                sta PANEL + ROW2,x
                lda #GREY
                sta COLOURS + ROW2,x
                dex
                bpl -
                jsr draw_row1
                ldx #MSG_CAR
                jsr say
                jsr draw_row3
                jmp write_ink
                .enc "screen"
row2_text       .text format("%-40s", 'no job. follow the arrow to a "j".')
                .enc "none"
                .send

                .bend
