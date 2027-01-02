; SPDX-License-Identifier: GPL-2.0-or-later
; Sleazeburg128's half in RAM bank 1: what runs once a frame, in the bottom interrupt, beside the game in RAM bank 0.
; It is the car radio, which is in this file, and after it what modern difficulty adds, which has files of its own:
;
;   tunes        entry, called once a frame, and a player for each tune (src/radio-player.asm, with the tables
;                tools/radio.mjs makes from music/stations.txt)
;   dial         the station, each station's tune, the music on or off, and what the panel says of them
;   assist       the cursed driver assistance (src/assist.asm), and brakes, its emergency braking (src/brakes.asm)
;   sounds       the car alarms and the other sounds (src/alarm.asm)
;   cams         the GAGGLE cameras (src/cams.asm)
;   texts        what the game says, packed (src/texts.asm): the one part that the main loop calls
;
; Start with entry: it calls all the rest. src/c128.asm unpacks this to where it runs before the game starts. The
; radio's half in RAM bank 0 (the keys, the interrupt, the panel's row) is src/dial.asm, and tools/radio.mjs has
; a model of the tunes and the dial (Bank1 and Dial), which the tests hold them to.
;
; How it is reached, the bridge: src/dial.asm's irq has A = the keys pressed since the last frame and KEY_ROW
; (dial.KEY_*), and X = the flags. It jumps to its bridge, whose `sta MMU_LOAD_C` puts RAM bank 1 everywhere but
; I/O and the common 8K at the bottom and the top (the game's variables there). The next byte the processor reads
; is then bank 1's, at bridge + 3, which is where this file starts: `jsr entry`, then `sta MMU_LOAD_A`, which puts
; bank 0 back. The processor goes on in bank 0, at bridge + 9, which keeps A (1 if the music is off, else 0) and
; returns from irq.
;
; Two rules follow. What the two banks share must be in the common RAM (assist.common, which the .cerrors check with),
; or be reached by RCR_16K for a moment, as src/cams.asm does. And no interrupt may come while bank 1 is in: none
; does, as this runs in the bottom interrupt. Its NMI, reset and IRQ vectors are bank 0's, in the common top 8K, and
; RESTORE's NMI goes to the game's rti.
;
; The flags: bit 0 (PAUSED) is the tune held, as the player is on foot (dial.turn sets it too, with the music off).
; Then there is one for each of the game's sounds that has a voice, as the C64's radio reads them from the game:
; SIREN (voice 1), HELI (voice 2) and HONK (voice 3).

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
                sta MMU_LOAD_A          ; and back to bank 0, at bridge + 9
                .cerror * != game.STATUS_ASKS, "the texts are not where status.ask calls them"
                jmp texts.said          ; (status.asks, its order)
                jmp texts.row
                jmp reason
                jmp line

; ---------- once a frame ----------
; In: A = the keys and KEY_ROW, X = the flags. Out: A = 1 if the music is off, else 0.
;
; The tune first. The dial says which is wanted. Another than last time starts from its beginning, with a frame held
; first (the gates off and the envelopes quick: a hard restart). A tune not held counts its length down, and when
; that is out it has ended, after which even the same tune starts again. Then all the rest: the driver assistance,
; the sounds and the cameras, and last the dial again.
entry           stx flags
                sta dial.asked
                jsr dial.turn           ; the keys: A = the tune wanted
                cmp current
                beq counted
                sta current             ; another tune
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
                lda cams.FRESH          ; a new game after jail (src/police.asm's jail_io): the cameras afresh
                beq +
                jsr assist.afresh       ; (and the driver assistance and car alarm: src/assist.asm)
+               jsr assist.frame        ; and modern's driver assistance (src/assist.asm) ...
                jsr sounds.frame        ; ... and its sounds and car alarms (src/alarm.asm) ...
                jsr sounds.hazard       ; ... and the alarmed car's hazard lights ...
                jsr cams.frame          ; ... and the GAGGLE cameras' look (src/cams.asm)
                jmp dial.after          ; (the next tune if this one has ended, and row 3: A = off)

; Its bytes.
flags           .byte 0
current         .byte $ff               ; the tune last wanted, or $ff for none: the next starts from its start
playing         .byte 0                 ; and the one whose player plays (current, or the one that has ended)
count           .word 0                 ; the frames it has to play
ended           .byte 0

                .include "radio128-bank1.inc"
                .bend

; ---------- the dial ----------
; As the browser game's radio: in a car, R tunes to the next station, N to the station's next tune, M turns the
; music off and on again. Each station remembers its tune, and a tune that has played its length goes on to the
; station's next. entry calls turn before the tune's frame and after after it.
;
; The dial also writes the words of the panel's row 3, in the frame after src/dial.asm's idle (status.asm's
; draw_row3) has asked for them: no message to show, in a car, the music on.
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

; ---------- the game's texts ----------
; Sleazeburg 64's too (src/texts.asm), which bank 0 asks for by the jumps at the start of this file (status.ask). The
; game's names it uses, all but the banner in the common RAM; then its parts, one after the other.
C128            = 1
msg_buf         = game.msg_buf
status          .block
ROW2            = 40
SCROLL_START    = 50                    ; (status.asm's)
text            = game.STATUS_TEXT
most            = game.STATUS_MOST
left            = game.STATUS_LEFT
offset          = game.STATUS_OFFSET
scroll_wait     = game.STATUS_WAIT
redraw3         = game.STATUS_REDRAW3
to              = game.STATUS_TO
PANEL           = game.STATUS_ROW3 - 80
                .for where in (text + 1, most, left + 1, offset, scroll_wait, redraw3, msg_buf, msg_buf + 63, PANEL)
                .cerror !assist.common(where), format("the texts use $%04x, outside the common RAM", where)
                .next
                .bend
                .include "words.asm"
                .include "texts.asm"
texts_start     .dsection status
                .dsection tile_room1
                .dsection gap_code
                .dsection io_more
                .dsection io_text
                .dsection heli_font
                .dsection say_more
; The banner is on the game's screen, in bank 0's RAM below $4000.
in_16k          .macro routine
                lda #sounds.RCR_16K
                sta MMU_RCR
                jsr \routine
                lda #sounds.RCR_8K
                sta MMU_RCR
                rts
                .endm
reason          #in_16k texts.reason
line            #in_16k texts.line
                .cerror texts_start < $4000 || * > $c000, "the texts are out of reach while bank 0's first 16K are in"

; ---------- the rest ----------
                .include "assist.asm"
                .include "alarm.asm"
                .include "cams.asm"
                .include "brakes.asm"   ; (last: its init's tables go after it: src/c128.asm checks)
