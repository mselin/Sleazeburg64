; SPDX-License-Identifier: GPL-2.0-or-later
; Music test build: a title screen that plays a tune and credits it, then starts the game.
;
; This is a separate program wrapped around the game. It holds the title tune at the address the tune was
; written for, $1000-$5150, which is right across the game's memory: the title screen's own code comes before
; the tune, and a copy of the game waits after it (in the tests, the city viewer built with MUSIC=1 and a tune
; of its own; the game itself has no room for one). Fire stops the tune, moves the game
; down to where it runs from and starts it. See music/README.md: the tunes are not ours and builds are not to
; be published.
;
; It is all one file, which LOAD and RUN take as far as $cfff, past the end of BASIC's memory at $a000. That
; works because the program starts at once with SYS and never asks BASIC for a variable, and it is the only
; way to test it here: the open-source ROMs the emulator tests use cannot load a second file from a disk.
; The part from $a000 lies under the BASIC ROM, so the routine that moves the game runs with the ROMs out.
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
CODE_SIZE       = game.code_end - GAME_CODE             ; the game is code, a gap, the player's frames and
LOW_SIZE        = game.heli_rows - game.PLAYER_FRAMES   ; more code, another gap, then data: the gaps are not
ROWS_SIZE       = ROWS_END - game.heli_rows             ; carried (the game unpacks the rest); the end of the
DATA_SIZE       = game.file_end - DATA_FROM             ; code after the frames (the helicopter's) waits apart,
JOINED          = game.charset - game.boot_end < 16     ; and, where the data starts right after it, as much of
ROOM            = title_load - image_rows - (game.charset - game.heli_rows) ; the data as fits there too (the
EARLY           = JOINED && ROOM > 0 ? ROOM : 0         ; bytes between them are in the file anyway)
DATA_FROM       = game.charset + EARLY
ROWS_END        = JOINED ? DATA_FROM : game.boot_end
LOAD_LIMIT      = $d000                                 ; LOAD stops at the I/O area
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

                ldx #size(row_lo) - 1   ; write the lines, last first
                lda #<(text_end - 40)
                sta from
                lda #>(text_end - 40)
                sta from + 1
next_line       lda row_lo,x
                sta to
                sta colour_at + 1
                lda row_hi,x
                sta to + 1
                clc
                adc #>(COLOUR_RAM - SCREEN)
                sta colour_at + 2
                ldy #39
-               lda (from),y
                sta (to),y
                lda row_colour,x
colour_at       sta COLOUR_RAM,y
                dey
                bpl -
                sec
                lda from
                sbc #40
                sta from
                bcs +
                dec from + 1
+               dex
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

ROWS            = (2, 4, 8, 9, 12, 14, 15, 19)
row_lo          .byte <(SCREEN + ROWS * 40)
row_hi          .byte >(SCREEN + ROWS * 40)
row_colour      .byte YELLOW, LIGHT_RED, WHITE, CYAN, GREY, WHITE, CYAN, YELLOW

centred         .macro text
                .text " " x ((40 - len(\text)) / 2), \text, " " x (40 - len(\text) - (40 - len(\text)) / 2)
                .endm

                .enc "screen"
                #centred "sleazeburg 64"
                #centred "music test build - not for distribution"
                #centred title_credit_title
                #centred title_credit_by
.if game.MUSIC != 0
                #centred "then, in the game"
                #centred ingame_credit_title
                #centred ingame_credit_by
.else
                #centred "then the game, which has no room"
                #centred "for a tune of its own"
                #centred ""
.endif
                #centred "press fire - joystick in port 2"
text_end
ntsc_note       .text "ntsc machine: written for pal"
                .enc "none"

; The end of the code after the player's frames (screen B's hidden rows, the helicopter's) and the start of the
; data after it, in the room the title screen leaves before its tune: the rest of the game reaches up to the I/O
; area. move_game copies it first.
image_rows      .binary GAME_FILE, 2 + game.heli_rows - LOAD, ROWS_SIZE
                .cerror ROWS_END > image_code, "the helicopter's rows and the data's start would land on the game waiting to be moved"
                .cerror * > title_load, "the title screen has run into its tune"

; ---------- the title tune, where it was written to be ----------
                * = title_load
                .binary "tune-title.bin"

; ---------- the game, waiting to be moved down ----------
image_code      .binary GAME_FILE, 2 + GAME_CODE - LOAD, CODE_SIZE
image_low       .binary GAME_FILE, 2 + game.PLAYER_FRAMES - LOAD, LOW_SIZE
image_data      .binary GAME_FILE, 2 + DATA_FROM - LOAD, DATA_SIZE
                ; The copies run upwards, which is safe only when each part moves down in memory.
                .cerror image_low < game.PLAYER_FRAMES, "the player's frames would be overwritten while they are moved"
                .cerror image_data < DATA_FROM, "the game's data would be overwritten while it is moved"

; Runs with the ROMs out (the title screen switches them before it jumps here), so it can be under BASIC's.
move_game       .cerror * < game.file_end, "this routine would overwrite itself"
                ldx #<image_rows
                ldy #>image_rows
                stx from
                sty from + 1
                ldx #<game.heli_rows
                ldy #>game.heli_rows
                stx to
                sty to + 1
                ldx #<ROWS_SIZE
                ldy #>ROWS_SIZE
                jsr copy
                ldx #<image_code
                ldy #>image_code
                stx from
                sty from + 1
                ldx #<GAME_CODE
                ldy #>GAME_CODE
                stx to
                sty to + 1
                ldx #<CODE_SIZE
                ldy #>CODE_SIZE
                jsr copy
                ldx #<image_low
                ldy #>image_low
                stx from
                sty from + 1
                ldx #<game.PLAYER_FRAMES
                ldy #>game.PLAYER_FRAMES
                stx to
                sty to + 1
                ldx #<LOW_SIZE
                ldy #>LOW_SIZE
                jsr copy
                ldx #<image_data
                ldy #>image_data
                stx from
                sty from + 1
                ldx #<DATA_FROM
                ldy #>DATA_FROM
                stx to
                sty to + 1
                ldx #<DATA_SIZE
                ldy #>DATA_SIZE
                jsr copy
                jmp game.start

; Copy Y * 256 + X bytes from (from) to (to), lowest address first.
copy            stx last
                tya
                tax
                ldy #0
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
last            .byte 0
                .cerror * > LOAD_LIMIT, "too long to LOAD: the I/O area starts at $d000"
