# Third-party notices

## Stockfish.js 19.0.2

This application loads the lite single-threaded Stockfish.js 19.0.2 browser engine and its matching WebAssembly binary from jsDelivr at runtime. Stockfish.js is maintained by Nathan Rugg and is based on the Stockfish chess engine.

- Project: https://github.com/nmrugg/stockfish.js
- Package: https://www.npmjs.com/package/stockfish
- License: GNU General Public License v3.0 (GPL-3.0)

The Stockfish JavaScript and WebAssembly files are not vendored in this repository; they are fetched from the pinned package URL when the application starts.

## chess.js 1.4.0

This application uses chess.js for move validation and game-state management.

- Project: https://github.com/jhlywa/chess.js
- Package: https://www.npmjs.com/package/chess.js
- License: BSD 2-Clause License


## Lichess Syzygy tablebase service

For supported standard-chess endgames with seven or fewer pieces, the application may query the public Lichess tablebase HTTP API. The service provides Syzygy endgame lookup data; the application does not bundle or redistribute its server software or tablebase files.

- API documentation and implementation: https://github.com/lichess-org/lila-tablebase
- Endpoint: https://tablebase.lichess.ovh/standard
- Service software license: GNU Affero General Public License v3.0 or later (AGPL-3.0-or-later)
