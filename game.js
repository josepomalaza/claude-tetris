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
  clearLines();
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
  if (next) drawNext();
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
  next = randomPiece();
  spawn();
  updateHUD();
  overlay.classList.add('hidden');
  closePauseMenu();
  cancelAnimationFrame(animId);
  animId = requestAnimationFrame(loop);
}

document.addEventListener('keydown', e => {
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

init();
