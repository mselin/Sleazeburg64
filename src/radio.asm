; SPDX-License-Identifier: GPL-2.0-or-later
; The car radio: a small player for one tune of our own, in play, while the player is in a car. tools/radio.mjs
; compiles the tune (music/*.txt, with less in it than the title page's: see there) into the tables it reads,
; an .inc, and has a model of it (Radio) that the tests hold it to, frame by frame.
;
; Its code is in the city's characters 120-183 (radio_code), the tune and its variables in a page of their own
; (radio_data, $4400; src/main.asm), which the program file holds as they start (tools/radio.mjs). No zero
; page. Every voice's pulse width is $0800 (init, with what start runs once), the siren's too, and nothing
; changes it.
;
; It plays in the time a frame has left: the main loop ends here (frame), after video.ahead (and the pause
; after going down, police.asm's downed), and this goes on to main_loop. It plays unless the raster is in the
; SKIP lines before the bottom interrupt (225-249, in the panel), where a frame of it might run into that
; interrupt and make the next pass start late (tools/radio.mjs works out SKIP); then the tune holds a frame, so
; it is slower in a busy part of the city. Flat out, every other frame (one that colours the city) mostly ends
; in those lines: the tune holds in about a third of frames at heat 5 (docs/NOTES.md, #198). As
; tools/tune.mjs's player, a step is SPEED frames, and each voice reads one event ahead, in the step's last
; frame, with a hard restart before a note. An instrument's first wave entry is its note's first frame, the
; second the rest of it, and from the third frame its frequency's top byte slides.
;
; In a car, when the panel has no message, its row 3 says what is playing (idle, from status.asm's draw_row3).
;
; It shares the SID with the game's sounds, which come first: voice 1 the siren (src/police.asm), voice 2 the
; helicopter's chop (src/heli.asm) and voice 3 Big Honk's honk (src/honk.asm). While a sound has its voice the
; radio writes only what that sound set up and expects to stay (and it may have written over), and its own
; note on that voice is silent until its next. On foot the tune stops where it is, and every voice it has is
; let go; in a car again it goes on. The volume ($d418) is the siren's: 15.

radio           .block
REST            = $60                   ; (tools/tune.mjs)
SKIP            = 25                    ; (tools/radio.mjs)
BOTTOM          = 250                   ; (irq.asm: the bottom interrupt)

                .section once_sq        ; (run once, at start, from where the multiplications' table goes: main.asm)
init            lda #0                  ; voices 2 and 3's pulse width $0800, for good, as the siren's (police.asm)
                sta SID + 9
                sta SID + 16
                lda #8
                sta SID + 10
                sta SID + 17
                rts
                .send

                .section radio_code
frame           lda VIC_CTRL1           ; raster lines 256-311: the bottom interrupt has been
                bmi play
                lda VIC_RASTER          ; and 0-224, 250-255
                sec
                sbc #BOTTOM - SKIP
                cmp #SKIP
                bcs play
                jmp main_loop           ; too near it: the tune holds

BANK1           = false                 ; (src/radio-player.asm: Sleazeburg 64's)
                .include "radio-player.asm"

; The panel's row 3 with no message (status.asm's draw_row3): on foot the election fund (status.asm), in a car
; the radio, the station and the tune, in light blue. (The design's line scrolls; this one fits.)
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

                .section radio_data
                .include "radio-tune.inc"
                .send
                .bend
