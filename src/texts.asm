; SPDX-License-Identifier: GPL-2.0-or-later
; The texts of words.asm, packed, and the code that reads them. On Sleazeburg 64 it is part of the game: the code in
; the panel's (status.asm), and the texts wherever there is room. On Sleazeburg128, which has none to spare, all of
; it is in RAM bank 1 (bank1.asm puts the same sections there, one after the other).
;
; The game asks for a text through status.ask, which has the memory where the texts are in, and interrupts off:
;
;   said        X = a message: unpacked to msg_buf, and its time and scrolling started (status.say)
;   row         X = a text of row 2, by words.row_at: unpacked to the row (jobs.row2)
;   reason      X = why the player is down: the first line of the banner for it, where `to` points ...
;   line        ... and X = what either left there: the next line. X = 0 after the last (police.make_banner)
;
; What is the game's own (status.text and so on, and msg_buf) is where both banks see it.

texts           .block
to              = status.to             ; where a text goes, a zero page word

; ---------- what is asked for ----------
                .section tile_room1     ; (where there is room: main.asm)
; Message X.
said            jsr aim
                lda #<msg_buf
                sta status.text
                sta to
                lda #>msg_buf
                sta status.text + 1
                sta to + 1
                lda most,x
                sta status.most
                clc
                adc #40                 ; its length
                sta up_to
                lda #0                  ; how long it stays: frames_of, which for every message is 7 * its
                sta status.left + 1     ; length + 76 (a .cerror below)
                ldx #7
                lda #76
-               clc
                adc up_to
                bcc +
                inc status.left + 1
+               dex
                bne -
                sta status.left
                ldy #0                  ; (X = 0)
                jsr unpack_row
                lda #0                  ; and the message to be drawn
                sta status.offset
                lda #status.SCROLL_START + 1 ; (the same)
                sta status.scroll_wait
                lda #1
                sta status.redraw3
                rts
                .send
                .section gap_code
; Row 2's text X.
row             ldy #ROWS_AT
                jsr aim_at
                lda #<(status.PANEL + status.ROW2)
                sta to
                lda #>(status.PANEL + status.ROW2)
                sta to + 1
                lda rows,x
                sta up_to
                inx
                ldy #0
; unpack, and the row blank after the text (Y = 0): the texts are not padded to its width.
unpack_row      jsr unpack
                lda #' '
                bne +
-               sta (to),y
                iny
+               cpy #40
                bcc -
                rts
; A line of the banner's: where it starts in the band, where it ends, and its text. The next one follows it, if that
; starts past this one's end (the next reason's first starts before it); or fire's line, after an end's last and a 0.
reason          lda reason_at,x
                tax
line            ldy #LINES_AT
                jsr aim_at
                ldy lines,x
                lda lines + 1,x
                sta up_to
                inx
                inx
                jsr unpack
                lda lines,x
                bne +
                ldx #fire_line - lines
                rts
+               cmp up_to
                bcs +
                ldx #0
+               rts
                .send

; ---------- unpacking ----------
                .section gap_code
; Table entry X, or Y, of at_lo and at_hi is to be unpacked: where it waits, for unpack. X kept.
aim             txa
                tay
aim_at          lda at_lo,y
                sta get0 + 1
                sta get1 + 1
                sta get2 + 1
                lda at_hi,y
                sta get0 + 2
                sta get1 + 2
                sta get2 + 2
                rts
                .send
                .section status
; Unpack what aim aimed at, from its byte X, three bytes in to four codes, each a character or more, out to (to) + Y
; onwards, up to (to) + up_to (Y starts below it). X: the byte after the last read.
unpack
get0            lda $ffff,x             ; (the addresses are written above)
                inx
                sta first
                lsr                     ; its top six bits
                lsr
                jsr one_more
get1            lda $ffff,x
                inx
                sta second
                lsr first               ; the first's last two, then its top four
                ror
                lsr first
                ror
                lsr
                lsr
                jsr one_more
get2            lda $ffff,x
                inx
                sta first
                asl                     ; the second's last four, then its top two
                rol second
                asl
                rol second
                lda second
                and #63
                jsr one_more
                lda first               ; its last six
                and #63
                jsr one_more
                jmp unpack
unpacked        pla                     ; (one_more: out of unpack)
                pla
                rts
first           .byte 0                 ; (unpack's working)
second          .byte 0
up_to           .byte 0                 ; where the text ends
                .send
                .section gap_code
; A code more, in A: the letter it is, or its entry in SINGLES or RUNS, and of a run then the second as this does a
; code. It is made for the time, as the frame a message comes in has little: X is kept only round an entry, and
; nothing calls itself. The longest message takes about 60 raster lines.
one_more        cmp #words.SINGLE_CODE
                bcs entry
                adc #1                  ; (the carry is clear) a letter, from 1
                sta (to),y
                iny
count_out       cpy up_to
                bcs +
                rts
+               jmp unpacked
entry           stx keep_at + 1
                tax
                lda chars - words.SINGLE_CODE,x
                sta (to),y
                iny
                cpx #words.RUN_CODE
                lda run_then - words.RUN_CODE,x ; (nothing of use for a single)
keep_at         ldx #0
                bcs one_more
                bcc count_out           ; (a single)
                .enc "screen"
chars           .for single in words.SINGLES
                .byte single & 63
                .next
                .for run in words.RUNS
                .byte run[0] & 63
                .next
run_then        .for run in words.RUNS
                .byte words.code_of(run[1])
                .next

; ---------- the texts ----------
; Row 2's, each after its length.
rows            .for row_text in words.ROW_TEXTS
                .byte len(row_text)
                #words.packed row_text
                .next
                .cerror * - rows > 256 || * - rows != words.row_at(len(words.ROW_TEXTS)), "rows is read by X"
                .send
                .section io_more        ; (where there is room under the I/O area: main.asm)
; The banners' lines: where each starts and ends in the band, then its text. A reason's lines go down the band, and
; the next reason's first starts before its last ends (line).
reason_at                               ; where each reason's lines are
o               := 0
                .for i = 0, i < len(words.BAND_LINES), i += 1
                .byte o
                .for l in words.BAND_LINES[i]
o               := o + 2 + words.packed_len(l[0])
                .next
o               += i in words.ENDS ? 1 : 0
                .next
lines
ended           := 256
                .for i = 0, i < len(words.BAND_LINES), i += 1
r               := words.BAND_LINES[i]
                .cerror words.from_of(r[0]) >= ended, "a reason's first line starts before the last reason's ends"
                .for j = 0, j < len(r), j += 1
                .cerror j != 0 && words.from_of(r[j]) < ended, "a reason's lines go down the band"
                .byte words.from_of(r[j]), words.from_of(r[j]) + len(r[j][0])
                #words.packed r[j][0]
ended           := words.from_of(r[j]) + len(r[j][0])
                .next
                .if i in words.ENDS
                .byte 0                 ; (fire's line next)
                .endif
                .next
fire_line       .byte words.from_of(words.LAST_LINE), words.from_of(words.LAST_LINE) + len(words.LAST_LINE[0])
                #words.packed words.LAST_LINE[0]
                .byte 1                 ; (after the last line: a line that starts before it ends)
                .cerror * - lines > 256, format("%d over: ", * - lines - 256) .. "lines is read by X"
                .cerror fire_line - lines != o, "reason_at"
                .send
; The messages, by their numbers, in each place that has room for some. A new one's number goes in one of these lists;
; on Sleazeburg128 they are all together.
ALL             = C128 != 0 ? range(len(words.MESSAGES)) : ()
IO_TEXTS        = C128 != 0 ? ALL : (0, 1, 2, 3, 8, 9, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 28, 31, 32, 33, 34, 35, 36, 37, 38)
FONT_TEXTS      = C128 != 0 ? () : (4,)
MORE_TEXTS      = C128 != 0 ? () : (10, 26, 27, 29)
GAP_TEXTS       = C128 != 0 ? () : (6, 7, 39)
SAY_TEXTS       = C128 != 0 ? () : (5, 25, 30)
                .section io_text        ; (under the I/O area: main.asm)
texts_io        .bfor n in IO_TEXTS
at              #words.packed words.MESSAGES[n]
                .next
                .send
                .section heli_font      ; (in the font's blank characters 27-31: main.asm)
texts_font      .bfor n in FONT_TEXTS
at              #words.packed words.MESSAGES[n]
                .next
                .send
                .section io_more
texts_more      .bfor n in MORE_TEXTS
at              #words.packed words.MESSAGES[n]
                .next
                .send
                .section gap_code
texts_gap       .bfor n in GAP_TEXTS
at              #words.packed words.MESSAGES[n]
                .next
                .send
                .section say_more       ; (where there is room: waiting.asm)
texts_say       .bfor n in SAY_TEXTS
at              #words.packed words.MESSAGES[n]
                .next
                .send
PLACES          = ((IO_TEXTS, texts_io), (FONT_TEXTS, texts_font), (MORE_TEXTS, texts_more), (SAY_TEXTS, texts_say), (GAP_TEXTS, texts_gap))
text_of         .function n             ; where message n is (0: nowhere)
found           := 0
                .for place in PLACES
                .for k = 0, k < len(place[0]), k += 1
                .if place[0][k] == n
found           := place[1][k].at
                .endif
                .next
                .next
                .endf found
                .section status
at_lo           .for i = 0, i < len(words.MESSAGES), i += 1
                .cerror text_of(i) == 0, "a message with no place: put its number in one of the lists above"
                .byte <text_of(i)
                .next
                .byte <lines, <rows
at_hi           .for i = 0, i < len(words.MESSAGES), i += 1
                .byte >text_of(i)
                .next
                .byte >lines, >rows
LINES_AT        = len(words.MESSAGES)   ; (after the messages': the banner's lines, and row 2's texts)
ROWS_AT         = LINES_AT + 1
most                                    ; how far each can scroll (said works out how long it stays from it)
                .for i = 0, i < len(words.MESSAGES), i += 1
                .byte most_of(words.MESSAGES[i])
                .cerror frames_of(words.MESSAGES[i]) != len(words.MESSAGES[i]) * 7 + 76 || len(words.MESSAGES[i]) > 63, "said's 7 * length + 76 frames"
                .next
most_of         .function m             ; (less than 0, for one shorter than the row: nothing to scroll)
                .endf (len(m) - 40) & $ff
frames_of       .function m             ; 50 * max(4, 0.14 * its length + 1.5), and 1 for the frame it is said
                .endf (len(m) * 7 + 75 > 200 ? len(m) * 7 + 75 : 200) + 1     ; in, which counts it down too
                .send
                .enc "none"
                .bend
