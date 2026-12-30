; SPDX-License-Identifier: GPL-2.0-or-later
; Unpacking tools/pack.mjs's tokens, which that file describes. The game (main.asm, unpack) and the loader
; (loader.asm) both do it, and neither is in memory while the other runs, so each has this macro's code of its own.
;
; Unpacks from src to dst, zero page words that both move on. ref is a third, for its use, and Y must be 0. Whoever
; uses it has get, A = the next byte from src, and put, A to the next at dst. It goes on after its end.
unpack_tokens   .macro
next            jsr get
                cmp #$ff
                beq at_end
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
at_end
                .endm
