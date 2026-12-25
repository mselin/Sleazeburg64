#!/usr/bin/env bash
# SPDX-License-Identifier: GPL-2.0-or-later
# Builds Sleazeburg128's program file (src/c128.asm) with RAM bank 1's part packed.
#
#   tools/build-c128.sh <program.prg> <labels.txt> [64tass options, such as -D GAME_FILE=...]
#
# As tools/build-game.sh, it assembles twice: once carrying that part alone, as it runs, from which
# tools/bitpack.mjs packs it (from BANK1_AT to bank1_top), and again carrying it packed (BANK1_PACKED=1).
# Everything but the packed part's own labels must be in the same place both times, and the last step checks that
# it is.
#
# The packed bytes are found in the program's own directory first, so builds in other directories never pick
# up another build's.
set -euo pipefail
cd "$(dirname "$0")/.."
out=$1 labels=$2
shift 2
flags=(--cbm-prg --ascii --quiet -Wall -Wno-implied-reg -I src -I build)
base=${out%.prg}
64tass "${flags[@]}" "$@" --labels "$base-unpacked-labels.txt" -o "$base-unpacked.prg" src/c128.asm
node tools/bitpack.mjs "$base-unpacked.prg" "$base-unpacked-labels.txt" "$base-bank1.bin" BANK1_AT bank1_top
64tass -I "$(dirname "$out")" "${flags[@]}" "$@" \
  -D BANK1_PACKED=1 -D "BANK1_PACK_FILE=\"$(basename "$base")-bank1.bin\"" --labels "$labels" -o "$out" src/c128.asm
same() { grep -v -E '^(bank1_end|BANK1_PA|PACK_BANK1)' "$1" | sort; }
if ! diff -q <(same "$base-unpacked-labels.txt") <(same "$labels") >/dev/null; then
  echo "build-c128: the packed build puts things in other places than the build that was packed" >&2
  diff <(same "$base-unpacked-labels.txt") <(same "$labels") | head >&2
  exit 1
fi
