#!/usr/bin/env bash
# SPDX-License-Identifier: GPL-2.0-or-later
# Runs the game in VICE without a display and saves a screenshot of what it draws, build/screenshot-<name>.png.
#
#   tools/emulator-test.sh
#
# Three builds, each its own program: the normal one (start), one that the autopilot drives (autopilot) and one with
# the title page (title). It fails if a screen comes out blank, and checks no more than that: what the game does is
# tested in tests/e2e. tools/vice-lib.sh finds the ROMs and runs VICE.
set -euo pipefail
cd "$(dirname "$0")/.."
. tools/vice-lib.sh

# shot <name> <cycles to run> [extra assembler options...]
shot() {
  local name=$1 cycles=$2
  shift 2
  tools/build-game.sh "build/test-$name.prg" "build/test-$name-labels.txt" "$@"
  vice_shot "$name" "$cycles" "build/test-$name.prg"
}

shot start 40000000
shot autopilot 60000000 -D AUTOPILOT=1
shot title 20000000 -D TITLE=1
