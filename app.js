import { Chess } from "https://cdn.jsdelivr.net/npm/chess.js@1.4.0/dist/esm/chess.min.js";

const STOCKFISH_VERSION = "19.0.2";
const ENGINE_BASE = "https://cdn.jsdelivr.net/npm/stockfish@" + STOCKFISH_VERSION + "/";
const ENGINE_FILES = { lite: "stockfish-19-lite-single.js", full: "stockfish-19-single.js" };
const FILES = "abcdefgh";
const PIECES = {
  w: { k: "♔", q: "♕", r: "♖", b: "♗", n: "♘", p: "♙" },
  b: { k: "♚", q: "♛", r: "♜", b: "♝", n: "♞", p: "♟" }
};

const $ = (id) => document.getElementById(id);
const ui = {
  board: $("board"),
  turnTag: $("turnTag"),
  gameStatus: $("gameStatus"),
  statusLine: $("statusLine"),
  statusIndicator: $("statusIndicator"),
  moveCount: $("moveCount"),
  moveList: $("moveList"),
  startButton: $("startButton"),
  startLabel: $("startLabel"),
  pauseButton: $("pauseButton"),
  resetButton: $("resetButton"),
  flipButton: $("flipButton"),
  exportButton: $("exportButton"),
  thinkTime: $("thinkTime"),
  engineBuild: $("engineBuild"),
  pace: $("pace"),
  engineStatus: $("engineStatus"),
  whiteState: $("whiteState"),
  blackState: $("blackState"),
  whiteEval: $("whiteEval"),
  blackEval: $("blackEval"),
  whiteDepth: $("whiteDepth"),
  blackDepth: $("blackDepth"),
  whiteNodes: $("whiteNodes"),
  blackNodes: $("blackNodes"),
  whitePV: $("whitePV"),
  blackPV: $("blackPV"),
  whiteProgress: $("whiteProgress"),
  blackProgress: $("blackProgress"),
  whiteProgressText: $("whiteProgressText"),
  blackProgressText: $("blackProgressText")
};

const game = new Chess();
game.setHeader("Event", "AI vs AI Chess Lab");
game.setHeader("Site", "GitHub Pages");
game.setHeader("White", "ALPHA - Stockfish 19 Full");
game.setHeader("Black", "OMEGA - Stockfish 19 Full");

let engines = null;
let enginePromise = null;
let engineBlobUrl = null;
let isRunning = false;
let isLoading = false;
let isFlipped = false;
let runToken = 0;
let currentEngine = null;
let activeColor = null;
let loopPromise = null;
let lastAnalysis = { w: null, b: null };
let animationPending = false;
let lastTablebaseQueryAt = 0;

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (char) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[char]);
}

function formatCompact(value) {
  if (!Number.isFinite(value)) return "—";
  return new Intl.NumberFormat("de-DE", {
    notation: "compact",
    maximumFractionDigits: 1
  }).format(value);
}

function parseInfo(line) {
  const info = {};
  let match = line.match(/\bdepth\s+(\d+)/);
  if (match) info.depth = Number(match[1]);
  match = line.match(/\bnodes\s+(\d+)/);
  if (match) info.nodes = Number(match[1]);
  match = line.match(/\bnps\s+(\d+)/);
  if (match) info.nps = Number(match[1]);
  match = line.match(/\btime\s+(\d+)/);
  if (match) info.time = Number(match[1]);
  match = line.match(/\bscore\s+(cp|mate)\s+(-?\d+)/);
  if (match) info.score = { type: match[1], value: Number(match[2]) };
  match = line.match(/\bpv\s+(.+)$/);
  if (match) info.pv = match[1].trim();
  return info;
}

class StockfishController {
  constructor(worker) {
    this.worker = worker;
    this.waiters = new Map();
    this.searchResolve = null;
    this.searchReject = null;
    this.searchTimer = null;
    this.onInfo = null;
    this.worker.addEventListener("message", (event) => this.handleMessage(event.data));
    this.worker.addEventListener("error", (event) => this.handleError(event));
  }

  handleMessage(raw) {
    const lines = String(raw).split(/\r?\n/);
    for (const line of lines) {
      const message = line.trim();
      if (!message) continue;

      if (message === "uciok" || message === "readyok") {
        const waiter = this.waiters.get(message);
        if (waiter) {
          clearTimeout(waiter.timer);
          this.waiters.delete(message);
          waiter.resolve();
        }
      }

      if (message.startsWith("info ")) {
        const info = parseInfo(message);
        if (this.onInfo && Object.keys(info).length) this.onInfo(info);
      }

      if (message.startsWith("bestmove ")) {
        const bestMove = message.split(/\s+/)[1] || "(none)";
        if (this.searchResolve) {
          clearTimeout(this.searchTimer);
          const resolve = this.searchResolve;
          this.searchResolve = null;
          this.searchReject = null;
          resolve(bestMove);
        }
      }

      if (message.startsWith("Error") || message.startsWith("error")) {
        console.warn("Stockfish:", message);
      }
    }
  }

  handleError(event) {
    const error = new Error(event.message || "Der Engine-Worker ist abgestürzt.");
    for (const waiter of this.waiters.values()) {
      clearTimeout(waiter.timer);
      waiter.reject(error);
    }
    this.waiters.clear();
    if (this.searchReject) {
      clearTimeout(this.searchTimer);
      const reject = this.searchReject;
      this.searchResolve = null;
      this.searchReject = null;
      reject(error);
    }
  }

  waitFor(message, timeoutMs) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.waiters.delete(message);
        reject(new Error("Zeitüberschreitung beim Initialisieren der Engine (" + message + ")."));
      }, timeoutMs || 30000);
      this.waiters.set(message, { resolve, reject, timer });
    });
  }

  async initialize(hashSize) {
    const uciReady = this.waitFor("uciok", 45000);
    this.worker.postMessage("uci");
    await uciReady;

    this.worker.postMessage("setoption name Threads value 1");
    this.worker.postMessage("setoption name Hash value " + hashSize);
    this.worker.postMessage("setoption name MultiPV value 1");
    this.worker.postMessage("setoption name Skill Level value 20");
    this.worker.postMessage("setoption name UCI_LimitStrength value false");

    const engineReady = this.waitFor("readyok", 45000);
    this.worker.postMessage("isready");
    await engineReady;
    this.worker.postMessage("ucinewgame");
    const newGameReady = this.waitFor("readyok", 45000);
    this.worker.postMessage("isready");
    await newGameReady;
  }

  search(fen, moveTimeMs, onInfo) {
    if (this.searchResolve) {
      return Promise.reject(new Error("Diese Engine führt bereits eine Suche aus."));
    }
    this.onInfo = onInfo || null;

    return new Promise((resolve, reject) => {
      this.searchResolve = resolve;
      this.searchReject = reject;
      this.searchTimer = setTimeout(() => {
        this.worker.postMessage("stop");
        const failure = new Error("Die Engine hat nicht rechtzeitig geantwortet.");
        this.searchResolve = null;
        this.searchReject = null;
        reject(failure);
      }, moveTimeMs + 20000);

      this.worker.postMessage("position fen " + fen);
      this.worker.postMessage("go movetime " + moveTimeMs);
    });
  }

  stop() {
    if (this.searchResolve) this.worker.postMessage("stop");
  }

  terminate() {
    clearTimeout(this.searchTimer);
    this.worker.terminate();
  }
}

async function ensureEngines() {
  if (engines) return engines;
  if (!enginePromise) {
    enginePromise = (async () => {
      ui.engineStatus.textContent = "Stockfish 19 wird geladen …";
      const selectedBuild = ui.engineBuild.value;
      const engineScript = ENGINE_BASE + ENGINE_FILES[selectedBuild];
      const buildLabel = selectedBuild === "full" ? "Full" : "Lite";
      const hashSize = selectedBuild === "full" ? 128 : 64;
      const response = await fetch(engineScript, { cache: "force-cache" });
      if (!response.ok) {
        throw new Error("Stockfish konnte nicht geladen werden (HTTP " + response.status + ").");
      }
      const source = await response.text();
      if (!source || source.length < 1000) throw new Error("Die Engine-Datei ist unvollständig.");

      const bootstrap = 'var Module = { locateFile: function(path) { return "' + ENGINE_BASE + '" + path; } };\n';
      const blob = new Blob([bootstrap, source], { type: "text/javascript" });
      engineBlobUrl = URL.createObjectURL(blob);

      const whiteWorker = new Worker(engineBlobUrl);
      const blackWorker = new Worker(engineBlobUrl);
      engines = {
        w: new StockfishController(whiteWorker),
        b: new StockfishController(blackWorker)
      };

      game.setHeader("White", "ALPHA - Stockfish 19 " + buildLabel);
      game.setHeader("Black", "OMEGA - Stockfish 19 " + buildLabel);
      ui.engineStatus.textContent = "Initialisierung von ALPHA und OMEGA · " + buildLabel + " …";
      await Promise.all([engines.w.initialize(hashSize), engines.b.initialize(hashSize)]);
      ui.engineStatus.textContent = "Beide Stockfish-19-" + buildLabel + "-Engines sind einsatzbereit."; 
      return engines;
    })().catch((error) => {
      if (engines) {
        engines.w.terminate();
        engines.b.terminate();
      }
      engines = null;
      enginePromise = null;
      if (engineBlobUrl) {
        URL.revokeObjectURL(engineBlobUrl);
        engineBlobUrl = null;
      }
      throw error;
    });
  }
  return enginePromise;
}

function renderBoard() {
  const matrix = game.board();
  const history = game.history({ verbose: true });
  const lastMove = history.length ? history[history.length - 1] : null;
  let checkedKing = null;

  if (game.isCheck()) {
    for (let row = 0; row < 8; row += 1) {
      for (let col = 0; col < 8; col += 1) {
        const piece = matrix[row][col];
        if (piece && piece.type === "k" && piece.color === game.turn()) {
          checkedKing = FILES[col] + String(8 - row);
        }
      }
    }
  }

  ui.board.replaceChildren();
  for (let visualRow = 0; visualRow < 8; visualRow += 1) {
    const sourceRow = isFlipped ? 7 - visualRow : visualRow;
    for (let visualCol = 0; visualCol < 8; visualCol += 1) {
      const sourceCol = isFlipped ? 7 - visualCol : visualCol;
      const rank = 8 - sourceRow;
      const file = FILES[sourceCol];
      const squareName = file + String(rank);
      const piece = matrix[sourceRow][sourceCol];
      const square = document.createElement("div");
      const light = (sourceCol + rank) % 2 === 0;

      square.className = "square " + (light ? "light" : "dark");
      if (lastMove && (lastMove.from === squareName || lastMove.to === squareName)) {
        square.classList.add("last-move");
      }
      if (checkedKing === squareName) square.classList.add("in-check");
      square.setAttribute("aria-label", squareName);

      if (piece) {
        const glyph = document.createElement("span");
        glyph.className = "piece " + (piece.color === "w" ? "white-piece" : "black-piece");
        glyph.textContent = PIECES[piece.color][piece.type];
        square.appendChild(glyph);
      }
      ui.board.appendChild(square);
    }
  }
}

function renderMoveHistory() {
  const history = game.history({ verbose: true });
  ui.moveList.replaceChildren();
  if (!history.length) {
    const empty = document.createElement("div");
    empty.className = "empty-history";
    empty.textContent = "Die Partie hat noch nicht begonnen.";
    ui.moveList.appendChild(empty);
    return;
  }

  for (let index = 0; index < history.length; index += 2) {
    const white = history[index];
    const black = history[index + 1];
    const row = document.createElement("div");
    row.className = "move-row";

    const number = document.createElement("span");
    number.className = "move-number";
    number.textContent = String(Math.floor(index / 2) + 1).padStart(2, "0");

    const whiteCell = document.createElement("span");
    whiteCell.className = "move-cell" + (index === history.length - 1 ? " latest" : "");
    whiteCell.textContent = white ? white.san : "—";

    const blackCell = document.createElement("span");
    blackCell.className = "move-cell" + (index + 1 === history.length - 1 ? " latest" : "");
    blackCell.textContent = black ? black.san : "—";

    row.append(number, whiteCell, blackCell);
    ui.moveList.appendChild(row);
  }
  ui.moveList.scrollTop = ui.moveList.scrollHeight;
}

function gameResultText() {
  if (game.isCheckmate()) return (game.turn() === "w" ? "OMEGA" : "ALPHA") + " gewinnt durch Schachmatt.";
  if (game.isStalemate()) return "Remis durch Patt.";
  if (typeof game.isThreefoldRepetition === "function" && game.isThreefoldRepetition()) return "Remis durch dreifache Stellungswiederholung.";
  if (typeof game.isDrawByFiftyMoves === "function" && game.isDrawByFiftyMoves()) return "Remis durch die 50-Züge-Regel.";
  if (game.isInsufficientMaterial()) return "Remis wegen unzureichenden Materials.";
  return "Partie beendet.";
}

function updateStatus() {
  const history = game.history();
  ui.moveCount.textContent = String(Math.ceil(history.length / 2)).padStart(2, "0");
  ui.exportButton.disabled = history.length === 0;

  ui.statusIndicator.className = "status-indicator";
  if (game.isGameOver()) {
    ui.gameStatus.textContent = gameResultText();
    ui.statusLine.textContent = "Das Duell ist beendet. Starte eine neue Partie für eine Revanche.";
    ui.turnTag.textContent = "MATCH FINISHED";
    ui.statusIndicator.classList.add("is-ended");
    ui.whiteState.textContent = "FINISHED";
    ui.blackState.textContent = "FINISHED";
    ui.whiteState.className = "player-state done";
    ui.blackState.className = "player-state done";
  } else if (isRunning) {
    const name = activeColor === "w" ? "ALPHA" : "OMEGA";
    const colorName = activeColor === "w" ? "WEISS" : "SCHWARZ";
    ui.gameStatus.textContent = name + " analysiert die Stellung";
    ui.statusLine.textContent = colorName + " ist am Zug · Engine-Suche läuft.";
    ui.turnTag.textContent = colorName + " TO MOVE";
    ui.statusIndicator.classList.add("is-thinking");
    ui.whiteState.textContent = activeColor === "w" ? "THINKING" : "READY";
    ui.blackState.textContent = activeColor === "b" ? "THINKING" : "READY";
    ui.whiteState.className = "player-state" + (activeColor === "w" ? " active" : "");
    ui.blackState.className = "player-state" + (activeColor === "b" ? " active" : "");
  } else if (history.length > 0) {
    ui.gameStatus.textContent = "Partie pausiert";
    ui.statusLine.textContent = "Die aktuelle Stellung bleibt erhalten. Du kannst fortsetzen.";
    ui.turnTag.textContent = "PAUSED";
    ui.statusIndicator.classList.add("is-paused");
    ui.whiteState.textContent = "PAUSED";
    ui.blackState.textContent = "PAUSED";
    ui.whiteState.className = "player-state";
    ui.blackState.className = "player-state";
  } else {
    ui.gameStatus.textContent = "Bereit für die Partie";
    ui.statusLine.textContent = "Starte das Duell, um beide Engines zu laden.";
    ui.turnTag.textContent = "READY TO START";
    ui.whiteState.textContent = "STANDBY";
    ui.blackState.textContent = "STANDBY";
    ui.whiteState.className = "player-state";
    ui.blackState.className = "player-state";
  }

  ui.startButton.disabled = isRunning || isLoading || game.isGameOver();
  ui.engineBuild.disabled = Boolean(enginePromise) || Boolean(engines) || isLoading;
  ui.startLabel.textContent = history.length ? "Fortsetzen" : "Duell starten";
  ui.pauseButton.disabled = !isRunning;
}

function pvToSan(fen, pv) {
  if (!pv) return "Noch keine Analyse vorhanden.";
  try {
    const copy = new Chess(fen);
    const sanMoves = [];
    const tokens = pv.split(/\s+/).slice(0, 7);
    for (const token of tokens) {
      if (!/^[a-h][1-8][a-h][1-8][qrbn]?$/.test(token)) break;
      const move = copy.move({
        from: token.slice(0, 2),
        to: token.slice(2, 4),
        promotion: token[4] || "q"
      });
      if (!move) break;
      sanMoves.push(move.san);
    }
    return sanMoves.length ? sanMoves.join(" ") : pv;
  } catch {
    return pv;
  }
}

function scoreText(score, engineColor) {
  if (!score) return "—";
  const whitePerspective = engineColor === "w" ? score.value : -score.value;
  const sign = whitePerspective > 0 ? "+" : whitePerspective < 0 ? "−" : "";
  if (score.type === "mate") return sign + "M" + Math.abs(whitePerspective);
  const pawns = whitePerspective / 100;
  return (pawns > 0 ? "+" : pawns < 0 ? "−" : "") + Math.abs(pawns).toFixed(2);
}

function paintEngineAnalysis() {
  animationPending = false;
  for (const color of ["w", "b"]) {
    const info = lastAnalysis[color];
    if (!info) continue;
    const prefix = color === "w" ? "white" : "black";
    if (info.tablebase) {
      $(prefix + "Eval").textContent = info.tablebase.category.toUpperCase();
      $(prefix + "Depth").textContent = "TB ≤7";
      $(prefix + "Nodes").textContent = "EXAKT";
      const distance = Number.isFinite(info.tablebase.dtz) ? " · DTZ " + info.tablebase.dtz : "";
      $(prefix + "PV").textContent = "SYZYGY EXAKT: " + info.tablebase.san + distance;
      continue;
    }
    $(prefix + "Eval").textContent = scoreText(info.score, color);
    $(prefix + "Depth").textContent = info.depth ? "D" + info.depth : "—";
    $(prefix + "Nodes").textContent = info.nps ? formatCompact(info.nps) : "—";
    $(prefix + "PV").textContent = pvToSan(info.fen, info.pv);
    const progress = Math.max(3, Math.min(100, (Number(info.depth || 0) / 40) * 100));
    $(prefix + "Progress").style.width = progress + "%";
    $(prefix + "ProgressText").textContent = "TIEFE " + (info.depth || 0) + " · " + formatCompact(info.nodes || 0) + " KNOTEN";
  }
}

function updateAnalysis(color, info, fen) {
  lastAnalysis[color] = Object.assign({}, lastAnalysis[color] || {}, info, { fen, tablebase: null });
  if (!animationPending) {
    animationPending = true;
    requestAnimationFrame(paintEngineAnalysis);
  }
}

function resetAnalysis() {
  lastAnalysis = { w: null, b: null };
  for (const prefix of ["white", "black"]) {
    $(prefix + "Progress").style.width = "0%";
    $(prefix + "ProgressText").textContent = "WARTET";
  }
  for (const prefix of ["white", "black"]) {
    $(prefix + "Eval").textContent = "—";
    $(prefix + "Depth").textContent = "—";
    $(prefix + "Nodes").textContent = "—";
    $(prefix + "PV").textContent = "Noch keine Analyse vorhanden.";
  }
}

function render() {
  renderBoard();
  renderMoveHistory();
  updateStatus();
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function pieceCount(fen) {
  const placement = fen.split(" ")[0];
  return (placement.match(/[prnbqk]/gi) || []).length;
}

async function probeSyzygy(fen) {
  if (pieceCount(fen) > 7) return null;
  const now = Date.now();
  if (now - lastTablebaseQueryAt < 1200) return null;
  lastTablebaseQueryAt = now;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 3500);
  try {
    const url = "https://tablebase.lichess.ovh/standard?fen=" + encodeURIComponent(fen);
    const response = await fetch(url, { signal: controller.signal, cache: "no-store" });
    if (!response.ok) return null;
    const data = await response.json();
    const exactCategories = new Set(["win", "draw", "loss", "cursed-win", "blessed-loss"]);
    if (!exactCategories.has(data.category) || !Array.isArray(data.moves) || !data.moves.length) return null;
    const best = data.moves[0];
    if (!best || !/^[a-h][1-8][a-h][1-8][qrbn]?$/.test(best.uci || "")) return null;
    return {
      uci: best.uci,
      san: best.san || best.uci,
      category: data.category,
      dtz: best.dtz,
      dtm: best.dtm
    };
  } catch (error) {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

function showTablebaseAnalysis(color, result, fen) {
  lastAnalysis[color] = { fen, tablebase: result };
  paintEngineAnalysis();
  const prefix = color === "w" ? "white" : "black";
  $(prefix + "Progress").style.width = "100%";
  $(prefix + "ProgressText").textContent = "EXAKTER TABELLENZUG";
}

async function playLoop(token) {
  while (token === runToken && isRunning && !game.isGameOver()) {
    const color = game.turn();
    const engine = engines[color];
    const position = game.fen();
    activeColor = color;
    currentEngine = engine;
    ui.engineStatus.textContent = (color === "w" ? "ALPHA" : "OMEGA") + " analysiert die aktuelle Stellung.";
    render();

    try {
      const tablebase = await probeSyzygy(position);
      if (token !== runToken || !isRunning) return;

      let bestMove;
      if (tablebase) {
        bestMove = tablebase.uci;
        showTablebaseAnalysis(color, tablebase, position);
        ui.engineStatus.textContent = "Syzygy-Endspiel: exakter Tabellenzug für " + (color === "w" ? "ALPHA" : "OMEGA") + ".";
      } else {
        bestMove = await engine.search(
          position,
          Number(ui.thinkTime.value),
          (info) => updateAnalysis(color, info, position)
        );
      }

      if (token !== runToken || !isRunning) return;

      if (!bestMove || bestMove === "(none)") {
        if (!game.isGameOver()) throw new Error("Die Engine hat keinen gültigen Zug geliefert.");
        break;
      }

      const moveMatch = bestMove.match(/^([a-h][1-8])([a-h][1-8])([qrbn])?$/);
      if (!moveMatch) throw new Error("Ungültige UCI-Zugantwort: " + bestMove);

      const played = game.move({
        from: moveMatch[1],
        to: moveMatch[2],
        promotion: moveMatch[3] || "q"
      });
      if (!played) throw new Error("Die Engine lieferte einen illegalen Zug: " + bestMove);

      currentEngine = null;
      activeColor = null;
      render();

      if (game.isGameOver()) break;
      await sleep(Number(ui.pace.value));
    } catch (error) {
      if (token === runToken) {
        isRunning = false;
        currentEngine = null;
        activeColor = null;
        ui.engineStatus.textContent = "Engine-Fehler: " + error.message;
        ui.statusLine.textContent = "Die Partie wurde sicher angehalten.";
        console.error(error);
        render();
      }
      return;
    }
  }

  if (token === runToken && game.isGameOver()) {
    isRunning = false;
    currentEngine = null;
    activeColor = null;
    ui.engineStatus.textContent = "Partie beendet · " + gameResultText();
    render();
  }
}

async function startGame() {
  if (isRunning || isLoading || game.isGameOver()) return;
  const token = ++runToken;
  isLoading = true;
  ui.startButton.disabled = true;
  ui.engineBuild.disabled = true;
  ui.startLabel.textContent = "Engines laden …";
  ui.engineStatus.textContent = "Stockfish 19 wird initialisiert …";
  try {
    await ensureEngines();
    if (token !== runToken) return;

    if (loopPromise) await loopPromise;
    if (token !== runToken) return;

    isLoading = false;
    isRunning = true;
    activeColor = game.turn();
    render();
    loopPromise = playLoop(token).finally(() => {
      if (token === runToken) {
        isRunning = false;
        currentEngine = null;
        activeColor = null;
        render();
      }
      loopPromise = null;
    });
  } catch (error) {
    if (token === runToken) {
      isLoading = false;
      ui.engineBuild.disabled = false;
      ui.engineStatus.textContent = "Laden fehlgeschlagen: " + error.message;
      ui.statusLine.textContent = "Prüfe die Internetverbindung und starte erneut.";
      render();
    }
  }
}

function pauseGame() {
  if (!isRunning) return;
  isRunning = false;
  runToken += 1;
  if (currentEngine) currentEngine.stop();
  currentEngine = null;
  activeColor = null;
  ui.engineStatus.textContent = "Partie pausiert.";
  for (const prefix of ["white", "black"]) {
    if ($(prefix + "ProgressText").textContent !== "EXAKTER TABELLENZUG") $(prefix + "ProgressText").textContent = "PAUSIERT";
  }
  render();
}

function newGame() {
  if (currentEngine) currentEngine.stop();
  isRunning = false;
  isLoading = false;
  runToken += 1;
  currentEngine = null;
  activeColor = null;
  game.reset();
  game.setHeader("Event", "AI vs AI Chess Lab");
  game.setHeader("Site", "GitHub Pages");
  const selectedLabel = ui.engineBuild.value === "full" ? "Stockfish 19 Full" : "Stockfish 19 Lite";
  game.setHeader("White", "ALPHA - " + selectedLabel);
  game.setHeader("Black", "OMEGA - " + selectedLabel);
  ui.engineStatus.textContent = engines ? "Beide Engines sind bereit." : "Engine wird beim Start geladen.";
  resetAnalysis();
  resetAnalysis();
  render();
}

function exportPGN() {
  const pgn = game.pgn({ maxWidth: 80, newline: "\n" });
  if (!pgn.trim()) return;
  const blob = new Blob([pgn + "\n"], { type: "application/x-chess-pgn;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = "ai-vs-ai-match.pgn";
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

ui.startButton.addEventListener("click", startGame);
ui.pauseButton.addEventListener("click", pauseGame);
ui.resetButton.addEventListener("click", newGame);
ui.flipButton.addEventListener("click", () => {
  isFlipped = !isFlipped;
  renderBoard();
});
ui.exportButton.addEventListener("click", exportPGN);

render();
resetAnalysis();

window.addEventListener("beforeunload", () => {
  if (engines) {
    engines.w.terminate();
    engines.b.terminate();
  }
  if (engineBlobUrl) URL.revokeObjectURL(engineBlobUrl);
});
