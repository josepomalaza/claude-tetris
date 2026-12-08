# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project

A Tetris-style falling-block game in vanilla JavaScript + HTML5 Canvas + CSS. No dependencies, no `package.json`, no build step, no test suite, no linter. User-facing text and the README are in Spanish; keep new UI strings in Spanish.

## Running

Open `index.html` directly in a browser (`start index.html` on Windows), or serve the folder statically:

```bash
python -m http.server 8000   # then open http://localhost:8000
```

There is nothing to build or test; verify changes by playing in the browser.

## Architecture

Three files: `index.html` (DOM + canvases + overlay), `style.css` (dark theme), and `game.js` (all logic, ~300 lines, `'use strict'`, global functions and module-level `let` state — no classes or modules).

Key concepts in `game.js`:

- **Cell values are color indices.** The board is a `ROWS × COLS` matrix of `0` (empty) or `1–8` (8 = the "tuerca" challenge piece, a 3×3 ring with an empty center). Each entry in `PIECES` is a square matrix whose non-zero cells already hold that piece's type number, so `merge()` copies shape values straight into the board and `drawBlock()` looks them up in `COLORS`. `PIECES[0]` and `COLORS[0]` are `null` placeholders so indices line up — keep the two arrays in sync when adding pieces.
- **Collision is the single source of truth** for movement: `collide(shape, x, y)` is used by left/right moves, gravity, soft/hard drop, rotation (`tryRotate` with simple horizontal kicks `[0,-1,1,-2,2]`), the ghost projection (`ghostY`), and game-over detection in `spawn()`. Cells above the board (`y < 0`) are allowed.
- **Piece lifecycle:** `lockPiece()` → `merge()` → `clearLines()` (updates lines/score/level/`dropInterval`) → `spawn()` (promotes `next` to `current`, draws the preview, calls `endGame()` if the new piece collides).
- **Loop:** `loop(ts)` runs on `requestAnimationFrame`, accumulates `dt` into `dropAccum`, and applies gravity when it reaches `dropInterval`, then redraws everything. Pause/game over work by cancelling `animId`; `togglePause()` resets `lastTime` before resuming so the elapsed pause time isn't counted. `init()` resets all state and is also the restart button handler.
- **HUD** (`score`/`lines`/`level` DOM elements) is updated explicitly via `updateHUD()`, not by the draw loop.

## Coupled values

- The `#board` canvas `width`/`height` in `index.html` must equal `COLS × BLOCK` by `ROWS × BLOCK` from `game.js` (currently 300×600). `#next-canvas` is 120×120, matching the 4×4 grid × 30px preview in `drawNext()`.
- The controls list in `index.html` and the controls table in `README.md` should match the `keydown` handler (which uses `e.code`: arrows, `KeyX`, `Space`, `KeyP`).
