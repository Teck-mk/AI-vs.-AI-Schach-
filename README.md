# AI vs AI — Chess Lab

A browser-based chess match in which two independent Stockfish workers play a complete game against each other.

## Run it

The project is a static website. No Node.js server, account, API key, or build step is required.

1. Open the repository's **Settings → Pages**.
2. Under **Build and deployment**, choose **Deploy from a branch**.
3. Select branch **main** and folder **/(root)**, then save.
4. Open the GitHub Pages URL shown on that settings page.

You can also serve the repository root with any static web server. Do not open index.html through a file:// URL: browser module imports and WebAssembly need an HTTP(S) origin.

## How the match works

- **ALPHA (White)** and **OMEGA (Black)** run in separate Web Workers. Each worker owns an independent Stockfish process and search state.
- Both players use **Stockfish.js 19.0.2, lite single-threaded build**. It is intentionally the small browser build, not the approximately 94 MB full-network build.
- The engines communicate through the UCI protocol. Each turn uses go movetime with the time selected in the interface.
- **chess.js 1.4.0** validates every move and maintains the official position, repetition history, castling rights, en-passant rights, promotions, and game result.
- The interface displays the latest search depth, evaluation, nodes per second, principal variation, move list, and supports PGN export.

The two players are **independent instances of the same engine**, not two different chess programs. Their processes and search state are separate, but the engine's underlying playing algorithm is the same.

## Strength and the meaning of “perfect”

This program does **not** solve chess. No practical general-purpose chess engine can guarantee a perfect move in every possible position. Stockfish searches and evaluates a finite amount of the game tree, then plays its best move found within the available time and resources. Increasing the thinking time often improves the search, but does not turn it into a mathematical proof of perfect play.

The 5-second setting is the strongest built-in time setting. The actual depth depends on the device and position. For a longer match, the 600 ms default is a practical balance between pace and analysis.

## Network and browser requirements

The application fetches these pinned dependencies when needed:

- Stockfish.js 19.0.2 lite single-threaded worker and its matching WASM file from jsDelivr.
- chess.js 1.4.0 ESM module from jsDelivr.

An internet connection is required the first time the dependencies are loaded. The browser may cache them for later visits. The two Stockfish workers each load their own WebAssembly instance.

Use a current browser with WebAssembly and Web Workers enabled.

## Project files

- index.html — application structure.
- styles.css — responsive visual design.
- app.js — chess state, two UCI engine workers, match loop, analysis, and PGN export.
- THIRD_PARTY_NOTICES.md — dependency and license information.

## Important limits

- This is standard chess only; Chess960 and other variants are not enabled.
- Both engines currently use one thread each. The Hash option is set independently to 96 MB per engine.
- The engines play automatically; there is no human-move mode.
- If the CDN or browser blocks the engine download, the match will not start. Check the browser console and network connection.
