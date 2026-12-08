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
];

const PIECES = [
  null,
  [[0,0,0,0],[1,1,1,1],[0,0,0,0],[0,0,0,0]], // I
  [[2,2],[2,2]],                               // O
  [[0,3,0],[3,3,3],[0,0,0]],                  // T
  [[0,4,4],[4,4,0],[0,0,0]],                  // S
  [[5,5,0],[0,5,5],[0,0,0]],                  // Z
  [[6,0,0],[6,6,6],[0,0,0]],                  // J
  [[0,0,7],[7,7,7],[0,0,0]],                  // L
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

let board, current, next, score, lines, level, paused, gameOver, lastTime, dropAccum, dropInterval, animId;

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
  const type = Math.floor(Math.random() * 7) + 1;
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
    level = Math.floor(lines / 10) + 1;
    dropInterval = Math.max(100, 1000 - (level - 1) * 90);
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

function drawBlock(context, x, y, colorIndex, size, alpha) {
  if (!colorIndex) return;
  const color = COLORS[colorIndex];
  context.globalAlpha = alpha ?? 1;
  context.fillStyle = color;
  context.fillRect(x * size + 1, y * size + 1, size - 2, size - 2);
  // highlight
  context.fillStyle = 'rgba(255,255,255,0.12)';
  context.fillRect(x * size + 1, y * size + 1, size - 2, 4);
  context.globalAlpha = 1;
}

function drawGrid() {
  ctx.strokeStyle = '#22222e';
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
  ctx.clearRect(0, 0, canvas.width, canvas.height);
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

  // current piece
  for (let r = 0; r < current.shape.length; r++)
    for (let c = 0; c < current.shape[r].length; c++)
      drawBlock(ctx, current.x + c, current.y + r, current.shape[r][c], BLOCK);
}

function drawNext() {
  const NB = 30;
  nextCtx.clearRect(0, 0, nextCanvas.width, nextCanvas.height);
  const shape = next.shape;
  const offX = Math.floor((4 - shape[0].length) / 2);
  const offY = Math.floor((4 - shape.length) / 2);
  for (let r = 0; r < shape.length; r++)
    for (let c = 0; c < shape[r].length; c++)
      drawBlock(nextCtx, offX + c, offY + r, shape[r][c], NB);
}

function endGame() {
  gameOver = true;
  cancelAnimationFrame(animId);
  overlayTitle.textContent = 'GAME OVER';
  overlayScore.textContent = `Puntuación: ${score.toLocaleString()}`;
  showGameOverRecords(); // ---- Records
  overlay.classList.remove('hidden');
}

function togglePause() {
  if (!started || gameOver) return;
  paused = !paused;
  if (!paused) {
    lastTime = performance.now();
    loop(lastTime);
  } else {
    cancelAnimationFrame(animId);
    overlayTitle.textContent = 'PAUSA';
    overlayScore.textContent = '';
    overlay.classList.remove('hidden');
  }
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
  level = 1;
  paused = false;
  gameOver = false;
  dropInterval = 1000;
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
  if (e.code === 'KeyP') { togglePause(); return; }
  if (paused || gameOver) return;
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
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  drawGrid();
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
