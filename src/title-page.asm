; SPDX-License-Identifier: GPL-2.0-or-later
; The title page (TITLE=1, the game as it is shipped): the sunset picture from the browser game's title screen
; (mselin/gta-c64, assets/title-sunset.png), with PRESS FIRE TO COMMIT CRIMES blinking under it, and its tune
; (music/sunset.txt, credited at the top of the picture) playing, until fire. Sleazeburg128 has it the same, in
; a C128 picture file (title128.bin), its bitmap first, and with the difficulty (the design's "Difficulty",
; under the title screen): the top row shows its line, DIFFICULTY: CLASSIC - PRESS D, for 10 seconds and the
; tune's credit for 8, in turn, as the browser game's text page and picture; D turns it CLASSIC or MODERN, puts
; the line back, and on modern makes the riders scooter riders (people.RIDER_COL). A visit starts on classic.
;
; It is the first thing start does, before anything is unpacked or copied up, so memory is free: the picture
; (tools/picture.mjs: a multicolour bitmap, packed, after the rest of the packed program file) is unpacked to
; the video chip's last bank, its screen at $c000 and its bitmap at $e000, and colour memory is set from it.
; What start does next writes over all of it. The screen is left blank, and the video chip in its first bank.
;
; Its code waits above where the rest is unpacked to (main.asm, title_code): nothing there is needed once fire
; is pressed.

title_page      .block

.if C128 != 0                           ; (Sleazeburg128: the other way round, as the bitmap at $e000 would
PIC_SCREEN      = $e000                 ; reach $ff00-$ff04, the MMU's, in every memory configuration)
BITMAP          = $c000
.else
PIC_SCREEN      = $c000                 ; where tools/picture.mjs puts it: the screen ...
BITMAP          = $e000                 ; ... and the bitmap
.endif
COLOURS         = PIC_SCREEN + 1000     ; and what goes in colour memory, after the screen
TEXT_ROW        = 24                    ; the character row of PRESS FIRE ..., in colour 1 of its cells
BLINK           = 25                    ; frames on, then off
CIA2_PRA        = $dd00                 ; bits 0-1: the video chip's bank, the other way up
.if C128 != 0
LINE_ROW        = 0                     ; the character row of the difficulty's line and the credit, in turn,
STASH           = PIC_SCREEN + $800     ; whose bitmaps are here, 320 bytes each: classic's line, modern's, the
                                        ; credit (tools/picture.mjs, STASH128: after colour memory)
LINE_TIME       = 20                    ; blinks the line shows (10 seconds, as the browser's text page) ...
CREDIT_TIME     = 16                    ; ... and the credit (8, as its picture)
CIA1_PORT_B     = $dc01                 ; the keyboard's rows, in
CIA1_DDRA       = $dc02
CIA1_DDRB       = $dc03
VIC_KEYS        = $d02f                 ; the C128's extra keyboard columns, out: none
D_COLUMN        = %11111011             ; D: the keyboard's column with it, on port A ...
D_ROW           = %00000100             ; ... and its row, on port B
.endif

                .section title_code     ; (runs once: from above where the rest is unpacked to, main.asm)
show            lda #<packed_title      ; the picture, from the program file to $c000-$ff3f (-$e7cf in Sleazeburg128)
                sta unpack.src
                lda #>packed_title
                sta unpack.src + 1
                lda #<$c000
                sta unpack.dst
                lda #>$c000
                sta unpack.dst + 1
                #all_ram                ; (all RAM: it runs under the I/O area)
                jsr unpack.stream       ; (and back to $35)
                ldx #0
-               lda COLOURS,x           ; (four pages: the last 24 bytes are past the screen, which is all right)
                sta COLOUR_RAM,x
                lda COLOURS + $100,x
                sta COLOUR_RAM + $100,x
                lda COLOURS + $200,x
                sta COLOUR_RAM + $200,x
                lda COLOURS + $300,x
                sta COLOUR_RAM + $300,x
                inx
                bne -
                lda #0                  ; black round it
                sta VIC_BORDER
                sta VIC_BACKGROUND
                lda CIA2_PRA            ; the last bank, $c000-$ffff
                and #%11111100
                sta CIA2_PRA
                lda #(PIC_SCREEN & $3fff) / $400 * 16 | (BITMAP & $3fff) / $800 * 2
                sta VIC_MEMORY
                lda #$18                ; multicolour
                sta VIC_CTRL2
                lda #$3b                ; a bitmap, shown
                sta VIC_CTRL1
                jsr music.init
.if C128 != 0
                lda #$ff                ; the keyboard: port A out (its columns), port B in (its rows), and
                sta CIA1_DDRA           ; none of the C128's extra columns
                sta VIC_KEYS
                lda #0
                sta CIA1_DDRB
                lda #people.SKATER      ; classic's riders, where a visit starts (their frames and speed are
                sta people.RIDER_COL    ; classic's in the program file)
.endif
                ldy #BLINK
                ldx #0                  ; 0: waiting for fire to be let go (if it was held to start), 1: pressed
each_frame      lda VIC_RASTER          ; once a frame, below the picture
-               cmp VIC_RASTER
                beq -
                lda VIC_RASTER
                cmp #251
                bne each_frame
                txa                     ; a frame of the tune
                pha
                tya
                pha
                jsr music.play
                pla
                tay
                pla
                tax
                dey
                bne +
                ldy #BLINK
                txa
                pha
                ldx #39
-               lda PIC_SCREEN + TEXT_ROW * 40,x
                eor #$10                ; colour 1: white, or black
                sta PIC_SCREEN + TEXT_ROW * 40,x
                dex
                bpl -
                pla
                tax
.if C128 != 0
                dec row_left            ; the top row: the line's turn or the credit's, over?
                bne +
                jsr next_row
.endif
+
.if C128 != 0
                lda #D_COLUMN           ; D, once a press
                sta CIA1_PORT_A
read_keys       lda CIA1_PORT_B
got_keys        and #D_ROW              ; (0: held)
                cmp d_was
                beq +
                sta d_was
                cmp #0
                bne +
                jsr turn
+               lda #$ff                ; the keyboard's columns off again, for the joystick
                sta CIA1_PORT_A
.endif
                lda CIA1_PORT_A         ; fire: the bit low
                and #JOY_FIRE
                bne frame_up
                cpx #0
                beq each_frame          ; held since before: not yet
                lda #$0b                ; pressed: the screen blank, the first bank back
                sta VIC_CTRL1
                lda CIA2_PRA
                ora #%00000011
                sta CIA2_PRA
                lda #0                  ; the SID quiet (police.init sets it up again)
                ldx #$18
-               sta SID,x
                dex
                bpl -
                rts
frame_up        ldx #1
                bne each_frame
.if C128 != 0

; D pressed: the other difficulty, its riders (colour, speed and frames) and the job about them (its words and
; title: jobs.asm), and its line on the top row. X, Y kept.
turn            txa
                pha
                tya
                pha
                lda difficulty
                eor #1
                sta difficulty
                tax
                lda rider_cols,x
                sta people.RIDER_COL
                lda rider_spds,x
                sta people.rider_spd
                lda job_msgs,x
                sta jobs.j_msg + jobs.KILL_JOB
                ldx #len(job_title) - 1
-               lda jobs.title_2,x
                ldy job_title,x
                sta job_title,x
                tya
                sta jobs.title_2,x
                dex
                bpl -
                lda #0                  ; the line, first: as next_row, in time to be whole when it is shown
                jsr show_row
                ldx #160                ; the riders' frames for the others (in two halves of 160)
-               lda RIDER_FRAMES - 1,x
                ldy others - 1,x
                sta others - 1,x
                tya
                sta RIDER_FRAMES - 1,x
                lda RIDER_FRAMES + 160 - 1,x
                ldy others + 160 - 1,x
                sta others + 160 - 1,x
                tya
                sta RIDER_FRAMES + 160 - 1,x
                dex
                bne -
                pla
                tay
                pla
                tax
                rts

; The top row's next turn: the credit after the line, the line after the credit. Called just after the frame's
; tune, below the picture, it is written before the screen reaches the row again. X, Y kept.
next_row        lda showing
                eor #1
show_row        sta showing             ; (A: 0 the line, 1 the credit)
                txa
                pha
                tya
                pha
                ldx difficulty          ; X: which of STASH's rows
                lda #LINE_TIME
                ldy showing
                beq +
                ldx #2
                lda #CREDIT_TIME
+               sta row_left
                lda row_cols,x          ; colour 1 of the row's cells: the ink
                ldy #39
-               sta PIC_SCREEN + LINE_ROW * 40,y
                dey
                bpl -
                lda row_lo,x
                sta put_a + 1
                clc
                adc #160
                sta put_b + 1
                lda row_hi,x
                sta put_a + 2
                adc #0
                sta put_b + 2
                ldx #160
put_a           lda STASH - 1,x         ; (its row: row_lo, row_hi)
                sta BITMAP + LINE_ROW * 320 - 1,x
put_b           lda STASH + 160 - 1,x
                sta BITMAP + LINE_ROW * 320 + 160 - 1,x
                dex
                bne put_a
                pla
                tay
                pla
                tax
                rts

difficulty      .byte 0                 ; 0 classic, 1 modern
showing         .byte 0                 ; on the top row: 0 the line, 1 the credit
row_left        .byte LINE_TIME         ; blinks until the other's turn
d_was           .byte 0                 ; D's bit when last read (0, held: a D held from before is not a press)
rider_cols      .byte people.SKATER, people.SCOOTER
job_msgs        .byte status.MSG_JOB_2, status.MSG_JOB_3 ; the rider job's words, then its title for the other
                .enc "screen"           ; (swapped with the one in jobs.title_2)
job_title       .text "scooter season "
                .enc "none"
rider_spds      .byte people.SKATE_SPEED, people.SCOOT_SPEED
row_cols        .byte 12 << 4, 7 << 4, 15 << 4 ; classic's grey, modern's yellow, the credit's light grey
row_lo          .byte <(STASH - 1), <(STASH + 320 - 1), <(STASH + 640 - 1)
row_hi          .byte >(STASH - 1), >(STASH + 320 - 1), >(STASH + 640 - 1)
others          .binary "scooters.bin"  ; the other difficulty's riders' frames: modern's, while classic's are at
                .cerror size(others) != 5 * 64, "the riders have four ways and lying" ; RIDER_FRAMES
.endif

music           .block                  ; the tune (src/player.asm)
ZP              = unpack.src            ; (free once the picture is unpacked)
                .include "player.asm"
                .include "song-sunset.inc"
                .bend
                .send
                .bend
