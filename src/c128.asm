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
; - 8K of common RAM at the bottom and 8K at the top, where RAM bank 1's code reads and writes the game's
;   variables and reads its tables, and the video chip in RAM bank 0 ($d506 = $0e). So RAM bank 1's NMI, reset
;   and IRQ vectors are RAM bank 0's: no interrupt comes while bank 1 runs (it runs in the bottom interrupt), and
;   RESTORE's NMI finds the game's rti (main.asm's ignore, in the common bottom);
; - $01 = $34: colour memory bank 0 for the processor and the video chip both, and RAM, not the character ROM,
;   where the video chip would see it at $1000 and $9000 (in C128 mode $01 maps no memory: the MMU does);
; - copies the car radio's tunes and players (src/bank1.asm, after the game in this file) to RAM bank 1, with a
;   loop in common RAM (COMMON_AT);
; - copies the rest of itself to COPY_AT, above all of it, and from there the game down to $0801, where it
;   starts it as Sleazeburg 64's BASIC line would. It reads in preset B, all RAM, as the game's end in this file
;   runs past $d000; then, in preset C, it has RAM bank 1 make emergency braking's tables (src/brakes.asm's
;   init, which reads the game's car.sine), and puts preset A back.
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
COMMON_AT       = $0300                 ; where the copy to RAM bank 1 runs from: common RAM (MMU_RCR), the game's later
BANK1_AT        = game.RADIO_BRIDGE + 3 ; where src/bank1.asm runs, in RAM bank 1: the bridge's other half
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
                lda #$0e                ; 8K common at the bottom and the top, the video chip in RAM bank 0
                sta MMU_RCR
                lda #$34
                sta CPU_PORT
                ldx #to_bank1_end - to_bank1 - 1
-               lda to_bank1,x
                sta COMMON_AT,x
                dex
                bpl -
                jsr COMMON_AT            ; the car radio to RAM bank 1
                ldx #mover_end - mover
-               lda mover - 1,x
                sta COPY_AT - 1,x
                dex
                bne -
                jmp COPY_AT

mover           .logical COPY_AT
                sta MMU_LOAD_B          ; all RAM: the game's end in this file is under the I/O area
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
                sta MMU_LOAD_C          ; RAM bank 1, with I/O: emergency braking's tables, made from the game's
                jsr brakes.init         ; (car.sine and its axes, in the common bottom, where it now is)
                sta MMU_LOAD_A          ; I/O at $d000 again, as the game starts
                jmp game.start
                .endlogical
mover_end

to_bank1        .logical COMMON_AT
                ldy #BANK1_PAGES        ; whole pages: what is copied past bank1.asm's end is left over from here
                ldx #0
-               sta MMU_LOAD_B          ; RAM bank 0 everywhere, no I/O: the file goes on past $d000
bank1_from      lda bank1_image,x
                sta MMU_LOAD_C          ; RAM bank 1, with I/O
bank1_to        sta BANK1_AT,x
                inx
                bne -
                inc bank1_from + 2
                inc bank1_to + 2
                dey
                bne -
                sta MMU_LOAD_A          ; RAM bank 0 again
                rts
                .endlogical
to_bank1_end

image           .binary GAME_FILE, 2 ; (less its load address)
image_end
PAGES           = (image_end - image + 255) / 256

bank1_image     .logical BANK1_AT       ; the car radio in RAM bank 1
                .include "bank1.asm"
                .endlogical
bank1_end
BANK1_PAGES     = (bank1_end - bank1_image + 255) / 256

                .cerror * > $ff00, "the file runs into the MMU's registers"
                .cerror image + PAGES * 256 > COPY_AT, "the game is copied from where the mover is"
                .cerror game.file_end - GAME_HOME != image_end - image, "the game file is not the game"
                .cerror to_bank1_end - to_bank1 > 256, "the copy to bank 1 is more than COMMON_AT's page"
                .cerror BANK1_AT + BANK1_PAGES * 256 > $d000, "the copy to bank 1 runs into I/O"
                .cerror BANK1_AT < $2000, "bank 1 starts under the common RAM"
                .cerror game.ignore >= $2000 || game.ignore < $1000, "RESTORE's rti is not in the common RAM"
