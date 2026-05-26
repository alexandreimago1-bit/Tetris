// =========================================================
//  TETRIS CORE ENGINE — Stabilized Collision & Flow Logic
// =========================================================

const COLS = 10, ROWS = 20, CELL = 30;
const NEXT_VISIBLE = 3;
const SPRINT_GOAL  = 40;

// Canvas Context Bindings
const gc   = document.getElementById('gameCanvas');
const ctx  = gc.getContext('2d');
const hc   = document.getElementById('holdCanvas');
const hctx = hc.getContext('2d');
const nc   = document.getElementById('nextCanvas');
const nctx = nc.getContext('2d');

// High-Fidelity Block Color Array Map
const COLORS = {
  I:'#00d4ff', O:'#ffd700', T:'#b44fff',
  S:'#44ff88', Z:'#ff4455', J:'#4488ff', L:'#ff8844'
};

// SRS Shape Configurations
const SHAPES = {
  I:[[[0,0,0,0],[1,1,1,1],[0,0,0,0],[0,0,0,0]],
     [[0,0,1,0],[0,0,1,0],[0,0,1,0],[0,0,1,0]],
     [[0,0,0,0],[0,0,0,0],[1,1,1,1],[0,0,0,0]],
     [[0,1,0,0],[0,1,0,0],[0,1,0,0],[0,1,0,0]]],
  O:[[[1,1],[1,1]],[[1,1],[1,1]],[[1,1],[1,1]],[[1,1],[1,1]]],
  T:[[[0,1,0],[1,1,1],[0,0,0]],[[0,1,0],[0,1,1],[0,1,0]],
     [[0,0,0],[1,1,1],[0,1,0]],[[0,1,0],[1,1,0],[0,1,0]]],
  S:[[[0,1,1],[1,1,0],[0,0,0]],[[0,1,0],[0,1,1],[0,0,1]],
     [[0,0,0],[0,1,1],[1,1,0]],[[1,0,0],[1,1,0],[0,1,0]]],
  Z:[[[1,1,0],[0,1,1],[0,0,0]],[[0,0,1],[0,1,1],[0,1,0]],
     [[0,0,0],[1,1,0],[0,1,1]],[[0,1,0],[1,1,0],[1,0,0]]],
  J:[[[1,0,0],[1,1,1],[0,0,0]],[[0,1,1],[0,1,0],[0,1,0]],
     [[0,0,0],[1,1,1],[0,0,1]],[[0,1,0],[0,1,0],[1,1,0]]],
  L:[[[0,0,1],[1,1,1],[0,0,0]],[[0,1,0],[0,1,0],[0,1,1]],
     [[0,0,0],[1,1,1],[1,0,0]],[[1,1,0],[0,1,0],[0,1,0]]]
};

// Wall Kicks Matrix Map
const KICKS = {
  normal:[
    [[0,0],[-1,0],[-1,1],[0,-2],[-1,-2]],
    [[0,0],[1,0],[1,-1],[0,2],[1,2]],
    [[0,0],[1,0],[1,1],[0,-2],[1,-2]],
    [[0,0],[-1,0],[-1,-1],[0,2],[-1,2]]
  ],
  I:[
    [[0,0],[-2,0],[1,0],[-2,-1],[1,2]],
    [[0,0],[-1,0],[2,0],[-1,2],[2,-1]],
    [[0,0],[2,0],[-1,0],[2,1],[-1,-2]],
    [[0,0],[1,0],[-2,0],[1,-2],[-2,1]]
  ]
};

const SCORE_TABLE  = [0, 100, 300, 500, 800];

// Dynamic Game Telemetry Loops
let board, bag, queue, current, held, holdUsed;
let score, level, lines, combo;
let gameRunning, paused, gameMode;
let animId, dropTimer, dropInterval;
let lockDelay, lockMoves;
let lastTime, dasDir, das, arr, keysDown;
let actionTO;

let sprintStart, sprintTime, sprintDone;
let timerInterval;

let bestEndless  = parseInt(localStorage.getItem('best_endless')  || '0');
let bestSprint   = parseInt(localStorage.getItem('best_sprint')   || '0');

// Elite Handling Configuration Telemetry (Tetr.io specs)
const DAS   = 140;
const ARR   = 12;
const LOCK_DELAY  = 500;
const LOCK_MOVES  = 15;

// =========================================
//  WEB AUDIO SFX PIPELINE
// =========================================
const AC = new (window.AudioContext || window.webkitAudioContext)();

function resumeAudio() {
  if (AC.state === 'suspended') AC.resume();
}

function playTone(freq, type, duration, vol=0.15, decay=true) {
  resumeAudio();
  const osc  = AC.createOscillator();
  const gain = AC.createGain();
  osc.connect(gain);
  gain.connect(AC.destination);
  osc.type = type;
  osc.frequency.setValueAtTime(freq, AC.currentTime);
  gain.gain.setValueAtTime(vol, AC.currentTime);
  if (decay) gain.gain.exponentialRampToValueAtTime(0.001, AC.currentTime + duration);
  osc.start(AC.currentTime);
  osc.stop(AC.currentTime + duration);
}

const SFX = {
  move()    { playTone(240, 'sine', 0.04, 0.05); },
  rotate()  { playTone(400, 'triangle', 0.05, 0.08); },
  softDrop(){ playTone(150, 'sine', 0.03, 0.05); },
  hardDrop(){ playTone(90, 'sawtooth', 0.08, 0.15); },
  hold()    { playTone(300, 'sine', 0.06, 0.08); },
  lock()    { playTone(120, 'triangle', 0.05, 0.1); },
  clear(n)  {
    const freqs = [0, 523, 659, 784, 1046];
    playTone(freqs[n] || 523, 'sine', 0.2, 0.15);
  },
  combo(c)  { if (c > 1) playTone(300 + c * 30, 'sine', 0.1, 0.1); },
  gameOver(){ [300, 240, 180, 120].forEach((f, i) => setTimeout(() => playTone(f, 'sawtooth', 0.25, 0.1), i * 100)); },
  finish()  { [523, 659, 784, 1046].forEach((f, i) => setTimeout(() => playTone(f, 'sine', 0.25, 0.15), i * 80)); },
  levelUp() { playTone(880, 'sine', 0.15, 0.1); }
};

// =========================================
//  7-BAG ARCHITECTURE
// =========================================
function newBag() {
  const k = Object.keys(SHAPES);
  for (let i = k.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [k[i], k[j]] = [k[j], k[i]];
  }
  return k;
}

function pullFromBag() {
  if (!bag || bag.length === 0) bag = newBag();
  return bag.shift();
}

function makePiece(type) {
  return {
    type,
    shapes: SHAPES[type],
    shape:  SHAPES[type][0],
    rot:    0,
    x: type === 'O' ? 4 : type === 'I' ? 3 : 3,
    y: type === 'I' ? -1 : 0
  };
}

// =========================================
//  STABILIZED COLLISION MATRIX VALIDATOR
// =========================================
function hits(piece, ox=0, oy=0, sh=null) {
  const s = sh || piece.shape;
  for (let r = 0; r < s.length; r++) {
    for (let c = 0; c < s[r].length; c++) {
      if (!s[r][c]) continue;
      const nx = piece.x + c + ox;
      const ny = piece.y + r + oy;
      
      if (nx < 0 || nx >= COLS || ny >= ROWS) return true;
      if (ny >= 0 && board[ny][nx]) return true;
    }
  }
  return false;
}

// =========================================
//  SRS WALL KICKS ENGINE
// =========================================
function rotate(dir) {
  if (!current) return;
  const nr = (current.rot + dir + 4) % 4;
  const ns = current.shapes[nr];
  const kt = current.type === 'I' ? KICKS.I : KICKS.normal;
  
  const kicks = dir === 1 
    ? kt[current.rot] 
    : kt[nr].map(([x,y]) => [-x, -y]);

  for (const [kx, ky] of kicks) {
    if (!hits(current, kx, ky, ns)) {
      current.x  += kx;
      current.y  += ky;
      current.rot = nr;
      current.shape = ns;
      touchLock();
      SFX.rotate();
      return;
    }
  }
}

function ghostRow() {
  let g = 0;
  while (!hits(current, 0, g + 1)) g++;
  return current.y + g;
}

function touchLock() {
  if (lockDelay !== null && lockMoves < LOCK_MOVES) {
    lockDelay = performance.now();
    lockMoves++;
  }
}

function startLock() {
  if (lockDelay === null) {
    lockDelay = performance.now();
    lockMoves = 0;
  }
}

// =========================================
//  LINE REAPING PIPELINE
// =========================================
function lockPiece() {
  if (!current) return;
  SFX.lock();
  const s = current.shape;
  let lockFailed = false;

  for (let r = 0; r < s.length; r++) {
    for (let c = 0; c < s[r].length; c++) {
      if (!s[r][c]) continue;
      const ny = current.y + r;
      const nx = current.x + c;
      
      if (ny < 0) {
        lockFailed = true;
      } else {
        board[ny][nx] = current.type;
      }
    }
  }

  if (lockFailed) { 
    doGameOver(); 
    return; 
  }

  clearLines();
  holdUsed = false;
  spawnNext();
}

function clearLines() {
  let cleared = 0;
  for (let r = ROWS - 1; r >= 0; r--) {
    if (board[r].every(c => c !== 0)) {
      board.splice(r, 1);
      board.unshift(Array(COLS).fill(0));
      cleared++;
      r++; // Evaluates row step offset
    }
  }

  if (cleared > 0) {
    combo++;
    const wasLevel = level;
    score  += SCORE_TABLE[cleared] * level + (combo > 0 ? 50 * combo * level : 0);
    lines  += cleared;
    level   = Math.floor(lines / 10) + 1;
    
    if (level > wasLevel) SFX.levelUp();
    dropInterval = calcDrop();
    SFX.clear(cleared);
    SFX.combo(combo);
    showAction(cleared, combo);
    flashEl('combo');
    updateHUD();

    if (gameMode === 'sprint' && lines >= SPRINT_GOAL) {
      doSprintFinish();
      return;
    }
  } else {
    combo = -1;
  }
  updateHUD();
}

function calcDrop() {
  return Math.max(40, 1000 - (level - 1) * 85);
}

function showAction(n, c) {
  const names = ['','SINGLE','DOUBLE','TRIPLE','TETRIS'];
  let txt = n === 4 ? '✦ TETRIS!' : (names[n] || '');
  if (c > 0) txt += `\nCOMBO ×${c}`;
  const el = document.getElementById('actionText');
  el.textContent = txt;
  clearTimeout(actionTO);
  actionTO = setTimeout(() => el.textContent = '', 1500);
}

function flashEl(id) {
  const el = document.getElementById(id);
  el.classList.remove('flash');
  void el.offsetWidth;
  el.classList.add('flash');
}

// =========================================
//  VELOCITY INPUT HANDLERS
// =========================================
function hardDrop() {
  if (!current || paused || !gameRunning) return;
  let d = 0;
  while (!hits(current, 0, 1)) { 
    current.y++; 
    d++; 
  }
  score += d * 2;
  SFX.hardDrop();
  updateHUD();
  lockDelay = null;
  lockPiece();
}

function softDrop() {
  if (!current) return;
  if (!hits(current, 0, 1)) {
    current.y++;
    score++;
    dropTimer = performance.now();
    SFX.softDrop();
    if (hits(current, 0, 1)) startLock();
    updateHUD();
  }
}

function moveH(dir) {
  if (!current) return;
  if (!hits(current, dir, 0)) {
    current.x += dir;
    SFX.move();
    touchLock();
    if (hits(current, 0, 1)) startLock();
    else lockDelay = null;
  }
}

function hold() {
  if (holdUsed || !current) return;
  holdUsed = true;
  SFX.hold();
  const t = current.type;
  if (held) {
    current = makePiece(held);
  } else {
    current = makePiece(queue.shift());
    queue.push(pullFromBag());
  }
  held = t;
  lockDelay = null;
  drawHold();
  drawNext();
  if (hits(current)) doGameOver();
}

function spawnNext() {
  current = makePiece(queue.shift());
  queue.push(pullFromBag());
  lockDelay = null;
  lockMoves = 0;
  drawNext();
  if (hits(current)) doGameOver();
}

// =========================================
//  HUD UPDATES
// =========================================
function updateHUD() {
  document.getElementById('score').textContent = score.toLocaleString();
  document.getElementById('level').textContent = level;
  document.getElementById('lines').textContent = lines;
  document.getElementById('combo').textContent = combo > 0 ? `×${combo}` : '—';

  if (gameMode === 'endless' && score > bestEndless) {
    bestEndless = score;
    localStorage.setItem('best_endless', bestEndless);
  }
  document.getElementById('best').textContent =
    gameMode === 'sprint'
      ? (bestSprint ? msToTime(bestSprint) : '—:--')
      : bestEndless.toLocaleString();
}

function msToTime(ms) {
  const m  = Math.floor(ms / 60000);
  const s  = Math.floor((ms % 60000) / 1000);
  const cs = Math.floor((ms % 1000) / 10);
  return `${m}:${String(s).padStart(2,'0')}.${String(cs).padStart(2,'0')}`;
}

function startSprintTimer() {
  sprintStart = performance.now();
  sprintDone  = false;
  clearInterval(timerInterval);
  timerInterval = setInterval(() => {
    if (!sprintDone && gameRunning && !paused) {
      sprintTime = performance.now() - sprintStart;
      document.getElementById('timer').textContent = msToTime(sprintTime);
    }
  }, 33);
}

function doSprintFinish() {
  sprintDone  = true;
  sprintTime  = performance.now() - sprintStart;
  clearInterval(timerInterval);
  document.getElementById('timer').textContent = msToTime(sprintTime);
  gameRunning = false;
  cancelAnimationFrame(animId);
  SFX.finish();

  const isPB = !bestSprint || sprintTime < bestSprint;
  if (isPB) {
    bestSprint = sprintTime;
    localStorage.setItem('best_sprint', bestSprint);
  }

  setTimeout(() => {
    showMsg(
      '40 LINES!',
      `<div class="sprint-result">${msToTime(sprintTime)}</div>
       ${isPB ? '<div class="sprint-pb">✦ PERSONAL BEST!</div>' : ''}
       <div style="font-size:0.6rem;color:var(--muted);margin-top:4px">BEST: ${msToTime(bestSprint)}</div>`,
      'PLAY AGAIN',
      () => startGame(gameMode)
    );
  }, 400);
}

// =========================================
//  CANVAS RENDERING ENGINE
// =========================================
function drawCell(cx, x, y, type, sz=CELL, ghost=false) {
  const px = x * sz, py = y * sz;
  if (ghost) {
    cx.fillStyle = 'rgba(255, 255, 255, 0.03)';
    cx.fillRect(px+1, py+1, sz-2, sz-2);
    cx.strokeStyle = COLORS[type] || 'rgba(255,255,255,0.2)';
    cx.lineWidth = 1.5;
    cx.strokeRect(px+1.5, py+1.5, sz-3, sz-3);
    return;
  }
  const col = COLORS[type] || '#888';
  cx.fillStyle = col;
  cx.fillRect(px+1, py+1, sz-2, sz-2);
  
  // Custom Tetr.io highlight shading vectors
  cx.fillStyle = 'rgba(255,255,255,0.25)';
  cx.fillRect(px+2, py+2, sz-4, 3);
  cx.fillStyle = 'rgba(0,0,0,0.3)';
  cx.fillRect(px+1, py+sz-4, sz-2, 3);
}

function drawBoard() {
  ctx.clearRect(0, 0, gc.width, gc.height);

  // Structural Grid Lines
  ctx.strokeStyle = 'rgba(255,255,255,0.015)';
  ctx.lineWidth   = 0.5;
  for (let c = 0; c <= COLS; c++) {
    ctx.beginPath(); ctx.moveTo(c*CELL,0); ctx.lineTo(c*CELL,gc.height); ctx.stroke();
  }
  for (let r = 0; r <= ROWS; r++) {
    ctx.beginPath(); ctx.moveTo(0,r*CELL); ctx.lineTo(gc.width,r*CELL); ctx.stroke();
  }

  // Active Matrix Frame Output
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      if (board[r][c]) drawCell(ctx, c, r, board[r][c]);
    }
  }

  if (!current) return;

  // Render Ghost Alignment Array
  const gy = ghostRow();
  current.shape.forEach((row, r) => {
    row.forEach((v, c) => {
      if (v && gy + r >= 0 && gy + r !== current.y + r) {
        drawCell(ctx, current.x+c, gy+r, current.type, CELL, true);
      }
    });
  });

  // Render Active Tetromino Block Nodes
  current.shape.forEach((row, r) => {
    row.forEach((v, c) => {
      if (v && current.y+r >= 0) {
        drawCell(ctx, current.x+c, current.y+r, current.type);
      }
    });
  });
}

function drawMini(cx, canvasW, canvasH, type, sz=22) {
  cx.clearRect(0, 0, canvasW, canvasH);
  if (!type) return;
  const shape = SHAPES[type][0];
  const rows  = shape.length;
  const cols  = shape[0].length;
  const ox = Math.floor((canvasW - cols * sz) / 2);
  const oy = Math.floor((canvasH - rows * sz) / 2);

  shape.forEach((row, r) => {
    row.forEach((v, c) => {
      if (!v) return;
      const px = ox + c * sz;
      const py = oy + r * sz;
      cx.fillStyle = COLORS[type];
      cx.fillRect(px+1, py+1, sz-2, sz-2);
      cx.fillStyle = 'rgba(255,255,255,0.2)';
      cx.fillRect(px+2, py+2, sz-4, 2);
    });
  });
}

function drawHold() {
  hctx.clearRect(0, 0, hc.width, hc.height);
  if (!held) return;
  hctx.globalAlpha = holdUsed ? 0.35 : 1;
  drawMini(hctx, hc.width, hc.height, held, 22);
  hctx.globalAlpha = 1;
}

function drawNext() {
  nctx.clearRect(0, 0, nc.width, nc.height);
  const slotH = nc.height / NEXT_VISIBLE;
  
  queue.slice(0, NEXT_VISIBLE).forEach((type, i) => {
    const shape = SHAPES[type][0];
    const rows  = shape.length;
    const cols  = shape[0].length;
    const sz    = i === 0 ? 24 : 18;
    const ox    = Math.floor((nc.width  - cols * sz) / 2);
    const oy    = Math.floor(i * slotH + (slotH - rows * sz) / 2);
    
    shape.forEach((row, r) => {
      row.forEach((v, c) => {
        if (!v) return;
        const px = ox + c * sz;
        const py = oy + r * sz;
        nctx.globalAlpha = i === 0 ? 1 : 0.45;
        nctx.fillStyle   = COLORS[type];
        nctx.fillRect(px+1, py+1, sz-2, sz-2);
      });
    });
  });
  nctx.globalAlpha = 1;
}

// =========================================
//  ANIMATION PROCESSING TIMELOOP
// =========================================
function loop(ts) {
  if (!gameRunning || paused) return;
  const dt = ts - lastTime;
  lastTime = ts;

  // Automated Handling Tick (DAS Engine)
  if (dasDir !== 0) {
    das += dt;
    if (das >= DAS) {
      arr += dt;
      const steps = Math.floor(arr / ARR);
      for (let i = 0; i < steps; i++) {
        moveH(dasDir);
      }
      arr %= ARR;
    }
  }

  // Gravity Drop Tick
  if (ts - dropTimer >= dropInterval) {
    if (!hits(current, 0, 1)) {
      current.y++;
      dropTimer = ts;
      if (hits(current, 0, 1)) startLock();
    } else {
      startLock();
    }
  }

  // Absolute Lock Delay Processor
  if (lockDelay !== null && ts - lockDelay >= LOCK_DELAY) {
    lockDelay = null;
    if (hits(current, 0, 1)) {
      lockPiece();
      return;
    }
  }

  drawBoard();
  animId = requestAnimationFrame(loop);
}

// =========================================
//  INTERACTIVE KEY INPUT CONTROL
// =========================================
document.addEventListener('keydown', e => {
  resumeAudio();
  if (keysDown && keysDown[e.code]) return;
  if (!keysDown) keysDown = {};
  keysDown[e.code] = true;

  if (!gameRunning && e.code !== 'KeyP') return;

  if (e.code === 'KeyP' || e.code === 'Escape') {
    e.preventDefault();
    togglePause();
    return;
  }

  if (paused) return;

  switch (e.code) {
    case 'ArrowLeft':  case 'KeyA': e.preventDefault(); moveH(-1); dasDir=-1; das=0; arr=0; break;
    case 'ArrowRight': case 'KeyD': e.preventDefault(); moveH(1);  dasDir=1;  das=0; arr=0; break;
    case 'ArrowUp':    case 'KeyX': e.preventDefault(); rotate(1);  break;
    case 'KeyZ': case 'ControlLeft': case 'ControlRight': e.preventDefault(); rotate(-1); break;
    case 'ArrowDown':  case 'KeyS': e.preventDefault(); softDrop(); break;
    case 'Space':      e.preventDefault(); hardDrop();  break;
    case 'KeyC': case 'ShiftLeft': case 'ShiftRight': e.preventDefault(); hold(); break;
  }
});

document.addEventListener('keyup', e => {
  if (keysDown) keysDown[e.code] = false;
  if (['ArrowLeft','KeyA','ArrowRight','KeyD'].includes(e.code)) {
    dasDir = 0; das = 0; arr = 0;
  }
});

// =========================================
//  INITIALIZATION STATE MACHINE CONTROLS
// =========================================
function startGame(mode) {
  gameMode = mode;
  board    = Array.from({length: ROWS}, () => Array(COLS).fill(0));
  bag      = newBag();
  queue    = [];
  while (queue.length < NEXT_VISIBLE + 2) queue.push(pullFromBag());
  held     = null;
  holdUsed = false;
  score    = 0; level = 1; lines = 0; combo = -1;
  dropInterval = calcDrop();
  dropTimer    = performance.now();
  lockDelay    = null; lockMoves = 0;
  gameRunning  = true;
  paused       = false;
  keysDown     = {}; dasDir = 0; das = 0; arr = 0;

  document.getElementById('timerLabel').textContent = 'TIME';
  document.getElementById('timer').textContent = '0:00.00';

  hideAll();
  updateHUD();
  drawHold();

  current = makePiece(queue.shift());
  drawNext();

  if (mode === 'sprint') startSprintTimer();
  else clearInterval(timerInterval);

  lastTime = performance.now();
  cancelAnimationFrame(animId);
  animId = requestAnimationFrame(loop);
}

function togglePause() {
  if (!gameRunning) return;
  paused = !paused;
  if (paused) {
    showMsg('PAUSED', 'Press P or click Resume', 'RESUME', togglePause);
  } else {
    hideAll();
    lastTime  = performance.now();
    dropTimer = performance.now();
    if (gameMode === 'sprint' && !sprintDone) {
      sprintStart = performance.now() - sprintTime;
    }
    animId = requestAnimationFrame(loop);
  }
}

function doGameOver() {
  gameRunning = false;
  clearInterval(timerInterval);
  cancelAnimationFrame(animId);
  SFX.gameOver();
  setTimeout(() => {
    showMsg(
      'GAME OVER',
      `Score: ${score.toLocaleString()}`,
      'PLAY AGAIN',
      () => startGame(gameMode)
    );
  }, 300);
}

function hideAll() {
  document.getElementById('overlayMode').classList.add('hidden');
  document.getElementById('overlayMsg').classList.add('hidden');
}

function showMsg(title, subHTML, btnLabel, btnAction) {
  document.getElementById('overlayMode').classList.add('hidden');
  const el = document.getElementById('overlayMsg');
  document.getElementById('overlayTitle').textContent = title;
  document.getElementById('overlaySub').innerHTML = subHTML;
  const btn = document.getElementById('overlayBtn');
  btn.textContent = btnLabel;
  btn.onclick = () => { hideAll(); btnAction(); };
  document.getElementById('overlayMenu').onclick = () => {
    gameRunning = false;
    clearInterval(timerInterval);
    cancelAnimationFrame(animId);
    hideAll();
    document.getElementById('overlayMode').classList.remove('remove');
    document.getElementById('overlayMode').classList.remove('hidden');
  };
  el.classList.remove('hidden');
}

document.getElementById('btnEndless').onclick = () => startGame('endless');
document.getElementById('btnSprint').onclick  = () => startGame('sprint');