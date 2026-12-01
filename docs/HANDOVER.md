# Handover: working state

The working state of whatever task is in hand, kept by the short-context workflow (`docs/HANDOVER-PROTOCOL.md`).
Rewrite sections in place; history belongs in git. The project's standing notes (the two games, the memory map,
the environment, the owner's working rules, open threads, don'ts) are in `docs/NOTES.md`; the plan is
`docs/ROADMAP.md`; the rules of the game are the browser game's `specs/design.md` in mselin/gta-c64. Working
agreements for every session are in `.claude/CLAUDE.md`. Never put secrets, tokens or anyone's private details
in it: it is committed and public.

## Task

The owner, 1 December 2026: "do #196, the late frames  Also add web emulator link to c128 version too", and,
given the choice for the link, "a, link to EmulatorJS's hosted copy". (#196 is done: PR 199, merged.)

## Plan

1. Check the disk starts as an emulator given it starts it. Check: an e2e test autostarts
   `build/sleazeburg128.d64` in x128 to the title picture in C128 mode. **Done** (`tests/e2e/c128.test.mjs`).
2. `site/c128/play.html`: EmulatorJS 4.2.3 from its CDN, core `c128`, the disk from beside it; a button on the
   Sleazeburg128 page; CI validates and publishes it. Check: html-validate passes, `tools/site.test.mjs` passes
   and fails on a `stable` path, a missing `EJS_pathtodata` or a missing copy. **Done.**
3. Docs: ROADMAP item (#200), NOTES, BROWSER.md "Sleazeburg128". **Done.**
4. `make test`, PR "Closes"-free (#200 stays open until the owner tries it), merge when green. **In progress**:
   `make test` passed; PR open, waiting for CI.
5. After the deploy: mselin.github.io and the profile README say Sleazeburg128 plays in the browser too.

## Established

- EmulatorJS 4.2.3's loader (`data/loader.js:14`) takes `window.EJS_pathtodata` or else its own script's
  *pathname*, so a page on our site must set it to the CDN folder. Its core fallback is
  `https://cdn.emulatorjs.org/${version}/data/cores/...` (`src/emulator.js:619`), so versioned paths exist.
- `EJS_core = 'c128'` maps to `vice_x128` (`src/emulator.js:35`). The touch pad shows when the device has touch.
- vice-libretro's defaults (`libretro/libretro-core.c`): PAL, port 2, 40 columns, autostart, a 1571 with true
  drive emulation; the RetroPad's B is fire, EmulatorJS's X key.
- Local VICE has no drive ROMs: with true drive emulation x128 waits at `$e3ba` with the BASIC banner. With
  `+drive8truedrive -virtualdev8` the disk autostarts to the title page (scratch `ejsauto/d64-virt.png`).
- The disk's one file is byte for byte the program the e2e test assembles.
- The browser game keeps settings in `localStorage` on mselin.github.io, the origin the play page shares.

## Changes

Branch `claude/confident-euler-70sqzi` from main 2e7050c, committed and pushed: `site/c128/play.html` (new),
`site/c128/index.html` (button, "In your browser"), `.github/workflows/build.yml` (validate and copy it),
`tools/site.test.mjs` (new), `tests/e2e/c128.test.mjs` (the disk autostarted), docs/NOTES.md (play page bullet,
open thread for #200 in place of the fixed #196, the ROM rule), docs/ROADMAP.md (#200), docs/BROWSER.md.
Issue #200 opened.

## Verification

- `node --test --test-name-pattern="the disk, autostarted" tests/e2e/c128.test.mjs`: passes.
- `node --test tools/site.test.mjs`: 5 pass; each of the three mutations above fails it.
- `npx html-validate@11.21.1` on the three pages: clean.
- `make test` on 1ed54af: tools 58 of 58, end-to-end 198 of 198 (exit 0).
- Not run in a browser: cdn.emulatorjs.org is 403 from here, and a Playwright run of EmulatorJS was refused.
  Not tried on a real C128.

## Dead ends

- Earlier tasks': `docs/NOTES.md`, Don't. Don't run EmulatorJS in Playwright here (refused) or add a CI browser
  test of it; the CDN is 403 from here. raw.githubusercontent.com 404s for vice-libretro and gh api is out of
  scope: a public `git clone` works. x128's `-exitscreenshot` captures the black VDC window: use the monitor.

## Next

Merge the PR when its checks pass. Then fetch mselin.github.io and mselin
(both have a stale origin/main), and in each change the Sleazeburg128 card/row (index.html:141, README.md:150) to
"Plays in the browser in EmulatorJS, or on a real C128." with a Play link to
`https://mselin.github.io/Sleazeburg64/c128/play.html`; PR, merge when green.

## Subagent files

None.
