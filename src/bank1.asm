; SPDX-License-Identifier: GPL-2.0-or-later
; Sleazeburg128's radio in RAM bank 1: a player for each of its tunes (src/radio-player.asm, with the tables
; tools/radio.mjs makes from music/stations.txt), its dial (the station, each station's tune, the music on or
; off, and what the panel says of them), and entry, which turns the dial and plays a frame. src/c128.asm
; copies it there at the start, to the address it is assembled for (.logical). Its NMI, reset and IRQ vectors
; are bank 0's, in the common top 8K: no interrupt comes while it runs (it runs in the bottom interrupt), and
; RESTORE's NMI goes to the game's rti.
;
; The bridge: src/dial.asm's irq has A = the keys pressed since the last frame and KEY_ROW (dial.KEY_*),
; X = the flags, and calls bridge, whose `sta MMU_LOAD_C` puts RAM bank 1 everywhere but I/O and the common 8K
; at the bottom and the top (the game's variables there). The next byte the processor reads is bank 1's, at
; bridge + 3: here, `jsr entry`, then `sta MMU_LOAD_A`, which puts bank 0 back, and the processor goes on in bank
; 0, at bridge + 9, its rts. A = 1 if the music is off, else 0.
;
; The flags: bit 0 (PAUSED) the tune held: the player on foot (and dial.turn holds it with the music off); then
; a voice for each of the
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
                sta dial.asked
                jsr dial.turn           ; the keys: A = the tune wanted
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
                lda cams.FRESH          ; a new game after jail (src/police.asm's jail_io): as at the start
                beq +
                jsr afresh
+               jsr assist.frame        ; and modern's driver assistance (src/assist.asm) ...
                jsr sounds.frame        ; ... and its sounds and car alarms (src/alarm.asm) ...
                jsr sounds.hazard       ; ... and the alarmed car's hazard lights ...
                jsr cams.frame          ; ... and the GAGGLE cameras' look (src/cams.asm)
                jmp dial.after          ; (the next tune if this one has ended, and row 3: A = off)

; A new game after jail (src/police.asm's jail_io sets cams.FRESH), before the rest of the pass's work: the
; cameras afresh, and the player's car as the start's: lane assist and emergency braking as after getting out
; (afresh in the next car), its alarm silent, no driver assistance and not a police car (src/dial.asm's
; car_assist and car_cop, as the image has them at start).
afresh          jsr cams.renew
                jsr sounds.gone
                jsr assist.afoot
                jsr brakes.afoot        ; (A = 0 after)
                sta assist.CAR
                sta sounds.CAR_COP
                rts

flags           .byte 0
current         .byte $ff               ; the tune last wanted, or $ff for none: the next starts from its start
playing         .byte 0                 ; and the one whose player plays (current, or the one that has ended)
count           .word 0                 ; the frames it has to play
ended           .byte 0

                .include "radio128-bank1.inc"
                .bend

; The dial, as the browser game's radio: in a car, R tunes to the next station, N to the station's next tune, M
; turns the music off and on again; each station remembers its tune, and a tune that has played its length goes
; on to the station's next. And the words of the panel's row 3 for it, in the bottom interrupt after
; src/dial.asm's idle (status.asm's draw_row3) has asked for them: no message to show, in a car, the music on.
dial            .block
KEY_R           = $02                   ; (src/dial.asm's, tools/radio.mjs KEY)
KEY_M           = $10
KEY_N           = $80
KEY_ROW         = $01                   ; (src/dial.asm's idle's)
FOOT            = game.ASSIST_FOOT
LEFT            = game.STATUS_LEFT
REDRAW3         = game.STATUS_REDRAW3
ROW3            = game.STATUS_ROW3
                .for where in (FOOT, LEFT, LEFT + 1, REDRAW3, ROW3, ROW3 + 39)
                .cerror !assist.common(where), format("the dial uses $%04x, outside the common RAM", where)
                .next

; The keys pressed (asked): M, then R, then N, and row 3 again (status.asm) if any. A = the tune to play, and
; the flags held with the music off.
turn            lda asked
                and #KEY_M
                beq +
                lda off                 ; M: the music off, or on again
                eor #1
                sta off
+               lda asked
                and #KEY_R
                beq no_r
                ldx station             ; R: the next station (round to the first), and its tune
                inx
                cpx #STATIONS
                bcc +
                ldx #0
+               stx station
                lda now,x
                sta tune
no_r            lda asked
                bpl +                   ; (N is bit 7)
                jsr next_tune           ; N: the station's next tune
+               lda asked
                and #KEY_M | KEY_R | KEY_N
                beq +
                jsr redraw
+               lda off
                ora tunes.flags
                sta tunes.flags
                lda tune
                rts

; After the frame: a tune whose length is out goes on to the station's next, and row 3 is drawn if idle asked.
; A = off.
after           lda tunes.ended
                beq +
                jsr next_tune
+               lsr asked               ; (KEY_ROW is bit 0)
                bcc +
                jsr row
+               lda off
                rts

; The station's next tune, round to its first.
next_tune       ldx station
                ldy now,x
                iny
                tya
                cmp first + 1,x
                bcc +
                lda first,x
+               sta now,x
                sta tune
redraw          lda #1                  ; row 3 again (status.asm), if it shows the radio
                sta REDRAW3
                rts

; Row 3: RADIO, the station and what it plays (in light blue: idle's). After idle asked, a message may have come
; (status.left), which has the row; or the player may be on foot or the music off, for status.asm to draw again.
row             lda LEFT
                ora LEFT + 1
                bne done
                lda FOOT
                ora off
                bne redraw
                ldx station
                ldy name_at,x
                ldx #0
                jsr text
                ldy tune
                lda title_at,y
                tay
                jsr text
                lda #$20                ; (the rest of the row blank)
-               cpx #40
                beq done
                sta ROW3,x
                inx
                bne -                   ; (always)
text            lda texts,y             ; texts from Y to its $ff at column X on
                cmp #$ff
                beq done
                sta ROW3,x
                inx
                iny
                bne text                ; (always)
done            rts

asked           .byte 0                 ; KEY_* pressed: the bridge's A
station         .byte 0                 ; the station
tune            .byte 0                 ; the tune it plays (of all, in music/stations.txt's order)
off             .byte 0                 ; 1: the music off (M)
                .include "radio128-dial.inc" ; (first, now: each station's tune, and the words)
                .bend

                .include "assist.asm"
                .include "alarm.asm"
                .include "cams.asm"
                .include "brakes.asm"   ; (last: its init's tables go after it: src/c128.asm checks)
