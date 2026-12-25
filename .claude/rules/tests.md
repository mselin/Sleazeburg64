---
paths:
  - "tests/**"
  - "tools/**/*.test.mjs"
---

# Tests

- The end-to-end tests hold the real program to a model in JavaScript, frame by frame. The model follows the
  design document (`specs/design.md` in mselin/gta-c64), and where the C64 differs, `docs/ROADMAP.md`. It is
  worked out from those, not copied from the assembly.
- When the program and the model disagree, find out which of them is wrong before changing either. Never weaken an
  assertion or bend the model to make a test pass.
- A bug that got through gets a test that fails without the fix.
