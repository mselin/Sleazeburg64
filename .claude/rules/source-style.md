---
paths:
  - "src/**"
  - "tools/**"
  - "tests/**"
---

# Source style

Judgment rules only. Anything the assembler or a gate can check is checked there.

## A module reads like a text

Literate style, in ordinary source files: the code is written for the person who reads it, in the order that
explains it. Nothing is tangled out of a document.

- A module opens with prose: what it is for, how it is called or run, the idea behind how it works, and what it
  leaves out on purpose. A reader who stops there knows whether to read on.
- The order is the order of the explanation. What the reader came for comes first, the routine called once a
  frame or the tool's main function, then what it needs, in the order it needs it.
- Each part starts with a heading line and a sentence or two on why it is there. The names say what it does.
- One idea to a module. A module that needs "and" to say what it is for is two modules.
- Where several modules make one thing, the entry module says in which order to read the others (`src/main.asm`
  for the game).

## In the assembly

- The order in a file is the order in memory within each `.section`, and code falls through from one routine into
  the next. So the explanation cannot always have its own order: where memory decided it, the module's opening
  says which routine to start from and where it goes on. Pieces in different sections can stand in any order: put
  them where they are explained.
- A routine's comment says what it takes and gives back (registers, flags, zero page), what it leaves alone when
  a caller counts on that, and which gate it needs, if any. Then why it works as it does.
- The cycles and bytes that a choice was made for are part of the why: write them down with the choice.
- A rewrite for the reader changes no byte: the programs before and after are the same, the test builds' too,
  and that is its test.

## The rest

- Names: descriptiveness proportional to scope. What other modules use is distinctive enough to search for.
  A short local or a `+` is fine.
- One home per kind of helper: the directories in `.gates/helper-dirs`. Search there before writing a new one.
- No comment that restates code. A comment says why: an invariant, a rejected alternative, an external
  constraint with a link. What happened in the past belongs in the commit, or in `docs/NOTES.md`.
