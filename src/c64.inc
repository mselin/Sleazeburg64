; SPDX-License-Identifier: GPL-2.0-or-later
; Hardware addresses and colours.

CPU_PORT        = $01           ; memory configuration
MMU_CR          = $ff00         ; Sleazeburg128 (C128 = 1): the C128's memory configuration, in every one
MMU_LOAD_A      = $ff01         ; a write here, whatever is written, sets MMU_CR to preset A ($d501) ...
MMU_LOAD_B      = $ff02         ; ... here to preset B ($d502): set by the start (c128.asm) to $3e and $3f
MMU_LOAD_C      = $ff03         ; ... and here to preset C ($d503): $7e, RAM bank 1 with I/O (src/bank1.asm)
MMU_END         = $ff05         ; the first byte past the MMU's registers, which are at $ff00 in every one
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
VIC_CLOCK       = $d030         ; Sleazeburg128: the C128's 2 MHz (bit 0), only where the picture has nothing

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

; The two memory configurations the game runs in: RAM with the I/O area in (io_in), and all RAM (all_ram). On the
; C64 they are the processor port's $35 and $34, and A is left holding that. In Sleazeburg128 (C128 = 1) they
; are the MMU's $3e and $3f (RAM bank 0 everywhere, with or without I/O), loaded from its presets, and A goes
; through. Neither changes the flags on the C128; on the C64 they leave N and Z for A.
io_in           .macro
.if C128 != 0
                sta MMU_LOAD_A
.else
                lda #$35
                sta CPU_PORT
.endif
                .endm
all_ram         .macro
.if C128 != 0
                sta MMU_LOAD_B
.else
                lda #$34
                sta CPU_PORT
.endif
                .endm
