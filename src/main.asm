; SPDX-License-Identifier: GPL-2.0-or-later
; Sleazeburg 64 for the Commodore 64.
;
; The browser game GTA: Sleazeburg (mselin/gta-c64), by the rules in its design document, specs/design.md: a city to
; drive and walk around in, seen from above, with traffic, passers-by, police and jobs in it. A joystick in port 2
; does it all.
;
; This is the entry module. It says what the game remembers of the window onto the city, starts everything
; (start), runs the frame loop (main_loop), and puts every other module where it goes in memory.
;
; The game is one loop, a pass for each frame. The bottom raster interrupt puts on screen what the pass before left
; ready, and the pass works out the next frame: first what moves, then what it looks like. A pass that takes too
; long shows a frame late, and never half made. Two things shape all the rest: a frame is 19656 cycles at the most,
; so a module does what it can now and then rather than always, and the 64K are full, so code is in pieces, each in
; a .section where there was room, some of it under the I/O area and the KERNAL. That is why a module's order is
; not always that of its explanation; its opening says where to start.
;
; To read the game, begin with main_loop below, and follow the calls in it. The modules, in an order that needs
; little of what comes later:
;
;   The screen     irq (the interrupts, and the handshake with this loop), video (the city, scrolled), sprites
;                  (more things than there are sprites), status (the panel under the city)
;   The player     input, car, water, foot, frames (the player on foot's pictures)
;   The city       traffic, honk (Big Honk), people (the passers-by), gun, pickups, jobs
;   The police     police, heli
;   The sound      radio and radio-player (in a car), player (tunes on the title page)
;   Around it      title-page, loader (from disk), waiting (what the program file carries, and where it goes)
;   Sleazeburg128  c128 (its program file), dial (its half in this bank), then bank1 and what it includes: assist,
;                  brakes, alarm, cams
;   Test builds    panel, digits, music, title
;
; Assemble with 64tass (see the Makefile). Build options, set with -D on the command line:
;   START_X, START_Y   the tile in the top left corner of the view at start; the car starts in its middle
;   AUTOPILOT          1 makes the car drive itself for a while, for the emulator test
;   MUSIC              1 plays a tune in the city viewer: a test build, see music/README.md. The game has
;                      no room for one: its code runs from $e000, where the tune plays from
;   VIEWER             1 has no car and no traffic: the stick moves the view itself, as in milestone 1b, for
;                      testing scrolling
;   CARS               how many traffic cars at most (traffic.asm)
;   SPAWN              0: no traffic appears by itself, for tests that place their own
;   HONK               0 leaves Big Honk out
;   ITEMS              0 leaves the pickups out (pickups.asm), for tests about something else
;   PACKED             1 carries the map and the code that is copied up packed, from PACK_FILE (the Makefile)
;   C128               1 builds the game for Sleazeburg128 (c128.asm): the same game, in the C128's RAM bank 0
;   WAKE               1 starts the first game on foot outside St. Invoice hospital (police.fresh_city), as the
;                      game is shipped; else in the car at START_X, START_Y. A new game after jail starts at the
;                      hospital either way

; The rest of this file, in this order: the build's constants, zero page, the start of the program file, start,
; main_loop, the window (follow_car, move_axis), the gates, what start does once, and then where everything goes:
; the modules, the memory under the I/O area and the KERNAL, the variables, and the city.

; ---------- the build ----------
        .cpu "6502"
        .include "c64.inc"

                .weak                   ; defaults, overridden by -D
START_X         = 9
START_Y         = 8
AUTOPILOT       = 0
MUSIC           = 0
VIEWER          = 0
HONK            = 1
ITEMS           = 1
CROWD          = 4                     ; passers-by at most at once (people.asm)
PACKED          = 0
PACK_FILE       = "packed.bin"
TITLE           = 0                     ; 1: the title page first (title-page.asm), as the game is shipped
C128            = 0                     ; 1: Sleazeburg128, for the Commodore 128 in C128 mode (c128.asm)
WAKE            = 0                     ; 1: the first game starts at the hospital, as the game is shipped
                .endweak
.if WAKE != 0                           ; where the car is at start, the window on it: with WAKE, the hospital,
START_CX        = police.HOSPITAL_X     ; where police.fresh_city then has the player get out of it (inits)
START_CY        = police.HOSPITAL_Y
.else
START_CX        = START_X * 16 + CENTRE_X
START_CY        = START_Y * 16 + CENTRE_Y
.endif
WITH_HONK       = VIEWER == 0 && HONK != 0
MEMORY          = C128 != 0 ? MMU_CR : CPU_PORT ; where the memory configuration is read and put back
COPY_END        = C128 != 0 ? MMU_CR : $fffa ; what start copies a page at a time ends before this
                .cerror C128 != 0 && (VIEWER != 0 || MUSIC != 0), "Sleazeburg128 is the game only"
                .cerror MUSIC != 0 && VIEWER == 0, "only the city viewer can have a tune: the game's code is at $e000"
.if C128 != 0                           ; the city: Sleazeburg128's has the GAGGLE cameras' tiles and characters
CITY_CHARS_FILE = "chars128.bin"        ; (tools/cams.mjs); the C64's has none
CITY_TILES_FILE = "tiles128.bin"
CITY_MAP_FILE   = "map128.bin"
.else
CITY_CHARS_FILE = "chars.bin"
CITY_TILES_FILE = "tiles.bin"
CITY_MAP_FILE   = "map.bin"
.endif
.if MUSIC != 0
                .include "tune-ingame.inc"
.endif

; ---------- the city and the window onto it ----------
MAP_SIZE        = 98                    ; tiles per side of the city
MAP_PIXELS      = MAP_SIZE * 16         ; and screen pixels
VIEW_W          = 304                   ; the window onto the city: 38 columns of 8 pixels ...
VIEW_H          = 161                   ; ... by raster lines 55 to 215
MAX_X           = MAP_PIXELS - VIEW_W   ; the furthest the window's top left corner can go
MAX_Y           = MAP_PIXELS - VIEW_H
SPEED           = 2                     ; VIEWER: pixels per frame while the stick is held
FAST            = 4                     ; and while fire is held too. The most the scrolling allows: see video
FOLLOW          = 4                     ; the car: the most the view moves towards it in a frame, each way
WINDOW_STEP     = FOLLOW                ; (the same, for video.asm, where follow is a routine)
CENTRE_X        = VIEW_W / 2            ; where in the window the view keeps the car
CENTRE_Y        = VIEW_H / 2

; ---------- where things are in memory ----------
; Lower down is what the video chip must see (it sees the first 16K), with code in every gap. From $4000 come the
; tables by tile and the map, then what video.asm makes at the start, with the game's code between and above.
CAR_FRAMES      = $0840                 ; the car's sprite in 16 directions, 64 bytes each
CAR_SPRITE      = CAR_FRAMES / 64       ; sprite pointer of the first
PICKUP_FRAMES   = CAR_FRAMES + 16 * 64  ; the pickups' sprite in five kinds, after the car's
RIDER_FRAMES    = PICKUP_FRAMES + 5 * 64 ; the riders', skaters (people.asm): four ways, then lying, after those
SQUARES         = $bf00                 ; quarter squares for multiplying (see car.init), made at start: the
SQUARES_HI      = $c200                 ; low and high bytes of n * n / 4 for n = -255..511, at each + n
SQUARES_START   = SQUARES - 255         ; (1.5K, from here up to the screen copies)
                .cerror SQUARES - 255 + 767 > SQUARES_HI - 255, "the halves of the quarter squares overlap"
HIGH_CODE       = video.COLOUR_END       ; code that runs from just above the colour routines,
IO_CODE         = $d000                 ; under the I/O area: run only through a gate (below), copied at start
IO_MORE         = $d600                 ; more of it (the banner), waiting after the map
IO_LATE         = $dabd                 ; and the rest (io_late, then the panel's messages, which status.say copies
                                        ; out), waiting with what start runs once (copied up in whole pages, the
                                        ; last of them over the start of EXTRA_CODE, which is copied after it)
MORE_CODE       = $c8d1                 ; from after the screen copies,
TOP_CODE        = $f300                 ; and from the top of memory: all copied there at start
EXTRA_CODE      = $e000                 ; and from under the KERNAL ROM, which is switched out, up to TOP_CODE
PEOPLE_FRAMES   = $2000                 ; the passers-by's sprite, copied there at start: 21 frames
PAIRS_BACK      = $0200                 ; a table of bytes with their four pixel pairs turned round (frames.asm),
                                        ; copied there at start (the KERNAL's pages, which it does not use once it
                                        ; is switched out); the page after it is free
PLAYER_BUFFERS  = $2540                 ; the player on foot's flipped frames, made when needed: two (frames.asm)
BULLET_FRAME    = PLAYER_BUFFERS + 2 * 64 ; a bullet's sprite (gun.asm), made at start after the passers-by's
                                        ; frames are copied up (the page they come in reaches it)
PLAYER_FRAMES   = $2600                 ; the sixteen the others are made from, in the program file, then the code
                                        ; that makes them, and more code, up to the screens

; ---------- zero page ----------
; Every module adds its own variables (.section zp), and it is full.
                * = $02
                .dsection zp
                .cerror * > $e0, "zero page overflow: from $e0 on is the music test builds' tune's"
.if VIEWER == 0                         ; (the game has no tune: the helicopter's and the paint shop arrow's,
                .virtual $e0            ; from there, apart, as both are kept with heat 5 at the wheel; unpack's
                .dsection heli_zp       ; src to ref are free once it has run)
                .dsection arrow_zp
heli_zp_end                             ; (Sleazeburg128's riders' colour is past it: people.RIDER_COL)
                .cerror * > $100, "the helicopter's and the arrow's variables run past zero page"
                .endv
.endif

                .section zp
cam_lo          .byte ?, ?      ; the window's top left corner in city pixels: [0] across, [1] down
cam_hi          .byte ?, ?
cell            .byte ?, ?      ; the character of the city in the top left corner of the shown screen
step            .byte ?, ?      ; signed movement this frame, in pixels
busy            .byte ?         ; 1 when this frame's time has gone on colour memory: stay in the cell
pace            .byte ?         ; pixels a frame, from the fire button
tmp             .byte ?
                .send

; ---------- BASIC line: 2026 SYS start ----------
                * = $0801
                .word (+), 2026
                .null $9e, format("%d", start)
+               .word 0
.if VIEWER == 0
; After it, till a lit police car's frame is made there (COP_FRAME_0, below), code start runs once (foot.init).
                .dsection once_basic
.endif

; ---------- the car's sprite, where the video chip can see it ----------
                .cerror * > CAR_FRAMES, "what start runs once runs into the car's frames"
                * = CAR_FRAMES
                .binary "car.bin"
; ---------- and the pickups', the same ----------
.if VIEWER == 0
                .cerror * != PICKUP_FRAMES, "the pickups' frames follow the car's"
                .binary "pickups.bin"
                .cerror * != RIDER_FRAMES, "the riders' frames follow the pickups'"
                .binary "skaters.bin"
MARKER_FRAMES                           ; the paint shop's marker, a P (pickups.show_paint), after those, then
SIGN_FRAME = MARKER_FRAMES + 64         ; the S beside the arrow to the shop (pickups.show_arrow)
                .binary "marker.bin"
ARROW_FRAME     .fill 64, 0             ; and the arrow, its way copied in when it changes (pickups.arrow_copy)
COP_FRAMES                              ; and two of the three frames of lit police cars (police.lit_shade); the
COP_FRAME_0     = $0800                 ; third is where the BASIC line was, once start has run
; Until a lit car's frame is made there (police.lit_make, all of it the video chip shows), they hold code that
; start runs once, last of all (car.init, which makes the multiplications' table over the rest of what start
; runs once: once_sq, waiting.asm).
                .dsection late_once
                .cerror * > COP_FRAMES + 128, "what start runs last, once, runs past the police cars' frames"
                .fill COP_FRAMES + 128 - *, 0
                .cerror * != $1000, "the police cars' frames end where the code starts"
.endif

; ---------- start ----------
; What the BASIC line runs, on into main_loop. Everything it calls runs once, so it is in places that are used for
; something else afterwards, and the order matters: each step is done with what the next one writes over. (boot and
; inits are further down, under "starting up".)
start           sei
                ldx #$ff
                txs
                jsr boot                ; what comes before video.init (from where the screens will be, in the
                                        ; game: video.init then draws them over it)
.if VIEWER != 0
                jsr video.init
                jsr panel.init
                jsr panel.update
.else
                jsr inits               ; the others, from where the multiplications' table goes (once_sq)
                jsr car.init            ; last: its table goes over what start runs once (once_sq)
.endif
.if MUSIC != 0
                jsr tune.init
.endif
                cli

; ---------- the main loop ----------
; One pass per frame. The interrupt at the bottom of the screen puts in place what the pass before left ready; this
; pass then works out the next frame, in three parts: what moves (the player, the window, and then the rest, much
; of which needs to know where the window is), what it looks like (the list of sprites), and the city's own picture
; (video.follow), which publishes the frame. What time is left goes to the next pass's work and the radio.
main_loop       jsr frame.wait          ; until the last frame made is on its way to the screen
.if VIEWER != 0
                jsr panel.update        ; the readout for that frame, written well away from the panel's lines
.endif
                jsr video.after_swap    ; colour memory, if that frame brought in the other screen
ready           jsr input.read          ; A = which directions are held
.if VIEWER == 0
                jsr foot.update         ; the player: in the car or on foot
                jsr follow_car
                jsr move_both
                jsr traffic.update      ; after the player and the window have moved, which it goes by
                jsr police.watch        ; (whether the police are near, before the status panel cools heat)
                jsr water.update        ; after the window too: many of these wait in a frame in which the screen
                                        ; moves a character (screen_moves): the water ...
.if WITH_HONK
                jsr honk.update         ; ... Big Honk ...
.endif
                jsr status.update       ; ... and the status panel
.if ITEMS != 0
                jsr jobs.tick           ; ... and the job's time
.endif
                jsr people.update       ; (and the passers-by, in a frame with time to spare)
                jsr gun.update          ; the bullets, after them
.if ITEMS != 0
                jsr pickups.update
.endif
                jsr SHOW_PLAYER         ; the car, or the player on foot (foot.show)
                jsr traffic.show
.if WITH_HONK
                jsr honk.show           ; after the traffic, which leaves him where a sprite can start
.endif
                jsr people.show         ; and the passers-by after him
.if ITEMS != 0
                jsr pickups.show        ; and the pickups
                jsr gun.show            ; and the bullets
.endif
                jsr sprites.plan
.else
                jsr move_camera
.endif
                jsr video.follow        ; fine scroll, and the other screen if the view crossed a character;
                                        ; and published
.if VIEWER == 0
                jsr video.ahead         ; and with the time left, some of what the next pass may need
                jmp radio.frame         ; and the car radio, which goes on to main_loop
.else
                jmp main_loop
.endif

; RESTORE's interrupt: nothing (boot points the vector here).
ignore          rti

; ---------- the window ----------
; Where the window onto the city goes: by the stick in the city viewer (move_camera), and after the player in the
; game (follow_car). Both set step, how far it is to move each way, and move_both moves it, keeping it inside the
; city. In a frame whose time went on colour memory (busy) there is none left to move the screen a character, so the
; window stays within its character that frame.

; The city viewer's. In: A = joystick bits.
move_camera     .block
                tay
                ldx #SPEED
                and #JOY_FIRE
                beq +
                ldx #FAST
+               stx pace
                tya
                jsr axis_step
                sta step
                tya
                asl                     ; up and down into the left and right bits
                asl
                jsr axis_step
                sta step + 1
                jmp move_both

; In: A with JOY_LEFT and JOY_RIGHT (or the stick shifted down to put up and down there).
; Out: A = -pace, 0 or pace. Both directions at once is no direction.
axis_step       and #JOY_LEFT | JOY_RIGHT
                cmp #JOY_RIGHT
                bne +
                lda pace
                rts
+               cmp #JOY_LEFT
                bne +
                lda #0
                sec
                sbc pace
                rts
+               lda #0
                rts
                .bend

; Move the window by step, across and then down.
move_both       ldx #0
                jsr move_axis
                ldx #1
                jmp move_axis

.if VIEWER == 0
; After the window has moved: C set if the screen moves a character this frame (video.follow), a frame with no
; time to spare. Then the window is in another character from the one in cell, and no more than one away, so
; the bottom five bits of the two differ.
screen_moves    lda cam_lo
                lsr
                lsr
                lsr
                eor cell
                and #$1f
                bne +
                lda cam_lo + 1
                lsr
                lsr
                lsr
                eor cell + 1
                and #$1f
                beq ++
+               sec
                rts
+               clc
                rts
.endif

.if VIEWER == 0
; Aim the view at the player, in the car or on foot: step = how far to move the window this frame, at most
; FOLLOW each way, to put them at CENTRE_X, CENTRE_Y in it (or as near as the edge of the city lets it).
follow_car      .block
                ldx #0
-               sec                     ; target = where they are - centre, or 0
                ldy offset,x
                lda player_at,y
                sbc centre_lo,x
                sta target
                lda player_at + 1,y
                sbc centre_hi,x
                sta target + 1
                bpl +
                lda #0
                sta target
                sta target + 1
+               lda target              ; no further than MAX
                cmp max_lo,x
                lda target + 1
                sbc max_hi,x
                bcc +
                lda max_lo,x
                sta target
                lda max_hi,x
                sta target + 1
+               sec                     ; how far: target - cam, at most FOLLOW either way
                lda target
                sbc cam_lo,x
                sta target
                lda target + 1
                sbc cam_hi,x
                bmi left
                bne far_right
                lda target
                cmp #FOLLOW + 1
                bcc +
far_right       lda #FOLLOW
                bne +
left            cmp #$ff
                bne far_left
                lda target
                cmp #$100 - FOLLOW
                bcs +
far_left        lda #$100 - FOLLOW
+               sta step,x
                inx
                cpx #2
                bne -
                rts
offset          .byte 0, 2
centre_lo       .byte <CENTRE_X, <CENTRE_Y
centre_hi       .byte >CENTRE_X, >CENTRE_Y
                .section zp
target          .word ?
                .send
                .bend
                .section bss
player_at       .word ?, ?              ; the player's middle in the city, in a car or on foot: x, then y
                .send
                .section tile_room1     ; (where there is room)
; The message being shown, copied here by status.say. Till the first (status.init), code start runs once after
; video.init (traffic.init and frames.init).
msg_buf
                .dsection once_msg
                .cerror * > msg_buf + 64, "what start runs once runs past the panel's message"
                .fill msg_buf + 64 - *, 0
                .send
.endif

                .section tile_room6     ; (room for the police cars' frames at $0f80: COP_FRAMES)
; One way of it: X = 0 across or 1 down, step,x = how far. X kept.
move_axis       .block
                lda step,x
                beq stay
                bmi back
                clc                     ; forward, no further than the edge of the city
                adc cam_lo,x
                sta cam_lo,x
                bcc +
                inc cam_hi,x
+               lda cam_lo,x
                cmp max_lo,x
                lda cam_hi,x
                sbc max_hi,x
                bcc stay
                lda max_lo,x
                sta cam_lo,x
                lda max_hi,x
                sta cam_hi,x
                bne stay                ; (always: MAX_X and MAX_Y are over 255)
back            clc                     ; back, no further than 0
                adc cam_lo,x
                sta cam_lo,x
                bcs +
                dec cam_hi,x
+               lda cam_hi,x
                bpl stay
                lda #0
                sta cam_lo,x
                sta cam_hi,x
stay            lda busy
                beq done
                jsr char_of
                cmp cell,x
                beq done
                lda #0                  ; back to the edge of the cell it left: cell * 8, plus 7 going forward
                sta cam_hi,x
                bcc +
                lda #7
+               sta tmp
                lda cell,x
                asl
                rol cam_hi,x
                asl
                rol cam_hi,x
                asl
                rol cam_hi,x
                ora tmp
                sta cam_lo,x
done            rts
                .bend
                .send

                .section tile_room2     ; (the same)
max_lo          .byte <MAX_X, <MAX_Y
max_hi          .byte >MAX_X, >MAX_Y
                .cerror MAX_X < 256 || MAX_Y < 256, "move_axis expects MAX_X and MAX_Y over 255"

; A = the character of the city under the window's top left corner on axis X: the position divided by 8.
char_of         lda cam_hi,x
                sta tmp
                lda cam_lo,x
                lsr tmp
                ror
                lsr tmp
                ror
                lsr tmp
                ror
                rts
                .send

; ---------- gates to the code under the I/O area ----------
; Code that touches no chip can be in the RAM under the I/O area (io_code, io_late and io_more, below). A gate, in
; RAM that is always there, switches that RAM in, calls the code and switches the I/O area back. Code that runs
; there cannot use a gate itself, whose end would switch the I/O area back in under it.
.if VIEWER == 0
; A gate to `target`, under the I/O area: interrupts off and the I/O area out while it runs (it must touch
; nothing there), and as they were after. X and Y go through; A does not. 10 bytes, sharing io_open and
; io_close (police.asm), for 15 cycles more than io_gate_fast, which is for the one gate used every frame.
io_gate         .macro target
                php
                jsr police.io_open
                jsr \target
                jmp police.io_close
                .endm
io_gate_fast    .macro target
                php
                sei
                #all_ram
                jsr \target
                #io_in
                plp
                rts
                .endm
.endif

; ---------- starting up ----------
; What start runs once is in places that are used for something else afterwards. boot is where the screens will be,
; and inits where the table of quarter squares goes.
                .section boot
; What start does once, before video.init: the title page and unpacking (in the game), copying code up to
; where it runs, and setting up what video.init needs.
boot            cld
                lda #$7f                ; no timer interrupts from either CIA
                sta CIA1_IRQ
                sta CIA2_IRQ
                lda CIA1_IRQ            ; and forget any that were pending
                lda CIA2_IRQ
                #io_in                  ; BASIC and KERNAL out, I/O in: the program owns the machine
.if VIEWER == 0
.if PACKED != 0 && TITLE != 0
                jsr title_page.show     ; first of all, the title page, until fire
.elsif TITLE != 0
                bit title_page.show     ; (the same size, as below)
.endif
.if PACKED != 0
                jsr unpack              ; first: everything after the tiles is still packed
.else
                bit unpack              ; (the same size: both builds put everything in the same place)
.endif
.endif
.if VIEWER == 0
                #all_ram                ; (all RAM, to write under the I/O area; first, as some of the code there
                                        ; waits where the passers-by's frames go, and some past HIGH_CODE)
                ldx #raised.io - raised
                lda #raised.high - raised
                jsr raise_all
                #io_in
                lda #raised.end - raised
                jsr raise_all           ; (X is where the last ended)
.if C128 != 0                           ; (the rest of TOP_CODE, past the MMU's registers)
                #lay_down top_image + MMU_END - TOP_CODE, MMU_END, top_end - MMU_END
.endif
                #lay_down stack_image, $0100, stack_end - $0100      ; (last: what waits after the map is all up now)
                jsr police.init         ; (its variables are with its code, up there now)
.endif
                lda #<ignore            ; RESTORE does nothing (after the copy, which can run over the vectors)
                sta $fffa
                lda #>ignore
                sta $fffb

                lda #<(START_CX - CENTRE_X)
                sta cam_lo
                lda #>(START_CX - CENTRE_X)
                sta cam_hi
                lda #<(START_CY - CENTRE_Y)
                sta cam_lo + 1
                lda #>(START_CY - CENTRE_Y)
                sta cam_hi + 1
                lda #0
                sta busy
.if VIEWER == 0
                clc                     ; the car in the middle of the window
                lda #<START_CX
                ldx #>START_CX
                ldy #>START_CY
                sty car.sum
                ldy #<START_CY
                jsr car.place
.endif
.if MUSIC != 0
                jsr tune.copy           ; out of the way of a colour routine (video.asm) before it is written
.endif
                rts
                .send

.if VIEWER == 0
                .section once_sq        ; (run once, at start, from where the multiplications' table goes)
inits           jsr video.init          ; draws the first picture and sets up the raster interrupts
                jsr traffic.init        ; after video.init clears the panel's screen, where its tables are
                jsr frames.init         ; and where the player's flipped frames are kept track of
.if WITH_HONK
                jsr honk.init           ; the same
.endif
                jsr people.init
                jsr foot.init
                jsr radio.init
.if ITEMS != 0
                jsr pickups.init        ; after video.init: the window is where it starts
                jsr gun.init            ; (after the passers-by's frames are copied up)
.endif
  .if WAKE != 0
                jsr status.init         ; after foot.init: the car's part of it depends on where the player is
                #io_gate police.fresh_city      ; (out of the car at the hospital: after the rest of it)
  .else
                jmp status.init         ; after foot.init: the car's part of it depends on where the player is
  .endif
                .send
.endif

; ---------- unpacking, and copying the code up ----------
; The program file is loaded in one piece from $0801, and has the code that runs higher up, and in odd corners lower
; down, packed after the city's tiles. unpack puts it where a build that is not packed has it (waiting.asm), and
; raise_all and lay_down copy it from there to where it runs.
.if VIEWER == 0
                .section boot
; Copy whole pages of code from where they wait in the program file to where they run.
raise           .macro image, home, pages ; an entry of raised: where it waits, where it runs, its pages
                .word \image, \home
                .byte \pages
                .endm
; Copy `size` bytes (1-255; none: nothing) from image to home, by the byte (the stack page's top is in use).
lay_down        .macro image, home, size
.if \size > 0
                ldx #\size
-               lda \image - 1,x
                sta @w \home - 1,x      ; (a full address: $00ff,x in zero page would wrap round in it)
                dex
                bne -
.endif
                .endm
; Move the packed part of the program file up out of the way, to PACK_HOME, and unpack it to where it belongs,
; from city_map up (tools/pack.mjs says how). It runs once, before anything else is set up, so it can use any
; of zero page; it takes about half a second.
unpack          .block
src             = $f8                   ; zero page, as nothing else uses it yet
dst             = $fa
ref             = $fc
                #all_ram                ; all RAM, the I/O area's too, which the packed copy can reach into
                                        ; (interrupts are off)
                lda #<packed_start      ; the move: whole pages, then the rest (they do not overlap)
                sta src
                lda #>packed_start
                sta src + 1
                lda #<PACK_HOME
                sta dst
                lda #>PACK_HOME
                sta dst + 1
                ldy #0
                ldx #>(packed_end - packed_start + 255)
-               lda (src),y
                sta (dst),y
                iny
                bne -
                inc src + 1
                inc dst + 1
                dex
                bne -
                lda #<PACK_HOME         ; the unpacking
                sta src
                lda #>PACK_HOME
                sta src + 1
                lda #<city_map
                sta dst
                lda #>city_map
                sta dst + 1
; Unpack from src to dst, with all RAM in ($34): the title page's picture comes here too (title-page.asm).
stream          ldy #0
next            jsr get
                cmp #$ff
                beq done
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
done            #io_in
                rts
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

; What raise_all copies up, in order: where each waits, where it runs, and its pages.
raised          .block
io              #raise more_io_image, IO_MORE, MORE_IO_PAGES    ; (with all RAM, to write under the I/O area)
                #raise io_image, IO_CODE, IO_PAGES
                #raise text_image, IO_LATE, TEXT_PAGES
high            #raise extra_image, EXTRA_CODE, EXTRA_PAGES ; (first, as the end of it waits past HIGH_CODE)
                #raise late_image, extra_end, LATE_PAGES
                #raise heli_frames, heli.HELI_AT, 1  ; (the helicopter's, from past HIGH_CODE)
                #raise heli_frames + 64, heli.HELI_AT + $400, 1
                #raise rows_image, heli.ROWS_A, 1    ; (and its code for screen A's hidden rows, where the texts were)
                #raise high_image, HIGH_CODE, HIGH_PAGES   ; the code that runs from higher up, from where it
                #raise once_sq_image, SQUARES_START, ONCE_SQ_PAGES ; (over the rest of HIGH_CODE's last page)
                #raise more_image, MORE_CODE, MORE_PAGES   ; waits, before anything is written over it there
                #raise top_image, TOP_CODE, TOP_PAGES
                #raise people_image, PEOPLE_FRAMES, (size(people_image) + 255) / 256
                #raise pairs_image, PAIRS_BACK, 1
                #raise panel_image, PANEL_CODE, 1     ; (before video.init clears round it)
end
                .bend
; Copy up the entries of raised from offset X to offset A (not included); X ends at A. The code here writes its
; addresses into itself, as it runs once.
raise_all       .block
                sta stop + 1
each            lda raised,x
                sta copy_up.from + 1
                lda raised + 1,x
                sta copy_up.from + 2
                lda raised + 2,x
                sta copy_up.to + 1
                lda raised + 3,x
                sta copy_up.to + 2
                stx at + 1
                lda raised + 4,x
                tax
                beq at                  ; (nothing to copy in a build that leaves it all out)
                jsr copy_up
at              lda #0                  ; (the entry's offset, written above)
                clc
                adc #5
                tax
stop            cmp #0                  ; (the end, written above)
                bne each
                rts
                .bend
; X pages from copy_up.from's address to copy_up.to's. X ends at 0.
copy_up         .block
                ldy #0
from            lda $ffff,y             ; (both addresses are written by raise)
to              sta $ffff,y
                iny
                bne from
                inc from + 2
                inc to + 2
                dex
                bne from
                rts
                .bend
                .send
.endif

; ---------- the modules, from here to the passers-by's frames ----------
                .include "irq.asm"
                .include "input.asm"
.if VIEWER != 0
                .include "video.asm"    ; (in the game, it runs from EXTRA_CODE)
                .dsection video_more
                .dsection gap_code      ; (in the game, after the map)
                .dsection once_sq       ; (in the game, it runs once from SQUARES_START)
.endif
.if VIEWER != 0
                .include "panel.asm"
                .include "digits.asm"
.endif
                .include "sprites.asm"
.if VIEWER != 0
                .dsection tile_room2
                .dsection tile_room5
                .dsection tile_room6
.endif
.if VIEWER == 0
                .include "car.asm"
                .include "pickups.asm"
                .include "jobs.asm"
                .include "police.asm"   ; (its code is with the code copied up: HIGH_CODE)
                .include "heli.asm"     ; (in pieces, where there is room)
.if C128 != 0
                .include "dial.asm"     ; Sleazeburg128's: the keys here; the dial, tunes in RAM bank 1 (bank1.asm)

; What RAM bank 1's code (bank1.asm and what it includes) and c128.asm know of the game. They are assembled apart
; from it, with its labels, and 64tass gives only those outside blocks: so what is in a block has a name here. All
; that bank 1 reads or writes must be where both banks see it (the common RAM), or below $4000, for RCR_16K.
RADIO_BRIDGE    = radio.bridge          ; (for c128.asm)
FRAME_BOTTOM    = frame.bottom          ; (for dial.asm's bottom, where frame is the dial's)
RADIO_HONK_AD   = WITH_HONK ? honk.VOICE_AD : 0
ASSIST_HOLD     = radio.hold            ; (for bank1.asm's driver assistance, src/assist.asm: what it reads and
ASSIST_FLIP     = radio.flip            ; writes, all in the bottom 4K that both banks see)
ASSIST_FAST     = radio.fast
ASSIST_AT       = radio.assist
ASSIST_CAR      = radio.car_assist
ASSIST_SLOTS    = SLOTS
ASSIST_TICK     = traffic.tick
ASSIST_FOOT     = foot.on
ASSIST_FRESH    = frame.fresh
ASSIST_RIDERS   = people.RIDER_COL      ; (the difficulty: title-page.asm)
ASSIST_MODERN   = people.SCOOTER
STATUS_TEXT     = status.text
STATUS_MOST     = status.most
STATUS_LEFT     = status.left
STATUS_REDRAW3  = status.redraw3        ; (and for its dial)
STATUS_OFFSET   = status.offset
STATUS_WANT_INK = status.want_ink
STATUS_ROW3_INK = status.row3_ink
STATUS_INK_DUE  = status.ink_due
STATUS_ROW3     = status.PANEL + status.ROW3
BRAKES_WAY_ON   = radio.way_on          ; (for bank1.asm's emergency braking, src/brakes.asm: all in the common
BRAKES_BRAKE    = radio.brake_by        ; RAM, the 8K at the bottom or the top)
BRAKES_LATCH    = radio.latch
BRAKES_RELEASED = radio.released
BRAKES_TELL     = radio.tell
BRAKES_SPEED_LO = radio.speed_lo
BRAKES_LOOK_DIR = radio.look_dir
BRAKES_POS_X    = car.pos_x
BRAKES_POS_Y    = car.pos_y
BRAKES_SINE     = car.sine
BRAKES_AXIS_X   = car.axis_x
BRAKES_AXIS_Y   = car.axis_y
BRAKES_T_ON     = traffic.on
BRAKES_T_PL     = traffic.pl
BRAKES_T_PH     = traffic.ph
BRAKES_T_FACE   = ALARM_T_FACE          ; (below)
BRAKES_T_DLO    = traffic.dlo
BRAKES_T_DHI    = traffic.dhi
BRAKES_T_SINK   = traffic.sink
BRAKES_P_ON     = people.on
BRAKES_P_DOWN   = people.down
BRAKES_P_XL     = people.xl
BRAKES_P_XH     = people.xh
BRAKES_P_YL     = people.yl
BRAKES_P_YH     = people.yh
BRAKES_P_STALL  = people.stall
BRAKES_CROWD    = CROWD
BRAKES_KIND_AT  = 5 * 256               ; (tile_kind's table in tiles.bin: #room 5)
ALARM_CAR       = radio.alarm_car       ; (for bank1.asm's sounds, src/alarm.asm: all in the common RAM)
ALARM_COP       = radio.car_cop
ALARM_PLAYER_AT = player_at
ALARM_ANGLE     = car.angle + 1         ; (and its hazard lights: which way the alarmed car faces)
ALARM_T_FACE    = traffic.face
CAMS_GLYPHS     = charset + CAM_CHAR * 8 ; (for bank1.asm's GAGGLE cameras, src/cams.asm: the characters it draws)
CAMS_FRESH      = heli.NS + 63          ; (police.asm's jail_io sets it, src/cams.asm's renew clears it: the last
                .cerror CAMS_FRESH != $07ff     ; byte of the helicopter's fifth frame: never shown, in common RAM)
CAMS_SEES       = status.CAM_SEES       ; (and bank 0's bytes it writes by RCR_16K: src/status.asm's boost)
CAMS_SAW        = status.CAM_SAW
CAMS_CRIME      = status.CAM_CRIME
CAMS_HEAT       = status.heat           ; (what it reads and writes in the common RAM)
CAMS_COOL       = status.cool
CAMS_COOL_FRAMES = status.COOL_FRAMES
CAMS_PLAYER_AT  = player_at
CAMS_GROUND     = car.ground
CAMS_CS         = car.cs                ; the player's car's direction: cosine and sine, 256 for 1
CAMS_SN         = car.sn
CAMS_CAM_LO     = cam_lo                ; the window's top left in the city: [0] across, [1] down
CAMS_CAM_HI     = cam_hi
CAMS_BULLETS    = gun.BULLETS           ; the bullets, for a camera shot at (bank 0's, below $4000)
CAMS_GUN_TICKS  = gun.ticks
CAMS_GUN_OWN    = gun.own
CAMS_GUN_XL     = gun.xl
CAMS_GUN_XH     = gun.xh
CAMS_GUN_YL     = gun.yl
CAMS_GUN_YH     = gun.yh
; And for the game itself, what differs between the two machines.
SHOW_PLAYER     = radio.show            ; sprite 0, and the player's alarmed car's hazard lights (src/dial.asm)
SHADE           = radio.shade           ; a car's colour, and an alarmed car's hazard lights listed after it
NEXT_SX         = frame.next_sx         ; (sprite 0 next frame, for radio.show: radio has a frame of its own)
NEXT_SXH        = frame.next_sxh
NEXT_SY         = frame.next_sy
NEXT_SP         = frame.next_sp
NEXT_SC         = frame.next_sc
.else
                .include "radio.asm"    ; (in the city's characters 120-183, and a page of its own)
SHOW_PLAYER     = foot.show             ; sprite 0: the car, or the player on foot
SHADE           = water.shade           ; a car's colour (traffic.show; police.lit_shade)
.endif
                .include "gun.asm"
                .dsection low_code      ; (more, where there is room)
.if TITLE != 0
                .include "title-page.asm"
.endif
.endif
.if MUSIC != 0 && VIEWER != 0
                .include "music.asm"
.endif
.if VIEWER != 0
                .dsection boot          ; (in the city viewer, with the rest)
.endif
code_end
.if VIEWER == 0
                .cerror * > PEOPLE_FRAMES, "code has run into the passers-by's frames"

; ---------- what waits in the low 16K ----------
; From the passers-by's frames to the character set, the program file has what start copies up, or runs once, and the
; player's frames, which stay.
                * = PEOPLE_FRAMES
; Code under the I/O area (IO_CODE, the RAM at $d000-$dfff): what runs now and then and does nothing with the
; video chip, the SID, the CIAs or colour memory, run through a gate (above) with interrupts off. It waits
; here, where the passers-by's frames will be, and start copies it there before them.
io_image
                .logical IO_CODE
                .dsection io_code
io_end
                .endlogical
                .cerror io_end > IO_MORE, format("%d over: ", io_end - IO_MORE) .. "io_code runs into the rest of it"
IO_PAGES        = (io_end - IO_CODE + 255) / 256
                .cerror * > PLAYER_FRAMES, "the code under the I/O area, waiting, runs into the player's frames"

; The player's sixteen frames, and the code that makes the rest, then more code: up to the screens.
                * = PLAYER_FRAMES
                .include "frames.asm"
                .dsection low_more
low_end
                .cerror * > SCREEN_A, format("%d over: ", * - SCREEN_A) .. "the code after the player's frames has run into the screens"

; What start runs once (boot), in the program file where the screens will be: video.init draws them over it.
; Nothing writes there before: the title page's picture goes to $c000, the unpacking from city_map up.
                * = SCREEN_A
                .dsection boot
; More code under the I/O area (io_late), then the panel's messages, at IO_LATE, copied there at start with
; the rest of it. They wait here, with what start runs once.
text_image
                .logical IO_LATE
                .dsection io_late
                .dsection io_text
text_end
                .endlogical
                .cerror text_end > $e000, format("%d over: ", text_end - $e000) .. "the texts run into EXTRA_CODE"
TEXT_PAGES      = (text_end - IO_LATE + 255) / 256
                .cerror * > heli.ROWS_B, "what start runs once runs into screen B's hidden rows"
                .fill heli.ROWS_B - *, 0
; Screen B's rows 21-24, which video.init leaves alone (the panel hides them), hold some of the helicopter, here
; in the program file where they are; screen A's hold more, copied there at start (waiting.asm).
heli_rows                               ; (src/title.asm carries these apart, and sees only labels outside blocks)
                .dsection heli_b1
                .cerror * > heli.RING * 64, format("%d over: ", * - heli.RING * 64) .. "heli_b1 runs into the ring"
                .fill heli.RING * 64 - *, 0
                .dsection heli_ring
                .dsection heli_b2
                .cerror * > SCREEN_B + $3f8, "the helicopter's code runs into screen B's sprite pointers"
boot_end
                .cerror * > charset, "what start runs once has run into the character set"
.else
                .cerror * > SCREEN_A, "code has run into the screens"
low_end         = PLAYER_FRAMES         ; (no part from PLAYER_FRAMES: for the title screen, src/title.asm)
boot_end        = PLAYER_FRAMES
heli_rows       = boot_end              ; (nothing there for src/title.asm to carry apart)
.endif

; ---------- variables with no starting value: in the panel's screen, whose rows 0-20 are never shown ----------
                .virtual PANEL_SCREEN
                .dsection bss
bss_end
                .endv
                .cerror bss_end > PANEL_SCREEN + ROWS * 40, "the variables have run into the panel's rows"
.if VIEWER == 0
                .cerror SLOTS <= 6 && bss_end > PANEL_CODE, "the variables run into the code in the panel's screen"
                                        ; (A test build with more cars, for the multiplexer, has its variables
                                        ; over that code: what is there runs only with heat, which it never has.)
.endif

; ---------- the city ----------
; The character set, whose characters the city does not use hold code, and then the tables by tile and the map.
                * = $3800
RADIO_CHAR      = 120                   ; (tools/assets.mjs: RADIO_FIRST_CHAR, HONK_FIRST_CHAR)
HONK_CHAR       = 184
CAM_CHAR        = 118                   ; Sleazeburg128: the GAGGLE cameras' characters, 118 and 119 (tools/cams.mjs)
                .cerror C128 != 0 && CAM_CHAR + 2 > RADIO_CHAR, "the cameras' characters run into the car radio's"
.if C128 != 0                           ; Sleazeburg128: an alarmed car's hazard lights, a sprite frame just before
HAZARD_FRAME    = charset + HONK_CHAR * 8 - 64 ; Big Honk's characters, in the room the city never shows; bank 1
HAZARD_SPRITE   = (HAZARD_FRAME & $3fff) / 64 ; draws it for the alarmed car's direction (src/alarm.asm's hazard)
HAZARD_LIT      = HAZARD_FRAME + 63     ; and its last byte, which the video chip does not show: 1 while lit
.endif
.if VIEWER == 0                         ; (in the game, the font's blank characters 27-31 and 59, which no text
charset         .binary CITY_CHARS_FILE, 0, 27 * 8 ; uses, hold some of the helicopter)
                .dsection heli_font
                .cerror * > charset + 32 * 8, "too much in the font's characters 27-31"
                .fill charset + 32 * 8 - *, 0
                .binary CITY_CHARS_FILE, 32 * 8, 27 * 8
                .dsection heli_font2
                .cerror * > charset + 60 * 8, "too much in the font's character 59"
                .fill charset + 60 * 8 - *, 0
                .binary CITY_CHARS_FILE, 60 * 8, (RADIO_CHAR - 60) * 8
                .dsection radio_code    ; the car radio's code, in characters 120-183 (tools/assets.mjs keeps the
.if C128 != 0                           ; city's before)
                .cerror * > HAZARD_FRAME, "the car radio's code runs into the hazard lights' frame"
                .fill HAZARD_FRAME + 64 - *, 0
.endif
                .cerror * > charset + HONK_CHAR * 8, "the car radio's code runs into Big Honk"
                .fill charset + HONK_CHAR * 8 - *, 0
                .binary CITY_CHARS_FILE, HONK_CHAR * 8
.else
charset         .binary "chars.bin"     ; font in 0-63, tile characters after
.endif

; The tables by tile have room for TILE_ROOM tiles (tools/assets.mjs holds the city to it); the rest of each
; table's page holds other things (.section tile_room1-6): the panel's messages, and code.
TILE_ROOM       = 80                    ; (the C64's city has 78; Sleazeburg128's 80, with the cameras' 78 and 79)
room            .macro table, number
                .binary CITY_TILES_FILE, \table * 256, TILE_ROOM
.if VIEWER == 0                         ; (the viewer keeps them with its code: it has room, and its test sees
                .dsection tile_room\number      ; the tables by tile whole)
.endif
                .cerror * > $4000 + (\table + 1) * 256, "too much in tile_room\number"
                .fill $4000 + (\table + 1) * 256 - *, 0
                .endm
                * = $4000
tile_tl         #room 0, 1      ; character for each quarter of a tile ...
tile_tr         #room 1, 2
tile_bl         #room 2, 3
tile_br         #room 3, 4
.if VIEWER == 0                         ; (a page tools/assets.mjs leaves empty: the car radio's tune)
radio_page      .dsection radio_data
                .cerror * > radio_page + 256, "too much in the car radio's page"
                .fill radio_page + 256 - *, 0
.else
                .binary "tiles.bin", 1024, 256
.endif
tile_kind       #room 5, 5      ; ... what each tile is to a car ...
tile_colour     #room 6, 6      ; ... and its colour, for colour memory

; ---------- what waits after the tiles ----------
; The map, and the code start copies up and the code it runs once, which video.init later writes the colour
; routines over (waiting.asm). A packed build (PACKED, tools/pack.mjs) carries it packed in the program file, here,
; and start unpacks it in place before anything else.
.if PACKED == 0
                .include "waiting.asm"
.else
packed_start    = *
                .virtual
                .include "waiting.asm"  ; (where everything will be, but nothing in the file)
                .endv
packed_bytes    .binary PACK_FILE
packed_end
PACK_HOME       = (COPY_END - (packed_end - packed_start)) & $ff00 ; where start moves it, a page at a time, to
                                        ; unpack it: as high as it goes, so it may overlap the end of where it
                                        ; unpacks to. Unpack writes there only once it has read all but about as
                                        ; many packed bytes (at most 129 for every 128: tools/pack.mjs). The C64's
                                        ; is in RAM that is free until the code is copied up after it (over the
                                        ; title page's code and picture, which are done with by then).
.if program_end > PACK_HOME             ; (with no overlap there is nothing to check, and 64tass's addresses
PACK_OVERLAP    = (program_end - PACK_HOME) * 129 / 128 + 2
                .cerror PACK_OVERLAP > packed_end - packed_start, "what is unpacked catches up with the packed copy"
.endif                                  ; have no negative difference)
PACK_TOP        = PACK_HOME + (packed_end - packed_start)
                .cerror PACK_TOP > COPY_END, format("%d over: ", PACK_TOP - COPY_END) .. "it runs into the vectors"
                                        ; (past $d000 it is in the RAM under the I/O area and the KERNAL, which the
                                        ; code copied up there only takes once it has been unpacked)
                .cerror packed_end > PACK_HOME, "the packed data would be overwritten as it is moved"
                .cerror * - packed_start != size(packed_bytes), "the packed data is not all there"
.if TITLE != 0
.if C128 != 0
packed_title    .binary "title128.bin"  ; (Sleazeburg128's, its bitmap first: tools/picture.mjs)
.else
packed_title    .binary "title.bin"     ; the title page's picture, packed (title-page.asm): shown, then written over
.endif
packed_title_end
                .cerror packed_title_end > TITLE_HOME, "the title picture runs into the title page's code"
                .fill TITLE_HOME - *    ; (nothing, up to it)
                .dsection title_code
title_end
                .cerror title_end > $be00, format("%d over: ", title_end - $be00) .. "it runs into the loader's home"
.endif
.endif

; ---------- the title page's code ----------
.if TITLE != 0
; The title page's code (title-page.asm), which runs first of all, waits as high as it goes under the loader
; (at $be00 while it loads the game), by its size (TITLE_ROOM). In the build that is packed it is in the program
; file after the title picture; in the build that is not, it is only where it would be, and that build's title page
; is never shown. It is done before start moves the packed copy up over it (PACK_HOME). It does not go at the end
; of what is unpacked, which a smaller program would move down a page while the packed title's end hardly moves.
TITLE_ROOM      = C128 != 0 ? $6b0 : $460 ; (what its code takes, rounded up to 16: the title_end check holds it)
TITLE_HOME      = $be00 - TITLE_ROOM    ; (under the loader, src/loader.asm, at $be00-$bfff)
.if PACKED == 0
                .virtual TITLE_HOME
                .dsection title_code
title_end
                .endv
.endif
.endif
.if PACKED == 0 && VIEWER == 0
packed_start    = city_map              ; (not packed: unpack is assembled, the same size, but not called)
packed_end      = city_map
packed_title    = city_map              ; (nor is the title page shown)
PACK_HOME       = $a000
.endif
file_end                                ; (what the program file holds ends here)
