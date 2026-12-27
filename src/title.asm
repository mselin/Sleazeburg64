; SPDX-License-Identifier: GPL-2.0-or-later
; Music test build: a title screen that plays a tune and credits it, then starts the game.
;
; This is a program of its own, wrapped around the game (`make music`). The title page the game is shipped with is
; another, title-page.asm. See music/README.md: the tunes are not ours, and builds with them are not to be published.
;
; The idea is in how it is laid out. The tune must be at the address it was written for, $1000-$5150, which is right
; across the game's memory. So the title screen's own code comes before the tune, and a copy of the game waits after
; it. Fire stops the tune, moves the game down to where it runs from (move_game), and starts it. In the tests the
; game carried is the city viewer, built with MUSIC=1 and a tune of its own; the game itself has no room for one.
;
; It is all one file, which LOAD and RUN take as far as $cfff, past the end of BASIC's memory at $a000. That
; works because the program starts at once with SYS and never asks BASIC for a variable, and it is the only
; way to test it here: the open-source ROMs the emulator tests use cannot load a second file from a disk.
; The part from $a000 lies under the BASIC ROM, so the routine that moves the game runs with the ROMs out.
;
; The file is tight, so the game is carried in pieces, without the gaps between them (below). In memory's order:
; the title screen (start), its texts, one piece of the game, the tune, the other three pieces, and move_game.
;
; Build options, set with -D on the command line:
;   AUTOPILOT          1 starts the game by itself after a while, for the emulator test

        .cpu "6502"
        .include "c64.inc"
        .include "tune-title.inc"

game            .block                  ; where things are in the game this program carries
                .include "labels-ingame.txt"
                .bend
.if game.MUSIC != 0                     ; (only the city viewer has room for a tune of its own)
        .include "tune-ingame.inc"
.endif

                .weak
AUTOPILOT       = 0
                .endweak

LOAD            = $0801
GAME_CODE       = $080d                                 ; after the game's BASIC line, which is not needed
GAME_FILE       = "sleazeburg64-ingame.prg"
LOAD_LIMIT      = $d000                                 ; LOAD stops at the I/O area

; ---------- the pieces of the game ----------
; The game's file is code, a gap, the player's frames and more code, another gap, then data, which the game itself
; unpacks. The gaps are not carried. The four pieces, by the names of their images below:
;
;   image_code    the code, up to code_end
;   image_low     the player's frames and the code after them, up to the helicopter's rows
;   image_rows    the helicopter's rows, the end of that code. They wait apart, in the room the title screen leaves
;                 before the tune; and where the data starts right after them (JOINED), as much of the data as fits
;                 there waits with them (EARLY bytes; the few between the two are in the file anyway)
;   image_data    the rest of the data
; The code and the frames are full of zeros, so those two pieces are squeezed (the macro below): in turns, how many
; bytes follow and the bytes, then how many zeros come after them, until both counts are 0.
CODE_SIZE       = game.code_end - GAME_CODE
LOW_SIZE        = game.heli_rows - game.PLAYER_FRAMES
ROWS_SIZE       = ROWS_END - game.heli_rows
DATA_SIZE       = game.file_end - DATA_FROM
JOINED          = game.charset - game.boot_end < 16
ROOM            = title_load - image_rows - (game.charset - game.heli_rows)
EARLY           = JOINED && ROOM > 0 ? ROOM : 0
DATA_FROM       = game.charset + EARLY
ROWS_END        = JOINED ? DATA_FROM : game.boot_end

image           = binary(GAME_FILE, 2)
squeezed        .macro address, bytes
at_byte         := \address - LOAD
end_byte        = at_byte + \bytes
                .while at_byte < end_byte
zeros_at        := at_byte              ; (shorter runs than 4 are not worth their two counts)
                .while zeros_at < end_byte && zeros_at - at_byte < 255 && image[zeros_at:zeros_at + 4] != x"00000000"
zeros_at        := zeros_at + 1
                .endwhile
more_at         := zeros_at
                .while more_at < end_byte && more_at - zeros_at < 255 && image[more_at] == 0
more_at         := more_at + 1
                .endwhile
                .byte zeros_at - at_byte
                .text image[at_byte:zeros_at]
                .byte more_at - zeros_at
at_byte         := more_at
                .endwhile
                .byte 0, 0
                .endmacro
COUNTED         = $ffff                 ; in place of its size, for move_game

; ---------- the title screen's own ----------
PAL_FLAG        = $02a6         ; set by the KERNAL at power-on: 1 on a PAL machine. The tune reads it too.
AUTO_FRAMES     = 600

from            = $fb           ; zero page the tune leaves alone, used once it has stopped
to              = $fd

; ---------- BASIC line: 2026 SYS start ----------
                * = LOAD
                .word (+), 2026
                .null $9e, format("%d", start)
+               .word 0

; ---------- the title screen ----------
; The screen cleared, the lines written and the tune started; then nothing to do but wait for fire.
start           lda #BLACK
                sta VIC_BORDER
                sta VIC_BACKGROUND
                lda #%00010101          ; screen at $0400, the upper case character ROM
                sta VIC_MEMORY
                ldx #0
-               lda #' '
                sta SCREEN,x
                sta SCREEN + $100,x
                sta SCREEN + $200,x
                sta SCREEN + $300,x
                inx
                bne -

                ldx #len(LINES) - 1     ; write the lines, last first
                lda #<text_end
                sta from
                lda #>text_end
                sta from + 1
next_line       sec
                lda from
                sbc row_len,x
                sta from
                bcs +
                dec from + 1
+               lda row_lo,x
                sta to
                sta colour_at + 1
                lda row_hi,x
                sta to + 1
                clc
                adc #>(COLOUR_RAM - SCREEN)
                sta colour_at + 2
                ldy row_len,x
                dey
-               lda (from),y
                sta (to),y
                lda row_colour,x
colour_at       sta COLOUR_RAM,y
                dey
                bpl -
                dex
                bpl next_line

                lda PAL_FLAG
                bne +
                ldx #size(ntsc_note) - 1
-               lda ntsc_note,x
                sta SCREEN + 24 * 40,x
                lda #LIGHT_RED
                sta COLOUR_RAM + 24 * 40,x
                dex
                bpl -
+
                lda #title_song
                jsr title_init          ; takes over the interrupts and returns; the tune plays from them
                lda #0                  ; nothing scans the keyboard now, so port A can simply be read
                sta CIA1_DDR_A

.if AUTOPILOT != 0
                ldx #<AUTO_FRAMES
                ldy #>AUTO_FRAMES + 1
-               jsr wait_frame
                dex
                bne -
                dey
                bne -
.else
wait_fire       lda CIA1_PORT_A         ; wait for fire on the joystick in port 2
                and #JOY_FIRE
                bne wait_fire
.endif

                sei                     ; stop the tune: no interrupts from anywhere, and a quiet SID
                lda #$7f
                sta CIA1_IRQ
                sta CIA2_IRQ
                lda CIA1_IRQ
                lda CIA2_IRQ
                lda #0
                sta VIC_IRQ_MASK
                lda #$0f
                sta VIC_IRQ
                ldx #$18
                lda #0
-               sta SID,x
                dex
                bpl -
                lda #$35                ; all RAM but the I/O area, as the game expects
                sta CPU_PORT
                jmp move_game           ; this code is about to be overwritten

.if AUTOPILOT != 0
; Until the raster is past the next line 251, once a frame.
wait_frame
-               bit VIC_CTRL1
                bmi -
                lda VIC_RASTER
                cmp #251
                bne -
-               lda VIC_RASTER
                cmp #251
                beq -
                rts
.endif

; ---------- its lines ----------
; The text, row and colour of each; and as the program has them, where on the screen each starts, centred, and how
; long it is. The texts come one after the other with no spaces round them, as the room is short.
TOP             = ("sleazeburg 64", "music test build - not for distribution", title_credit_title, title_credit_by)
FIRE            = "press fire - joystick in port 2"
.if game.MUSIC != 0
LINES           = TOP .. ("then, in the game", ingame_credit_title, ingame_credit_by, FIRE)
ROWS            = (2, 4, 8, 9, 12, 14, 15, 19)
COLOURS         = (YELLOW, LIGHT_RED, WHITE, CYAN, GREY, WHITE, CYAN, YELLOW)
.else
LINES           = TOP .. ("then the game, which has no room", "for a tune of its own", FIRE)
ROWS            = (2, 4, 8, 9, 12, 14, 19)
COLOURS         = (YELLOW, LIGHT_RED, WHITE, CYAN, GREY, WHITE, YELLOW)
.endif
start_of        .sfunction n, SCREEN + ROWS[n] * 40 + (40 - len(LINES[n])) / 2
row_lo          .for n = 0, n < len(LINES), n += 1
                .byte <start_of(n)
                .endfor
row_hi          .for n = 0, n < len(LINES), n += 1
                .byte >start_of(n)
                .endfor
row_len         .for n = 0, n < len(LINES), n += 1
                .byte len(LINES[n])
                .endfor
row_colour      .byte COLOURS

                .enc "screen"
                .for n = 0, n < len(LINES), n += 1
                .text LINES[n]
                .endfor
text_end
ntsc_note       .text "ntsc machine: written for pal"
                .enc "none"

; ---------- the first piece of the game ----------
; The helicopter's rows (screen B's hidden ones) and the start of the data, here because the rest of the game
; reaches up to the I/O area. move_game copies this first: it lands on the tune, which has stopped.
image_rows      .binary GAME_FILE, 2 + game.heli_rows - LOAD, ROWS_SIZE
                .cerror ROWS_END > image_code, "its first piece would land on the rest, waiting to be moved"
                .cerror * > title_load, "the title screen has run into its tune"

; ---------- the title tune, where it was written to be ----------
                * = title_load
                .binary "tune-title.bin"

; ---------- the rest of the game, waiting to be moved down ----------
image_code      #squeezed GAME_CODE, CODE_SIZE
image_low       #squeezed game.PLAYER_FRAMES, LOW_SIZE
image_data      .binary GAME_FILE, 2 + DATA_FROM - LOAD, DATA_SIZE
                ; The copies run upwards, which is safe only when each part moves down in memory.
                .cerror image_low < game.PLAYER_FRAMES, "the frames would be overwritten while they are moved"
                .cerror image_data < DATA_FROM, "the game's data would be overwritten while it is moved"

; ---------- the move ----------
; Each piece to where it belongs, then the game. This runs with the ROMs out (the title screen switches them before
; it jumps here), so it can be under BASIC's.
move_game       .cerror * < game.file_end, "this routine would overwrite itself"
                ldx #0
piece           ldy #0                  ; from, to and the size, of the next of pieces
-               lda pieces,x
                sta from,y
                inx
                iny
                cpy #4
                bne -
                lda pieces,x
                sta last
                lda pieces + 1,x        ; (whole pages, for copy)
                inx
                inx
                stx at
                tax
                jsr copy
                ldx at
                cpx #at - pieces       ; (at comes right after them)
                bne piece
                jmp game.start

; The four, in the order they are moved: where each waits, where it goes, and its size.
                .cerror DATA_SIZE >= $ff00 || ROWS_SIZE >= $ff00, "a piece's size looks like COUNTED"
pieces          .word image_rows, game.heli_rows, ROWS_SIZE
                .word image_code, GAME_CODE, COUNTED
                .word image_low, game.PLAYER_FRAMES, COUNTED
                .word image_data, DATA_FROM, DATA_SIZE
at              .byte 0                 ; the next one's place in pieces
                .cerror to != from + 2, "from and to are filled as four bytes"

; Copy X * 256 + last bytes from (from) to (to), lowest address first: whole pages, then what is left.
; Or if it is COUNTED, expand it.
copy            ldy #0
                cpx #>COUNTED
                beq expand
                cpx #0
                beq rest
-               lda (from),y            ; whole pages
                sta (to),y
                iny
                bne -
                inc from + 1
                inc to + 1
                dex
                bne -
rest            cpy last                ; and what is left
                beq +
                lda (from),y
                sta (to),y
                iny
                bne rest
+               rts
; A squeezed piece (above). It waits far above where it goes, so the bytes of a turn can go last first.
expand          lda (from),y            ; the bytes
                sta last
                tay
                beq +
-               lda (from),y
                dey
                sta (to),y
                bne -                   ; (Z is dey's)
+               lda last
                jsr past
                ldy #0                  ; the zeros
                lda (from),y
                sta zeros
                tay
                beq +
                lda #0
-               dey
                sta (to),y
                bne -
+               lda last
                ora zeros
                beq +                   ; (neither: the end)
                sty last
                lda zeros
                jsr past
                jmp expand
+               rts
; to goes on by A bytes, and from past a count and `last` bytes. Y is left 0.
past            clc
                adc to
                sta to
                bcc +
                inc to + 1
+               sec
                lda last
                adc from
                sta from
                bcc +
                inc from + 1
+               ldy #0
                rts
last            .byte 0
zeros           .byte 0
                .cerror * > LOAD_LIMIT, "too long to LOAD: the I/O area starts at $d000"
