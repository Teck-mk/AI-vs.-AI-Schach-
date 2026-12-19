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
- By default both players use **Stockfish.js 19.0.2, full single-threaded build**. This is the strongest of the included browser builds and downloads approximately 94 MB. The Lite build (approximately 1.7 MB) can be selected before the first start for a much faster download.
- The engines communicate through the UCI protocol. Each turn uses go movetime with the time selected in the interface.
- **chess.js 1.4.0** validates every move and maintains the official position, repetition history, castling rights, en-passant rights, promotions, and game result.
- The interface displays the latest search depth, evaluation, nodes per second, principal variation, move list, and supports PGN export.

The two players are **independent instances of the same engine**, not two different chess programs. Their processes and search state are separate, but the engine's underlying playing algorithm is the same.

## Strength and the meaning of “perfect”

This program does **not** solve chess. No practical general-purpose chess engine can guarantee a perfect move in every possible position. Stockfish searches and evaluates a finite amount of the game tree, then plays its best move found within the available time and resources. Increasing the thinking time often improves the search, but does not turn it into a mathematical proof of perfect play.

The 30-second setting is the longest built-in time setting. The actual depth depends on the selected engine build, device, and position. For faster matches, choose Lite or a shorter time; for the strongest available analysis, choose Full and a longer thinking time.

## Network and browser requirements

The application fetches these pinned dependencies when needed:

- Stockfish.js 19.0.2 full or lite single-threaded worker and its matching WASM file from jsDelivr.
- chess.js 1.4.0 ESM module from jsDelivr.
- Lichess Syzygy tablebase HTTP API for supported endgame positions with seven or fewer pieces.

An internet connection is required the first time the dependencies are loaded. The browser may cache them for later visits. The two Stockfish workers each load their own WebAssembly instance.

Use a current browser with WebAssembly and Web Workers enabled.

## Project files

- index.html — application structure.
- styles.css — responsive visual design.
- app.js — chess state, two UCI engine workers, match loop, analysis, and PGN export.
- THIRD_PARTY_NOTICES.md — dependency and license information.

## Important limits

- This is standard chess only; Chess960 and other variants are not enabled.
- Both engines use one thread each. Hash is configured independently to 128 MB per engine in Full mode and 64 MB in Lite mode. Choose the build before the first start; changing it requires a page reload.
- The engines play automatically; there is no human-move mode.
- If the CDN or browser blocks the engine download, the match will not start. Check the browser console and network connection.
- Exact endgame probing requires a connection to the public Lichess tablebase service. If it is unavailable or returns an unknown result, the app falls back to Stockfish.
