# Notes for coding agents

Working agreements from the owner, for every agent session in this repository. Claude Code reads this file
through `CLAUDE.md`, Codex reads it directly.

- **Always merge when green.** Make every change on a branch and open a pull request. As soon as all of its
  checks pass, merge it (a merge commit) without asking first. Never merge a pull request with a failing or
  unfinished check, never push to `main`, and never get round a required check: if something fails, fix it on
  the branch and wait again, or say what is wrong.
- **The owner merges high-risk changes.** This is the one exception to the rule above. Before merging, run
  `tools/blast-radius origin/main...HEAD` on the branch. If it prints `high`, the change touches a guardrail
  (these notes, the agents' settings and hooks, the gates, CI, the `Makefile`); the paths are in
  `.blast-radius-critical`. Wait for its checks, say that it is ready, and leave the merge to the owner. Keep
  such a change in a pull request of its own.
- **A branch that falls behind `main`.** The ruleset here merges a branch only when it is up to date with `main`,
  and other sessions merge too, so a green pull request can still be refused. Then merge `main` into its branch
  (a merge commit), push, and wait for the checks again. Don't rebase and force-push.
- Every item in `docs/ROADMAP.md` has an issue here.
- The game's rules and look come from the browser game's design document, `specs/design.md` in
  mselin/gta-c64.
- **Stay in this repository.** Sessions on the Commodore 64 version make no code or spec changes in
  mselin/gta-c64: not the browser game, its tests, tools or CI, and not `specs/design.md`. Where the design
  document is unclear, wrong, or hard to follow on a C64, say so in an issue there, and the browser game's
  sessions change it.
  - The one exception the other way: when the owner asks, the browser game's sessions add short notes to
    `docs/ROADMAP.md` here on what changed in the browser game, with links. How the C64 version does it is for
    the sessions here to decide and to write down.
- **Checks.** `make check-fast` takes under a minute and needs no network: the tools' tests, and every build of the
  game that the tests make, the autopilot's and the title page's included, as each has its own room to run out
  of. A hook runs it before a session stops. `make test` runs the game in the emulator as well, about 25 minutes:
  run the tests of what a change touches before pushing it, and CI runs them all.
- **Gates.** A change may not add copied code (the assembly too), an export nobody uses or a function over the
  complexity limit in the `.mjs` files. Search for an existing helper before writing one. `make check-fast` runs
  the gates whose analyzer is installed, and CI runs them all. A suppression comment needs the owner's approval
  in `.gates/suppressions-approved`.
- Before editing a source file, a tool or a test, read `.claude/rules/source-style.md`; before editing a test,
  read `.claude/rules/tests.md` too. Claude Code loads these by itself; other agents follow this line.
