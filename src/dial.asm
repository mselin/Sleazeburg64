; SPDX-License-Identifier: GPL-2.0-or-later
; Sleazeburg128's half in RAM bank 0 (src/main.asm includes it in place of src/radio.asm when C128 is 1): what the
; game itself does for the parts that are in RAM bank 1 (src/bank1.asm), and the way over to them.
;
; First of all it is the car radio: stations of several tunes each (music/stations.txt), as the browser game's
; radio. In a car, R tunes to the next station, N to the station's next tune, and M turns the music off and on
; again. Each station remembers its tune, and a tune that has played its length (tools/radio.mjs tuneLength: whole
; rounds, at least a minute) goes on to the station's next. On foot, and with the music off, the tune holds where
; it is and lets its voices go, as Sleazeburg 64's does (src/radio.asm). It shares the SID with the game's sounds as
; that does, and the volume is the siren's. The keys, the interrupts and the colour of what the panel says are here;
; the dial, the tunes and their players, and the panel's text are in bank 1. tools/radio.mjs has a model of the two
; together (Radio128), which the tests hold them to.
;
; It plays in the bottom interrupt, in the border below the panel, at 2 MHz from the interrupt's start: the video
; chip reads nothing there, and the C128 can go at twice the speed (VIC_CLOCK). In a frame's order:
;
;   bottom   the bottom interrupt starts here: 2 MHz, then irq.asm's own
;   irq      irq.asm calls this at its end, in place of its own ack. It hands what was pressed to bank 1 through
;            bridge, which turns the dial with it and plays a frame of the tune
;   top      line TOP_LINE. The main loop has gone on at 2 MHz from the interrupt, through the border, to here;
;            this goes back to 1 MHz before the city's first bad line can come, and hands on to the interrupt
;            sprites.show_frame chose (#207)
;   frame    the end of the main loop: reads the keys
;
; Then come the game's halves of what modern difficulty adds, all of it bank 1's to decide: the driver assistance
; (drive, engine, fit, got, park), its emergency braking (emergency) and the car alarms' hazard lights (shade,
; show). The game calls each in place of a routine of its own, which it calls or goes on to in its turn. What the
; two halves share is in bytes that both banks see (src/c128.asm's common RAM).
;
; No zero page is used. The code is in the city's characters 120-183 (radio_code) and the page at $4400
; (radio_data), where Sleazeburg 64 has its radio, and the shared bytes are where there was room.

radio           .block
KEY_R           = $02                   ; (tools/radio.mjs KEY: port B, rows 2 and 4 together)
KEY_M           = $10
KEY_N           = $80
KEY_ROW         = $01                   ; (with them: idle's, for bank 1 to draw row 3)
F_PAUSED        = 1                     ; the flags src/bank1.asm reads (tools/radio.mjs PAUSED, BUSY; F_: 64tass
F_SIREN         = 2                     ; has no case, and honk is the goose)
F_HELI          = 4
F_HONK          = 8
                .cerror F_PAUSED != 1 || F_SIREN != 2, "irq counts on foot.on being F_PAUSED, and inx for F_SIREN"
TOP_LINE        = 40                    ; top's: 8 lines before the city's first bad line can be (48: 24 rows,
                                        ; fine scroll 0)

; ---------- the interrupts ----------
                .section radio_code
; The bottom interrupt's start (irq.asm's BOTTOM_IRQ): 2 MHz at once, as the border, to raster line 311 and on
; from 0, has no picture; then irq.asm's bottom, which calls irq.
bottom          pha
                lda #1
                sta VIC_CLOCK
                pla
                jmp FRAME_BOTTOM        ; (frame here is the dial's)

; The bottom interrupt, after the sprites (irq.asm's bottom; A, X and Y are saved).
irq             lda #<top               ; the next interrupt is top's, which hands on to the one show_frame chose
                sta $fffe
                lda #>top
                sta $ffff
                lda #TOP_LINE
                sta VIC_RASTER
                lda #1
                sta VIC_IRQ             ; (an interrupt due while this runs is late, not lost)
                ldx foot.on             ; the flags (X): held on foot (F_PAUSED: foot.on is 1; bank 1 holds it with
                                        ; the music off too) ...
                lda police.wail         ; ... and a voice for each of the game's sounds heard (src/radio-player.asm)
                ora police.tone
                beq +
                inx                     ; (F_SIREN: bit 1, still clear)
                inx
+               lda police.hook
                cmp #$4c                ; (a jmp: the helicopter is about)
                bne +
                txa
                ora #F_HELI
                tax
+
.if WITH_HONK
                lda honk.flap
                beq +
                txa
                ora #F_HONK
                tax
+
.endif
                lda request             ; what was pressed since (frame), and row 3 if idle wants it (A)
                ora draw
                ldy #0
                sty request
                sty draw
                jmp bridge              ; (which returns from here: still at 2 MHz, the main loop goes on at it to
                                        ; top)

; Line TOP_LINE, in the border above the city: 1 MHz again for the picture, then on to the interrupt
; sprites.show_frame chose for after the bottom one (the multiplexer's or the split's), whose address and line it
; wrote here: at once if that line is within two of this one's, or past.
top             pha
                lda #0
                sta VIC_CLOCK
                lda #1
                sta VIC_IRQ             ; (first: that one is then not lost if its line comes before rti)
                lda #0
next_lo         = * - 1
                sta $fffe
                lda #0
next_hi         = * - 1
                sta $ffff
                lda #0
next_line       = * - 1
                sta VIC_RASTER
                sec
                sbc #3
                cmp VIC_RASTER
                bcc +
                pla
                rti
+               pla                     ; (as it came in)
                jmp ($fffe)

; ---------- over to bank 1 ----------
; A frame of all that is in RAM bank 1 (src/bank1.asm), with A the keys pressed (KEY_*) and KEY_ROW, and X the
; flags; then off = 1 if the music is off, else 0 (bank 1's A), and back to irq's caller. The first instruction
; switches the bank it is read from, so the six bytes after it are never run here: they hold variables.
bridge          sta MMU_LOAD_C          ; RAM bank 1: the processor reads on there, `jsr entry` and `sta MMU_LOAD_A`
off             .byte 0                 ; 1: the music off (M; bank 1's)
keys            .byte 0                 ; KEY_*: down when frame last read them
request         .byte 0                 ; and pressed since irq last handed them to bank 1
row4            .byte 0                 ; (frame's)
draw            .byte 0                 ; KEY_ROW: idle's, for the next bottom interrupt
                .byte 0                 ; (free)
                .cerror * - bridge != 9, "bank 1's bridge returns to bank 0 at bridge + 9"
                sta off                 ; (back in bank 0: bank 1's, for idle)
                rts

; ---------- the keys ----------
; The end of the main loop (and of police.asm's downed): in a car, the keys pressed since it last looked; then
; a crime of bank 1's, if any.
frame           lda foot.on
                bne done
                php
                sei                     ; (no interrupt sees port A as outputs: police.asm's own_switch)
                lda #$ef                ; row 4: N and M
                sta CIA1_PORT_A
                lda #$ff
                sta CIA1_DDR_A
                lda CIA1_PORT_B
                and #KEY_N | KEY_M
                sta row4
                lda #$fb                ; row 2: R
                sta CIA1_PORT_A
                lda CIA1_PORT_B
                ldx #0
                stx CIA1_DDR_A          ; (port A back to inputs, for the joystick)
                and #KEY_R
                ora row4
                eor #KEY_R | KEY_M | KEY_N ; 1: down
                tay
                eor keys                ; changed
                sty keys
                and keys                ; and down: pressed
                ora request
                sta request
                plp
done            lda status.CAM_CRIME    ; a GAGGLE camera's crime (src/cams.asm), which calls the next police car at
                beq +                   ; once, as each does in the browser (its hurry; status.asm's boost, too)
                ldx #0                  ; (bank 1 writes another only once this is 0 again)
                stx status.CAM_CRIME
                stx police.chase_wait
                jsr status.add_heat
+               jmp main_loop

; ---------- what the panel says ----------
; The panel's row 3 with no message (status.asm's draw_row3): on foot or with the music off the election fund
; (status.asm), else RADIO, the station and what it plays, in light blue: bank 1 has the words, and writes them
; in the next bottom interrupt (src/bank1.asm's dial.row), its colour a frame after them as status.asm's are.
idle            lda foot.on
                ora off
                beq +
                jmp status.fund
+               lda #LIGHT_BLUE
                jsr status.row3_colour
                lda #KEY_ROW
                sta draw
                rts
                .send

; ---------- at the start ----------
                .section once_sq        ; (run once, at start, from where the multiplications' table goes: main.asm)
init            lda #8                  ; voices 2 and 3's pulse width $0800, for good, as the siren's (police.asm)
                sta SID + 10
                sta SID + 17
                lda #0
                sta SID + 9
                sta SID + 16
                ldx #assists_end - hold - 1 ; no driver assistance anywhere yet (after video.init, which fills where
                                        ; the bytes are with spaces)
-               sta hold,x
                dex
                bpl -
                lda #$80                ; (car.update has not run)
                sta fast
                rts
                .send

; ---------- the driver assistance ----------
; Modern's driver assistance (the design's "Cursed driver assistance"): anti-theft, which stops the car for
; good after a while, and lane assist, which now and then takes the wheel. These are the game's half; the rest
; is bank 1's (src/assist.asm), once a frame after the main loop's pass, at 2 MHz, which rolls each new car's,
; counts them down while the player drives, takes the wheel and says so in the panel. They share these bytes,
; in the common 8K at the bottom that both banks see (src/c128.asm), in the panel's screen where it is never
; shown.
                .virtual panel_end + 2  ; (after police.asm's rk, where video.init fills with spaces: init)
hold            .byte ?                 ; lane assist's hands on the wheel: the stick's LEFT and RIGHT held ...
flip            .byte ?                 ; ... and the one of them let go again: LEFT | RIGHT, then one: drive
fast            .byte ?                 ; car.fwd + 1 if car.update has run since bank 1 last looked, else $80
assist          .fill SLOTS             ; each traffic car's: 0 none; $7e, $7f (a police car) for bank 1 to roll;
                                        ; else 1 stopped for good, or the 32-frame steps until it is (bits 0-5),
                                        ; bit 6 emergency braking and bit 7 lane assist
car_assist      .byte ?                 ; and the player's car's (assist, the car taken: got, park)
assists_end
                .endv
                .cerror assists_end > status.PANEL, "the driver assistance's bytes reach the panel's rows"
                .cerror car_assist != assist + SLOTS, "bank 1 counts car_assist as the slot after the last"

                .section radio_code
; foot.update's car.update (C128): the stick, with lane assist's hands on it.
drive           ora hold
                eor flip
                jmp car.update

; car.update's engine (C128), its forward speed worked out: that, for lane assist and emergency braking (bank
; 1's src/brakes.asm, which looks the way the car goes from it), and anti-theft's stop, emergency braking's and
; its latch's. A car anti-theft has stopped has a throttle that does nothing, and down held while it goes forward
; faster than BRAKING: it brakes to a stop and never backs away.
engine          lda car.fwd
                sta speed_lo
                lda car.angle + 1
                sta look_dir
                lda car.fwd + 1
                sta fast
                lda car_assist
                and #$3f
                cmp #1
                beq immobile
                jmp emergency           ; (in radio_data)
immobile        lda #0
                sta car.thr
                lda car.fwd + 1
                bmi go
                bne down
                lda car.fwd
                cmp #BRAKING + 1
                bcc go
down            dec car.thr
go              jmp car.engine

; traffic.update's police.new_car (C128): and then car X's driver assistance, none on classic; on modern bank 1
; rolls it before anyone can take the car. A (the cruising speed) and X kept.
fit             jsr police.new_car
                pha
                lda #0
                ldy people.RIDER_COL    ; (the difficulty: title-page.asm)
                cpy #people.SCOOTER
                bne +
                lda police.cop,x
                ora police.patrol,x
                ora #$7e
+               sta assist,x
                pla
                rts

; take_io's end (C128): the car's driver assistance comes with it, and the panel's hint, but for a car anti-theft
; has stopped, whose message bank 1 shows (foot.hint's other half here). A car whose alarm sounds is the player's
; now (alarm_car), and whether it is a police car goes to bank 1 (car_cop).
got             lda police.stolen
                sta car_cop
                cpx alarm_car
                bne +
                lda #SLOTS
                sta alarm_car
+               lda assist,x
                sta car_assist
                and #$3f
                cmp #1
                beq +
                jmp foot.hint
+               sta status.car_shown    ; (A = 1)
                rts

; out_here's park (C128): the car left keeps its driver assistance as far as it has counted, and its alarm if it
; sounds. A = 0 after.
park            lda alarm_car
                cmp #SLOTS
                bne +
                stx alarm_car
+               lda car_assist
                sta assist,x
                jmp foot.park
                .send

; ---------- emergency braking ----------
                .section radio_data     ; (where there is room)
; Emergency braking (bank 1 has found something in the way and works out how hard): the forward speed less the
; brake, towards 0 and not past it, whatever the stick says; the drag as with the throttle the way that brakes
; (car.engine's drag: no coasting's). With no brake left, a crawl, the throttle off: the last rolls out.
emergency       lda way_on
                beq latched
                ldx brake_by
                bne +
                stx car.thr
                beq again
+               eor #$fe                ; the throttle against the way it goes (way_on 1 or $ff): $ff or 1
                sta car.thr
                bpl brake_back
                sec                     ; forward: nf = fwd - brake, at least 0
                lda car.fwd
                sbc brake_by
                sta car.nf
                lda car.fwd + 1
                sbc #0
                sta car.nf + 1
                bpl drag
                bmi stopped
brake_back      clc                     ; backwards: nf = fwd + brake, at most 0
                lda car.fwd
                adc brake_by
                sta car.nf
                lda car.fwd + 1
                adc #0
                sta car.nf + 1
                bmi drag
stopped         lda #0
                sta car.nf
                sta car.nf + 1
drag            jmp car.drag
; Stopped by it: the gas the way it stopped does nothing until it is let go of and pressed again (bank 1 says
; so, once: tell); the other way works at once.
latched         lda latch
                beq again
                lda car.thr
                beq released_it         ; let go ...
                eor latch
                bne released_it         ; ... or the other way
                lda released
                beq +
                lsr a                   ; pressed again (released is 1: 0)
                sta latch
                beq again
+               lda #1                  ; held on from the stop
                sta tell
                lsr a                   ; (0)
                sta car.thr
                beq again
released_it     lda #1
                sta released
again           jmp car.engine          ; (radio_code's go)
                .send

                .section top_low        ; (where there is room)
; Bytes bank 1 and the game share, in the common top 8K (src/c128.asm), as the image has them at start.
way_on          .byte 0                 ; emergency braking: 1 forward, $ff reversing, 0 off (bank 1's)
brake_by        .byte 0                 ; how hard: nf less this a frame (bank 1's)
latch           .byte 0                 ; after it: the way it stopped, its gas off (both banks')
released        .byte 0                 ; 1: and that gas let go of since (both banks')
tell            .byte 0                 ; 1: and held on, for bank 1 to say to let go of (the game's)
speed_lo        .byte 0                 ; car.fwd, low byte (fast is its high byte), and the direction it was
look_dir        .byte 0                 ; worked out for (car.angle + 1)
                .send

; ---------- the car alarms ----------
; Which car's it is (got and park keep that as the player changes cars), and its lights. Bank 1 does the rest
; (src/alarm.asm).
                .section car_extra      ; (past the MMU's registers, where top_low has no room: waiting.asm)
; Bytes bank 1 and the game share, in the common top 8K (src/c128.asm), as the image has them at start.
alarm_car       .byte $ff               ; the car whose alarm sounds: $ff none, SLOTS the player's, else its slot
car_cop         .byte 0                 ; 1: the player's car is a police car (police.stolen, got: for bank 1)
                .send

                .section radio_data
; Modern's car alarms: the hazard lights of the car whose alarm sounds (alarm_car), while bank 1 has them lit
; (src/alarm.asm's hazard, which draws them in HAZARD_FRAME for the way the car faces, and sets HAZARD_LIT).
; traffic.show's colour for car X (SHADE: water.shade's), and after it, at its place, the lights, over it
; (sprites.wrap). Y is the car's place in the list, and n is too, or a police car's bar after it (police.lit_hit).
shade           cpx alarm_car
                bne plain
                lda HAZARD_LIT
                beq plain
                stx traffic.t0
                ldx sprites.n
                lda sprites.u_y,y
                sta sprites.u_y + 1,x
                lda sprites.u_xl,y
                sta sprites.u_xl + 1,x
                lda sprites.u_xh,y
                sta sprites.u_xh + 1,x
                lda #HAZARD_SPRITE
                sta sprites.u_p + 1,x
                lda #YELLOW | $40
                sta sprites.u_c + 1,x
                inc sprites.n
                ldx traffic.t0
plain           jmp water.shade
; Sprite 0 for the next frame (SHOW_PLAYER: foot.show's), but for the player's car with its lights lit: then the
; car is listed, as a traffic car, and sprite 0, in front of every other, shows the lights. The frame before may
; have been the lights: for frames.late, a car's (once out of the car, the player's frame it was made from).
show            lda NEXT_SP
                cmp #HAZARD_SPRITE
                bne +
                lda #CAR_SPRITE
                sta NEXT_SP
+               jsr foot.show
                lda alarm_car
                cmp #SLOTS
                bne +
                lda HAZARD_LIT
                beq +
                ldx sprites.n
                lda NEXT_SY
                sta sprites.u_y,x
                lda NEXT_SX
                sta sprites.u_xl,x
                lda NEXT_SXH
                sta sprites.u_xh,x
                lda NEXT_SP
                sta sprites.u_p,x
                lda NEXT_SC
                sta sprites.u_c,x
                inc sprites.n
                lda #HAZARD_SPRITE
                sta NEXT_SP
                lda #YELLOW
                sta NEXT_SC
+               rts
; The list must hold the helicopter, every car and its bar, and the player's car or an alarmed car's lights.
                .cerror SLOTS <= 6 && 3 + 1 + 2 * SLOTS > MAX_SPRITES, "no room in the list for the hazard lights"
                .cerror HAZARD_SPRITE > 255, "the hazard lights' frame is too high for a sprite pointer"
                .cerror HAZARD_SPRITE >= CAR_SPRITE && HAZARD_SPRITE < CAR_SPRITE + 16, "the lights are a car's frame"
                .send
                .bend
