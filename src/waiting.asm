; SPDX-License-Identifier: GPL-2.0-or-later
; What waits after the tiles in the program file: the city map, which stays where it is, and in the game the code and
; pictures that belong somewhere the file cannot reach.
;
; The file is loaded from $0801 up in one piece, but the game runs from all over the 64K: above the colour routines,
; under the KERNAL and the I/O area, in the stack page, in the parts of the screens that are never shown. So each such
; part is assembled for where it runs (.logical) and lies here where it waits, and start (main.asm: boot, raised)
; copies it to its place before video.init writes the colour routines over all of this. Each part ends in checks that
; it fits both places.
;
; main.asm includes this once, either as it is or, in a packed build, only for where everything will be: there the
; file carries it packed, and start unpacks it to here first.
;
; What to know before moving a part. The modules are included from here, or put pieces in a .section that is laid
; down here, so this file decides the order of that code in memory. And the parts wait in an order that goes with the
; order start copies them in (raised): a part that waits on past HIGH_CODE, or whose last page is copied over the
; start of another, has to be copied before what goes there. Those parts say so.
;
; In the order they wait:
;
;   the map, and after it the code that stays there (gap_code); in a music build the tune
;   high_image     HIGH_CODE, above the colour routines: Big Honk, the player on foot, pieces of others
;   more_image     MORE_CODE, after the screen copies: the water, pieces of others
;   top_image      TOP_CODE, the top of memory: the traffic, pieces of others
;   extra_image    EXTRA_CODE, under the KERNAL: video, the status panel, the passers-by
;   people_image   the passers-by's frames, then pairs_image, the table of turned bytes
;   panel_image    a page in the panel's screen, then stack_image, a smaller place
;   once_sq_image  what start runs once
;   more_io_image  under the I/O area, then late_image, the end of EXTRA_CODE's
;   heli_frames    the helicopter's frames, then rows_image, code for screen A's hidden rows

; ---------- the map ----------
; One tile number per tile, row by row, but each row only once: most streets have the same row of tiles as others, and
; the rows are found through video.row_lo and row_hi, which video.asm makes from MAP_ROWS. So a row is not
; MAP_SIZE after the one above it: whoever goes down the map looks each row up.
MAP_BYTES       = binary(CITY_MAP_FILE)
first_like      .function r             ; the first row that is the same as row r
row             := 0
                .while MAP_BYTES[row * MAP_SIZE:(row + 1) * MAP_SIZE] != MAP_BYTES[r * MAP_SIZE:(r + 1) * MAP_SIZE]
row             += 1
                .endwhile
                .endf row
rows_at         := []
city_map
                .for map_row := 0, map_row < MAP_SIZE, map_row += 1
                .if first_like(map_row) == map_row
rows_at         ..= [*]
                .text MAP_BYTES[map_row * MAP_SIZE:(map_row + 1) * MAP_SIZE]
                .else
rows_at         ..= [rows_at[first_like(map_row)]]
                .endif
                .next
MAP_ROWS        = rows_at               ; where each row is
map_end
; ---------- the code after the map ----------
; Up to the first colour routine, where it is in the program file already: nothing copies it. (The colour routines,
; which video.init writes, take the rest of the room, up to HIGH_CODE.)
.if VIEWER == 0
                .dsection gap_code
gap_end
                .cerror gap_end > video.COLOUR_11, format("%d over: ", gap_end - video.COLOUR_11) .. "the code after the map runs into the first colour routine"
.endif
.if MUSIC != 0
; ---------- a music build: the tune ----------
; The tune waits here and is copied to the address it was written for when the program starts. Padded with
; zeroes to a whole page, because the copy works in pages.
tune_data       .binary "tune-ingame.bin"
                .fill tune.PAGES * 256 - ingame_size, 0
                .cerror * > ingame_load, "the program has run into where the tune plays from"
.endif
.if VIEWER == 0
; ---------- the code that runs from higher up ----------
; Above the colour routines (HIGH_CODE), after the screen copies (MORE_CODE), at the top of memory (TOP_CODE) and
; under the KERNAL (EXTRA_CODE). Lower down, the video chip needs what room there is for sprites: it sees only the
; first 16K.
high_image
                .logical HIGH_CODE
.if HONK != 0
                .include "honk.asm"
.endif
                .include "foot.asm"
                .dsection police_high
                .dsection people_high
high_end
                .endlogical
more_image
                .logical MORE_CODE
                .include "water.asm"
                .dsection video_more
                .dsection car_more
                .dsection pickups_more
                .dsection heli_more
                .dsection people_more
                .dsection say_more
more_end
                .endlogical
top_image
                .logical TOP_CODE
                .include "traffic.asm"
                .dsection top_low       ; (where there is room: the passers-by's jaywalking filled EXTRA_CODE)
.if C128 != 0                           ; Sleazeburg128: the MMU's registers are at $ff00-$ff04 in every
top_gap                                 ; (top_low's room is from here to MMU_CR, and car_extra's from top_end)
                .cerror * > MMU_CR, format("%d over: ", * - MMU_CR) .. "the code at TOP_CODE runs into the MMU"
                .fill MMU_END - *       ; configuration; start copies the code up to $ff00 and from MMU_END
.endif
                .dsection car_extra     ; (the same)
top_end
                .endlogical
extra_image
                .logical EXTRA_CODE
                .include "video.asm"    ; (up here to leave room for the passers-by's frames lower down)
                .include "status.asm"
                .include "people.asm"
                .include "damage.asm"   ; (after video.asm: its tables in gap_code want a page of their own)
                .dsection status
                .dsection police_extra
extra_end
                .endlogical
; ---------- the passers-by's frames, and the turned bytes ----------
people_image    .binary "people.bin"    ; the passers-by's frames, copied to PEOPLE_FRAMES at start
pairs_image                             ; bytes with their four pixel pairs turned round, copied to PAIRS_BACK
.for i = 0, i < 256, i += 1             ; at start (frames.pairs_back)
                .byte (i & 3) << 6 | (i & 12) << 2 | (i & 48) >> 2 | i >> 6
.next
                .cerror PEOPLE_FRAMES + size(people_image) > PLAYER_BUFFERS, "the passers-by's frames reach the player's"
                .cerror PEOPLE_FRAMES + (size(people_image) + 255) / 256 * 256 > PLAYER_FRAMES, "copying them up reaches the player's"
; ---------- the small places for code ----------
; Code for the panel's screen (PANEL_CODE): in its rows 0-20, never shown, after the variables. A page, copied
; down at start before video.init clears the rest of that screen.
panel_image
                .logical PANEL_CODE
                .dsection panel_code
panel_end
                .endlogical
                .cerror panel_end > PANEL_CLEAR, "the code in the panel's screen is more than a page"
                .cerror PANEL_CLEAR > PANEL_SCREEN + ROWS * 40, "video.init would not clear all the panel's rows"
                .cerror PANEL_CLEAR + PANEL_CLEARED > $0800, "video.init would clear where the BASIC line was"
; One more place for code, copied there at start, as the panel's is (main.asm, lay_down), by the byte: the stack
; page but its top STACK_KEPT bytes (the stack goes 16 deep at most, measured 27 November 2026).
; Where the BASIC line was, up to the car's frames, is not another: a lit police car's frame is made there.
STACK_KEPT      = 64
stack_image
                .logical $0100
                .dsection stack_code
stack_end
                .endlogical
                .cerror stack_end > $0200 - STACK_KEPT, "the code in the stack page reaches the stack"
; How many pages start copies of each, and that each fits where it goes.
HIGH_PAGES      = (high_end - HIGH_CODE + 255) / 256
MORE_PAGES      = (more_end - MORE_CODE + 255) / 256
TOP_PAGES       = C128 != 0 ? (MMU_CR - TOP_CODE) / 256 : (top_end - TOP_CODE + 255) / 256
EXTRA_PAGES     = (extra_end - EXTRA_CODE + 255) / 256
                .cerror HIGH_CODE < video.COLOUR_END, "HIGH_CODE is in a colour routine"
                .cerror high_end > SQUARES_START, format("%d over: ", high_end - SQUARES_START) .. "the code at HIGH_CODE runs into the table"
                                        ; (the rest of its last page is copied over the multiplications' table's
                                        ; place too, before car.init makes the table)
                .cerror top_end > $fffa, format("%d over: ", top_end - $fffa) .. "the code at TOP_CODE runs into the interrupt vectors"
                .cerror MORE_CODE < video.COPIES + 9 * video.COPY_SIZE, "MORE_CODE is in the screen copies"
                .cerror more_end > $d000, format("%d over: ", more_end - $d000) .. "the code at MORE_CODE runs into the I/O area"
                .cerror EXTRA_CODE + EXTRA_PAGES * 256 > TOP_CODE, "the code at EXTRA_CODE runs into TOP_CODE"
; ---------- what start runs once ----------
; What start runs once, from where the multiplications' table goes, which car.init makes last of all (video.init
; and the routines only it calls, and the other inits but those in the once places of main.asm).
once_sq_image
                .logical SQUARES_START
                .dsection once_sq
once_sq_end
                .endlogical
ONCE_SQ_PAGES   = (once_sq_end - SQUARES_START + 255) / 256
                .cerror once_sq_end > SQUARES_HI + 512, "what start runs once runs past the multiplications' table"
                .cerror SQUARES_START + ONCE_SQ_PAGES * 256 > MORE_CODE, "copying up what start runs once reaches MORE_CODE"
wait_end                                ; (up to HIGH_CODE: the room left, which docs/NOTES.md counts from here)
                .cerror * > HIGH_CODE, format("%d over: ", * - HIGH_CODE) .. "what waits after the map reaches where it is copied to"
; ---------- what must be copied up first ----------
; The rest of the code under the I/O area waits last, as it may run on past HIGH_CODE: start copies it up first.
more_io_image
                .logical IO_MORE
                .dsection io_more
more_io_end
                .endlogical
                .cerror more_io_end > IO_LATE, format("%d over: ", more_io_end - IO_LATE) .. "the rest of the code under the I/O area runs into io_late"
MORE_IO_PAGES   = (more_io_end - IO_MORE + 255) / 256
; The end of the code at EXTRA_CODE (extra_late) waits after it, for the same reason: start copies it up
; after the rest of EXTRA_CODE's, whose last page runs over it, and before HIGH_CODE's and TOP_CODE's, which
; its own last page runs over.
late_image
                .logical extra_end
                .dsection extra_late
late_end
                .endlogical
LATE_PAGES      = (late_end - extra_end + 255) / 256
                .cerror late_end > TOP_CODE, format("%d over: ", late_end - TOP_CODE) .. "the end of the code at EXTRA_CODE runs into TOP_CODE"
                .cerror extra_end + LATE_PAGES * 256 > COPY_END, "copying it up reaches the interrupt vectors"
; ---------- the helicopter's frames, and some of its code ----------
; The helicopter's frames (heli.asm), copied down at start in two pages: the first four to $0300 (pointers 12-15),
; and from the second on to $0700, so that the fifth lands at $07c0 (pointer 31: the panel's screen's row 24,
; never shown, and its sprite pointers, which nothing reads). The panel's page and video.init write over the rest.
; tests/e2e/heli-model.mjs reads the five from this file, by the label and the bits.
heli_frames
; rotor +
                .byte %00000000, %00000000, %00000000
                .byte %00000000, %00001000, %00000000
                .byte %00000000, %00001000, %00000000
                .byte %00000000, %00001000, %00000000
                .byte %00000000, %00001000, %00000000
                .byte %00000000, %00001000, %00000000
                .byte %00000000, %00001000, %00000000
                .byte %00000000, %00001000, %00000000
                .byte %00000000, %00001000, %00000000
                .byte %00000000, %00001000, %00000000
                .byte %00011111, %11111111, %11111100
                .byte %00000000, %00001000, %00000000
                .byte %00000000, %00001000, %00000000
                .byte %00000000, %00001000, %00000000
                .byte %00000000, %00001000, %00000000
                .byte %00000000, %00001000, %00000000
                .byte %00000000, %00001000, %00000000
                .byte %00000000, %00001000, %00000000
                .byte %00000000, %00001000, %00000000
                .byte %00000000, %00001000, %00000000
                .byte %00000000, %00000000, %00000000
                .byte 0
; rotor x
                .byte %00000000, %00000000, %00000000
                .byte %00010000, %00000000, %00000100
                .byte %00001000, %00000000, %00001000
                .byte %00000100, %00000000, %00010000
                .byte %00000010, %00000000, %00100000
                .byte %00000001, %00000000, %01000000
                .byte %00000000, %10000000, %10000000
                .byte %00000000, %01000001, %00000000
                .byte %00000000, %00100010, %00000000
                .byte %00000000, %00010100, %00000000
                .byte %00000000, %00001000, %00000000
                .byte %00000000, %00010100, %00000000
                .byte %00000000, %00100010, %00000000
                .byte %00000000, %01000001, %00000000
                .byte %00000000, %10000000, %10000000
                .byte %00000001, %00000000, %01000000
                .byte %00000010, %00000000, %00100000
                .byte %00000100, %00000000, %00010000
                .byte %00001000, %00000000, %00001000
                .byte %00010000, %00000000, %00000100
                .byte %00000000, %00000000, %00000000
                .byte 0
; body E
                .byte %00000000, %00000000, %00000000
                .byte %00000000, %00000000, %00000000
                .byte %00000000, %00000000, %00000000
                .byte %00000000, %00000000, %00000000
                .byte %00000000, %00000000, %00000000
                .byte %00000000, %00000000, %00000000
                .byte %00000000, %00001010, %10000000
                .byte %00000000, %00001010, %10100000
                .byte %00001000, %00001010, %10010000
                .byte %00001010, %10101010, %10010000
                .byte %00001010, %10101010, %10010000
                .byte %00001000, %00001010, %10010000
                .byte %00000000, %00001010, %10100000
                .byte %00000000, %00001010, %10000000
                .byte %00000000, %00000000, %00000000
                .byte %00000000, %00000000, %00000000
                .byte %00000000, %00000000, %00000000
                .byte %00000000, %00000000, %00000000
                .byte %00000000, %00000000, %00000000
                .byte %00000000, %00000000, %00000000
                .byte %00000000, %00000000, %00000000
                .byte 0
; body W
                .byte %00000000, %00000000, %00000000
                .byte %00000000, %00000000, %00000000
                .byte %00000000, %00000000, %00000000
                .byte %00000000, %00000000, %00000000
                .byte %00000000, %00000000, %00000000
                .byte %00000000, %00000000, %00000000
                .byte %00000010, %10100000, %00000000
                .byte %00001010, %10100000, %00000000
                .byte %00000110, %10100000, %00100000
                .byte %00000110, %10101010, %10100000
                .byte %00000110, %10101010, %10100000
                .byte %00000110, %10100000, %00100000
                .byte %00001010, %10100000, %00000000
                .byte %00000010, %10100000, %00000000
                .byte %00000000, %00000000, %00000000
                .byte %00000000, %00000000, %00000000
                .byte %00000000, %00000000, %00000000
                .byte %00000000, %00000000, %00000000
                .byte %00000000, %00000000, %00000000
                .byte %00000000, %00000000, %00000000
                .byte %00000000, %00000000, %00000000
                .byte 0
; body N
                .byte %00000000, %00000000, %00000000
                .byte %00000000, %00000000, %00000000
                .byte %00000000, %00101000, %00000000
                .byte %00000000, %10010110, %00000000
                .byte %00000000, %10010110, %00000000
                .byte %00000000, %10101010, %00000000
                .byte %00000000, %10101010, %00000000
                .byte %00000000, %10101010, %00000000
                .byte %00000000, %10101010, %00000000
                .byte %00000000, %00101000, %00000000
                .byte %00000000, %00101000, %00000000
                .byte %00000000, %00101000, %00000000
                .byte %00000000, %00101000, %00000000
                .byte %00000000, %00101000, %00000000
                .byte %00000000, %00101000, %00000000
                .byte %00000000, %00101000, %00000000
                .byte %00000000, %10101010, %00000000
                .byte %00000000, %10101010, %00000000
                .byte %00000000, %00000000, %00000000
                .byte %00000000, %00000000, %00000000
                .byte %00000000, %00000000, %00000000
                .byte 0
                .cerror * - heli_frames != 5 * 64, "the helicopter's frames are not five"
; Some of the helicopter's code, for screen A's rows 21-24, which video.init leaves alone (the panel hides them):
; start copies a page from here there, once the panel's messages, which wait there, are up (main.asm). The rest
; of the page lands on screen B's first rows, which video.init draws, and screen A's sprite pointers.
rows_image
                .logical heli.ROWS_A
                .dsection heli_a
rows_end
                .endlogical
                .cerror rows_end > SCREEN_A + $3f8, "the helicopter's code runs into screen A's sprite pointers"
.endif
program_end
