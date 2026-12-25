; SPDX-License-Identifier: GPL-2.0-or-later
; The car radio: a small player for one tune of our own, in play, while the player is in a car. (Sleazeburg128
; has src/dial.asm in place of this, with several stations.)
;
; frame is the last thing in the main loop: it plays a frame of the tune if there is time for one, and goes on to
; main_loop. idle writes what is playing on the panel's row 3, when there is no message there. init runs once.
;
; The idea is that the radio plays only in the time a frame has left. The main loop ends here, after video.ahead
; (and the pause after going down does, police.asm's downed). A frame of the tune could run into the bottom
; interrupt if it started in the SKIP lines before it (225-249, in the panel), and the next pass would then start
; late. So there the tune holds a frame, and it is slower in a busy part of the city. Flat out, every other frame
; (one that colours the city) mostly ends in those lines: the tune holds in about a third of the frames at heat 5
; (docs/NOTES.md, #198). tools/radio.mjs works out SKIP from what the dearest frame of the player costs.
;
; It shares the SID with the game's sounds, which come first: voice 1 is the siren's (src/police.asm), voice 2 the
; helicopter's chop's (src/heli.asm) and voice 3 Big Honk's (src/honk.asm). While a sound has its voice, the radio
; writes only what that sound set up and expects to stay (and the radio may have written over), and its own note
; on that voice is silent until its next. On foot the tune stops where it is and lets go of every voice; in a car
; again it goes on. The volume ($d418) is the siren's, 15, and every voice's pulse width is the siren's too, $0800:
; init sets it, and nothing changes it.
;
; The player itself is src/radio-player.asm. The tune is compiled by tools/radio.mjs from music/*.txt, with less in
; it than the title page's (see there), into the tables the player reads, an .inc. The tool also has a model of the
; player (Radio), which the tests hold it to, frame by frame. The code is in the city's characters 120-183
; (radio_code), and the tune and its variables in a page of their own (radio_data, $4400: src/main.asm), which the
; program file holds as they start. It uses no zero page.

radio           .block
REST            = $60                   ; (tools/tune.mjs)
SKIP            = 25                    ; (tools/radio.mjs)
BOTTOM          = 250                   ; (irq.asm: the bottom interrupt)

; ---------- a frame of it ----------
                .section radio_code
; The end of the main loop. The raster line decides: nothing is played from line BOTTOM - SKIP to BOTTOM - 1. On
; lines 256-311, and on 0-224, the bottom interrupt is behind or far enough ahead.
frame           lda VIC_CTRL1           ; lines 256-311: the bottom interrupt has been
                bmi play
                lda VIC_RASTER          ; and 0-224, 250-255
                sec
                sbc #BOTTOM - SKIP
                cmp #SKIP
                bcs play
                jmp main_loop           ; too near it: the tune holds

BANK1           = false                 ; (src/radio-player.asm: Sleazeburg 64's)
                .include "radio-player.asm"     ; play, which goes on to main_loop

; ---------- what the panel says ----------
; The panel's row 3 with no message (status.asm's draw_row3): on foot the election fund (status.asm), in a car the
; radio, the station and the tune, in light blue. The design's line scrolls when it is too long; this one fits.
idle            lda foot.on
                beq +
                jmp status.fund
+               lda #LIGHT_BLUE
                jsr status.row3_colour
show            ldx #size(station) - 1
-               lda station,x
                sta status.PANEL + status.ROW3,x
                dex
                bpl -
                ldx #size(station)
                jmp status.spaces
                .enc "screen"
station         .text "radio sid fm: neon mile"
                .enc "none"
                .send

; ---------- at the start ----------
                .section once_sq        ; (run once, from where the multiplications' table goes: main.asm)
; Voices 2 and 3's pulse width, $0800 for good. Voice 1's is set by the siren's own init (police.asm).
init            lda #0
                sta SID + 9
                sta SID + 16
                lda #8
                sta SID + 10
                sta SID + 17
                rts
                .send

; ---------- the tune, and the player's variables ----------
                .section radio_data
                .include "radio-tune.inc"
                .send
                .bend
