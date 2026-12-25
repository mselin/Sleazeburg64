# Sleazeburg 64 for the Commodore 64.
#
#   make            build build/sleazeburg64.prg, and build/sleazeburg64.d64: a disk with a loader that shows
#                   the title picture while it loads the game (needs VICE's c1541)
#   make run        build and start it in VICE (needs VICE with C64 ROMs installed)
#   make test       check the tools, run the end-to-end tests in a headless emulator, and keep screenshots
#   make e2e        only the end-to-end tests
#   make clean
#
# The checks, which the agents' hooks in tools/hooks, CI and people all run:
#
#   make check-fast            no network, no emulator: the tools' tests, every build of the game and the gates
#                              whose analyzer is installed. What a session has to pass before it stops
#   make check-builds          the builds alone, the tests' own included: does each still fit?
#   make lint-file FILE=path   the quick check for one file, run after each edit
#   make check-shell check-kit shellcheck on the hooks and tools, and their tests
#   make gates-all             every gate; one whose analyzer is missing fails
#   make gates-tools           install the analyzers, as CI does
#
# Music test builds, which play a tune that is not ours and are not in this repository. They are fetched
# from HVSC into .cache/ and the programs are not for publishing: see music/README.md.
#
#   make music      build build/sleazeburg64-music.prg (title screen with a tune, then the game)
#                   and build/sleazeburg64-ingame.prg (the game it starts, which has no room for a tune)
#   make test-music run both in a headless emulator: screenshots, and recordings to check they make sound
#
# Sleazeburg128, the game for the Commodore 128 in C128 mode (src/c128.asm):
#
#   make c128       build build/sleazeburg128.prg (RUN"SLEAZEBURG 128" on a C128) and build/sleazeburg128.d64
#   make test-c128  only its end-to-end tests (tests/e2e/c128.test.mjs, radio128.test.mjs, riders128.test.mjs,
#                   assist128.test.mjs, cams128.test.mjs), in a headless x128; the C128's ROMs are fetched into .cache/ as the C64's
#                   are (tests/e2e/vice.mjs). make e2e runs them too.

ASM      ?= 64tass
NODE     ?= node
VICE     ?= x64sc
PRG       = build/sleazeburg64.prg
MUSIC_PRG = build/sleazeburg64-music.prg
INGAME_PRG = build/sleazeburg64-ingame.prg
ASSETS    = build/chars.bin build/tiles.bin build/map.bin build/bar.bin build/hazard.bin \
            build/chars128.bin build/tiles128.bin build/map128.bin build/cams128.bin \
            build/cams128-sight.bin
TITLE_PIC = build/title.bin
DISK      = build/sleazeburg64.d64
C128_PRG  = build/sleazeburg128.prg
C128_GAME = build/sleazeburg128-game.prg
C128_DISK = build/sleazeburg128.d64
C128_PIC  = build/title128.bin
SONG      = build/song-sunset.inc
RADIO     = build/radio-tune.inc
RADIO128  = build/radio128-bank1.inc build/radio128-dial.inc
LOADER    = build/loader.prg
SOURCES   = $(wildcard src/*.asm src/*.inc)
ASMFLAGS  = --cbm-prg --ascii --quiet -Wall -Wno-implied-reg -I src -I build
# Extra -D options, for example: make DEFS="-D START_X=40 -D START_Y=60"
DEFS     ?=

all: $(PRG) $(DISK)

$(ASSETS) &: tools/assets.mjs tools/city.mjs tools/font.mjs tools/cams.mjs
	$(NODE) tools/assets.mjs build

# The title page's picture (src/title-page.asm): the browser game's, made a C64 multicolour bitmap, packed,
# with its tune's credit at the top.
$(TITLE_PIC): assets/title-sunset.png music/sunset.txt tools/picture.mjs tools/pack.mjs tools/font.mjs tools/tune.mjs
	$(NODE) tools/picture.mjs $< $@ '' '' '' music/sunset.txt

$(C128_PIC): assets/title-sunset.png music/sunset.txt tools/picture.mjs tools/logo128.mjs tools/pack.mjs tools/font.mjs tools/tune.mjs
	$(NODE) tools/picture.mjs $< $@ '' '' c128 music/sunset.txt

# Tunes of our own (music/*.txt), for src/player.asm: the title page's is song-sunset.inc.
build/song-%.inc: music/%.txt tools/tune.mjs
	$(NODE) tools/tune.mjs $< $@

# The car radio's (src/radio.asm), for its own small player.
$(RADIO): music/neon-mile.txt tools/radio.mjs tools/tune.mjs
	$(NODE) tools/radio.mjs $< $@

# Sleazeburg128's radio: its stations and their tunes (src/bank1.asm, src/dial.asm).
$(RADIO128) &: music/stations.txt music/*.txt tools/radio.mjs tools/tune.mjs
	$(NODE) tools/radio.mjs --c128 $< $(RADIO128)

build/loading.bin: assets/title-sunset.png tools/picture.mjs tools/pack.mjs tools/font.mjs
	$(NODE) tools/picture.mjs $< $@ '' LOADING

# The disk: the loader first, which LOAD"*",8,1 takes, then the game, which it loads by name.
$(LOADER): src/loader.asm src/c64.inc build/loading.bin $(PRG)
	$(ASM) $(ASMFLAGS) -o $@ src/loader.asm
	@ls -l $@

$(DISK): $(LOADER) $(PRG)
	rm -f $@
	c1541 -silent -format "sleazeburg 64,sb" d64 $@ -write $(LOADER) "sleazeburg 64" -write $(PRG) "game" >/dev/null
	@ls -l $@

disk: $(DISK)

# The game as it is shipped starts with the title page.
$(PRG): $(SOURCES) $(ASSETS) $(TITLE_PIC) $(SONG) $(RADIO) tools/pack.mjs tools/build-game.sh
	tools/build-game.sh $@ build/labels.txt -D TITLE=1 -D WAKE=1 $(DEFS)
	@ls -l $@

build/tune-%.bin build/tune-%.inc &: tools/sid.mjs tools/font.mjs music/tunes.json
	$(NODE) tools/sid.mjs $* build

$(INGAME_PRG): $(SOURCES) $(ASSETS) $(RADIO) tools/pack.mjs tools/build-game.sh
	tools/build-game.sh $@ build/labels-ingame.txt $(DEFS)
	@ls -l $@

$(MUSIC_PRG): $(SOURCES) $(INGAME_PRG) build/tune-title.bin
	$(ASM) $(ASMFLAGS) $(DEFS) -o $@ src/title.asm
	@ls -l $@

music: $(MUSIC_PRG) $(INGAME_PRG)

test-music: music
	tools/music-test.sh

# Sleazeburg128: the game built for the C128 (C128=1), behind a BASIC 7 line and a mover (src/c128.asm).
$(C128_GAME): $(SOURCES) $(ASSETS) $(C128_PIC) $(SONG) $(RADIO) $(RADIO128) tools/pack.mjs tools/build-game.sh
	tools/build-game.sh $@ build/labels128.txt -D TITLE=1 -D C128=1 -D WAKE=1 $(DEFS)

$(C128_PRG): src/c128.asm src/bank1.asm src/assist.asm src/alarm.asm src/brakes.asm src/cams.asm src/radio-player.asm \
		src/c64.inc $(C128_GAME) $(RADIO128) build/map128.bin build/tiles128.bin build/hazard.bin build/cams128.bin \
		build/cams128-sight.bin tools/pack.mjs tools/bitpack.mjs tools/build-c128.sh
	tools/build-c128.sh $@ build/sleazeburg128-labels.txt
	@ls -l $@

$(C128_DISK): $(C128_PRG)
	rm -f $@
	c1541 -silent -format "sleazeburg 128,sb" d64 $@ -write $(C128_PRG) "sleazeburg 128" >/dev/null
	@ls -l $@

c128: $(C128_PRG) $(C128_DISK)

test-c128: $(ASSETS) $(SONG) $(RADIO) $(RADIO128) c128
	$(NODE) --test --test-concurrency=1 tests/e2e/c128.test.mjs tests/e2e/radio128.test.mjs tests/e2e/riders128.test.mjs \
		tests/e2e/assist128.test.mjs tests/e2e/cams128.test.mjs

run: $(PRG)
	$(VICE) -autostartprgmode 1 -joydev2 1 $(PRG)

# One emulator at a time: xvfb-run cannot reliably pick displays for several started at once.
e2e: $(ASSETS) $(SONG) $(RADIO) $(RADIO128)
	$(NODE) --test --test-concurrency=1 "tests/e2e/*.test.mjs"

test: $(ASSETS) $(TITLE_PIC) $(SONG) $(RADIO) $(RADIO128)
	$(NODE) --test "tools/*.test.mjs"
	$(MAKE) e2e
	tools/emulator-test.sh

clean:
	rm -rf build

.PHONY: all run test e2e clean music test-music disk c128 test-c128

SHELL_SCRIPTS := tools/hooks/lib.sh tools/hooks/lint-changed.sh tools/hooks/stop-check.sh \
	tools/gates/run tools/gates/introduced tools/gates/lib.sh \
	tools/blast-radius tools/hotspots tools/lint-file tools/test-kit

.PHONY: check-fast check-builds check-shell check-kit check-tools gates-tools lint-file

# The gates come last: the Stop hook hands an agent the end of this output.
check-fast: check-tools check-builds
	@tools/gates/run fast

check-tools: $(TITLE_PIC)
	$(NODE) --test "tools/*.test.mjs"

# The test builds have less room than the game: a change can fit the game and not the autopilot.
check-builds: $(ASSETS) $(TITLE_PIC) $(SONG) $(RADIO) $(RADIO128)
	@if ! command -v $(ASM) >/dev/null; then echo "check-builds: $(ASM) not found, skipped (CI builds them)"; else \
	  set -e; $(MAKE) --no-print-directory $(PRG) $(C128_PRG) >/dev/null; \
	  for test_build in AUTOPILOT TITLE; do \
	    tools/build-game.sh build/check-$$test_build.prg build/check-$$test_build-labels.txt -D $$test_build=1; \
	  done; echo "check-builds: every build fits"; fi

check-shell:
	shellcheck -x $(SHELL_SCRIPTS)

check-kit:
	tools/test-kit -q

# The analyzers behind the gates, at the versions they were tested with. Nothing installs them
# in a session: CI runs this, and so can a person.
gates-tools:
	npm install --global jscpd@5.4.4 fallow@4.0.1

# FILE comes from the environment, where make puts it, and not through make's own expansion.
lint-file:
	@tools/lint-file "$$FILE"

# gates, gates-all and gates-report.
include tools/gates/gates.mk
