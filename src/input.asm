; SPDX-License-Identifier: GPL-2.0-or-later
; The joystick in port 2, which does everything in the game.
;
; read is called once a pass, at the main loop's `ready` (main.asm), and gives the pass its A: the player, or in the
; city viewer the window, moves by it. After an arrest or a death police.asm points that call at a routine of its own
; for a while. Nothing here remembers what was held before: who needs to know a fresh press does that (foot.update).
;
; With AUTOPILOT there is no joystick: read plays a fixed drive that ends standing still, so that an emulator test can
; compare a screenshot.

input           .block

; Out: A = JOY_ bits, set while held. X and Y kept.
read
.if AUTOPILOT != 0 && VIEWER != 0
                ; The city viewer: down and right at full speed, then stop. 160 frames at 4 pixels is 40 tiles
                ; each way.
                lda steps_left
                beq +
                dec steps_left
                lda #JOY_RIGHT | JOY_DOWN | JOY_FIRE
                rts
+               lda #0
                rts
steps_left      .byte 160
.elsif AUTOPILOT != 0
                ; The game: east along the street for two seconds, then brake to a stop.
                lda steps_left          ; (none left: 0)
                beq +
                dec steps_left
                cmp #61                 ; (60 or more left after this one)
                lda #JOY_UP
                bcs +
                lda #JOY_DOWN
+               rts
steps_left      .byte 160
.else
                lda CIA1_PORT_A
                eor #$ff                ; the port reads 0 for a closed switch
                and #JOY_UP | JOY_DOWN | JOY_LEFT | JOY_RIGHT | JOY_FIRE
                rts
.endif
                .bend
