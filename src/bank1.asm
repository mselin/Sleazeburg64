; SPDX-License-Identifier: GPL-2.0-or-later
; Sleazeburg128's radio in RAM bank 1: a player for each of its tunes (src/radio-player.asm, with the tables
; tools/radio.mjs makes from music/stations.txt), and entry, which plays a frame of the tune wanted. src/c128.asm
; copies it there at the start, to the address it is assembled for (.logical). Its NMI, reset and IRQ vectors
; are bank 0's, in the common top 8K: no interrupt comes while it runs (it runs in the bottom interrupt), and
; RESTORE's NMI goes to the game's rti.
;
; The bridge: src/dial.asm's irq has A = the tune wanted, X = the flags, and calls bridge, whose `sta MMU_LOAD_C`
; puts RAM bank 1 everywhere but I/O and the common 8K at the bottom and the top (the game's variables there).
; The next byte the processor reads is bank 1's, at bridge + 3: here, `jsr entry`, then `sta MMU_LOAD_A`, which
; puts bank 0 back, and the processor goes on in bank 0, at bridge + 9, its rts. A = 1 if the tune has ended,
; else 0.
;
; The flags: bit 0 (PAUSED) the tune held: the player on foot, the music off; then a voice for each of the
; game's sounds that has one, as the C64's radio reads them from the game: SIREN (voice 1), HELI (voice 2),
; HONK (voice 3). As tools/radio.mjs's model (Bank1): another tune than last time starts from its beginning, with
; a frame held first (the gates off and the envelopes quick: a hard restart); a tune not held counts its length
; down, and when that is out it has ended, after which even the same tune starts again.

tunes           .block
BANK1           = true                  ; (src/radio-player.asm: Sleazeburg128's, in bank 1)
REST            = $60                   ; (tools/tune.mjs)
PAUSED          = 1                     ; flags (tools/radio.mjs PAUSED, BUSY)
SIREN           = 2
HELI            = 4
HONK            = 8
WITH_HONK       = game.WITH_HONK
HONK_AD         = game.RADIO_HONK_AD    ; (src/honk.asm's VOICE_AD)

                jsr entry               ; (at bridge + 3: the bridge's other half)
                sta MMU_LOAD_A          ; and back to bank 0, whose bridge + 9 is the rts

entry           stx flags
                cmp current
                beq counted
                sta current             ; another tune: from its start, held a frame
                sta playing
                tax
                lda resets_lo,x
                sta call_reset + 1
                lda resets_hi,x
                sta call_reset + 2
call_reset      jsr $ffff               ; (the tune's reset)
                ldx current
                lda lengths_lo,x
                sta count
                lda lengths_hi,x
                sta count + 1
                lda flags
                ora #PAUSED
                sta flags
counted         lda #0
                sta ended
                lda flags
                lsr a
                bcs play_it             ; held: not counted
                lda count
                bne +
                dec count + 1
+               dec count
                lda count
                ora count + 1
                bne play_it
                inc ended               ; its length is out: ended
                lda #$ff
                sta current
play_it         ldx playing
                lda plays_lo,x
                sta call_play + 1
                lda plays_hi,x
                sta call_play + 2
call_play       jsr $ffff               ; (the tune's player)
                jsr assist.frame        ; and modern's driver assistance (src/assist.asm) ...
                jsr sounds.frame        ; ... and its sounds and car alarms (src/alarm.asm)
                lda ended
                rts

flags           .byte 0
current         .byte $ff               ; the tune last wanted, or $ff for none: the next starts from its start
playing         .byte 0                 ; and the one whose player plays (current, or the one that has ended)
count           .word 0                 ; the frames it has to play
ended           .byte 0

                .include "radio128-bank1.inc"
                .bend

                .include "assist.asm"
                .include "alarm.asm"
                .include "brakes.asm"
