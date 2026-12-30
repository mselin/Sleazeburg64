; SPDX-License-Identifier: GPL-2.0-or-later
; The loader, a program of its own, first on the disk (build/sleazeburg64.d64, `make disk`): it shows the sunset
; picture saying LOADING while it loads the game, the next file on the disk, and then starts the game, which shows
; the same picture to say PRESS FIRE (title-page.asm). LOAD"*",8,1 and RUN start it.
;
; It works because the three things in memory are kept apart. The game's file loads from $0801 and ends below $be00.
; The loader's code moves itself up there, to HOME, and runs with the BASIC ROM switched out and the KERNAL in. The
; picture (tools/picture.mjs) is unpacked above it, to the video chip's last bank, $c000 and $e000, as the title
; page does. So the picture stays on the screen while the KERNAL loads the game, from the same drive and as LOAD
; would, and the game's title page then unpacks the same picture over it, with its own words.
;
; It goes from start (the move) to show (unpack the picture, and show it), loading (the game) and loaded.
;
; If the game cannot be loaded (no such file, a drive error), the border goes red and it stops there.

        .cpu "6502"
        .include "c64.inc"

game            .block                  ; where things are in the game: its start, and where its file ends
                .include "labels.txt"
                .bend

LOAD_AT         = $0801
HOME            = $be00                 ; where its code runs: clear of the game's file and of the picture
PIC_SCREEN      = $c000                 ; the picture, as tools/picture.mjs lays it out: screen ...
COLOURS         = PIC_SCREEN + 1000     ; ... what goes in colour memory ...
BITMAP          = $e000                 ; ... and the bitmap
CIA2_PRA        = $dd00                 ; bits 0-1: the video chip's bank, the other way up
SETLFS          = $ffba                 ; the KERNAL's
SETNAM          = $ffbd
LOAD            = $ffd5
LAST_DEVICE     = $ba                   ; the drive this was loaded from
src             = $fb                   ; zero page BASIC and the KERNAL leave alone
dst             = $fd
ref             = $22                   ; (BASIC's, which is not used again)

                .cerror game.file_end > HOME, "the game's file would load over the loader"

; ---------- BASIC line: 2026 SYS start ----------
                * = LOAD_AT
                .word (+), 2026
                .null $9e, format("%d", start)
+               .word 0

; ---------- its code up to HOME ----------
start           sei
                ldx #0
-               lda home_image,x
                sta HOME,x
                lda home_image + $100,x
                sta HOME + $100,x
                inx
                bne -
                .cerror home_end > PIC_SCREEN, "the loader's code is more than two pages"
                lda #$36                ; BASIC out: the code is under it
                sta CPU_PORT
                jmp show

; What moves: assembled for HOME, and carried here.
home_image
                .logical HOME
; ---------- the picture ----------
; Unpacked to $c000-$ff3f, by the same code as the game's own unpack (main.asm), which is not in memory yet.
show            lda #<packed_picture
                sta src
                lda #>packed_picture
                sta src + 1
                lda #<PIC_SCREEN
                sta dst
                lda #>PIC_SCREEN
                sta dst + 1
                lda #$34                ; all RAM: it runs under the I/O area and the ROMs
                sta CPU_PORT
                ldy #0
next            jsr get                 ; tools/pack.mjs's tokens, as unpack in main.asm reads them
                cmp #$ff
                beq unpacked
                cmp #$80
                bcs match
                tax                     ; n + 1 bytes as they are
                inx
-               jsr get
                jsr put
                dex
                bne -
                beq next
match           sbc #$80 - 3            ; (C is set) n - $80 + 3 bytes from earlier
                tax
                jsr get                 ; how far back: one byte, or two if bit 7 is set, the high one first
                sty ref + 1
                cmp #$80
                bcc +
                and #$7f
                sta ref + 1
                jsr get
+               sta ref
                sec
                lda dst
                sbc ref
                sta ref
                lda dst + 1
                sbc ref + 1
                sta ref + 1
-               lda (ref),y
                jsr put
                inc ref
                bne +
                inc ref + 1
+               dex
                bne -
                beq next
unpacked        lda #$36                ; the KERNAL back, for its LOAD (BASIC stays out: this is under it)
                sta CPU_PORT
                ldx #0
-               lda COLOURS,x
                sta COLOUR_RAM,x
                lda COLOURS + $100,x
                sta COLOUR_RAM + $100,x
                lda COLOURS + $200,x
                sta COLOUR_RAM + $200,x
                lda COLOURS + $300,x
                sta COLOUR_RAM + $300,x
                inx
                bne -
                lda #BLACK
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
                cli                     ; (the KERNAL's interrupt: its screen at $0400 is not the one shown)

; ---------- the game ----------
; Loaded by its name, from the drive this came from, to where its file says ($0801, over what is left of this
; program there).
loading         lda #size(name)
                ldx #<name
                ldy #>name
                jsr SETNAM
                lda #1
                ldx LAST_DEVICE
                cpx #8                  ; (if that is not a drive, as when the emulator puts it in memory: 8)
                bcs +
                ldx #8
+               ldy #1
                jsr SETLFS
                lda #0
                jsr LOAD
                bcs failed
loaded          sei
                jmp game.start
failed          lda #RED
                sta VIC_BORDER
-               jmp -

; Unpacking's two ends: A = the next byte of the packed picture, and A to the next byte of the unpacked. Y is 0.
get             lda (src),y
                inc src
                bne +
                inc src + 1
+               rts
put             sta (dst),y
                inc dst
                bne +
                inc dst + 1
+               rts
name            .text "game"              ; (--ascii: lower case here is PETSCII's plain letters, as c1541 names it)
home_end
                .endlogical

packed_picture  .binary "loading.bin"   ; the picture saying LOADING (tools/picture.mjs), packed
                .cerror * > PIC_SCREEN, "the loader's picture runs into where it is unpacked to"
