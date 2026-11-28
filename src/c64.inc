; SPDX-License-Identifier: GPL-2.0-or-later
; Hardware addresses and colours.

CPU_PORT        = $01           ; memory configuration
SCREEN          = $0400         ; 40x25 character codes
COLOUR_RAM      = $d800         ; 40x25 colour nybbles

SPRITE_X        = $d000         ; sprite 0's position: x low 8 bits, y; x bit 8 of all eight in $d010
SPRITE_Y        = $d001
SPRITE_X_HIGH   = $d010
SPRITE_ON       = $d015
SPRITE_EXPAND_Y = $d017
SPRITE_BEHIND   = $d01b
SPRITE_MC       = $d01c
SPRITE_EXPAND_X = $d01d
SPRITE_MULTI1   = $d025         ; multicolour sprites: the colour of pixel pairs 01, shared by all eight
SPRITE_MULTI2   = $d026         ; and of pairs 11 (pairs 10 are each sprite's own colour)
SPRITE_COLOUR   = $d027         ; sprite 0's colour
VIC_CTRL1       = $d011         ; vertical scroll, 25 rows, screen on, raster bit 8
VIC_RASTER      = $d012
VIC_CTRL2       = $d016         ; horizontal scroll, 40 columns, multicolour
VIC_MEMORY      = $d018         ; where the screen and character set are
VIC_IRQ         = $d019         ; which video interrupts have happened; write 1s to acknowledge them
VIC_IRQ_MASK    = $d01a         ; which video interrupts are on: bit 0 is the raster line
VIC_BORDER      = $d020
VIC_BACKGROUND  = $d021
VIC_MULTI1      = $d022         ; shared multicolour 1
VIC_MULTI2      = $d023         ; shared multicolour 2

SID             = $d400         ; 25 write-only sound registers

CIA1_PORT_A     = $dc00         ; joystick port 2 (and the keyboard's rows, as outputs)
CIA1_PORT_B     = $dc01         ; the keyboard's columns (and joystick port 1)
CIA1_DDR_A      = $dc02         ; port A's directions: 0 (all in) but for a keyboard scan
CIA1_IRQ        = $dc0d
CIA2_PORT_A     = $dd00         ; bits 0-1 choose the VIC bank
CIA2_IRQ        = $dd0d

BLACK = 0
WHITE = 1
RED = 2
CYAN = 3
PURPLE = 4
GREEN = 5
BLUE = 6
YELLOW = 7
ORANGE = 8
BROWN = 9
LIGHT_RED = 10
DARK_GREY = 11
GREY = 12
LIGHT_GREEN = 13
LIGHT_BLUE = 14
LIGHT_GREY = 15

JOY_UP = 1
JOY_DOWN = 2
JOY_LEFT = 4
JOY_RIGHT = 8
JOY_FIRE = 16
