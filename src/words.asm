; SPDX-License-Identifier: GPL-2.0-or-later
; What the game says: the panel's messages, row 2's texts and the lines of the banners, and how they are packed.
;
; This makes no bytes. The game (status.asm, which includes it) needs the numbers and places of the texts, and
; texts.asm, which has their bytes and the code that reads them, is on Sleazeburg128 assembled apart from the game, in
; RAM bank 1 (bank1.asm). So both have this.

words           .block
                .enc "screen"
; ---------- the panel's messages ----------
; In the order of their numbers, status.MSG_...; the last two are on Sleazeburg128 only.
MESSAGES        = ("fire: handbrake. standing still: get out", "stand by a car and press fire to get in", "the car is gone. swim for it. the warranty does not cover this.", "a stern letter is being drafted", "police dispatched. eventually.", "shoot first, paperwork never", "overtime has been approved", "the homeowners association has been notified", 'busted. your weapons are now evidence', "the cops know that cruiser. they do not know you.", "st. invoice hospital: ambulance ride (out of network)", "ambulance ride billed. the police kept your weapons", "officer: that is a sidewalk, not a shortcut.", "police: sidewalks are for pedestrians and parking tickets.", "the cops saw that. the pavement is not a lane.", "driving on the sidewalk. in front of the police. bold.", "paint & pray: new colour, same sins. -$200", "paint & pray: no cash, no absolution.", "radio: officer down. all units, all of them.", "siren on. traffic laws are now more of a suggestion.", "siren off. back to being a regular criminal.", "radio: foot pursuit. requesting backup.", "police helicopter overhead. smile, you are on the evening news.", "you wake up outside st. invoice hospital", 'deliver the "pizza". do not open the "pizza".', "bring the envelope to the drop. no, the other envelope.", "job done. +$0000 (undeclared)", "job botched. time is money and you have neither.", "flatten 3 skater dudes. the pavement thanks you.", "borrow the mayor's limo. bring it to the chop shop.", "nice limo. now the chop shop, before he notices.", "job botched. the limo is now a submarine.", "a streamer wants content: hold heat 2+ for 30 seconds.", "5 more skater dudes. they respawn faster than potholes.", "the mayor bought a new limo. you know what to do.", "find the numerology cult. no arrow: avenue 6 crosses street 7.", "6+7 = 13. +$0000. the cult of 6-7 welcomes you.", "your car is on fire. this is fine.", "job botched. the limo is now abstract art.", "blow up 3 cars. the insurance lobby sends regards.") .. (C128 != 0 ? ("flatten 3 e-scooter bros. the pavement thanks you.", "5 more scooter bros. they respawn faster than potholes.") : ())

; ---------- row 2: the job ----------
; The kill jobs' have their counts at jobs.COUNT_AT. The last two are their other names, on Sleazeburg128's modern
; (title-page.asm).
ROW_TEXTS       = ('no job. follow the arrow to a "j".', "pizza? sure.", "consulting fee", "skate or die        0/3", "gnarly audit        0/5", "executive transport", "going viral          0/30s", "asset relocation", "the cult of 6-7      -", "parking dispute     0/3") .. (C128 != 0 ? ("scooter season      0/3", "micromobility audit 0/5") : ())
NO_JOB          = 0                     ; their places in that
PIZZA           = 1
CONSULTING      = 2
SKATE           = 3
GNARLY          = 4
TRANSPORT       = 5
VIRAL           = 6
ASSETS          = 7
CULT            = 8
PARKING         = 9
SCOOTER         = 10
MICROMOBILITY   = 11
row_at          .function n             ; where text n starts in texts.rows, each after a byte for its length
at              := 0
                .for i = 0, i < n, i += 1
at              += 1 + packed_len(ROW_TEXTS[i])
                .next
                .endf at

; ---------- the banners' lines ----------
; The lines of the band, by reason (police.R_...): each its text and its row under the blank one, centred there.
BAND_LINES      = ((("you have the right to remain broke", 3),), (("boxed in. like your career prospects.", 3),), (("busted and broke", 0), ("no money. no bail. no lawyer.", 2), ("the system works. for somebody.", 3)), (("a pedestrian. in this economy?", 3),), (("resisting arrest. allegedly.", 3),), (("please step out of the stolen vehicle", 3),), (("your no-claims bonus is gone. so are you.", 3),), (("election purchased", 0), ("you are now mayor of sleazeburg.", 2), ("nothing will change. cheers.", 3)))
LAST_LINE       = ("fire: new game", 4)        ; (and after the two ends', this, which both share)
ENDS            = (2, 7)                ; the reasons that end the game (police.R_JAIL, R_WON): LAST_LINE comes after theirs
from_of         .function l                     ; where line l starts in the band
                .endf (l[1] + 1) * 40 + (40 - len(l[0])) / 2

; ---------- packed ----------
; Each text packed: six bits a code, four codes in three bytes (texts.unpack). 0-25 are the letters, then come
; the characters of SINGLES, and then the entries of RUNS, each a character and a character or run after it, so that
; " the " is two codes. It takes a quarter off the texts. The runs are those that saved most, found by trying them on
; the texts there are; one with no use left can make way for another. A character no text uses has no code, as each
; code is worth a run.
SINGLES         = (" ", '"', "$", "&", "'", "(", ")", "+", ",", "-", ".", "/", "0", "1", "2", "3", "5", "6", "7", ":", "=", "?")
RUNS            = (("o", "n"), ("t", "h"), ("i", "n"), ("r", "e"), (".", " "), ("e", " "), ("e", "r"), ("o", "u"), ("n", "o"), ("s", " "), ("t", " "), (" ", "th"), ("y", "ou"), (" ", "a"), ("s", "t"), ("e", "d"))
SINGLE_CODE     = 26                    ; the first's code ...
RUN_CODE        = SINGLE_CODE + len(SINGLES) ; ... and the first run's
                .cerror RUN_CODE + len(RUNS) != 64, "a single or a run for each code that is not a letter's"
code_of         .function chars         ; the code of a character, or of a run that RUNS has ($100, neither: packed)
c               := $100
                .if len(chars) == 1 && (chars & 63) > 0 && (chars & 63) < 27
c               := (chars & 63) - 1
                .endif
                .for j = 0, j < len(SINGLES), j += 1
                .if SINGLES[j] == chars
c               := SINGLE_CODE + j
                .endif
                .next
                .for j = 0, j < len(RUNS), j += 1
                .if RUNS[j][0] .. RUNS[j][1] == chars
c               := RUN_CODE + j
                .endif
                .next
                .endf c
codes_of        .function m             ; the codes of text m: from its start, the longest run each time
codes           := ()
i               := 0
                .while i < len(m)
n               := 1
                .for a_pair in RUNS
run             := a_pair[0] .. a_pair[1]
                .if len(run) > n && m[i:i + len(run)] == run
n               := len(run)
                .endif
                .next
codes           ..= (code_of(m[i:i + n]),)
i               += n
                .endwhile
                .endf codes
packed_len      .function m             ; the bytes a text takes
                .endf (len(codes_of(m)) * 3 + 3) / 4
packed          .macro m
codes           = words.codes_of(\m) .. (0, 0, 0)
                .cerror $100 in codes, "a character with no code: give it an entry in SINGLES"
                .for i = 0, i < len(codes) - 3, i += 4
                .byte codes[i] << 2 | codes[i + 1] >> 4
                .if i + 1 < len(codes) - 3
                .byte (codes[i + 1] & 15) << 4 | codes[i + 2] >> 2
                .endif
                .if i + 2 < len(codes) - 3
                .byte (codes[i + 2] & 3) << 6 | codes[i + 3]
                .endif
                .next
                .endm
                .enc "none"
                .bend
