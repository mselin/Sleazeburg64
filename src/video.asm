; SPDX-License-Identifier: GPL-2.0-or-later
; The city on screen: multicolour characters, two of them by two per tile, scrolled a pixel at a time.
;
; The window shows 38 columns and 161 lines of the city (38-column and 24-row modes hide the partly shown
; characters at the edges). The video chip's fine scroll moves the picture 0-7 pixels. When the window
; crosses a character, the whole screen has to move by one: that is done on a second screen, out of sight,
; by copying the shown one moved by a character, and the bottom interrupt shows the other screen from the next
; frame on. The row and the column that came into view are then drawn on it from the map, ahead of the beam.
;
; Colour memory cannot be doubled like that. Each tile has one colour (see tools/assets.mjs), so after a swap
; colour memory is worked out again from the map, a tile at a time, from the top down, straight after the
; bottom interrupt: it keeps ahead of the video chip, which reads each row's colours on that row's bad line.
;
; The cost sets the top speed. Moving a screen and drawing its edges takes about a third of a frame and
; working out colour memory about a third, and the car, the panel and the rest have to fit around them, so
; the window can cross at most one character every two frames: 4 pixels a frame, which is how fast the
; browser game's sports car goes. In the frame after a swap the window stays within its character (see
; move_axis in main.asm, which goes by busy). So frames go by twos when the window moves fast: one copies the
; screen, the next does the edges and colour memory.
;
; The main loop calls three routines here in every pass. Start with follow, then after_swap, which finishes in the
; next pass what follow began, then ahead, which only saves time:
;
;   after_swap     first in the pass: if the frame before brought in the other screen, its edges and colour memory
;   follow         once all has moved: the fine scroll, the other screen if the window crossed a character; publishes
;   ahead          after that, in the time left: part of the copy that the next pass may need (the game only)
;
; The two busiest loops, the copy of a screen and the colouring, are unrolled, and too long for the program file. So
; init writes them into memory at start (write_copies, write_colour): nine copies, one for each way the window can
; move, and four colour routines, one for each half of a tile it can start on across and down.
;
; The parts come in this order, which is that in memory where they share a section:
;
;   The next frame           fine, follow
;   The screen come in       after_swap, colour
;   The copy                 shift, draw_edges, way_of, part, swap_pair
;   The copy made ahead      ahead
;   At the start             init
;   The copies, written      write_copies
;   Drawing from the map     draw_all, draw_row, draw_col
;   The colour routines, written   write_colour, emit
;   The tables               row40, row (by row of the screen and of the map)

SCREEN_A        = $3000
SCREEN_B        = $3400
PANEL_SCREEN    = $0400             ; the panel's own: only its rows 21-23 are shown
ROWS            = 21            ; rows of city in each screen; the panel shows rows 21-23 of PANEL_SCREEN
PANEL_CODE      = $0640             ; code in the panel's screen, after the variables, in rows never shown (main.asm)
PANEL_CLEAR     = PANEL_CODE + $100     ; video.init clears from here ...
PANEL_CLEARED   = $80                   ; ... this much: to the helicopter's frame (heli.asm)
D018_A          = (SCREEN_A & $3fff) / $400 * 16 | (charset & $3fff) / $800 * 2
D018_B          = (SCREEN_B & $3fff) / $400 * 16 | (charset & $3fff) / $800 * 2
D018_PANEL      = (PANEL_SCREEN & $3fff) / $400 * 16 | (charset & $3fff) / $800 * 2
EARLY           = 160                   ; follow: published before the copy from lines before this (and 256 on):
                                        ; the longest copy, about 191 lines, is then done before line 48

video           .block

; ---------- what is remembered ----------
                .section zp
front           .byte ?         ; the screen shown: 0 for SCREEN_A, 1 for SCREEN_B
swapped         .byte ?         ; 1 when the frame published last brings in the other screen
edges           .byte ?         ; 1 when that screen still needs the column and row that came into view
target          .byte ?         ; high byte of the screen being drawn
dcol            .byte ?         ; how far the window moved, in characters: -1, 0 or 1 (more: redraw)
drow            .byte ?
ptr             .word ?
map_ptr         .word ?
src             .word ?
dst             .word ?
city_row        .byte ?         ; the row of characters in the city that is being drawn (draw_col: of tiles)
rows_left       .byte ?
last_row        = rows_left     ; (draw_col: the row of tiles to stop at)
k               .byte ?         ; tile in the map row
j               .byte ?         ; screen column
mp_loop         .word ?
cmap            .word ?         ; colour: the row of the map it is on ...
tcol            = k             ; ... and the window's top left tile: its column ...
trow            = j             ; ... and its row
gx              .byte ?         ; write_colour: the window starts on a tile's second column (1) or first (0)
gy              .byte ?         ; ... and row
across          .byte ?         ; tiles across: 20, or 21 when the window cuts the first and last in half
r               .byte ?
c               .byte ?
nr              .byte ?
nc              .byte ?
                .send

; Add an 8-bit constant to a 16-bit zero page pointer.
advance         .macro pointer, amount
                clc
                #advance_clear \pointer, \amount
                .endm
; The same, with the carry known to be clear.
advance_clear   .macro pointer, amount
                lda \pointer
                adc #\amount
                sta \pointer
                bcc +
                inc \pointer + 1
+
                .endm
; X = the tile of the map in row X + down, column k. The carry is kept.
tile_at         .macro down
                lda row_lo + \down,x
                sta map_ptr
                lda row_hi + \down,x
                sta map_ptr + 1
                ldy k
                lda (map_ptr),y
                tax
                .endm
; draw_col's whole tile in row X + down of the map: two characters, one under the other, 80 * down on from ptr. The
; pages of the two loads are written by draw_col.
tile_down       .macro down
                #tile_at \down
                ldy #80 * \down
upper           lda tile_tl,x
                sta (ptr),y
                ldy #80 * \down + 40
lower           lda tile_bl,x
                sta (ptr),y
                .endm

; ---------- the next frame ----------
; The fine scroll for the window's position. Scrolling the picture right by 7 - n shows it from pixel n.
fine            lda cam_lo
                and #7
                eor #7
                ora #CITY_D016
                sta frame.next_d016
                lda cam_lo + 1
                and #7
                eor #7
                ora #CITY_D011
                sta frame.next_d011
                rts

; Get the next frame ready for where the window is now, and publish it: fine scroll, and the other screen if the
; window has moved to another character. Moved by one character, that screen is copied from the one shown (shift);
; by more (police.asm puts the player somewhere else), it is all drawn from the map.
;
; The copy can take longer than what is left of the frame. A pass that gets here before line EARLY publishes first and
; copies after, which is safe although the bottom interrupt may show the screen while it is being filled: the copy is
; done before the video chip reads the city's first row.
follow          jsr fine
                lda #0
                sta swapped
                ldx #1                  ; down, then across
-               jsr char_of
                tay
                sec
                sbc cell,x
                sta dcol,x
                sty cell,x              ; (the same, if it has not moved)
                dex
                bpl -
                lda dcol
                ora drow
                beq show
                lda front
                eor #1
                tax
                lda screen_hi,x
                sta target
                lda dcol                ; one character at most each way: move the picture over
                clc
                adc #1
                cmp #3
                bcs far
                lda drow
                clc
                adc #1
                cmp #3
                bcs far
                lda d018_of,x
                sta frame.next_d018
                lda VIC_RASTER          ; early enough, published before the copy, which may then go on past
                cmp #EARLY              ; the bottom interrupt: the screen it fills is not shown until the
                bcs late                ; city's first row, and it fills it a column at a time, every row
                jsr frame.publish       ; (lines 256 and on read as 0 and on: the frame after next, then)
                jsr shift
flip            lda front
                eor #1
                sta front
                lda #1
                sta swapped
                rts
late            jsr shift               ; later, published after it, as a frame late if need be
                jmp turned
far             lda #0                  ; further: draw it all, edges included
                sta edges
                jsr draw_all
turned          jsr flip
show            ldx front               ; and published
                lda d018_of,x
                sta frame.next_d018
                jmp frame.publish

screen_hi       .byte >SCREEN_A, >SCREEN_B, >SCREEN_A  ; the third: "the other one" from B
d018_of         .byte D018_A, D018_B

; ---------- the screen that has come in ----------
; The screen that has just come in: its new edges, then colour memory, both from the top down and ahead of
; the video chip. Called straight after the bottom interrupt, in every pass; it does nothing if no screen came in.
; It sets busy for the rest of the pass: 1 when this frame's time has gone on colour memory.
after_swap      lda swapped
                sta busy
                bne +
                rts
+               lda edges
                beq colour
                ldx front
                lda screen_hi,x
                sta target
                jsr draw_edges

; Colour memory for the window at cell: the routine for whether it starts on a tile's first or second column
; and row. trow and tcol are that tile, for it to find the rows of the map by.
colour          lda cell + 1
                lsr
                sta trow
                lda #0
                rol
                tay
                lda cell
                lsr
                sta tcol
                tya
                rol                     ; 2 for a second row, and 1 for a second column
                tax
                lda colour_lo,x
                sta colour_jump + 1
                lda colour_hi,x
                sta colour_jump + 2
colour_jump     jmp $ffff

; ---------- the copy from one screen to the other ----------
; Fill the back screen with the front one moved by dcol and drow. What came into view is drawn once that
; screen is shown, ahead of the video chip (edges), which takes the time out of this frame and puts it in the
; next, which has more to spare. If ahead has made the first part of this very copy, only the rest is left.
shift           lda drow                ; which way: (drow + 1) * 3 + dcol + 1
                asl
                clc
                adc drow
                clc
                adc dcol
                clc
                adc #4
                jsr way_of
                ldx front               ; and which screen to which (part)
                beq +
                clc
                adc #9
+               tax
                lda #1
                sta edges
                ldy k_first             ; all of it, or what ahead has not copied already
                cpx pre_way
                bne +
                ldy pre_next
+               lda #$ff
                sta pre_way
                cpy k_last
                beq +                   ; (all of it was)
                lda k_last
                jmp part
+               rts

; Draw the column and row that came into view on the screen at target: those the copy left out.
draw_edges      ldx dcol
                beq +
                lda #0
                cpx #1
                bne edge_col
                lda #39
edge_col        jsr draw_col
+               ldx drow
                beq +
                lda #0
                cpx #1
                bne edge_row
                lda #ROWS - 1
edge_row        jmp draw_row
+               rts

                .section video_more     ; (where there is room: waiting.asm)
; k_first, k_last = the first column of way A's copies (0-8), and the one to stop after; A kept.
way_of          tax
                lda first_col,x
                sta k_first
                lda last_col,x
                sta k_last
                lda row_count,x
                sta k_rows
                txa
                rts

; Run copy X (way + 9 * front) for its columns from Y down, stopping when the next would be column A. There
; are only nine copies, one for each way, each made from SCREEN_A to SCREEN_B (write_copies): one used the
; other way round has the high bytes of its addresses turned round first (swap_pair).
part            sty start_col
                sta stop_col
                lda #0                  ; which way round: from the screen shown, 0 or 1
                cpx #9
                bcc +
                txa
                sbc #9                  ; (C is set)
                tax
                lda #1
+               sta pair
                lda copy_lo,x
                sta ptr
                lda copy_hi,x
                sta ptr + 1
                lda pair
                cmp copy_for,x
                beq +
                sta copy_for,x
                jsr swap_pair
+               ldy #1                  ; ldx #start
                lda start_col
                sta (ptr),y
                lda k_rows              ; cpx #stop: after the start, the rows and dex
                asl
                adc k_rows
                asl
                adc #4
                tay
                lda stop_col
                sta (ptr),y
                jmp (ptr)

; The copy at ptr, of k_rows rows, turned round to the other pair of screens (A = 1: from B to A, 0: from A to
; B): the high byte of each row's lda (from) and sta (to) moved 4 pages, the screens' distance, either way.
; The carry carries the 1 of each 4: adc #3 with it set adds 4 and leaves it clear, sbc #3 with it clear takes
; 4 and leaves it set (high bytes $2f-$37: no wrap). About 930 cycles, in a frame that moves the screen.
swap_pair       lsr                     ; C = A: lda's high byte first, + 4 (adc) from B, - 4 (sbc) from A
                lda #$e9                ; (sbc #)
                bcc +
                lda #$69                ; (adc #)
+               sta sp_from
                eor #$69 ^ $e9          ; and the sta's the other way
                sta sp_to
                ldx k_rows
                ldy #4                  ; the first row's lda's high byte: after ldx #n, at 2 + 2
-               lda (ptr),y
sp_from         adc #((SCREEN_B - SCREEN_A) >> 8) - 1
                sta (ptr),y
                iny                     ; its sta's, 3 on
                iny
                iny
                lda (ptr),y
sp_to           sbc #((SCREEN_B - SCREEN_A) >> 8) - 1
                sta (ptr),y
                iny                     ; the next row's lda's
                iny
                iny
                dex
                bne -
                rts
                .cerror (SCREEN_B - SCREEN_A) & $ff != 0, "swap_pair expects the screens a whole number of pages apart"
                .cerror SCREEN_A - 41 < $0400 || SCREEN_B + 40 * ROWS + 40 >= $fc00, "swap_pair expects no high byte to wrap"
pair            .byte 0
copy_for        .fill 9, 0              ; which way round each copy is now: 0 from SCREEN_A, 1 from SCREEN_B
                .send

; ---------- the copy made ahead ----------
; In the time a frame has left once it has been published: if the window would cross into the next character in the
; next pass, the first part of the copy that pass will then need is made here, on the screen not shown. How many of
; its columns goes by the raster, so that it is done before the bottom interrupt; it carries on in the next frame with
; time, and the copy in the pass that crosses does the rest (pre_way, pre_next). A wrong guess of the way costs only
; time this frame had spare, and that pass then makes its copy whole.
;
; Where the window will be is guessed for each way, down and across:
;
; - On foot, it moves as far again as in this pass.
; - In the car, it follows the car to where the car's speed takes it, as main.asm's follow_car does, at most FOLLOW.
;   What counts is the pixel the car will be in, and the speed is made a little more (EAGER), as the car may be
;   speeding up. Slower than half a pixel a frame it may yet stop or turn back, so then the guess is the nearer pixel
;   on either side within that reach.
;
; The result is a character each way, -1, 0 or 1 from the one the window is in, and from the two the way of the copy.
.if VIEWER == 0
EAGER           = 24                    ; 1/256 pixel a frame: a little more than the car speeds up by
PRE_BY          = 228                   ; the raster line it is to be done by: a column takes about 6 lines (as
                                        ; the video chip and the interrupts take time too), and it allows 8
ahead           ldx #1
-               sec                     ; the window's step this pass, and where it is now for the next
                lda cam_lo,x
                sbc last_lo,x
                sta step_lo,x
                lda cam_hi,x
                sbc last_hi,x
                sta step_hi,x
                lda cam_lo,x
                sta last_lo,x
                lda cam_hi,x
                sta last_hi,x
                dex
                bpl -
                lda swapped             ; this pass brought in the other screen: the one not shown is still on
                bne no_time             ; until the bottom interrupt
                lda VIC_RASTER          ; time: the line, then bit 8 of it (so 256 is never taken for 0)
                cmp #PRE_BY - 8
                bcs no_time
                sta lines
                lda VIC_CTRL1
                bpl +
no_time         rts
+               ldx #1
-               lda foot.on             ; on foot: as far on again
                beq in_car
                clc
                lda cam_lo,x
                adc step_lo,x
                sta guess
                lda cam_hi,x
                adc step_hi,x
                jmp guessed
in_car          ldy vel_of,x            ; in the car: its speed, in 1/256 pixel a frame
                lda car.vel_x,y
                sta guess
                lda car.vel_x + 1,y
                sta guess + 1
                beq forth
                cmp #$ff
                bne quick
                lda guess
                cmp #$80
                bcc quick
                eor #$ff                ; |v| = -v - 1, near enough
                bcs slow                ; (always)
forth           lda guess
                cmp #$80
                bcs quick
slow            clc                     ; slow: |v| and a little more ...
                adc #EAGER
                sta guess
                lda #0
                sta guess + 1
                ldy pos_of,x
                lda car.pos_x,y
                bmi add                 ; ... on, from the further half of the pixel ...
                sec                     ; ... else back
                lda #0
                sbc guess
                sta guess
                lda #$ff
                sta guess + 1
                bne add                 ; (always)
quick           lda guess + 1           ; fast: a little more, the way it goes
                bmi +
                clc
                lda guess
                adc #EAGER
                sta guess
                bcc add
                inc guess + 1
                bcs add                 ; (always)
+               sec
                lda guess
                sbc #EAGER
                sta guess
                bcs add
                dec guess + 1
add             ldy pos_of,x            ; the fraction and that: what carries into the pixel
                lda car.pos_x,y
                clc
                adc guess
                lda guess + 1
                sta guess
                and #$80
                beq +
                lda #$ff
+               sta guess + 1
                lda car.pos_x + 1,y     ; (Y is still pos_of,x)
                adc guess
                sta guess
                lda car.pos_x + 2,y
                adc guess + 1
                sta guess + 1
                sec                     ; less the centre and the window: how far it would move
                lda guess
                sbc follow_car.centre_lo,x
                sta guess
                lda guess + 1
                sbc follow_car.centre_hi,x
                sta guess + 1
                bpl +                   ; and as follow_car keeps it: no further than the city's edges
                lda #0
                sta guess
                sta guess + 1
+               lda guess
                cmp max_lo,x
                lda guess + 1
                sbc max_hi,x
                bcc +
                lda max_lo,x
                sta guess
                lda max_hi,x
                sta guess + 1
+               sec
                lda guess
                sbc cam_lo,x
                sta guess
                lda guess + 1
                sbc cam_hi,x
                bmi back_off
                bne fore
                lda guess
                cmp #WINDOW_STEP + 1
                bcc +
fore            lda #WINDOW_STEP
                bne +
back_off        cmp #$ff
                bne aft
                lda guess
                cmp #$100 - WINDOW_STEP
                bcs +
aft             lda #$100 - WINDOW_STEP
+               ldy #0                  ; the window there
                cmp #$80
                bcc +
                dey
+               clc
                adc cam_lo,x
                sta guess
                tya
                adc cam_hi,x
guessed         lsr                     ; the character it would be at, less the one it is at: -1, 0 or 1
                ror guess
                lsr
                ror guess
                lsr
                lda guess
                ror
                sec
                sbc cell,x
                clc
                adc #1
                cmp #3
                bcs none                ; (further: drawn afresh, nothing to get ready)
                sta guess_dc,x
                dex
                bmi +
                jmp -
+
                lda guess_dc + 1        ; which way: row * 3 + column
                asl
                adc guess_dc + 1
                adc guess_dc
                cmp #4
                beq none                ; not moving to another character
                jsr way_of
                ldx front
                beq +
                clc
                adc #9
+               tax
                ldy k_first             ; from the first column, or on from where it got to last time
                cpx pre_way
                bne +
                ldy pre_next
                cpy k_last
                beq none                ; (all of it, already)
+               sec                     ; as many columns as there is time for: (PRE_BY - line) / 8
                lda #PRE_BY
                sbc lines
                lsr
                lsr
                lsr
                sta lines
                beq none                ; (no time for a column)
                sty start_col
                sec                     ; the columns left: start - k_last (k_last is 0 or -1)
                tya
                sbc k_last
                cmp lines
                bcc +
                beq +
                tya                     ; or n of them (the carry is set)
                sbc lines
                bcs ++                  ; (always: start is lines or more)
+               lda k_last              ; all of them
+               sta pre_next
                stx pre_way
                ldy start_col
                jmp part
none            rts
pos_of          .byte 0, 3
vel_of          .byte 0, 2
                .section video_more
last_lo         .byte 0, 0              ; where the window was when ahead last looked
last_hi         .byte 0, 0
step_lo         .byte 0, 0
step_hi         .byte 0, 0
guess           .byte 0, 0
lines           .byte 0
guess_dc        .byte 0, 0
                .send
.endif
                .section video_more     ; (not with the variables, for which the build with the most traffic
pre_way         .byte $ff               ; has no room) the copy (of the 18) whose first part ahead has made, or $ff
pre_next        .byte 0                 ; the column the rest of that copy starts from
k_first         .byte 0
k_last          .byte 0
k_rows          .byte 0
start_col       .byte 0
stop_col        .byte 0
                .send

; ---------- the nine ways, and at the start ----------
; Where the new screen's characters come from in the old one: 40 * drow + dcol. Each way leaves out the column
; and row that came into view, which are drawn from the map afterwards (draw_edges).
DELTAS          = (-41, -40, -39, -1, 0, 1, 39, 40, 41)
first_col       .byte 39, 39, 38, 39, 39, 38, 39, 39, 38        ; the window moved right: column 39 is new
last_col        .byte 0, $ff, $ff, 0, $ff, $ff, 0, $ff, $ff     ; moved left: column 0 is new (stop at 0, not -1)
row_count       .byte ROWS - 1, ROWS - 1, ROWS - 1, ROWS, ROWS, ROWS, ROWS - 1, ROWS - 1, ROWS - 1

; At the start (main.asm's inits): the video chip's setting, blank screens, the routines written below, and the first
; picture, straight onto screen A; then the interrupts' own init. The window must be in place (cam_lo, cam_hi).
                .section once_sq        ; (run once, at start, from where the multiplications' table goes: main.asm)
init            lda #$ff                ; no copy made ahead yet
                sta pre_way
                lda #BLACK
                sta VIC_BORDER
                lda #DARK_GREY          ; value 0 in a tile character: asphalt
                sta VIC_BACKGROUND
                lda #LIGHT_GREY         ; value 1: pavement and highlights
                sta VIC_MULTI1
                lda #BLACK              ; value 2: outlines
                sta VIC_MULTI2
                lda CIA2_PORT_A         ; the video chip sees the first 16K
                and #%11111100
                ora #%00000011
                sta CIA2_PORT_A
                ldx #0
                lda #' '
-               sta SCREEN_A,x
                sta SCREEN_A + $100,x
                sta SCREEN_A + $200,x
                sta SCREEN_A + ROWS * 40 - $100,x     ; (rows 0-20: the rest holds the helicopter: heli.asm)
                sta SCREEN_B,x
                sta SCREEN_B + $100,x
                sta SCREEN_B + $200,x
                sta SCREEN_B + ROWS * 40 - $100,x     ; (rows 0-20: the rest holds the helicopter: heli.asm)
                sta PANEL_SCREEN,x      ; (the panel's screen but for PANEL_CODE)
                sta PANEL_SCREEN + $100,x
                inx
                bne -
                ldx #PANEL_CLEARED
-               sta PANEL_CLEAR - 1,x
                dex
                bne -
                lda #0                  ; the first picture goes straight onto screen A
                sta front
                sta swapped
                sta edges
                ldx #0
                jsr char_of
                sta cell
                ldx #1
                jsr char_of
                sta cell + 1
                ldx #3                  ; the four colour routines
-               lda colour_lo,x
                sta ptr
                lda colour_hi,x
                sta ptr + 1
                txa
                and #1
                sta gx
                txa
                lsr
                sta gy
                txa
                pha
                jsr write_colour
                pla
                tax
                dex
                bpl -
                jsr write_copies
                lda #>SCREEN_A
                sta target
                jsr draw_all
                jsr colour
                jsr fine
                lda frame.next_d011
                sta frame.cur_d011
                lda frame.next_d016
                sta frame.cur_d016
                lda #D018_A
                sta frame.cur_d018
                sta frame.next_d018
                jmp frame.init
                .send

; ---------- the copies, written at the start ----------
; The copies. Each moves ROWS rows of 40 characters from one screen to the other, from a fixed offset: an
; unrolled run of
;       lda from + 40 * row + delta,x   4 or 5 cycles
;       sta to + 40 * row,x             5
; for each row, in a loop over the 40 columns. What it copies from outside the old screen's city rows lands
; on the edges, which are drawn afresh after it. There are nine, one for each way, made at start from
; SCREEN_A to SCREEN_B; one wanted the other way round is turned round first (swap_pair).
COPIES          = $c400
COPY_SIZE       = 2 + ROWS * 6 + 1 + 2 + 2 + 3 + 1      ; ldx #39, the rows, dex, cpx #stop, beq, jmp, rts
                .cerror COPIES + 9 * COPY_SIZE > $d000, "the copies run into the I/O area"
                .cerror COPIES < SQUARES_HI + 512, "the copies run into the multiplication table"
copy_lo         .byte <(COPIES + range(9) * COPY_SIZE)
copy_hi         .byte >(COPIES + range(9) * COPY_SIZE)
                .section once_sq        ; (run once, at start, from where the multiplications' table goes: main.asm)
delta_lo        .byte <(DELTAS + $10000)
delta_hi        .byte >(DELTAS + $10000)

; Write the nine copies at COPIES, each from SCREEN_A to SCREEN_B (part turns them round when it has to). The loop
; over j, the screen copied from, goes round once: only the copies from SCREEN_A are made.
write_copies    lda #<COPIES
                sta ptr
                lda #>COPIES
                sta ptr + 1
                lda #0
                sta j                   ; 0: SCREEN_A to SCREEN_B
next_pair       lda #0
                sta k                   ; which way, 0-8
next_way        lda j                   ; each in its own place
                asl
                asl
                asl
                adc j                   ; (the carry is clear)
                adc k
                tax
                lda copy_lo,x
                sta ptr
                lda copy_hi,x
                sta ptr + 1
                ldy #0
                lda #$a2                ; ldx: from column 39, or 38 if the new column is 39
                jsr emit
                ldx k
                lda first_col,x
                jsr emit
                ldx j                   ; from: the front screen plus the offset ...
                lda screen_hi,x
                ldx k
                clc
                adc delta_hi,x
                sta src + 1
                lda delta_lo,x
                sta src
                ldx j                   ; ... to the other screen
                lda screen_hi + 1,x
                .cerror d018_of - screen_hi != 3, "write_copies needs screen_hi's third entry"
                sta dst + 1
                lda #0
                sta dst
                ldx k                   ; from row 0, or 1 if the new row is 0
                lda first_row,x
                beq +
                #advance src, 40
                #advance dst, 40
+               lda ptr                 ; the loop starts here
                sta mp_loop
                lda ptr + 1
                sta mp_loop + 1
                ldx k
                lda row_count,x         ; all the rows but a new one
                sta rows_left
-               lda #$bd                ; lda src,x
                jsr emit
                lda src
                jsr emit
                lda src + 1
                jsr emit
                lda #$9d                ; sta dst,x
                jsr emit
                lda dst
                jsr emit
                lda dst + 1
                jsr emit
                #advance src, 40
                #advance dst, 40
                dec rows_left
                bne -
                lda #$ca                ; dex
                jsr emit
                lda #$e0                ; cpx #$ff, or #0 if the new column is 0 (part sets it for each run)
                jsr emit
                ldx k
                lda last_col,x
                jsr emit
                lda #$f0                ; beq +3
                jsr emit
                lda #3
                jsr emit
                lda #$4c                ; jmp loop
                jsr emit
                lda mp_loop
                jsr emit
                lda mp_loop + 1
                jsr emit
                lda #$60                ; rts
                jsr emit
                inc k
                lda k
                cmp #9
                beq +
                jmp next_way
+               inc j
                lda j
                cmp #1
                beq +
                jmp next_pair
+               lda #0                  ; all from SCREEN_A
                ldx #8
-               sta copy_for,x
                dex
                bpl -
                rts
first_row       .byte 1, 1, 1, 0, 0, 0, 0, 0, 0                 ; moved up: row 0 is new
                .send

; ---------- drawing from the map ----------
                .section gap_code       ; (where there is room: waiting.asm)
; Draw every row of the screen at target from the map.
draw_all        lda #$ff                ; (no copy made ahead is any good after this)
                sta pre_way
                lda #0
-               pha
                jsr draw_row
                pla
                clc
                adc #1
                cmp #ROWS
                bne -
                rts

; Draw screen row A of the screen at target from the map. Each tile gives two characters side by side, so
; the loop goes a tile at a time; a row that starts or ends on half a tile does that half on its own.
draw_row        tax
                lda row40_lo,x
                sta ptr
                lda row40_hi,x
                clc
                adc target
                sta ptr + 1
                txa
                clc
                adc cell + 1
                sta city_row
                lsr
                tax                     ; the tile row
                lda cell
                lsr                     ; the tile column; carry set when the row starts on a right half
                php
                clc
                adc row_lo,x
                sta map_ptr
                lda row_hi,x
                adc #0
                sta map_ptr + 1
                lda city_row            ; upper or lower halves of the tiles: tile_bl is two pages on
                and #1
                asl
                pha
                adc #>tile_tl
                sta left + 2
                sta last_left + 2
                pla
                adc #>tile_tr
                sta right + 2
                sta first_right + 2
                ldy #0                  ; Y: the screen column
                sty k
                plp
                bcc pairs
                lda (map_ptr),y         ; starting on a right half: that first, on its own
                tax
first_right     lda tile_tr,x
                sta (ptr),y
                iny
                inc map_ptr
                bne pairs
                inc map_ptr + 1
pairs           sty j
                ldy k
                lda (map_ptr),y         ; a whole tile: two characters
                inc k
                tax
                ldy j
left            lda tile_tl,x           ; tile_tl or tile_bl
                sta (ptr),y
                iny
right           lda tile_tr,x           ; tile_tr or tile_br
                sta (ptr),y
                iny
                cpy #39
                bcc pairs
                bne +
                sty j                   ; one column left: the left half of one more tile
                ldy k
                lda (map_ptr),y
                tax
                ldy j
last_left       lda tile_tl,x
                sta (ptr),y
+               rts

; Draw screen column A of the screen at target from the map. Each tile gives two characters one above the
; other, so the loop goes a tile at a time, writing 40 characters apart.
draw_col        sta ptr
                clc
                adc cell
                lsr                     ; the tile column; carry set for the right halves
                sta k
                lda #>tile_tl
                adc #0
                sta first.upper + 2     ; tile_tl or tile_tr ...
                sta second.upper + 2
                sta last_upper + 2
                adc #2
                sta first.lower + 2     ; ... and two pages on, tile_bl or tile_br
                sta second.lower + 2
                sta first_lower + 2
                lda target
                sta ptr + 1
                lda cell + 1            ; the tile row of the first character
                lsr
                sta city_row
                bcc whole               ; (C set: the column starts on a lower half)
                jsr map_tile            ; a lower half on its own first
first_lower     lda tile_bl,x
                ldy #0
                sta (ptr),y
                #advance ptr, 40
                inc city_row
                lda city_row
                clc
; Then ten whole tiles, two at a time, as ROWS is odd: 21 characters are ten tiles and a half, whichever comes first.
whole           adc #10                 ; (C clear)
                sta last_row
                lda city_row
-               tax                     ; (C clear, here and to the end: city_row is less than last_row)
first           #tile_down 0
                ldx city_row
second          #tile_down 1
                #advance_clear ptr, 160
                lda city_row
                clc
                adc #2
                sta city_row
                cmp last_row
                bne -
                lda cell + 1            ; one row left, if it started on an upper half: that of one more tile
                lsr
                bcs +
                jsr map_tile
last_upper      lda tile_tl,x
                ldy #0
                sta (ptr),y
+               rts
; X = the tile at row city_row, column k of the map.
map_tile        ldx city_row
                #tile_at 0
                rts
                .send

; ---------- the colour routines, written at the start ----------
; Colour memory for the city rows, from the map: each tile's colour (tile_colour) in all of its characters on
; screen, row by row from the top, so it keeps ahead of the video chip. A character only shows its colour in
; pixels of value 3, and a tile's characters that have any are drawn in its colour (tools/assets.mjs), so
; this gives every character its own colour. It is the busiest work there is, so it is a straight run of,
; for each tile on screen,
;       iny                     2 cycles (none for the first tile in a row)
;       lda (cmap),y            5 or 6
;       tax                     2
;       lda tile_colour,x       4
;       sta COLOUR_RAM + n      4, for each of the tile's characters on screen: up to four
; and cmap set to a row of the map before each row of tiles: some 6800 cycles, against 10,500 for working
; it out a character at a time. Which characters each tile covers depends on whether the window starts on a
; tile's first or second column and row, so there are four routines. At 4.2K each they are too much to load,
; so init writes them, into memory the video chip does not need: end to end after the map, where what waits
; in the program file (and a music build's tune) has been copied away by then. Starting on a tile's second
; column, a routine has 21 tiles across, else 20.
ROW_BYTES       = 14                    ; next_row's
COLOUR_SIZE     = 11 * ROW_BYTES + 21 * 11 * 7 - 11 + ROWS * 40 * 3 + 1      ; 21 tiles across
COLOUR_SIZE_20  = 11 * ROW_BYTES + 20 * 11 * 7 - 11 + ROWS * 40 * 3 + 1      ; 20
COLOUR_11       = $6ca8                 ; second column, second row (the higher, the more room for gap_code
                                        ; under them, and the less for HIGH_CODE over them)
COLOUR_00       = COLOUR_11 + COLOUR_SIZE       ; the window starts on a tile's first column and row
COLOUR_10       = COLOUR_00 + COLOUR_SIZE_20    ; second column, first row
COLOUR_01       = COLOUR_10 + COLOUR_SIZE       ; first column, second row
COLOUR_END      = COLOUR_01 + COLOUR_SIZE_20
                .cerror COLOUR_END > SQUARES_START, "the colour routines run into the multiplication table"
                .cerror map_end > COLOUR_11, "no room after the map"
                .cerror (tile_colour & $ff) != 0, "tile_colour must start a page"
colour_lo       .byte <COLOUR_00, <COLOUR_10, <COLOUR_01, <COLOUR_11
colour_hi       .byte >COLOUR_00, >COLOUR_10, >COLOUR_01, >COLOUR_11

; Write the colour routine for a window starting on a tile's column gx and row gy (0 for the first, 1 for
; the second), at ptr. Y stays 0, for emit.
                .section once_sq        ; (run once, at start, from where the multiplications' table goes: main.asm)
write_colour    ldy #0
                lda gx
                clc
                adc #20
                sta across
                lda #<row_lo
                sta next_row + 3
                lda #<row_hi
                sta next_row + 8
                lda #0
                sta j                   ; row of tiles
tile_row        ldx #0                  ; the row of the map
-               lda next_row,x
                jsr emit
                inx
                cpx #ROW_BYTES
                bne -
                inc next_row + 3        ; (the one after it, for the next)
                inc next_row + 8
                tya
                sta k                   ; tile in the row
tile_col        lda k
                beq +
                lda #$c8                ; iny
                jsr emit
+               ldx #0                  ; its colour
-               lda read_tile,x
                jsr emit
                inx
                cpx #size(read_tile)
                bne -
                lda j                   ; into its characters: rows 2j - gy and the next ...
                asl
                sec
                sbc gy
                sta r
                lda #2
                sta nr
each_row        lda r
                cmp #ROWS
                bcs no_row              ; (-1 is 255)
                tax
                lda k                   ; ... and columns 2k - gx and the next
                asl
                sec
                sbc gx
                sta c
                lda #2
                sta nc
each_col        lda c
                cmp #40
                bcs no_col
                lda #$8d                ; sta COLOUR_RAM + 40 * r + c
                jsr emit
                lda c
                clc
                adc row40_lo,x
                jsr emit
                lda row40_hi,x
                adc #>COLOUR_RAM
                jsr emit
no_col          inc c
                dec nc
                bne each_col
no_row          inc r
                dec nr
                bne each_row
                inc k
                lda k
                cmp across
                bne tile_col
                inc j
                lda j
                cmp #(ROWS + 1) / 2
                beq +
                jmp tile_row
+               lda #$60                ; rts
                jmp emit
next_row        .byte $a6, <trow, $bd, <row_lo, >row_lo, $85, <cmap    ; ldx trow : cmap = row_lo + j,x ...
                .byte $bd, <row_hi, >row_hi, $85, <cmap + 1, $a4, <tcol ; ... and row_hi + j,x : ldy tcol
                .cerror * - next_row != ROW_BYTES, "next_row is not ROW_BYTES"
                .cerror (row_lo & $ff) + 2 * MAP_SIZE > 256, "write_colour expects row_lo and row_hi in one page"
read_tile       .byte $b1, <cmap, $aa, $bd, <tile_colour, >tile_colour  ; lda (cmap),y : tax : lda tile_colour,x
                .cerror (<COLOUR_RAM) != 0, "write_colour expects colour memory to start a page"

emit            sta (ptr),y
                inc ptr
                bne +
                inc ptr + 1
+               rts
                .send

; ---------- the tables ----------
; Where each row of a screen starts, from its start.
row40_lo        .byte <(range(ROWS) * 40)
row40_hi        .byte >(range(ROWS) * 40)
; Where each row of the map starts. In one page, as the colour routines read them (write_colour).
                .section gap_code
.if (* & $ff) + 2 * MAP_SIZE > 256
                .align $100
.endif
row_lo          .byte <MAP_ROWS
row_hi          .byte >MAP_ROWS
                .send

                .bend
