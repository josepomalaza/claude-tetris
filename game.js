'use strict';

const COLS = 10;
const ROWS = 20;
const BLOCK = 30;

const COLORS = [
  null,
  '#4dd0e1', // I - cyan
  '#ffd54f', // O - yellow
  '#ba68c8', // T - purple
  '#81c784', // S - green
  '#e57373', // Z - red
  '#7986cb', // J - indigo
  '#ffb74d', // L - orange
  '#90a4ae', // N - tuerca (reto) - acero
];

const NUT = 8;
const NUT_CHANCE = 0.05; // probabilidad de que salga la tuerca (pieza reto)

const PIECES = [
  null,
  [[0,0,0,0],[1,1,1,1],[0,0,0,0],[0,0,0,0]], // I
  [[2,2],[2,2]],                               // O
  [[0,3,0],[3,3,3],[0,0,0]],                  // T
  [[0,4,4],[4,4,0],[0,0,0]],                  // S
  [[5,5,0],[0,5,5],[0,0,0]],                  // Z
  [[6,0,0],[6,6,6],[0,0,0]],                  // J
  [[0,0,7],[7,7,7],[0,0,0]],                  // L
  [[8,8,8],[8,0,8],[8,8,8]],                  // N - tuerca: anillo con hueco central
];

const LINE_SCORES = [0, 100, 300, 500, 800];

const canvas = document.getElementById('board');
const ctx = canvas.getContext('2d');
const nextCanvas = document.getElementById('next-canvas');
const nextCtx = nextCanvas.getContext('2d');
const scoreEl = document.getElementById('score');
const linesEl = document.getElementById('lines');
const levelEl = document.getElementById('level');
const overlay = document.getElementById('overlay');
const overlayTitle = document.getElementById('overlay-title');
const overlayScore = document.getElementById('overlay-score');
const restartBtn = document.getElementById('restart-btn');

// ---- Menú de pausa: referencias DOM ----
const pauseMenu = document.getElementById('pause-menu');
const resumeBtn = document.getElementById('resume-btn');
const pauseRestartBtn = document.getElementById('pause-restart-btn');
const controlsToggleBtn = document.getElementById('controls-toggle-btn');
const pauseControls = document.getElementById('pause-controls');
const startLevelSelect = document.getElementById('start-level-select');

let board, current, next, score, lines, level, paused, gameOver, lastTime, dropAccum, dropInterval, animId;

// ---- Menú de pausa: estado ----
let startLevel = 1;            // nivel elegido en el menú para la próxima partida
let gameStartLevel = 1;        // nivel inicial de la partida en curso (fijado en init())
const blockedKeys = new Set(); // teclas pulsadas con el menú abierto; se ignoran hasta soltarlas

// Velocidad de caída (ms) para un nivel; usada por init() y clearLines().
function intervalForLevel(lvl) {
  return Math.max(100, 1000 - (lvl - 1) * 90);
}

// ---- Records: estado y elementos ----
const RECORDS_KEY = 'tetris-records';
const MAX_RECORDS = 5;
const NAME_MAX = 12;
const DEFAULT_NAME = 'Jugador';

const startBtn = document.getElementById('start-btn');
const recordsPanel = document.getElementById('records-panel');
const recordsBody = document.getElementById('records-body');
const recordsStats = document.getElementById('records-stats');
const newRecordMsg = document.getElementById('new-record-msg');
const recordForm = document.getElementById('record-form');
const recordName = document.getElementById('record-name');
const resetRecordsBtn = document.getElementById('reset-records-btn');

let started = false;      // false hasta pulsar "Jugar": las teclas no mueven piezas
let combo = 0;            // bloqueos consecutivos que limpian ≥1 línea
let maxCombo = 0;         // mejor combo de la partida actual
let records = null;       // { top, bestCombo, maxLines } en memoria
let pendingRecord = false; // la partida terminada entra en el top y aún no se guardó
let highlightIndex = -1;  // fila resaltada en la tabla (récord recién guardado)

function createBoard() {
  return Array.from({ length: ROWS }, () => new Array(COLS).fill(0));
}

function randomPiece() {
  const type = Math.random() < NUT_CHANCE
    ? NUT
    : Math.floor(Math.random() * (NUT - 1)) + 1; // piezas estándar 1–7
  const shape = PIECES[type].map(row => [...row]);
  return { type, shape, x: Math.floor(COLS / 2) - Math.floor(shape[0].length / 2), y: 0 };
}

function collide(shape, ox, oy) {
  for (let r = 0; r < shape.length; r++) {
    for (let c = 0; c < shape[r].length; c++) {
      if (!shape[r][c]) continue;
      const nx = ox + c;
      const ny = oy + r;
      if (nx < 0 || nx >= COLS || ny >= ROWS) return true;
      if (ny >= 0 && board[ny][nx]) return true;
    }
  }
  return false;
}

function rotateCW(shape) {
  const rows = shape.length, cols = shape[0].length;
  const result = Array.from({ length: cols }, () => new Array(rows).fill(0));
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < cols; c++)
      result[c][rows - 1 - r] = shape[r][c];
  return result;
}

function tryRotate() {
  const rotated = rotateCW(current.shape);
  const kicks = [0, -1, 1, -2, 2];
  for (const kick of kicks) {
    if (!collide(rotated, current.x + kick, current.y)) {
      current.shape = rotated;
      current.x += kick;
      return;
    }
  }
}

function merge() {
  for (let r = 0; r < current.shape.length; r++)
    for (let c = 0; c < current.shape[r].length; c++)
      if (current.shape[r][c])
        board[current.y + r][current.x + c] = current.shape[r][c];
}

function clearLines() {
  let cleared = 0;
  for (let r = ROWS - 1; r >= 0; r--) {
    if (board[r].every(v => v !== 0)) {
      board.splice(r, 1);
      board.unshift(new Array(COLS).fill(0));
      cleared++;
      r++;
    }
  }
  if (cleared) {
    lines += cleared;
    score += (LINE_SCORES[cleared] || 0) * level;
    level = Math.max(gameStartLevel, Math.floor(lines / 10) + 1);
    dropInterval = intervalForLevel(level);
    updateHUD();
  }
  return cleared;
}

function ghostY() {
  let gy = current.y;
  while (!collide(current.shape, current.x, gy + 1)) gy++;
  return gy;
}

function hardDrop() {
  const gy = ghostY();
  score += (gy - current.y) * 2;
  current.y = gy;
  lockPiece();
}

function softDrop() {
  if (!collide(current.shape, current.x, current.y + 1)) {
    current.y++;
    score += 1;
    updateHUD();
  } else {
    lockPiece();
  }
}

function lockPiece() {
  merge();
  const cleared = clearLines();
  updateCombo(cleared); // ---- Records: combo (antes de spawn, que puede terminar la partida)
  spawn();
}

function spawn() {
  current = next;
  next = randomPiece();
  if (collide(current.shape, current.x, current.y)) {
    endGame();
  }
  drawNext();
}

function updateHUD() {
  scoreEl.textContent = score.toLocaleString();
  linesEl.textContent = lines;
  levelEl.textContent = level;
}

// ---- Skins ----
// Each skin: colors (index 0 null, 1-7 standard pieces, 8 = tuerca challenge piece),
// boardBg, gridColor and its own block draw function. drawBlock() dispatches to it.

function retroBlock(context, px, py, size, color) {
  context.fillStyle = color;
  context.fillRect(px + 1, py + 1, size - 2, size - 2);
  // highlight
  context.fillStyle = 'rgba(255,255,255,0.12)';
  context.fillRect(px + 1, py + 1, size - 2, 4);
}

function neonBlock(context, px, py, size, color, alpha) {
  // ghost (alpha < 1) has no glow so it stays faint
  context.shadowColor = color;
  context.shadowBlur = alpha < 1 ? 0 : 12;
  context.fillStyle = color;
  context.fillRect(px + 2, py + 2, size - 4, size - 4);
  context.shadowBlur = 0;
  // dark core for a "neon tube" look
  context.fillStyle = 'rgba(0,0,0,0.45)';
  context.fillRect(px + 6, py + 6, size - 12, size - 12);
}

function roundRectPath(context, x, y, w, h, r) {
  context.beginPath();
  context.moveTo(x + r, y);
  context.lineTo(x + w - r, y);
  context.quadraticCurveTo(x + w, y, x + w, y + r);
  context.lineTo(x + w, y + h - r);
  context.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  context.lineTo(x + r, y + h);
  context.quadraticCurveTo(x, y + h, x, y + h - r);
  context.lineTo(x, y + r);
  context.quadraticCurveTo(x, y, x + r, y);
  context.closePath();
}

function pastelBlock(context, px, py, size, color) {
  const r = Math.max(2, Math.floor(size / 5));
  roundRectPath(context, px + 2, py + 2, size - 4, size - 4, r);
  context.fillStyle = color;
  context.fill();
  context.lineWidth = 1.5;
  context.strokeStyle = 'rgba(255,255,255,0.45)';
  context.stroke();
}

function pixelBlock(context, px, py, size, color) {
  const p = Math.max(1, Math.floor(size / 6)); // texture pixel size (5px at 30px blocks)
  context.fillStyle = color;
  context.fillRect(px, py, size, size);
  // highlight: top and left edges
  context.fillStyle = 'rgba(255,255,255,0.35)';
  context.fillRect(px, py, size - p, p);
  context.fillRect(px, py + p, p, size - 2 * p);
  // shadow: bottom and right edges
  context.fillStyle = 'rgba(0,0,0,0.35)';
  context.fillRect(px + p, py + size - p, size - p, p);
  context.fillRect(px + size - p, py, p, size - p);
  // inner texture pixels
  context.fillStyle = 'rgba(255,255,255,0.25)';
  context.fillRect(px + 2 * p, py + 2 * p, p, p);
  context.fillStyle = 'rgba(0,0,0,0.2)';
  context.fillRect(px + 3 * p, py + 3 * p, p, p);
  context.fillRect(px + 4 * p, py + 2 * p, p, p);
}

const SKINS = {
  retro: {
    colors: COLORS,
    boardBg: '#1a1a25',
    gridColor: '#22222e',
    drawBlock: retroBlock,
  },
  neon: {
    colors: [null, '#00f0ff', '#fff200', '#ff00ff', '#39ff14', '#ff073a', '#3d5afe', '#ff9100', '#e0e0ff'],
    boardBg: '#000000',
    gridColor: '#0d0d1a',
    drawBlock: neonBlock,
  },
  pastel: {
    colors: [null, '#a8e6ef', '#fff1a8', '#d7b8f3', '#b8e6c1', '#f7b7b7', '#b8c4f3', '#ffd3a8', '#d6d6e0'],
    boardBg: '#2a2735',
    gridColor: '#353142',
    drawBlock: pastelBlock,
  },
  pixel: {
    colors: [null, '#3cbcfc', '#f8d878', '#b853f8', '#58d854', '#f83800', '#0058f8', '#fca044', '#bcbcbc'],
    boardBg: '#101018',
    gridColor: '#1c1c28',
    drawBlock: pixelBlock,
  },
};

const SKIN_STORAGE_KEY = 'tetris-skin';
const skinSelect = document.getElementById('skin-select');
let activeSkin = SKINS.retro;

function isSkinName(name) {
  return Object.prototype.hasOwnProperty.call(SKINS, name);
}

function loadSkinName() {
  try {
    const saved = localStorage.getItem(SKIN_STORAGE_KEY);
    return isSkinName(saved) ? saved : 'retro';
  } catch (err) {
    return 'retro';
  }
}

function applySkin(name) {
  if (!isSkinName(name)) name = 'retro';
  activeSkin = SKINS[name];
  skinSelect.value = name;
  document.body.dataset.skin = name;
  try { localStorage.setItem(SKIN_STORAGE_KEY, name); } catch (err) { /* storage unavailable */ }
  // redraw instantly, also while paused or after game over
  if (current) draw();
  else drawEmptyBoard();
  if (next) drawNext();
}

// Tablero vacío con el fondo y la rejilla de la skin (pantalla de inicio).
function drawEmptyBoard() {
  ctx.fillStyle = activeSkin.boardBg;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  drawGrid();
}

skinSelect.addEventListener('change', () => {
  applySkin(skinSelect.value);
  skinSelect.blur();
});
// While the select has focus, game keys must not change the skin (arrows) or open the
// dropdown (Space): cancel the select's default action, drop focus and let the key
// bubble to the game handler so it moves/pauses as usual.
const SKIN_GAME_KEYS = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Space', 'KeyX', 'KeyP'];
skinSelect.addEventListener('keydown', e => {
  if (!SKIN_GAME_KEYS.includes(e.code)) return;
  e.preventDefault();
  skinSelect.blur();
});

applySkin(loadSkinName());

// ---- /Skins ----

function drawBlock(context, x, y, colorIndex, size, alpha) {
  if (!colorIndex) return;
  const color = activeSkin.colors[colorIndex];
  if (!color) return;
  const a = alpha ?? 1;
  context.save();
  context.globalAlpha = a;
  activeSkin.drawBlock(context, x * size, y * size, size, color, a);
  context.restore();
}

// Dibuja el círculo vacío en el centro de la tuerca (celda hueca de la matriz 3×3).
function drawNutHole(context, x, y, size, alpha) {
  context.globalAlpha = alpha ?? 1;
  context.strokeStyle = activeSkin.colors[NUT];
  context.lineWidth = 2;
  context.beginPath();
  context.arc((x + 1.5) * size, (y + 1.5) * size, size * 0.38, 0, Math.PI * 2);
  context.stroke();
  context.globalAlpha = 1;
}

function drawGrid() {
  ctx.strokeStyle = activeSkin.gridColor;
  ctx.lineWidth = 0.5;
  for (let c = 1; c < COLS; c++) {
    ctx.beginPath();
    ctx.moveTo(c * BLOCK, 0);
    ctx.lineTo(c * BLOCK, ROWS * BLOCK);
    ctx.stroke();
  }
  for (let r = 1; r < ROWS; r++) {
    ctx.beginPath();
    ctx.moveTo(0, r * BLOCK);
    ctx.lineTo(COLS * BLOCK, r * BLOCK);
    ctx.stroke();
  }
}

function draw() {
  ctx.fillStyle = activeSkin.boardBg;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  drawGrid();

  // board
  for (let r = 0; r < ROWS; r++)
    for (let c = 0; c < COLS; c++)
      drawBlock(ctx, c, r, board[r][c], BLOCK);

  // ghost
  const gy = ghostY();
  for (let r = 0; r < current.shape.length; r++)
    for (let c = 0; c < current.shape[r].length; c++)
      if (current.shape[r][c])
        drawBlock(ctx, current.x + c, gy + r, current.shape[r][c], BLOCK, 0.2);
  if (current.type === NUT) drawNutHole(ctx, current.x, gy, BLOCK, 0.2);

  // current piece
  for (let r = 0; r < current.shape.length; r++)
    for (let c = 0; c < current.shape[r].length; c++)
      drawBlock(ctx, current.x + c, current.y + r, current.shape[r][c], BLOCK);
  if (current.type === NUT) drawNutHole(ctx, current.x, current.y, BLOCK);
}

function drawNext() {
  const NB = 30;
  nextCtx.fillStyle = activeSkin.boardBg;
  nextCtx.fillRect(0, 0, nextCanvas.width, nextCanvas.height);
  const shape = next.shape;
  const offX = Math.floor((4 - shape[0].length) / 2);
  const offY = Math.floor((4 - shape.length) / 2);
  for (let r = 0; r < shape.length; r++)
    for (let c = 0; c < shape[r].length; c++)
      drawBlock(nextCtx, offX + c, offY + r, shape[r][c], NB);
  if (next.type === NUT) drawNutHole(nextCtx, offX, offY, NB);
}

function endGame() {
  gameOver = true;
  cancelAnimationFrame(animId);
  overlayTitle.textContent = 'GAME OVER';
  overlayScore.textContent = `Puntuación: ${score.toLocaleString()}`;
  showGameOverRecords(); // ---- Records
  overlay.classList.remove('hidden');
}

// ---- Menú de pausa ----
function openPauseMenu() {
  if (gameOver || paused) return;
  paused = true;
  cancelAnimationFrame(animId);
  setControlsVisible(false);
  startLevelSelect.value = String(startLevel);
  pauseMenu.classList.remove('hidden');
  resumeBtn.focus();
}

function closePauseMenu() {
  pauseMenu.classList.add('hidden');
  setControlsVisible(false);
  // Quita el foco de los controles del menú para que Space/Enter no los activen al jugar.
  if (document.activeElement && pauseMenu.contains(document.activeElement)) {
    document.activeElement.blur();
  }
}

function resumeGame() {
  if (!paused || gameOver) return;
  paused = false;
  closePauseMenu();
  // Reinicia el reloj para que el tiempo en pausa no provoque un salto de gravedad.
  // dropAccum se conserva: así pausar/reanudar repetidamente no congela la pieza.
  lastTime = performance.now();
  cancelAnimationFrame(animId);
  animId = requestAnimationFrame(loop);
}

function togglePause() {
  if (paused) resumeGame();
  else openPauseMenu();
}

function setControlsVisible(visible) {
  pauseControls.classList.toggle('hidden', !visible);
  controlsToggleBtn.textContent = visible ? 'Ocultar controles' : 'Ver controles';
  controlsToggleBtn.setAttribute('aria-expanded', String(visible));
}

function loop(ts) {
  const dt = ts - lastTime;
  lastTime = ts;
  dropAccum += dt;
  if (dropAccum >= dropInterval) {
    dropAccum = 0;
    if (!collide(current.shape, current.x, current.y + 1)) {
      current.y++;
    } else {
      lockPiece();
    }
  }
  draw();
  if (gameOver) return;
  animId = requestAnimationFrame(loop);
}

function init() {
  // ---- Records: Reiniciar sin pulsar Guardar no pierde el récord (antes de borrar score/lines/level)
  if (pendingRecord) commitRecord();
  board = createBoard();
  score = 0;
  lines = 0;
  gameStartLevel = startLevel;
  level = gameStartLevel;
  paused = false;
  gameOver = false;
  dropInterval = intervalForLevel(level);
  dropAccum = 0;
  lastTime = performance.now();
  // ---- Records: reinicio de estado por partida ----
  started = true;
  combo = 0;
  maxCombo = 0;
  hideRecordsUI();
  next = randomPiece();
  spawn();
  updateHUD();
  overlay.classList.add('hidden');
  closePauseMenu();
  cancelAnimationFrame(animId);
  animId = requestAnimationFrame(loop);
}

document.addEventListener('keydown', e => {
  // ---- Records: no tratar teclas escritas en el campo de nombre ni antes de empezar
  const tag = e.target && e.target.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA') {
    // Una tecla mantenida desde la partida (autorrepetición) no debe escribirse en el nombre
    if (e.repeat) e.preventDefault();
    return;
  }
  if (!started) return;
  const isPauseKey = (e.code === 'KeyP' && !e.ctrlKey && !e.metaKey && !e.altKey) ||
    (e.code === 'Escape' && e.target !== startLevelSelect); // Esc en el selector solo cierra su lista
  if (isPauseKey) {
    if (gameOver) return;
    e.preventDefault();
    if (!e.repeat) togglePause();
    return;
  }
  // Menú abierto: ninguna tecla de juego se procesa (sí la navegación nativa de botones/selector).
  if (paused) { blockedKeys.add(e.code); return; }
  if (gameOver) return;
  // Tecla mantenida desde el menú: se ignora hasta que se suelte.
  if (blockedKeys.has(e.code)) {
    if (e.code === 'Space') e.preventDefault();
    return;
  }
  switch (e.code) {
    case 'ArrowLeft':
      if (!collide(current.shape, current.x - 1, current.y)) current.x--;
      break;
    case 'ArrowRight':
      if (!collide(current.shape, current.x + 1, current.y)) current.x++;
      break;
    case 'ArrowDown':
      softDrop();
      break;
    case 'ArrowUp':
    case 'KeyX':
      tryRotate();
      break;
    case 'Space':
      e.preventDefault();
      hardDrop();
      break;
  }
  updateHUD();
});

restartBtn.addEventListener('click', init);

// ---- Menú de pausa: eventos ----
document.addEventListener('keyup', e => { blockedKeys.delete(e.code); });
window.addEventListener('blur', () => { blockedKeys.clear(); });

resumeBtn.addEventListener('click', resumeGame);
pauseRestartBtn.addEventListener('click', init);
controlsToggleBtn.addEventListener('click', () => {
  setControlsVisible(pauseControls.classList.contains('hidden'));
});
startLevelSelect.addEventListener('change', () => {
  const lvl = parseInt(startLevelSelect.value, 10);
  if (lvl >= 1 && lvl <= 10) startLevel = lvl;
});


// ---- Records ----
// Funciones puras (sin DOM ni localStorage): normalizeRecords, recordQualifies,
// insertRecord, sanitizeName.

function toNonNegInt(v) {
  return Number.isFinite(v) && v > 0 ? Math.floor(v) : 0;
}

function sanitizeName(name) {
  const clean = String(name ?? '').trim().slice(0, NAME_MAX);
  return clean || DEFAULT_NAME;
}

// Valida y repara cualquier valor leído de localStorage.
function normalizeRecords(data) {
  const out = { top: [], bestCombo: 0, maxLines: 0 };
  if (!data || typeof data !== 'object') return out;
  if (Array.isArray(data.top)) {
    out.top = data.top
      .filter(r => r && typeof r === 'object' && Number.isFinite(r.score) && r.score >= 0)
      .map(r => ({
        name: sanitizeName(r.name),
        score: Math.floor(r.score),
        lines: toNonNegInt(r.lines),
        level: Math.max(1, toNonNegInt(r.level)),
        date: typeof r.date === 'string' ? r.date : '',
      }))
      .sort((a, b) => b.score - a.score)
      .slice(0, MAX_RECORDS);
  }
  out.bestCombo = toNonNegInt(data.bestCombo);
  out.maxLines = toNonNegInt(data.maxLines);
  return out;
}

// ¿Entra esta puntuación en el top? (Con empate frente al último, no entra.)
function recordQualifies(recs, pts) {
  if (!(pts > 0)) return false;
  if (recs.top.length < MAX_RECORDS) return true;
  return pts > recs.top[recs.top.length - 1].score;
}

// Inserta en orden descendente y recorta a MAX_RECORDS. Devuelve la posición o -1.
function insertRecord(recs, entry) {
  recs.top.push(entry);
  recs.top.sort((a, b) => b.score - a.score); // sort estable: a igual puntuación, el anterior queda arriba
  recs.top = recs.top.slice(0, MAX_RECORDS);
  return recs.top.indexOf(entry);
}

// Acceso a localStorage (puede fallar en file://, modo privado o JSON corrupto).
// Devuelve null si no se pudo leer, para conservar la copia en memoria.
function loadRecords() {
  try {
    const raw = localStorage.getItem(RECORDS_KEY);
    return normalizeRecords(raw ? JSON.parse(raw) : null);
  } catch (err) {
    return null;
  }
}

// Relee antes de modificar: otra pestaña puede haber guardado records entretanto.
function refreshRecords() {
  records = loadRecords() || records || normalizeRecords(null);
}

function saveRecords() {
  try {
    localStorage.setItem(RECORDS_KEY, JSON.stringify(records));
    return true;
  } catch (err) {
    return false;
  }
}

function updateCombo(cleared) {
  combo = cleared > 0 ? combo + 1 : 0;
  if (combo > maxCombo) maxCombo = combo;
}

function setVisible(el, visible) {
  el.classList.toggle('is-hidden', !visible);
}

function renderRecords() {
  recordsBody.replaceChildren();
  if (!records.top.length) {
    const tr = document.createElement('tr');
    const td = document.createElement('td');
    td.colSpan = 5;
    td.className = 'records-empty';
    td.textContent = 'Sin records todavía';
    tr.appendChild(td);
    recordsBody.appendChild(tr);
  }
  records.top.forEach((r, i) => {
    const tr = document.createElement('tr');
    if (i === highlightIndex) tr.className = 'highlight';
    [i + 1, r.name, r.score.toLocaleString(), r.lines, r.level].forEach(val => {
      const td = document.createElement('td');
      td.textContent = String(val); // textContent: el nombre nunca se interpreta como HTML
      tr.appendChild(td);
    });
    if (r.date) tr.title = r.date;
    recordsBody.appendChild(tr);
  });

  let stats = `Mejor combo: ${records.bestCombo} · Líneas máx.: ${records.maxLines}`;
  if (gameOver) stats = `Combo de la partida: ${maxCombo} · ` + stats;
  recordsStats.textContent = stats;
}

function hideRecordsUI() {
  pendingRecord = false;
  highlightIndex = -1;
  setVisible(recordsPanel, false);
  setVisible(startBtn, false);
  setVisible(restartBtn, true);
  // Que un botón con foco no reciba Espacio/Enter durante la partida
  if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
}

function showStartScreen() {
  started = false;
  gameOver = false;
  highlightIndex = -1;
  pendingRecord = false;
  drawEmptyBoard();
  overlayTitle.textContent = 'TETRIS';
  overlayScore.textContent = '';
  setVisible(newRecordMsg, false);
  setVisible(recordForm, false);
  setVisible(recordsPanel, true);
  setVisible(startBtn, true);
  setVisible(restartBtn, false);
  renderRecords();
  overlay.classList.remove('hidden');
  startBtn.focus();
}

function showGameOverRecords() {
  refreshRecords();
  // Estadísticas globales: se actualizan siempre, entre o no en el top
  records.bestCombo = Math.max(records.bestCombo, maxCombo);
  records.maxLines = Math.max(records.maxLines, lines);
  saveRecords();

  highlightIndex = -1;
  setVisible(recordsPanel, true);
  setVisible(startBtn, false);
  setVisible(restartBtn, true);
  offerRecordIfQualifies();
  renderRecords();
  if (pendingRecord) {
    recordName.focus();
    recordName.select();
  }
}

// Muestra el aviso + campo de nombre si la partida terminada entra en el top.
function offerRecordIfQualifies() {
  pendingRecord = recordQualifies(records, score);
  if (pendingRecord) {
    const pos = records.top.filter(r => r.score >= score).length + 1;
    newRecordMsg.textContent = `¡Nuevo récord! Entras en el puesto #${pos}`;
  }
  setVisible(newRecordMsg, pendingRecord);
  setVisible(recordForm, pendingRecord);
}

// Inserta la partida terminada en el top y la persiste. Devuelve true si se guardó en localStorage.
function commitRecord() {
  pendingRecord = false;
  refreshRecords();
  const entry = {
    name: sanitizeName(recordName.value),
    score,
    lines,
    level,
    date: new Date().toISOString().slice(0, 10),
  };
  highlightIndex = insertRecord(records, entry);
  return saveRecords();
}

function submitRecord() {
  if (!pendingRecord) return;
  const saved = commitRecord();
  if (highlightIndex < 0) newRecordMsg.textContent = 'Otra pestaña guardó puntuaciones más altas';
  else if (saved) newRecordMsg.textContent = `Récord guardado en el puesto #${highlightIndex + 1}`;
  else newRecordMsg.textContent = 'No se pudo guardar en este navegador (solo durante esta sesión)';
  setVisible(recordForm, false);
  renderRecords();
  restartBtn.focus();
}

recordForm.addEventListener('submit', e => {
  e.preventDefault(); // Enter en el campo también guarda, sin recargar la página
  submitRecord();
});

startBtn.addEventListener('click', init);

resetRecordsBtn.addEventListener('click', () => {
  if (!confirm('¿Seguro que quieres borrar todos los records? Esta acción no se puede deshacer.')) return;
  records = normalizeRecords(null);
  highlightIndex = -1;
  saveRecords();
  // En el Game Over, la partida terminada puede entrar ahora en la tabla vacía
  if (gameOver) offerRecordIfQualifies();
  else setVisible(newRecordMsg, false);
  renderRecords();
});

records = loadRecords() || normalizeRecords(null);
showStartScreen();
