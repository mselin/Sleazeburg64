; SPDX-License-Identifier: GPL-2.0-or-later
; Sleazeburg128's program file: the game for the Commodore 128 in C128 mode.
;
; It is the game built with C128=1 (build/sleazeburg128-game.prg, which runs from $0801 like Sleazeburg 64's)
; behind a BASIC 7 line and a mover. A C128 loads a BASIC 7 program at $1c01, in RAM bank 0, and SYS runs it in
; BANK 15 ($ff00 = $00: RAM bank 0 only below $4000, BASIC 7, the KERNAL and I/O above), so what runs first must
; be below $4000. The mover:
;
; - takes the machine: interrupts off, then RAM bank 0 everywhere with I/O at $d000 ($ff00 = $3e, the C64's
;   $35), and the MMU's presets that the game's io_in and all_ram (c64.inc) load with one write: A = $3e,
;   B = $3f (all RAM, the C64's $34), C = $7e (RAM bank 1 with I/O, for later);
; - common RAM as the KERNAL leaves it, the bottom 1K, and the video chip in RAM bank 0 ($d506 = $04);
; - $01 = $34: colour memory bank 0 for the processor and the video chip both, and RAM, not the character ROM,
;   where the video chip would see it at $1000 and $9000 (in C128 mode $01 maps no memory: the MMU does);
; - copies the rest of itself to COPY_AT, above all of it, and from there the game down to $0801, where it
;   starts it as Sleazeburg 64's BASIC line would.
;
; The file must end before $ff00: what is loaded to $ff00-$ff04 goes to the MMU.

                .cpu "6502"
                .include "c64.inc"

                .weak                   ; (the Makefile's; the tests give their own)
GAME_FILE       = "sleazeburg128-game.prg" ; the game, built with C128=1
GAME_LABELS     = "labels128.txt"       ; and its labels (tools/build-game.sh writes them)
                .endweak
game            .block                  ; the game's labels
                .include GAME_LABELS
                .bend

GAME_HOME       = $0801                 ; where the game runs from, as on the C64
COPY_AT         = $fe00                 ; where the mover copies the game from: above all of it, in RAM bank 0
MMU_PCRA        = $d501                 ; the MMU's presets, which MMU_LOAD_A ... load into MMU_CR
MMU_PCRB        = $d502
MMU_PCRC        = $d503
MMU_RCR         = $d506                 ; common RAM, and the video chip's RAM bank (bits 6-7)

; ---------- BASIC 7 line: 2026 SYS 7181 ----------
                * = $1c01
                .word (+), 2026
                .null $9e, format("%d", take)
+               .word 0

take            sei
                lda #$3e                ; RAM bank 0 everywhere, I/O at $d000 (this runs below $4000: still here)
                sta MMU_CR
                sta MMU_PCRA
                lda #$3f
                sta MMU_PCRB
                lda #$7e
                sta MMU_PCRC
                lda #$04
                sta MMU_RCR
                lda #$34
                sta CPU_PORT
                ldx #mover_end - mover
-               lda mover - 1,x
                sta COPY_AT - 1,x
                dex
                bne -
                jmp COPY_AT

mover           .logical COPY_AT
                ldy #PAGES              ; whole pages: what is copied past the game's end is left over from here
                ldx #0
-
from            lda image,x
to              sta GAME_HOME,x
                inx
                bne -
                inc from + 2
                inc to + 2
                dey
                bne -
                jmp game.start
                .endlogical
mover_end

image           .binary GAME_FILE, 2 ; (less its load address)
image_end
PAGES           = (image_end - image + 255) / 256

                .cerror * > $ff00, "the file runs into the MMU's registers"
                .cerror image + PAGES * 256 > COPY_AT, "the game is copied from where the mover is"
                .cerror game.file_end - GAME_HOME != image_end - image, "the game file is not the game"
