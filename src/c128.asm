; SPDX-License-Identifier: GPL-2.0-or-later
; Sleazeburg128's program file: the game for the Commodore 128 in C128 mode, `make c128`.
;
; It is the game built with C128=1 (build/sleazeburg128-game.prg, which runs from $0801 like Sleazeburg 64's)
; behind a BASIC 7 line and the code that puts everything in its place. What is new for the C128 is in the game's
; own modules (src/dial.asm above all) and in RAM bank 1 (src/bank1.asm and what it includes), which this file
; carries after the game.
;
; A C128 loads a BASIC 7 program at $1c01, in RAM bank 0, and SYS runs it in BANK 15 ($ff00 = $00: RAM bank 0 only
; below $4000, BASIC 7, the KERNAL and I/O above), so what runs first must be below $4000. Three pieces of code
; run, one after the other, each from where it is safe from what it copies over:
;
;   take       here, below $4000: takes the machine, and copies the other two to where they run
;   to_bank1   in common RAM (COMMON_AT), as it writes to RAM bank 1 what it reads from bank 0: copies bank 1's part
;              there and unpacks it
;   mover      above all of the file (COPY_AT): copies the game down to $0801, over this program, and starts it as
;              Sleazeburg 64's BASIC line would
;
; tools/build-c128.sh assembles this file twice. The first time (BANK1_PACKED=0) it carries bank 1's part as it
; runs, for tools/bitpack.mjs to pack. The second time it carries it packed, and that is the program.
;
; The file must end before $ff00: what is loaded to $ff00-$ff04 goes to the MMU.

                .cpu "6502"
                .include "c64.inc"

                .weak                   ; (the Makefile's; the tests give their own)
GAME_FILE       = "sleazeburg128-game.prg" ; the game, built with C128=1
GAME_LABELS     = "labels128.txt"       ; and its labels (tools/build-game.sh writes them)
BANK1_PACKED    = 0                     ; 1: RAM bank 1's part carried packed, from BANK1_PACK_FILE
BANK1_PACK_FILE = "sleazeburg128-bank1.bin" ; (what tools/bitpack.mjs makes of the build without)
                .endweak
game            .block                  ; the game's labels
                .include GAME_LABELS
                .bend

GAME_HOME       = $0801                 ; where the game runs from, as on the C64
COPY_AT         = $fe00                 ; where the mover copies the game from: above all of it, in RAM bank 0
COMMON_AT       = $0300                 ; where to_bank1 runs from: common RAM (MMU_RCR), the game's later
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

; ---------- takes the machine ----------
; The MMU first:
;
; - RAM bank 0 everywhere with I/O at $d000 ($ff00 = $3e, the C64's $35). This runs below $4000, so it stays put;
; - the presets that the game's io_in and all_ram (c64.inc) load with one write: A = $3e, B = $3f (all RAM, the
;   C64's $34), and C = $7e (RAM bank 1 with I/O), for the bridge to bank 1 (src/dial.asm);
; - 8K of common RAM at the bottom and 8K at the top, where RAM bank 1's code reads and writes the game's variables
;   and reads its tables, and the video chip in RAM bank 0 ($d506 = $0e). So RAM bank 1's NMI, reset and IRQ
;   vectors are RAM bank 0's: no interrupt comes while bank 1 runs (it runs in the bottom interrupt), and RESTORE's
;   NMI finds the game's rti (main.asm's ignore, in the common bottom).
;
; Then $01 = $34: colour memory bank 0 for the processor and the video chip both, and RAM, not the character ROM,
; where the video chip would see it at $1000 and $9000 (in C128 mode $01 maps no memory: the MMU does).
take            sei
                lda #$3e                ; RAM bank 0 everywhere, I/O at $d000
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
                ldx #to_bank1_end - to_bank1 ; (counted down to 0: more than 128 bytes)
-               lda to_bank1 - 1,x
                sta COMMON_AT - 1,x
                dex
                bne -
                jsr COMMON_AT           ; to_bank1: the car radio and the rest to RAM bank 1
                ldx #mover_end - mover
-               lda mover - 1,x
                sta COPY_AT - 1,x
                dex
                bne -
                jmp COPY_AT

; ---------- the game to where it runs ----------
; It reads in preset B, all RAM, as the game's end in this file runs past $d000. Then, in preset C, it has RAM bank
; 1 make its tables, which it can only do with the game in place, and puts preset A back, as the game starts.
mover           .logical COPY_AT
                sta MMU_LOAD_B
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
                jsr cams.init           ; (the cameras' tiles, and lists of who sees where)
                sta MMU_LOAD_A
                jmp game.start
                .endlogical
mover_end

; ---------- RAM bank 1's part to RAM bank 1 ----------
; Copied packed, a page at a time, to PACK_BANK1, in RAM bank 1 just below the I/O area, and unpacked from there.
to_bank1        .logical COMMON_AT
                ldy #BANK1_PAGES        ; whole pages: what is copied past the packed end is left over from here
                ldx #0
-               sta MMU_LOAD_B          ; RAM bank 0 everywhere, no I/O: the file goes on past $d000
bank1_from      lda bank1_image,x
                sta MMU_LOAD_C          ; RAM bank 1, with I/O (A goes through)
bank1_to        sta PACK_BANK1,x
                inx
                bne -
                inc bank1_from + 2
                inc bank1_to + 2
                dey
                bne -
; Unpack it, still in RAM bank 1, from PACK_BANK1 to BANK1_AT. The stream is bits and bytes by turns: bytes as they
; are, then copies of earlier ones, with their counts in as few bits as they need (tools/bitpack.mjs says how).
; Zero page is RAM bank 0's (common), and nothing uses it yet.
bank1_unpack    .block
src             = $f8                   ; the next byte of the stream
dst             = $fa                   ; where the next byte unpacked goes
ref             = $fc                   ; where a copy copies from
num             = $f5                   ; a count, 16 bits
held            = $f7                   ; the bits of the stream not yet read, then a 1 (nothing left: the 1 alone)
                lda #<PACK_BANK1
                sta src
                lda #>PACK_BANK1
                sta src + 1
                lda #<BANK1_AT
                sta dst
                lda #>BANK1_AT
                sta dst + 1
                ldy #0
                lda #$80
                sta held
next            jsr one                 ; 0: bytes as they are; 1: a copy
                bcs copy
                jsr count
-               jsr get
                jsr put
                jsr less
                bne -
copy            jsr count               ; (a copy follows bytes as they are, with no 1) (far - 1 >> 8) + 1
                lda num + 1
                bne done                ; 256: the end
                dec num                 ; far - 1's high byte
                jsr get                 ; and its low byte: ref = dst - far = dst + (far - 1 eor $ffff)
                eor #$ff
                clc
                adc dst
                sta ref
                lda dst + 1
                sbc num
                sta ref + 1
                jsr count               ; len - 1
                inc num
                bne +
                inc num + 1
+
-               lda (ref),y
                jsr put
                inc ref
                bne +
                inc ref + 1
+               jsr less
                bne -
                beq next
done            sta MMU_LOAD_A          ; RAM bank 0 again
                rts
; Its helpers. Y is 0 in all of them, and stays so; X is not used.
one             asl held                ; C: the next bit
                bne +
                jsr get                 ; none left, and C is the 1 that marked it: the next byte's top bit, and
                rol a                   ; the 1 after the rest
                sta held
+               rts
count           lda #1                  ; num: a count (1, and for each 1 read, the next bit read after it)
                sta num
                sty num + 1
-               jsr one
                bcc +
                jsr one
                rol num
                rol num + 1
                bcc -                   ; (always: no count is more than 16 bits)
+               rts
less            lda num                 ; num - 1, and Z if that is 0
                bne +
                dec num + 1
+               dec num
                bne +
                lda num + 1
+               rts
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
                .bend
                .endlogical
to_bank1_end

; ---------- what the file carries ----------
; The game, then RAM bank 1's part (the car radio, driver assistance, its sounds and the cameras), packed. That
; part is assembled where it runs, only for its labels. The build that is packed (BANK1_PACKED = 0, never run)
; carries RAM bank 1's part alone, as it runs and where it runs, for tools/bitpack.mjs: everything else has the same
; address in both, but there the game takes no room, as all of it would not fit in 64K.
.if BANK1_PACKED == 0
                .virtual
image           .binary GAME_FILE, 2
image_end
                .endv
bank1_image     = image_end
                * = BANK1_AT
                .include "bank1.asm"
bank1_top
bank1_end       = bank1_image + bank1_top - BANK1_AT ; (where it would end, carried as it runs)
.else
image           .binary GAME_FILE, 2 ; (less its load address)
image_end
bank1_image     .binary BANK1_PACK_FILE
                .virtual BANK1_AT       ; (where everything will be, but nothing in the file)
                .include "bank1.asm"
bank1_top
                .endv
bank1_end
.endif
PAGES           = (image_end - image + 255) / 256
BANK1_PAGES     = (bank1_end - bank1_image + 255) / 256
PACK_BANK1      = $d000 - BANK1_PAGES * 256 ; where to_bank1 copies the packed part, in RAM bank 1, to unpack it

; What must not run into what.
.if BANK1_PACKED != 0
                .cerror * > $ff00, format("%d over: ", * - $ff00) .. "the file runs into the MMU's registers"
                .cerror bank1_top > PACK_BANK1, "what is unpacked in RAM bank 1 runs into the packed copy"
                .cerror PACK_BANK1 < BANK1_AT, "the packed copy in RAM bank 1 runs into its start"
.endif
                .cerror bank1_top > brakes.d_cols, "bank 1 runs into the tables braking's init makes (src/brakes.asm)"
                .cerror brakes.low_end > BANK1_AT, "braking's quarter squares run into bank 1's code (src/brakes.asm)"
                .cerror image + PAGES * 256 > COPY_AT, "the game is copied from where the mover is"
                .cerror game.file_end - GAME_HOME != image_end - image, "the game file is not the game"
                .cerror to_bank1_end - to_bank1 > 255, "the copy to bank 1 is more than take can copy to COMMON_AT"
                .cerror BANK1_AT < $2000, "bank 1 starts under the common RAM"
                .cerror game.ignore >= $2000 || game.ignore < $1000, "RESTORE's rti is not in the common RAM"
