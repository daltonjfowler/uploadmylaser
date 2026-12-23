# CLAUDE.md

Kid-safe Ruida laser sender. Read PLAN.md first. Hardware facts live in docs/HARDWARE.md. Treat
anything not marked verified there as a guess.

## Layout
- `shared/contracts.ts`: the TS contracts. **`container/app/models.py` mirrors them (pydantic,
  camelCase aliases). Change both together.**
- `src/worker.ts`: Worker: KV presets, phrase gate, teacher key, forwards to `LaserContainer`.
- `container/app/`: FastAPI. `geometry/` (svg/dxf/text import, placement, hatch, ordering),
  `ruida/` (swizzle, encoder, decoder), `pipeline.py` wires it together. `runner.py` runs each job in a
  worker process that is killed after 30 s, and importers share a point budget (`PointBudget`), because one
  container serves the whole school.
- `src/lockout.ts`: per-DEVICE wrong-try lockout on the class phrase and teacher key (`x-device-id` from
  `web/src/device.ts`, IP only when no valid id). 5 wrong in a row lock 5 s, doubling to 300 s; right answer
  clears; Cache API, falls open. No per-IP penalty, so a student cannot lock the teacher or the class out.
- Teacher accounts (Dalton 2026-10-30): `src/teachers.ts` (server) and `web/src/teacher-account.ts` + `.css`
  (teacher page) are the SAME files on all four uploadmy sites: change one, copy to all four. Each teacher picks
  their own password (start code first); only Dalton's account (`ACCOUNT_MANAGERS` in `src/teachers.ts`, plus the emergency shared key) may add or remove teachers or make start codes (Dalton 2026-11-13); accounts live in the shared `TEACHERS_KV` namespace, sessions are signed
  with this site's `TEACHER_SESSION_KEY` secret and sent as `x-teacher-key`. The old shared `TEACHER_KEY`(_2) secrets
  were deleted on 2026-11-12 (Dalton); sign-in is accounts only. To get in with no working account, put a
  `TEACHER_KEY` secret back for a moment, sign in with it as "Shared key", fix the account, then delete it again. Teacher changes are logged with the name (`logChange`, "Recent changes").
- `web/`: Vite multi-page (index, teacher/, display/). `serial-test.html` is dev-only and must stay
  OUT of the production build (it sends raw bytes to the laser). No framework. Keep the bundle small, since
  Chromebooks are slow. `workspace.ts` is the canvas, `main.ts` the app state, `shapes.ts` draws Box/Circle as SVG.
- Keeping a design (Dalton 2026-12-05): autosave goes to localStorage AND IndexedDB (newest `savedAt` wins),
  and both the IndexedDB copy and .uml files carry `kept` (`web/src/keep.ts`): the server's last drawing per part
  and each file's colour list, so a new tab with no class phrase still shows the real colours and layers.
- Snowflake maker (Dalton 2026-12-21): `web/src/snowflake.ts` (clipper-lib, loaded on first use) must cut out in
  ONE piece: every line at least `safeMinMm(material thickness)` wide (2 mm or the thickness), every branch
  starting inside its parent, gaps under ~1.2 mm filled, points rounded, clipper's needles/hooks dropped.
  `web/test/snowflake.test.mjs` checks pieces, thin parts (its own grid check, `thin-check.mjs`) and needles;
  `SNOW_FULL=1` runs every mix (740 cases, minutes). Run it after any change to the generator.
- Snowman maker and holiday/faith shapes (Dalton 2026-12-21): same one-piece rules. Shared clipper helpers live in
  `web/src/clip.ts`. `snowman.ts`: a face hole is only cut with `minMm` of snow all round it, else it is left off
  and the maker says so (`left`). `holidays.ts` draws the Shapes-library holiday and faith shapes, each safe at
  3.2 mm at its `insertMm`; the page loads the prebuilt `holiday-shapes.gen.ts` (no clipper at runtime). After
  changing `holidays.ts`, run `npm run shapes` (a test fails if the file is stale). Tests: `snowman.test.mjs`,
  `holidays.test.mjs` (`SNOW_FULL=1` for every snowman mix).
- Snowman and snowflake choices (Dalton 2026-12-22): new spec fields are optional (snowflake: `arms` 6/8/12,
  `angle`, `twigs`, `fork` tips; snowman: `pose`, `mouth`, `buttons`, `longNose`, Santa hat). Twigs grow on the arms
  between branches and on branches with room, never closer than 1.5 mm to a branch or the next arm's slice (Dalton:
  the first slider barely changed anything; crowded twigs merged into lumps). The cut carrot is a fat cone with
  ring marks: a thin even rod read as phallic. The snowman's `markD` is open Mark (red, `score`) lines where the carrot, scarf and hat sit on the snow (`clipLines`).
  `noseLook` (Dalton 2026-12-23) draws either carrot (cut or on an Engraved face) as Mark lines or filled Engraving;
  unset, it follows the face (Engraved face: engrave, else mark). The page's Face select resets it the same way.
  `dropHooks` also fills any doubling-back slit under 1.2 mm wide (clipper left them at arrow tips).
- Greek letters (2026-12-21): `GREEK_FONTS` / `GREEK_LETTERS` in `shared/contracts.ts`; the Α Β Γ buttons switch a
  font with no Greek to the first Greek font. `container/tests/test_fonts.py` checks every Greek font has every letter.
- A design is a list of **parts** (file or text). Each part's placement puts its **top-right corner** at
  (xMm, yMm) after scale/rotate. Files go as multipart `file0..fileN`, matched by `fileIndex`.

## Safety invariants (never break these)
1. Students never send power or speed. The Worker whitelists request fields and resolves the
   Material from KV.
2. `ruida/encoder.clamp_settings` clamps every layer to `absoluteMaxPowerPct` / `minSpeedMmS`.
   Don't bypass it.
3. STOP (`D8 01`, swizzled) is sent from the browser and must not depend on the network.
4. Banned materials (PVC, vinyl, …) are refused in `validateMaterials`.
5. Cut through always runs last, with all its passes (`RUN_ORDER` in `ruida/encoder.py`). Parts that are cut
   free can shift, so nothing may run after them.
6. `E8 00` deletes controller files, and `E8 00 00 00 ...` deletes **all** of them. The only code that may
   build it is `deleteOneFile` in `web/src/ruida/panel.ts`: one slot (never 0), used only by
   `LaserLink.sendToPanel` to replace a file with the same name, after re-reading that slot. The container
   never emits any `E8` command (`test_encoder_never_emits_file_commands`).
7. The browser never starts a job (Dalton, 2026-09-28). Send only loads it; students Frame and Start
   on the laser's panel. The controller keeps only the last file it got, so the app has no Frame
   button: a streamed frame file would replace the job and panel Start would re-run the frame.

## Ruida notes
- The RDC6445S uses swizzle magic 0x88. USB is an FTDI FT245R FIFO (VID 0403, PID 6001): no ACK, no
  checksum, baud ignored (per MeerK40t `usb_transport.py`). Verify on hardware.
- The encoder follows MeerK40t `rdjob.py` (MIT). When in doubt, diff against `test/golden/*.rd`
  with `python -m app.ruida.decoder`.
- Coordinates on the wire are µm from the machine home corner. The bed UI uses a top-left origin,
  and `to_machine()` flips axes per `MachineConfig.origin`.

## Commands
`npm run typecheck`, `npm run test:py`, `npm run dev` (Docker required), `npm run deploy`.

## Style
Match the existing code. Short comments only where the why isn't obvious. Student-facing error
strings are plain, friendly sentences.

## Code navigation: Serena (Dalton 2026-10-10)
Use the Serena MCP tools by default in this repo. Start with `activate_project` on this repo's root folder
(config in `.serena/project.yml`), then `get_symbols_overview` / `find_symbol` / `find_referencing_symbols`
to read, and `replace_symbol_body` / `replace_content` / `insert_*_symbol` to edit. Plain Read/Grep only for
non-code files or quick discovery.
