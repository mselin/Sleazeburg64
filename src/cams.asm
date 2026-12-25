; SPDX-License-Identifier: GPL-2.0-or-later
; Sleazeburg128's GAGGLE cameras on modern (the browser game's "GAGGLE cameras", mselin/gta-c64's js/cams.js), in
; RAM bank 1 (src/bank1.asm includes it): what they see, and how they look. A camera that sees the player with heat
; on them keeps the heat up, reports the crimes it sees, and can be rammed or shot, which puts it out of action for
; two minutes. tests/e2e/cams-model.mjs is the model of it that the tests hold it to.
;
; There are 17, each on a tile of its own (tools/cams.mjs says where they stand and why so). It is a character of
; the city: the tile's top-left (kind A) or top-right (kind B) one, 118 or 119, holds the pavement, and a camera is
; drawn into it. So every camera of a kind looks the same, flashing too. That works because none comes within a
; screen of another of its kind: the one on screen is the one that reported.
;
; Two routines run once a frame, and the rest is theirs:
;
;   watch     after a pass of the main loop on modern (called by src/assist.asm's frame, before its count, while
;             src/dial.asm's fast still has car.fwd's high byte): what the cameras see and do
;   frame     every frame, at the end of tunes.entry: their clocks, and how they look
;
; and two now and then: init, once at the start (src/c128.asm's mover), and renew, for a new game in a fresh city
; after jail. The parts come in this order:
;
;   How they look           frame, show
;   What they see           watch: sight, watching, reckless driving, reports
;   Tampering with one      upkeep, which watch calls first; and what it needs, down to widen
;   The start               init, and renew
;   Rammed or shot          within, hit, body
;   What follows            tamper, beep
;   The variables and tables
;
; The time is what shaped it: looking closely at all 17 every pass took 18 to 26 raster lines, and made late passes.
; So sight looks only at the cameras whose squares reach the player's column of 256 pixels, only those alarmed or
; down are kept count of (troubles), and the rest are looked at one by one only while a bullet of the player's is
; in flight. That takes 4 to 8 lines (docs/NOTES.md).
;
; The characters, and bank 0's bytes that this reads and writes (src/status.asm's CAM_*, the bullets), are in bank
; 0's RAM below $4000, which RCR_16K brings in for a moment. This code and its own bytes are above it, in bank 1's
; as ever. The rest of what it shares with the game is in the common RAM.
;
; Where it differs from the browser game:
;   - speed is the car's forward speed, |car.fwd|, without the slide in it;
;   - ramming takes the browser's sedan, 20 x 11, whatever the car;
;   - a bullet is looked for once a pass (it flies 4.8 pixels a frame), and one spent on a passer-by first is gone;
;   - a line of lane assist's or anti-theft's in the same pass is said over the camera's.

cams            .block
RIDERS          = assist.RIDERS
MODERN          = assist.MODERN
FOOT            = assist.FOOT
FAST            = assist.FAST           ; car.fwd's high byte, or $80: car.update has not run since assist.count
SPEED_LO        = game.BRAKES_SPEED_LO  ; and its low byte
GROUND          = game.CAMS_GROUND      ; the kind of tile under the car's middle
PLAYER_AT       = game.CAMS_PLAYER_AT   ; x, then y
HEAT            = game.CAMS_HEAT
COOL            = game.CAMS_COOL
COOL_FRAMES     = game.CAMS_COOL_FRAMES
FRESH           = game.CAMS_FRESH       ; set by a new game after jail, for renew (common RAM)
SEES            = game.CAMS_SEES        ; bank 0's, below $4000 (src/status.asm)
SAW             = game.CAMS_SAW
CRIME           = game.CAMS_CRIME
GLYPHS          = game.CAMS_GLYPHS      ; characters 118 and 119, 8 bytes each
RCR_8K          = sounds.RCR_8K
RCR_16K         = sounds.RCR_16K
PERIOD          = 100                   ; frames: the light's two seconds ...
LIT_FOR         = 34                    ; ... of which it is lit for the first 34 (frame mod 100 <= 33)
BEAT            = 25                    ; flashing: lit in frames 7-12 and 19-24 of each 25
NONE_AT         = 0                     ; looks' offsets: the pavement's (classic) ...
UNLIT_AT        = 16                    ; ... the camera unlit ...
LIT_AT          = 32                    ; ... lit ...
DOWN_AT         = 48                    ; ... and down (tools/cams.mjs's CAM_LOOKS) ...
KIND_B          = 8                     ; ... kind B's character 8 on
PAVEMENT        = 4                     ; GROUND: pavement or plaza (tools/assets.mjs's KIND_OF)
SPEEDING        = 640                   ; car.fwd, in 1/256 pixel a frame: 125 pixels a second (CAM.speeding) ...
ON_PAVEMENT     = 307                   ; ... and 60 (CAM.pavement): 59.96
RECKLESS        = 2 * 2                 ; the crime, in half points (CAM.reckless)
AGAIN           = 4 * 50                ; frames before a camera reports it again (CAM.again)
FLASH           = 50                    ; frames a kind flashes after a report
SAY_GAP         = 6 * 50                ; frames from one line to the next (CAM.sayGap)
LINES           = 6                     ; (src/assist.asm's SAID_CAM)
CAMS            = 17
CELLS           = 24                    ; a camera's table: 24 x 24 cells of 8 pixels, a bit each
SIDE            = CELLS * 8
COLS            = (game.MAP_PIXELS + 255) / 256 ; sight's columns of 256 pixels across the city
TABLE           = CELLS * CELLS / 8
CS              = game.CAMS_CS          ; the player's car's direction: cosine and sine, 256 for 1 (zero page)
SN              = game.CAMS_SN
CAM_LO          = game.CAMS_CAM_LO      ; the window's top left in the city: [0] across, [1] down (zero page)
CAM_HI          = game.CAMS_CAM_HI
VIEW_W          = game.VIEW_W           ; and its size in pixels
VIEW_H          = game.VIEW_H
BULLETS         = game.CAMS_BULLETS     ; the bullets (src/gun.asm): whose, in the common RAM ...
GUN_OWN         = game.CAMS_GUN_OWN
GUN_TICKS       = game.CAMS_GUN_TICKS   ; ... and the rest bank 0's, below $4000
GUN_XL          = game.CAMS_GUN_XL
GUN_XH          = game.CAMS_GUN_XH
GUN_YL          = game.CAMS_GUN_YL
GUN_YH          = game.CAMS_GUN_YH
MSG_TAMPER      = assist.MSG_TAMPER     ; three lines as one is tampered with ...
MSG_DOWN        = assist.MSG_DOWN       ; ... and four as it goes down
KNOCK           = 77                    ; |car.fwd| to ram one: over 15 pixels a second (CAM.knock), 76.8
NEAR            = 13                    ; the car's body and 1.5 reach no further than this from its middle ...
BODY_U          = 2944                  ; ... and along it 11.5 pixels, across it 7, in 1/256 pixel (the
BODY_V          = 1792                  ;     browser's sedan, 20 x 11, and inCar's 1.5 to spare)
SHOT            = 5                     ; a bullet within 6 of the point 5 up from a camera's foot (CAM.hit)
BACK            = (39 + 15) / 16        ; the box: 39 pixels before the window is no more than 3 tiles before
TAMPERING       = 4 * 2                 ; the crime, in half points (CAM.tamper)
WAIL            = 3 * 50                ; frames of alarm (CAM.alarm), beeping every 0.15 seconds: ...
BEAT_LO         = 7                     ; ... 8 frames after a high beep, 7 after a low (CAM.beat)
FIX             = 120 * 50              ; frames down (CAM.fix), and then until 40 pixels off screen
DX_AT           = 0                     ; vals: the camera from the car's middle, x and y, ...
DY_AT           = 2
CS_AT           = 4                     ; ... the car's cosine and sine ...
SN_AT           = 6
NCS_AT          = 8                     ; ... and their negatives, 16 bits each
NSN_AT          = 10

; ---------- how they look ----------
; Each frame: on modern the clock, the countdowns (reports, alarms, downtimes) and the look of each kind's character;
; on classic the pavement alone, and nobody sees.
;
; A camera is black on a dark grey pole. Its light is lit for 34 frames in each 100 (the browser game's
; floor(clock * 1.5) % 3 = 0), or for 50 frames after a report flashes (floor(clock * 8) & 1: lit in frames 7-12
; and 19-24 of each 25). One alarmed or down and on screen has its kind's character for its own look: lit with each
; high beep, unlit with each low, or down.
frame           lda RIDERS
                cmp #MODERN
                beq on_modern
                ldx told                ; classic: CAM_SEES $ff, if watch left it else ...
                inx
                beq +
                lda #RCR_16K
                sta MMU_RCR
                lda #$ff
                sta SEES
                sta told
                lda #RCR_8K
                sta MMU_RCR
+               ldx #1                  ; ... and each kind's character the pavement alone
-               ldy #NONE_AT
                jsr show
                dex
                bpl -
                rts

on_modern       ldx clock               ; its light's clock a frame on
                inx
                cpx #PERIOD
                bcc +
                ldx #0
+               stx clock
                lda line_wait
                bne +
                lda line_wait + 1
                beq ++
                dec line_wait + 1
+               dec line_wait
+               ldx #CAMS - 1           ; each camera's frames before it reports reckless driving again ...
-               lda saw_wait,x
                beq +
                dec saw_wait,x
+               dex
                bpl -
                lda troubled            ; ... and each alarmed or down's, the last tampered with first:
                sta rank
each_cam        dec rank
                bmi counted
                ldy rank
                ldx troubles,y
                lda down_hi,x           ; down (to 1: then up once off screen, upkeep's) ...
                bne count_down
                lda down_lo,x
                beq wailing
                cmp #1
                beq each_cam
count_down      lda down_lo,x
                bne +
                dec down_hi,x
+               dec down_lo,x
                jmp each_cam
wailing         dec alarm,x             ; ... or its alarm (not down, so alarmed), then down for two minutes with
                bne beating             ; a line (of four, by the clock) ...
                lda #<FIX
                sta down_lo,x
                lda #>FIX
                sta down_hi,x
                lda clock
                and #3
                clc
                adc #MSG_DOWN
                sta to_say
                bne each_cam            ; (always)
beating         dec beat_left,x         ; ... beeping, high then low
                bne each_cam
                lda hi,x
                eor #1
                sta hi,x
                clc
                adc #BEAT_LO
                sta beat_left,x
                jsr beep
                jmp each_cam
counted         ldx #1                  ; X: the kind
each_kind       ldy #UNLIT_AT           ; lit for the first 34 frames of 100 ...
                lda clock
                cmp #LIT_FOR
                bcs +
                ldy #LIT_AT
+               lda flashing,x
                beq steady
                dec flashing,x
                ldy #UNLIT_AT           ; ... or flashing
                lda clock
-               cmp #BEAT
                bcc +
                sbc #BEAT
                bcs -                   ; (always)
+               cmp #19
                bcs lit
                cmp #7
                bcc steady
                cmp #13
                bcs steady
lit             ldy #LIT_AT
steady          lda view,x              ; its camera on screen, alarmed or down: its own look
                bmi +
                stx kind
                sty kept
                tax
                ldy #DOWN_AT
                lda down_lo,x
                ora down_hi,x
                bne own
                ldy kept
                lda alarm,x
                beq own
                ldy #UNLIT_AT           ; (lit with each high beep)
                lda hi,x
                beq own
                ldy #LIT_AT
own             ldx kind
+               jsr show
                dex
                bpl each_kind
                rts

; Kind X's character (0 A, 1 B) as the look at Y in looks (NONE_AT, UNLIT_AT, LIT_AT, DOWN_AT), if it is not
; already. X kept.
show            tya
                cmp shown,x
                beq shown_rts
                sta shown,x
                stx which
                txa                     ; kind B's 8 bytes on
                beq +
                lda #KIND_B
+               ora shown,x
                ora #7
                tay                     ; Y: the look's last byte ...
                and #15
                tax                     ; ... and X its character's
                lda #RCR_16K
                sta MMU_RCR
                lda #8
                sta bytes
draw            lda looks,y
                sta GLYPHS,x
                dey
                dex
                dec bytes
                bne draw
                lda #RCR_8K
                sta MMU_RCR
                ldx which
shown_rts       rts

; ---------- what they see ----------
; After a pass of the main loop, on modern. First the cameras tampered with (upkeep), and then four things:
;
; - sight: the camera that sees the player at player_at, from its table (tools/cams.mjs's camSight: 24 x 24 cells
;   of 8 pixels, the browser's sees() at each cell's middle), $ff none; no two see one place. It goes to bank 0's
;   CAM_SEES (src/status.asm), whose boost makes a crime the camera sees count half again, calls the next police
;   car at once and leaves the camera in CAM_SAW for this;
; - watching: while a camera sees the player with heat on them, the heat does not cool (status.asm's cool back to
;   its 9 seconds; not when its low byte is 0, as the main loop may be in the middle of counting it down);
; - reckless driving: in a car a camera sees, faster than 125 pixels a second, or 60 on the pavement, is a crime
;   of 2, which each camera reports once in 4 seconds: CAM_CRIME, for src/dial.asm's done to add (boosted, as it
;   is seen) and call the next police car at once, once it has added the last;
; - reports (CAM_SAW): that camera's kind flashes for a second and says one of the six CAM_SEEN lines in turn
;   (src/assist.asm's MSG_CAM), at most once in 6 seconds, and not when something was said since (status.asm's
;   said128: the browser says its line first and a rise in heat after it), nor over braking's words.
watch           jsr upkeep
                ldx PLAYER_AT + 1       ; sight: the camera whose table has the player's cell, of those whose
                cpx #COLS               ; squares reach the player's column of 256 pixels (init's lists, the
                bcs off                 ; last first; all 17 took 4 lines a pass)
                ldy col_last,x
                jmp look
off             ldx #$ff                ; (never: the city is COLS across)
gone            jmp seen                ; (X = $ff: none)
go_on           ldy col_i               ; (Y used)
next            dey
look            ldx col_cams,y          ; ($ff before each list: none)
                bmi gone
                lda PLAYER_AT
                sec
                sbc ox_lo,x
                sta dx
                lda PLAYER_AT + 1
                sbc ox_hi,x
                bne next
                lda dx
                cmp #SIDE
                bcs next
                lda PLAYER_AT + 2
                sec
                sbc oy_lo,x
                sta dy
                lda PLAYER_AT + 3
                sbc oy_hi,x
                bne next
                lda dy
                cmp #SIDE
                bcs next
square          sty col_i
                lda alarm,x             ; in its square: not one alarmed or down, which sees nothing, ...
                ora down_lo,x
                ora down_hi,x
                bne go_on
                lda ram                 ; ... nor one the car rams now (upkeep's ram: the one in the car's reach,
                beq cell                ; if any, whose square no other's overlaps there, tools/cams.test.mjs)
                jsr hit
                bcs cell
                jsr tamper
                jmp go_on
cell            lda dx                  ; the cell's bit, $80 >> (column & 7) ...
                lsr a
                lsr a
                lsr a
                and #7
                tay
                lda masks,y
                sta mask
                lda dy                  ; ... in byte row * 3 + column / 8
                lsr a
                lsr a
                lsr a
                sta row
                asl a
                adc row                 ; (C clear: row < 24)
                sta row
                lda dx
                asl a
                rol a
                rol a
                and #3
                clc
                adc row
                tay
                lda tab_lo,x
                sta cell_at + 1
                lda tab_hi,x
                sta cell_at + 2
cell_at         lda $ffff,y
                and mask
                bne seen
                jmp go_on
seen            stx now                 ; X: the camera that sees the player, $ff none
                lda tampered            ; one tampered with as another sees: the report, whose line the browser
                beq +                   ; says the tamper's over, starts the 6 seconds before another
                lda #0
                sta tampered
                txa
                bmi +
                lda line_wait
                ora line_wait + 1
                bne +
                lda #<SAY_GAP
                sta line_wait
                lda #>SAY_GAP
                sta line_wait + 1
+               txa
                bmi watched
                lda HEAT                ; watching: with heat on them, it does not cool ...
                beq watched
                lda COOL                ; ... (unless the main loop may be counting it down)
                beq watched
                lda #<COOL_FRAMES
                sta COOL
                lda #>COOL_FRAMES
                sta COOL + 1
watched         lda #0                  ; reckless driving where it is seen
                sta caught
                txa
                bmi window
                lda FOOT                ; in a car ...
                bne window
                lda saw_wait,x          ; ... this camera has not reported for 4 seconds ...
                bne window
                lda FAST                ; ... and car.update has run: |car.fwd| ...
                cmp #$80
                beq window
                ldy #<(SPEEDING + 1)    ; ... over 640, or 307 on the pavement
                lda #>(SPEEDING + 1)
                sty limit
                sta limit + 1
                lda GROUND
                cmp #PAVEMENT
                bne +
                ldy #<(ON_PAVEMENT + 1)
                lda #>(ON_PAVEMENT + 1)
                sty limit
                sta limit + 1
+               jsr speed
                cpy limit
                sbc limit + 1
                bcc window
                inc caught
window          lda #RCR_16K            ; bank 0's bytes: who sees, ...
                sta MMU_RCR
                stx SEES
                stx told
                ldy SAW                 ; ... which saw a crime (Y), ...
                lda #$ff
                sta SAW
                lda CRIME               ; ... and a crime, once bank 0 has added the last (else next pass): a
                bne busy                ; camera's tampered with first, ...
                lda pending
                beq +
                sta CRIME
                lda #0
                sta pending
                beq busy                ; (always)
+               lda caught              ; ... then reckless driving
                beq shut
                lda #RECKLESS
                sta CRIME
                bne shut                ; (always)
busy            lda #0
                sta caught
shut            lda #RCR_8K
                sta MMU_RCR
                lda caught
                beq +
                lda #AGAIN
                sta saw_wait,x
+               cpy #$ff                ; a report: its kind flashes ...
                beq stepped
                tya
                and #$1f
                tax
                lda x_lo,x              ; (kind B's in the right half of its tile)
                and #KIND_B
                beq +
                lda #1
+               tax
                lda #FLASH
                sta flashing,x
                lda line_wait           ; ... and says so, if it has not for 6 seconds ...
                ora line_wait + 1
                bne stepped
                lda #<SAY_GAP
                sta line_wait
                lda #>SAY_GAP
                sta line_wait + 1
                tya                     ; ... unless something was said since (it has had its say) ...
                and #$40
                ora assist.msg          ; ... or braking has something to say
                bne stepped
                lda line
                clc
                adc #assist.MSG_CAM
                sta assist.msg
stepped         lda to_say              ; a camera's alarm or its going down: its line, once nothing else is said
                beq +
                ldy assist.msg
                bne +
                sta assist.msg
                sty to_say
+               ldx line                ; the next line in turn, each pass
                inx
                cpx #LINES
                bcc +
                ldx #0
+               stx line
                rts

; |car.fwd|: Y its low byte, A its high. X kept.
speed           lda FAST
                bpl +
                lda #0
                sec
                sbc SPEED_LO
                tay
                lda #0
                sbc FAST
                rts
+               ldy SPEED_LO
                rts

; ---------- tampering with one ----------
; The browser's tamper. A camera is tampered with by ramming it, in a car faster than 15 pixels a second with its
; foot in the car's body or 1.5 pixels from it, or by shooting it, a bullet of the player's within 6 pixels of the
; point 5 up from its foot, which spends the bullet. That sets off its alarm: 3 seconds of beeps every 0.15 seconds
; (8 frames, then 7), 1700 and 1300 Hz in turn (sounds.warble, as loud as the player is near), a crime of 4 that
; calls the next police car at once (CAM_CRIME again), and one of three lines. Then it is down for two minutes, with
; one of four lines, and back up once 40 pixels off screen. Alarmed or down, it sees nothing.
;
; Another camera that sees the tampering reports it, but no line of a report is said: the browser says the tamper's
; line over it at once. So the report only starts the 6 seconds before another line (tampered, in seen).
;
; upkeep looks for it before sight, each pass. Each camera alarmed or down (troubles) comes back up once its two
; minutes are over and it is 40 pixels off screen, or on screen has its kind's character (view, for frame's looks).
; Then comes the camera rammed or shot, if any. With no bullet of the player's in flight, only the car can do it, and
; sight rams the camera it finds (ram): the car's reach is in no other's square. Else only one near can be: in the
; box, in tiles of 16 pixels (init's), of the window and 40 pixels round it, the car's reach and the player's
; bullets'. So it holds each camera's tile against the box, and then looks closely at each that is near and
; working (all 17 so took 20 lines).
upkeep          lda #$ff
                sta view
                sta view + 1
                lda #0                  ; in a car that has run since the last pass, fast enough to ram one: ...
                sta driving
                sta ram
                lda FOOT
                bne in_flight
                lda FAST
                cmp #$80
                beq in_flight
                jsr speed
                cpy #<KNOCK
                sbc #>KNOCK
                bcc in_flight
                inc driving
                ldx #2                  ; ... its middle less 13 either way (hit's)
-               lda PLAYER_AT,x
                sec
                sbc #NEAR
                sta corner,x
                lda PLAYER_AT + 1,x
                sbc #0
                sta corner + 1,x
                dex
                dex
                bpl -
in_flight       lda #0                  ; the player's bullets in flight (bank 0's): x less 5, and y
                sta flying
                lda #RCR_16K
                sta MMU_RCR
                ldx #BULLETS - 1
-               lda GUN_TICKS,x
                beq +
                lda GUN_OWN,x
                bne +
                ldy flying
                txa
                sta shot_who,y
                lda GUN_XL,x
                sec
                sbc #SHOT
                sta shot_xl,y
                lda GUN_XH,x
                sbc #0
                sta shot_xh,y
                lda GUN_YL,x
                sta shot_yl,y
                lda GUN_YH,x
                sta shot_yh,y
                inc flying
+               dex
                bpl -
                lda #RCR_8K
                sta MMU_RCR
                lda troubled            ; each alarmed or down, the last tampered with first
                beq +
                jsr edges
                ldy troubled
-               dey
                bmi +
                ldx troubles,y
                jsr upset
                jmp -
+               lda flying              ; no bullet in flight: sight rams the one it finds, if any
                bne box
                lda driving
                sta ram
                rts
box             lda #0                  ; else the near
                sta nears_n
                ldx #1                  ; the box, across and down: the window's tiles, 3 more before (39 pixels)
-               ldy CAM_LO,x            ; and its last 39 pixels on (as far as 22 or 13 tiles after its first)
                lda CAM_HI,x
                jsr tile
                tay
                clc
                adc ends,x
                sta box_end,x
                tya
                sec
                sbc #BACK
                bcs +
                lda #0
+               sta box_at,x
                dex
                bpl -
                lda driving             ; the car's middle's tile and one either way (13 pixels: hit's NEAR) ...
                beq +
                ldy PLAYER_AT
                lda PLAYER_AT + 1
                ldx #0
                jsr widen
                ldy PLAYER_AT + 2
                lda PLAYER_AT + 3
                ldx #1
                jsr widen
+               lda flying              ; ... and each bullet's (its x less 5 to 5 more, its y to 10 more)
                sta each
-               dec each
                bmi each_far
                ldx each
                ldy shot_xl,x
                lda shot_xh,x
                ldx #0
                jsr widen
                ldx each
                ldy shot_yl,x
                lda shot_yh,x
                ldx #1
                jsr widen
                jmp -
each_far        ldx #CAMS - 1           ; each camera in the box, working: near, for after (in this order)
-               lda tile_x,x
                cmp box_at
                bcc next_far
                cmp box_end
                bcs next_far
                lda tile_y,x
                cmp box_at + 1
                bcc next_far
                cmp box_end + 1
                bcs next_far
                lda alarm,x
                ora down_lo,x
                ora down_hi,x
                bne next_far
                txa
                ldy nears_n
                sta nears,y
                inc nears_n
next_far        dex
                bpl -
                lda #0
                sta each
each_up         ldy each                ; each near: rammed or shot
                cpy nears_n
                bcs up_rts
                inc each
                ldx nears,y
                jsr hit
                bcs each_up
                jsr tamper
                jmp each_up
up_rts          rts

; Camera X, troubles' Y'th, alarmed or down: back up (out of troubles) once its two minutes are over (1) and it is
; 40 pixels off screen, else on screen its kind's character shows it. X and Y kept.
upset           sty place
                lda down_hi,x
                bne shows
                lda down_lo,x
                cmp #1
                bne shows
                ldy #2
                jsr within
                bcc shows
                lda #0
                sta down_lo,x
                ldy place               ; (those after it one back)
-               iny
                cpy troubled
                bcs +
                lda troubles,y
                sta troubles - 1,y
                bcc -                   ; (always)
+               dec troubled
                ldy place
                rts
shows           jsr in_view
                ldy place
                rts

; Camera X on screen, 8 pixels to spare: its kind's character shows it (view). X kept.
in_view         ldy #0
                jsr within
                bcs ++
                lda x_lo,x              ; (kind B's in the right half of its tile)
                and #KIND_B
                beq +
                iny
+               txa
                sta view,y
+               rts

; The window's left and top edges, 8 and 39 pixels out (within's). X kept.
edges           ldy #1
-               lda CAM_LO,y
                sec
                sbc #8
                sta left_lo,y
                lda CAM_HI,y
                sbc #0
                sta left_hi,y
                lda CAM_LO,y
                sec
                sbc #39
                sta left_lo + 2,y
                lda CAM_HI,y
                sbc #0
                sta left_hi + 2,y
                dey
                bpl -
                rts

; A = the tile of 16 pixels place A (high byte), Y (low) is in: 0 for one before the city's first. Y kept.
tile            bmi first
                asl a
                asl a
                asl a
                asl a
                sta t
                tya
                lsr a
                lsr a
                lsr a
                lsr a
                ora t
                rts
first           lda #0
                rts

; The box, across (X = 0) or down (1), widened to take in the tile of place A (high byte), Y (low) and one
; either way.
widen           jsr tile
                tay
                clc
                adc #2                  ; (one past the last)
                cmp box_end,x
                bcc +
                sta box_end,x
+               tya
                beq +                   ; (none before the first)
                dey
                tya
+               cmp box_at,x
                bcs +
                sta box_at,x
+               rts

; ---------- the start ----------
; Once (src/c128.asm's mover, after brakes.init): each camera's tile, across and down, for upkeep's box, and for
; sight each column of 256 pixels' list of the cameras whose squares reach it.
init            ldx #CAMS - 1
-               ldy x_lo,x
                lda x_hi,x
                jsr tile
                sta tile_x,x
                ldy y_lo,x
                lda y_hi,x
                jsr tile
                sta tile_y,x
                dex
                bpl -
                lda #0                  ; the lists: a $ff, then the cameras, in order; col_last is its last
                sta col
                tay
each_col        lda #$ff
                sta col_cams,y
                ldx #0
each_in         lda ox_hi,x             ; one whose square starts in it, ...
                cmp col
                beq in_col
                clc                     ; ... or 65 or more into the one before (192 wide)
                adc #1
                cmp col
                bne not_in
                lda ox_lo,x
                cmp #256 - SIDE + 1
                bcc not_in
in_col          iny
                txa
                sta col_cams,y
not_in          inx
                cpx #CAMS
                bne each_in
                ldx col
                tya
                sta col_last,x
                iny
                inc col
                lda col
                cmp #COLS
                bne each_col
                rts

; A new game in a fresh city after jail (src/police.asm's jail_io sets FRESH; bank1.asm calls this before the rest
; of the next pass's work): every camera up and working, none flashing, a line free to say at once (the browser's
; placeCams and camSaid -99, mkCam's alarm 0, dead false, flash 0, saw -99). The clock and the line go on, as the
; browser's G.clock does.
renew           lda #0
                sta FRESH
                ldx #troubled - saw_wait ; each camera's report wait, alarm, beat, beep and time down; then view,
-               sta saw_wait,x          ; pending (no tampering's crime carried over), to_say, tampered, troubled
                dex
                bpl -
                ldx #line_wait + 1 - flashing ; each kind's flashing, and the wait for another line
-               sta flashing,x
                dex
                bpl -
                lda #$ff                ; no camera of either kind on screen alarmed or down
                sta view
                sta view + 1
                rts
                .cerror troubled - saw_wait > 127 || line_wait != flashing + 2, "renew's bytes not as it clears"
                .cerror down_hi + CAMS != view || alarm != saw_wait + CAMS, "renew's bytes not in a row"

; ---------- rammed or shot ----------
; C clear if camera X is within the window and a margin, by Y: 0 for 8 pixels, 2 for 39 (edges first). X and Y
; kept.
within          lda x_lo,x
                sec
                sbc left_lo,y
                sta t
                lda x_hi,x
                sbc left_hi,y
                sta t + 1
                lda t
                cmp size_lo,y
                lda t + 1
                sbc size_hi,y
                bcs +
                lda y_lo,x
                sec
                sbc left_lo + 1,y
                sta t
                lda y_hi,x
                sbc left_hi + 1,y
                sta t + 1
                lda t
                cmp size_lo + 1,y
                lda t + 1
                sbc size_hi + 1,y
+               rts

; C clear if camera X is rammed by the car (inCar's 1.5 from its body) or shot by a bullet of the player's,
; which is then spent. X kept.
hit             stx at
                lda driving
                beq shots
                lda x_lo,x              ; rammed: within 13 of the car's middle either way, ...
                sec
                sbc corner
                tay
                lda x_hi,x
                sbc corner + 1
                bne shots
                cpy #2 * NEAR + 1
                bcs shots
                tya
                sec
                sbc #NEAR
                sta vals + DX_AT
                lda #0
                sbc #0
                sta vals + DX_AT + 1
                lda y_lo,x
                sec
                sbc corner + 2
                tay
                lda y_hi,x
                sbc corner + 3
                bne shots
                cpy #2 * NEAR + 1
                bcs shots
                tya
                sec
                sbc #NEAR
                sta vals + DY_AT
                lda #0
                sbc #0
                sta vals + DY_AT + 1
                ldx #2                  ; ... and in its body along it and across it (the car's cosine and sine,
-               lda CS,x                ; and theirs less)
                sta vals + CS_AT,x
                lda CS + 1,x
                sta vals + CS_AT + 1,x
                lda #0
                sec
                sbc CS,x
                sta vals + NCS_AT,x
                lda #0
                sbc CS + 1,x
                sta vals + NCS_AT + 1,x
                dex
                dex
                bpl -
                ldy #0
                jsr body
                bcs shots
                ldy #8
                jsr body
                ldx at
                bcc hit_rts
shots           ldx at                  ; shot: a bullet within 6 of the point 5 up from its foot
                ldy flying
next_shot       dey
                bmi missed
                lda x_lo,x              ; across: the camera from the bullet less 5, 0-10 ...
                sec
                sbc shot_xl,y
                sta t
                lda x_hi,x
                sbc shot_xh,y
                bne next_shot
                lda t
                cmp #11
                bcs next_shot
                lda y_lo,x              ; ... and down, from the bullet: 0-10 ...
                sec
                sbc shot_yl,y
                sta t + 1
                lda y_hi,x
                sbc shot_yh,y
                bne next_shot
                lda t + 1
                cmp #11
                bcs next_shot
                tax                     ; ... and in the circle (each row's least across and how many)
                lda t
                sec
                sbc base,x
                cmp span,x
                ldx at
                bcs next_shot
                lda #$80                ; that bullet spent: here, ...
                sta shot_xh,y
                lda shot_who,y
                tay
                lda #RCR_16K            ; ... and bank 0's
                sta MMU_RCR
                lda #0
                sta GUN_TICKS,y
                lda #RCR_8K
                sta MMU_RCR
                clc
                rts
missed          sec
hit_rts         rts

; C clear if |u| (Y 0: dx * cs + dy * sn, along the car) or |v| (Y 8: dy * cs - dx * sn, across it), in 1/256
; pixel, is within the body: by quarter squares, a * c = q(a + c) - q(a - c), the pairs from Y on in pairs.
body            sty step
                jsr two_q
                lda sounds.sum
                sta plus
                lda sounds.sum + 1
                sta plus + 1
                jsr two_q
                lda plus
                sec
                sbc sounds.sum
                tax
                lda plus + 1
                sbc sounds.sum + 1
                bcs +                   ; (|the difference|: C clear)
                eor #$ff
                tay
                txa
                eor #$ff
                adc #1
                tax
                tya
                adc #0
+               sta d + 1
                stx d
                lda step                ; (8 or 16 by now)
                lsr a
                lsr a
                lsr a
                tay
                lda d
                cmp body_lo - 1,y
                lda d + 1
                sbc body_hi - 1,y
                rts

; sounds.sum = q(the next pair's sum) + q(the pair after's).
two_q           lda #0
                sta sounds.sum
                sta sounds.sum + 1
                jsr one_q
one_q           ldy step                ; (never far: |a + c| <= 269)
                ldx pairs,y
                lda pairs + 1,y
                tay
                clc
                lda vals,x
                adc vals,y
                sta sounds.dlo
                lda vals + 1,x
                adc vals + 1,y
                inc step
                inc step
                jmp sounds.add_q

; ---------- what follows ----------
; Camera X tampered with: its alarm, the crime (for CAM_CRIME, which calls the next police car at once), one of the
; three lines, and into troubles; on screen, its kind's character shows it. X kept.
tamper          lda #WAIL
                sta alarm,x
                lda #1                  ; (the first beep, high, the next frame)
                sta beat_left,x
                lda #0
                sta hi,x
                lda pending             ; (no more than 127, which boost can add half again to)
                clc
                adc #TAMPERING
                bpl +
                lda #$7f
+               sta pending
                lda line
                cmp #3
                bcc +
                sbc #3
+               clc
                adc #MSG_TAMPER
                sta to_say
                sta tampered
                ldy troubled
                txa
                sta troubles,y
                inc troubled
                jsr edges
                jmp in_view

; Camera X's beep, high or low (hi), as loud as the player is near. X kept.
beep            stx at
                lda #0
                sta sounds.sum
                sta sounds.sum + 1
                lda x_lo,x
                sec
                sbc PLAYER_AT
                sta sounds.dlo
                lda x_hi,x
                sbc PLAYER_AT + 1
                jsr sounds.add_q
                bcs beeped
                lda y_lo,x
                sec
                sbc PLAYER_AT + 2
                sta sounds.dlo
                lda y_hi,x
                sbc PLAYER_AT + 3
                jsr sounds.add_q
                bcs beeped
                jsr sounds.loudness
                beq beeped
                ldy at
                ldx hi,y
                jsr sounds.warble
beeped          ldx at
                rts

; ---------- the variables ----------
; cams-model.mjs reads them from shown on, in this order, and renew clears two runs of them.
shown           .byte $ff, $ff          ; each kind's look drawn: none yet
clock           .byte 0
flashing        .byte 0, 0              ; each kind's frames left flashing
line_wait       .word 0                 ; frames before another line
line            .byte 0                 ; the line it says next (0-5)
told            .byte $ff               ; what CAM_SEES has: the camera that sees the player, $ff none
saw_wait        .fill CAMS, 0           ; each camera's frames before it reports reckless driving again
alarm           .fill CAMS, 0           ; each camera's frames of alarm left, ...
beat_left       .fill CAMS, 0           ; ... frames to its next beep ...
hi              .fill CAMS, 0           ; ... and whether the last was high (1)
down_lo         .fill CAMS, 0           ; each camera's frames down left (1: then until off screen), 0 working
down_hi         .fill CAMS, 0
view            .byte $ff, $ff          ; each kind's camera on screen (upkeep's), $ff none
pending         .byte 0                 ; tampering's crime for CAM_CRIME
to_say          .byte 0                 ; a line to say once nothing else is, 0 none
tampered        .byte 0                 ; one was tampered with this pass (seen's)
troubled        .byte 0                 ; how many are alarmed or down, ...
troubles        .fill CAMS, 0           ; ... which, in the order tampered with
now             .byte $ff               ; (watch's)
caught          .byte 0                 ; reckless driving seen this pass
limit           .word 0
dx              .byte 0
dy              .byte 0
row             .byte 0
mask            .byte 0
which           .byte 0                 ; (show's)
bytes           .byte 0
masks           .byte $80, $40, $20, $10, 8, 4, 2, 1
at              .byte 0                 ; (beep's and hit's)
kind            .byte 0                 ; (frame's)
kept            .byte 0
rank            .byte 0
driving         .byte 0                 ; (upkeep's)
ram             .byte 0                 ; sight rams the camera it finds (watch's)
place           .byte 0                 ; (upset's)
col             .byte 0                 ; (init's)
col_i           .byte 0                 ; (watch's)
col_last        .fill COLS, 0           ; each column's last in col_cams (init's), ...
col_cams        .fill COLS + 2 * CAMS, 0 ; ... the cameras whose squares reach it, after a $ff (each reaches 2)
nears_n         .byte 0                 ; how many cameras are near, ...
nears           .fill CAMS, 0           ; ... which, in the order looked at
each            .byte 0
box_at          .byte 0, 0              ; the box's first tile, across and down, ...
box_end         .byte 0, 0              ; ... and one past its last
tile_x          .fill CAMS, 0           ; each camera's tile, across and down (init's)
tile_y          .fill CAMS, 0
corner          .word 0, 0              ; the car's middle less 13, x and y
flying          .byte 0                 ; the bullets in flight, ...
shot_who        .fill BULLETS, 0        ; ... which each is in src/gun.asm's, ...
shot_xl         .fill BULLETS, 0        ; ... its x less 5 ...
shot_xh         .fill BULLETS, 0
shot_yl         .fill BULLETS, 0        ; ... and y
shot_yh         .fill BULLETS, 0
t               .word 0                 ; (within's and hit's)
d               .word 0                 ; (body's)
plus            .word 0
step            .byte 0
vals            .fill 12, 0             ; (at DX_AT ... NSN_AT)
pairs           .byte DX_AT, CS_AT, DY_AT, SN_AT, DX_AT, NCS_AT, DY_AT, NSN_AT ; u: + dx cs + dy sn, - ...
                .byte DY_AT, CS_AT, DX_AT, NSN_AT, DY_AT, NCS_AT, DX_AT, SN_AT ; v: + dy cs - dx sn, - ...
body_lo         .byte <(BODY_U + 1), <(BODY_V + 1)
body_hi         .byte >(BODY_U + 1), >(BODY_V + 1)
base            .byte 2, 1, 0, 0, 0, 0, 0, 0, 0, 1, 2 ; the circle of 6: each row's least across ...
span            .byte 7, 9, 11, 11, 11, 11, 11, 11, 11, 9, 7 ; ... and how many
left_lo         .fill 4, 0              ; the window's left and top, 8 pixels out, then 39
left_hi         .fill 4, 0
size_lo         .byte <(VIEW_W + 16), <(VIEW_H + 16), <(VIEW_W + 79), <(VIEW_H + 79)
size_hi         .byte >(VIEW_W + 16), >(VIEW_H + 16), >(VIEW_W + 79), >(VIEW_H + 79)
ends            .byte (15 + VIEW_W + 39) / 16 + 1, (15 + VIEW_H + 39) / 16 + 1 ; (the box's, past the window's)
tab_lo
                .for i in range(CAMS)
                .byte <(tables + i * TABLE)
                .next
tab_hi
                .for i in range(CAMS)
                .byte >(tables + i * TABLE)
                .next
; ---------- the tables ----------
; Made by tools/cams.mjs: the looks, then where each camera is, where its square of sight starts (o*) and what it
; sees of it.
looks           .binary "cams128.bin"
                .cerror * - looks != 4 * 16, "four looks of two characters"
sight           .binary "cams128-sight.bin" ; (tools/cams.mjs's camSight: eight lists, then the tables)
                .cerror * - sight != CAMS * (8 + TABLE), "a camera's place and table for each of 17"
x_lo            = sight
x_hi            = sight + CAMS
y_lo            = sight + 2 * CAMS
y_hi            = sight + 3 * CAMS
ox_lo           = sight + 4 * CAMS
ox_hi           = sight + 5 * CAMS
oy_lo           = sight + 6 * CAMS
oy_hi           = sight + 7 * CAMS
tables          = sight + 8 * CAMS

; ---------- what must be where ----------
; What runs or is used while RCR_16K is set must be in bank 1's own RAM ($4000-$bfff), what is bank 0's within its
; reach, and the rest that is shared in the common RAM.
in_bank1        = (frame, show, draw, shown_rts, window, shut + 4, upkeep, upset, in_view, edges, tile, widen)
in_bank1_1      = (init, renew, hit, tamper, beep, beeped + 3, shown, troubles, tile_y + CAMS - 1)
in_bank1_2      = (bytes, looks, looks + 63, alarm, shot_who, vals, ends + 1, col_last, col_cams + COLS + 33)
                .for where in in_bank1 .. in_bank1_1 .. in_bank1_2
                .cerror where < $4000 || where >= $c000, format("the cameras' $%04x is not in bank 1's", where)
                .next
                .cerror GLYPHS + 16 > $4000 || GLYPHS < $2000, "the cameras' characters are out of RCR_16K's reach"
                .cerror CRIME >= $4000 || SEES >= $4000 || SAW >= $4000, "bank 0's camera bytes out of RCR_16K's"
                .for where in (GUN_TICKS, GUN_XL, GUN_XH, GUN_YL, GUN_YH)
                .cerror where + BULLETS > $4000, "the bullets out of RCR_16K's reach"
                .next
                .for where in (FAST, SPEED_LO, GROUND, PLAYER_AT, PLAYER_AT + 3, HEAT, COOL, COOL + 1, FOOT, FRESH)
                .cerror !assist.common(where), format("the cameras use $%04x, outside the common RAM", where)
                .next
                .for where in (CS, SN + 1, CAM_LO, CAM_LO + 1, CAM_HI, CAM_HI + 1, GUN_OWN, GUN_OWN + BULLETS - 1)
                .cerror !assist.common(where), format("the cameras use $%04x, outside the common RAM", where)
                .next
                .bend
