const canvas = document.getElementById("game");
const ctx = canvas.getContext("2d");
// ---------- Mobile controls ----------
let btnLeftHeld = false;
let btnRightHeld = false;
let btnFireHeld = false;

const scoreEl = document.getElementById("score");
const livesEl = document.getElementById("lives");
const hintEl  = document.getElementById("hint");

let W = canvas.width, H = canvas.height;
// ---------- Responsive layout ----------
const LAYOUT = {
  shipYRatio: 0.86,        // מיקום השחקן (86% מהגובה)
  enemyMinYRatio: 0.08,    // התחלת אויבים
  enemyMaxYRatio: 0.22,    // סוף אויבים
  safeGapRatio: 0.32       // מרחק ביטחון מהשחקן
};


const ASPECT = 520 / 900; // גובה/רוחב
// ---------- Responsive scale (sizes) ----------
let SCALE = 1;

const SIZES = {
  shipR: 16,
  enemyR: 16,
  bulletR: 4,
  enemyShotR: 5,
  asteroidMinR: 16,
  asteroidMaxR: 34,

  shipGunOffset: 18, // כמה מעל השחקן יוצא הכדור
  enemyGunOffset: 18
};

function applyScale() {
  // קנה מידה ביחס לגודל המקורי 900x520 (שומר פרופורציה)
  SCALE = Math.min(W / 900, H / 520);

  // גבולות כדי שלא יהיה קטן מדי או גדול מדי
  SCALE = clamp(SCALE, 0.62, 1.0);

  SIZES.shipR = Math.round(16 * SCALE);
  SIZES.enemyR = Math.round(16 * SCALE);
  SIZES.bulletR = Math.max(3, Math.round(4 * SCALE));
  SIZES.enemyShotR = Math.max(4, Math.round(5 * SCALE));

  SIZES.asteroidMinR = Math.round(16 * SCALE);
  SIZES.asteroidMaxR = Math.round(34 * SCALE);

  SIZES.shipGunOffset = Math.round(18 * SCALE);
  SIZES.enemyGunOffset = Math.round(18 * SCALE);

  // עדכון רדיוסי השחקן (חשוב לקוליז'נים)
  ship.r = SIZES.shipR;
}

function fitToScreen() {
  const dpr = window.devicePixelRatio || 1;

  // רוחב פנוי (הגבלה למקסימום 900)
  const maxWidth = 900;
  const paddingX = 16;

  // גובה פנוי במסך (מורידים קצת בשביל header+hud)
  const paddingY = 220; // אפשר לכוון: 180–260 לפי איך זה נראה אצלך

  const availW = Math.min(maxWidth, window.innerWidth - paddingX);
  const availH = Math.max(240, window.innerHeight - paddingY);

  // שומרים יחס: קודם מחשבים לפי רוחב
  let cssW = availW;
  let cssH = Math.floor(cssW * ASPECT);

  // אם הגובה לא נכנס — מצמצמים לפי גובה
  if (cssH > availH) {
    cssH = availH;
    cssW = Math.floor(cssH / ASPECT);
  }

  canvas.style.width = cssW + "px";
  canvas.style.height = cssH + "px";

  canvas.width = Math.floor(cssW * dpr);
  canvas.height = Math.floor(cssH * dpr);

  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  // חשוב: המידות הלוגיות של המשחק
  W = cssW;
  H = cssH;
 

}


// ---------- Helpers ----------
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const rnd = (a, b) => a + Math.random() * (b - a);

function circleHit(ax, ay, ar, bx, by, br) {
  const dx = ax - bx, dy = ay - by;
  return (dx*dx + dy*dy) <= (ar + br) * (ar + br);
}
// ---------- SFX (WebAudio) ----------
let audioCtx = null;

function ensureAudio() {
  if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
  if (audioCtx.state === "suspended") audioCtx.resume();
}

addEventListener("pointerdown", () => ensureAudio(), { once: true }); // מפעיל אודיו בלחיצה הראשונה

function beep(freq, durMs, gainVal = 0.06, type = "square") {
  ensureAudio();
  const t0 = audioCtx.currentTime;

  const osc = audioCtx.createOscillator();
  const gain = audioCtx.createGain();

  osc.type = type;
  osc.frequency.setValueAtTime(freq, t0);

  gain.gain.setValueAtTime(0.0001, t0);
  gain.gain.exponentialRampToValueAtTime(gainVal, t0 + 0.01);
  gain.gain.exponentialRampToValueAtTime(0.0001, t0 + durMs / 1000);

  osc.connect(gain);
  gain.connect(audioCtx.destination);

  osc.start(t0);
  osc.stop(t0 + durMs / 1000 + 0.02);
}

function playSfx(name) {
  if (name === "shoot")    beep(700, 60, 0.05, "square");
  if (name === "explode")  beep(240, 120, 0.09, "sawtooth");
  if (name === "hit")      beep(160, 140, 0.11, "triangle");
  if (name === "gameover") beep(110, 260, 0.12, "sawtooth");
}

// ---------- Game state ----------
let keys = new Set();

let bullets = [];
let asteroids = [];

let enemies = [];
let enemyShots = [];
let enemySpawnTimer = 0;

let stars = [];
let highScore = 0;
let bestLevel = 0;
let score = 0;
let lives = 3;
let gameOver = false;
let lastShot = 0;

let spawnTimer = 0;

let invincibleUntil = 0; // חסינות אחרי פגיעה (ms)
// ---------- Levels (by score) ----------
// במקום spawnFactor נקרא לזה spawnRate (קצב ספון)
// ערך קטן = איטי, ערך גדול = מהיר

// בתוך ה-LEVELS:
// ---------- Levels (by score) ----------
const LEVELS = [
  { score: 0,    enemySpeedMul: 0.4, spawnRate: 0.3, fireRateMul: 0.5 },  // התחלה איטית מאוד
  { score: 100,  enemySpeedMul: 0.5, spawnRate: 0.4, fireRateMul: 0.6 },
  { score: 250,  enemySpeedMul: 0.65, spawnRate: 0.55, fireRateMul: 0.75 },
  { score: 450,  enemySpeedMul: 0.8, spawnRate: 0.7, fireRateMul: 0.9 },
  { score: 700,  enemySpeedMul: 0.95, spawnRate: 0.85, fireRateMul: 1.1 },
  { score: 1000, enemySpeedMul: 1.1, spawnRate: 1.0, fireRateMul: 1.3 },   // רמה בסיסית
  { score: 1400, enemySpeedMul: 1.25, spawnRate: 1.2, fireRateMul: 1.5 },
  { score: 1900, enemySpeedMul: 1.4, spawnRate: 1.4, fireRateMul: 1.7 },
  { score: 2500, enemySpeedMul: 1.6, spawnRate: 1.6, fireRateMul: 1.9 },
  { score: 3200, enemySpeedMul: 1.8, spawnRate: 1.8, fireRateMul: 2.1 },
  { score: 4000, enemySpeedMul: 2.0, spawnRate: 2.0, fireRateMul: 2.3 },
];

let enemySpeedFactor = 1;
let spawnRate = 1; // שינוי שם מ-spawnFactor ל-spawnRate
let fireRateFactor = 1;
let currentLevelIndex = 0;  // הוסף את זה

function getLevelByScore(score) {
  let idx = 0;
  for (let i = 0; i < LEVELS.length; i++) {
    if (score >= LEVELS[i].score) idx = i;
  }
  return LEVELS[idx];
}

// ---------- HUD ----------
// ---------- HUD ----------
// ---------- HUD ----------
function updateHUD() {
  scoreEl.textContent = String(score);
  const hearts = "❤️".repeat(Math.max(0, lives));
  livesEl.textContent = lives > 0 ? `${hearts} (${lives})` : "💀 (0)";
  
  // תצוגת שלב קבועה (לא רק במעבר שלב)
  const levelEl = document.getElementById("level");
  if (levelEl) {
    levelEl.textContent = `שלב ${currentLevelIndex + 1}`;
  }
}
// במערכת הירי של האויבים - עדכון:
// במקום ה-rnd(600, 1100) הקבוע, יש להכפיל ב-fireRateFactor
// ---------- Mobile buttons ----------
// ---------- Keyboard input ----------
addEventListener("keydown", (e) => {
  const k = e.key.toLowerCase();

  if (k === "r") resetGame();

  if (["arrowleft","arrowright","arrowup","arrowdown"," "].includes(e.key.toLowerCase())) {
    e.preventDefault();  // מונע גלילה
  }

  keys.add(k);
  if (e.key === " ") keys.add("space");
});

addEventListener("keyup", (e) => {
  const k = e.key.toLowerCase();
  keys.delete(k);
  if (e.key === " ") keys.delete("space");
});


// ---------- Player ship ----------
const ship = {
  x: W/2,
  y: H * LAYOUT.shipYRatio,

  r: SIZES.shipR,

  vx: 0,
  speed: 0.55,      // תאוצה
  maxV: 6.5,        // מהירות מקס
  friction: 0.90,

  invMs: 900        // חסינות אחרי פגיעה (0.9 שניות)
};

// ---------- HUD ----------


// ---------- Player hit (prevents multi-hit spam) ----------
// ---------- Player hit (prevents multi-hit spam) ----------
function hitPlayer(now) {
  if (gameOver) return;
  if (now < invincibleUntil) return;

  lives -= 1;
  playSfx("hit");

  invincibleUntil = now + ship.invMs;

  // עדכן HUD בסיסי
  scoreEl.textContent = String(score);
  const hearts = "❤️".repeat(Math.max(0, lives));
  livesEl.textContent = lives > 0 ? `${hearts} (${lives})` : "💀 (0)";

  if (lives <= 0) {
    gameOver = true;
    playSfx("gameover");
    
    // בדוק אם זה שיא חדש
    if (score > highScore) {
      highScore = score;
      bestLevel = currentLevelIndex + 1;
      hintEl.textContent = `🎉 שיא חדש! שלב ${bestLevel} עם ${highScore} נקודות! לחץ R להתחלה מחדש.`;
    } else {
      hintEl.textContent = `הגעת לשלב ${currentLevelIndex + 1} עם ${score} נקודות. השיא: שלב ${bestLevel} עם ${highScore} נקודות. לחץ R להתחלה מחדש.`;
    }
  }
}
// ---------- Stars background ----------
function initStars() {
  stars = Array.from({length: 120}, () => ({
    x: rnd(0, W), y: rnd(0, H), s: rnd(0.5, 2.2), v: rnd(0.2, 1.1)
  }));
}

function drawStars() {
  ctx.fillStyle = "rgba(255,255,255,0.85)";
  for (const s of stars) {
    ctx.globalAlpha = clamp(s.s / 2.2, 0.25, 0.9);
    ctx.fillRect(s.x, s.y, s.s, s.s);
  }
  ctx.globalAlpha = 1;
}

// ---------- Spawning ----------
function spawnAsteroid() {
  const r = rnd(SIZES.asteroidMinR, SIZES.asteroidMaxR);

  asteroids.push({
    x: rnd(r, W - r),
    y: -r - 10,
    r,
    vy: (rnd(1.2, 2.8) + score * 0.0008) * enemySpeedFactor,

    vx: rnd(-0.6, 0.6)
  });
}

function spawnEnemy() {
  const r = SIZES.enemyR;

  const fromLeft = Math.random() < 0.5;

  const minY = Math.round(H * LAYOUT.enemyMinYRatio);
  const maxY = Math.round(H * LAYOUT.enemyMaxYRatio);
  const y = rnd(minY, maxY);

  enemies.push({
    x: fromLeft ? -30 : W + 30,
    y,
    r,
    vx: fromLeft ? rnd(2.2, 3.6) : -rnd(2.2, 3.6),
    cooldown: rnd(450, 900)
  });
}



function resetGame() {
  bullets = [];
  asteroids = [];
  enemies = [];
  enemyShots = [];
  enemySpawnTimer = 0;

  score = 0;
  lives = 3;
  gameOver = false;
  lastShot = 0;
  ship.x = W / 2;
  ship.vx = 0;

  spawnTimer = 0;
  invincibleUntil = 0;

  // התחלה משלב 1 (האיטי)
  currentLevelIndex = 0;
  enemySpeedFactor = 0.4;  // מהירות התחלתית איטית
  spawnRate = 0.3;         // קצב ספון התחלתי איטי מאוד
  fireRateFactor = 0.5;    // קצב ירי התחלתי איטי מאוד
  
  // עדכון ה-HUD כולל השלב
  updateHUD();
  
  // הודעה על תחילת משחק
  hintEl.textContent = `התחל! שלב ${currentLevelIndex + 1}`;
  setTimeout(() => hintEl.textContent = "", 1200);

  initStars();
}





// ---------- Input ----------
addEventListener("keydown", (e) => {
  const k = e.key.toLowerCase();
  if (k === "r") resetGame();

  if (["arrowleft", "arrowright", " "].includes(e.key)) e.preventDefault();

  keys.add(k);
  if (e.key === " ") keys.add("space");
});

addEventListener("keyup", (e) => {
  const k = e.key.toLowerCase();
  keys.delete(k);
  if (e.key === " ") keys.delete("space");
});

// ---------- Shooting ----------
function shoot(now) {
  if (now - lastShot < 140) return; // קצב ירי
  lastShot = now;
  bullets.push({ x: ship.x, y: ship.y - SIZES.shipGunOffset, r: SIZES.bulletR, vy: -9 });

  playSfx("shoot");

}

// ---------- Draw ----------
function drawShip() {
  ctx.save();
  ctx.translate(ship.x, ship.y);

  // הבהוב בזמן חסינות
  const inv = performance.now() < invincibleUntil;
  if (inv && Math.floor(performance.now() / 80) % 2 === 0) {
    ctx.restore();
    return;
  }

  ctx.beginPath();
  ctx.moveTo(0, -18);
  ctx.lineTo(14, 16);
  ctx.lineTo(0, 10);
  ctx.lineTo(-14, 16);
  ctx.closePath();

  ctx.fillStyle = "rgba(220,240,255,0.95)";
  ctx.fill();
  ctx.strokeStyle = "rgba(120,190,255,0.75)";
  ctx.lineWidth = 2;
  ctx.stroke();

  if (Math.abs(ship.vx) > 0.7 && !gameOver) {
    ctx.beginPath();
    ctx.moveTo(-6, 16);
    ctx.lineTo(0, 30);
    ctx.lineTo(6, 16);
    ctx.closePath();
    ctx.fillStyle = "rgba(255,170,60,0.9)";
    ctx.fill();
  }

  ctx.restore();
}

function drawBullet(b) {
  ctx.beginPath();
  ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2);
  ctx.fillStyle = "rgba(255,240,170,0.95)";
  ctx.fill();
}

function drawAsteroid(a) {
  ctx.beginPath();
  ctx.arc(a.x, a.y, a.r, 0, Math.PI * 2);
  ctx.fillStyle = "rgba(180,190,210,0.55)";
  ctx.fill();
  ctx.strokeStyle = "rgba(230,240,255,0.25)";
  ctx.lineWidth = 2;
  ctx.stroke();
}

function drawEnemy(e) {
  ctx.save();
  ctx.translate(e.x, e.y);

  ctx.beginPath();
  ctx.moveTo(0, 14);
  ctx.lineTo(18, 0);
  ctx.lineTo(0, -14);
  ctx.lineTo(-18, 0);
  ctx.closePath();

  ctx.fillStyle = "rgba(255,120,140,0.9)";
  ctx.fill();
  ctx.strokeStyle = "rgba(255,200,210,0.35)";
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.restore();
}

function drawEnemyShot(s) {
  ctx.beginPath();
  ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
  ctx.fillStyle = "rgba(255,90,90,0.95)";
  ctx.fill();
}

function drawGameOver() {
  ctx.save();
  ctx.fillStyle = "rgba(0,0,0,0.65)";
  ctx.fillRect(0, 0, W, H);

  ctx.fillStyle = "rgba(255,255,255,0.95)";
  ctx.font = "700 42px system-ui";
  ctx.textAlign = "center";
  ctx.fillText("Game Over", W/2, H/2 - 60);

  // הצג את השלב הסופי והניקוד
  ctx.font = "500 24px system-ui";
  ctx.fillText(`הגעת לשלב ${currentLevelIndex + 1}`, W/2, H/2 - 10);
  ctx.fillText(`ניקוד: ${score}`, W/2, H/2 + 30);

  ctx.font = "500 18px system-ui";
  ctx.fillText("לחץ R כדי להתחיל מחדש", W/2, H/2 + 80);
  ctx.restore();
}

// ---------- Update loop ----------
// ---------- Update loop ----------
let last = performance.now();

function tick(now) {
  const dt = Math.min(32, now - last);
  last = now;

  // Background
  ctx.clearRect(0, 0, W, H);

  // stars movement
  for (const s of stars) {
    s.y += s.v * (dt / 16);
    if (s.y > H) { s.y = -2; s.x = rnd(0, W); }
  }
  drawStars();

  if (!gameOver) {
    // --- Level system ---
    const currentLvl = getLevelByScore(score);
    
    // עדכון חלקי של המהירות והספאון לפי שלב
    enemySpeedFactor += (currentLvl.enemySpeedMul - enemySpeedFactor) * 0.008;
    spawnRate += (currentLvl.spawnRate - spawnRate) * 0.008;
    fireRateFactor += (currentLvl.fireRateMul - fireRateFactor) * 0.008;

    // הצגת הודעה קצרה לשחקן כשיש מעבר שלב
    const newLevelIndex = LEVELS.indexOf(currentLvl);
    if (newLevelIndex !== currentLevelIndex) {
      currentLevelIndex = newLevelIndex;
      hintEl.textContent = `שלב ${currentLevelIndex + 1}`;
      setTimeout(() => hintEl.textContent = "", 1200);
      updateHUD();
    }

    // movement (keyboard + mobile)
    const left = keys.has("arrowleft") || keys.has("a") || btnLeftHeld;
    const right = keys.has("arrowright") || keys.has("d") || btnRightHeld;

    if (left) ship.vx -= ship.speed * (dt / 16);
    if (right) ship.vx += ship.speed * (dt / 16);

    // friction / מגבלה
    ship.vx *= ship.friction;
    ship.x += ship.vx;
    ship.x = clamp(ship.x, ship.r, W - ship.r);

    // shoot
    if (keys.has("space") || keys.has("k") || btnFireHeld) {
      shoot(now);
    }

    // bullets update
    for (const b of bullets) b.y += b.vy * (dt / 16);
    bullets = bullets.filter(b => b.y > -20);

    // spawn asteroids
    spawnTimer += dt;
    // כאשר spawnRate קטן, אנחנו רוצים פחות אסטרואידים (מחלקים)
    const spawnEvery = clamp((1200 - score * 0.5) / spawnRate, 350, 1200);

    if (spawnTimer >= spawnEvery) {
      spawnTimer = 0;
      spawnAsteroid();
    }

    // spawn enemies
    enemySpawnTimer += dt;
    const enemyEvery = clamp((2200 - score * 0.6) / spawnRate, 700, 2200);

    if (enemySpawnTimer >= enemyEvery) {
      enemySpawnTimer = 0;
      spawnEnemy();
    }

    // enemies update + shooting
    for (const e of enemies) {
      e.x += e.vx * (dt / 16);

      // יורים רק כשהאויב על המסך
      if (e.x < -10 || e.x > W + 10) continue;

      e.cooldown -= dt;
      if (e.cooldown <= 0) {
        // יריות איטיות בהתחלה
        const baseCooldown = 1000; // זמן בסיסי בין יריות
        e.cooldown = baseCooldown / fireRateFactor;
        
        enemyShots.push({
          x: e.x,
          y: e.y + SIZES.enemyGunOffset,
          r: SIZES.enemyShotR,
          vy: (rnd(2.5, 3.5) + score * 0.0004) * enemySpeedFactor
        });
      }
    }
    enemies = enemies.filter(e => e.x > -80 && e.x < W + 80);

    // enemy shots update
    for (const s of enemyShots) s.y += s.vy * (dt / 16);
    enemyShots = enemyShots.filter(s => s.y < H + 40);

    // asteroids update
    for (const a of asteroids) {
      a.y += a.vy * (dt / 16) * enemySpeedFactor;
      a.x += a.vx * (dt / 16);
      if (a.x < a.r || a.x > W - a.r) a.vx *= -1;
    }
    asteroids = asteroids.filter(a => a.y < H + 60);

    // collisions bullet-asteroid
    for (let i = asteroids.length - 1; i >= 0; i--) {
      const a = asteroids[i];
      let hit = false;
      for (let j = bullets.length - 1; j >= 0; j--) {
        const b = bullets[j];
        if (circleHit(a.x, a.y, a.r, b.x, b.y, b.r)) {
          bullets.splice(j, 1);
          hit = true;
          score += Math.round(10 + a.r);
          break;
        }
      }
      if (hit) {
        asteroids.splice(i, 1);
        playSfx("explode");
      }
    }

    // collisions bullet-enemy
    for (let i = enemies.length - 1; i >= 0; i--) {
      const e = enemies[i];
      let hit = false;

      for (let j = bullets.length - 1; j >= 0; j--) {
        const b = bullets[j];
        if (circleHit(e.x, e.y, e.r, b.x, b.y, b.r)) {
          bullets.splice(j, 1);
          hit = true;
          score += 50;
          break;
        }
      }
      if (hit) {
        enemies.splice(i, 1);
        playSfx("explode");
      }
    }

    // collision enemy shot - ship
    for (let i = enemyShots.length - 1; i >= 0; i--) {
      const s = enemyShots[i];
      if (circleHit(s.x, s.y, s.r, ship.x, ship.y, ship.r)) {
        enemyShots.splice(i, 1);
        hitPlayer(now);
      }
    }

    // collision ship-asteroid
    for (const a of asteroids) {
      if (circleHit(a.x, a.y, a.r, ship.x, ship.y, ship.r)) {
        hitPlayer(now);
        a.y = H + 200;
        break;
      }
    }
  }

  updateHUD();

  // draw entities
  for (const b of bullets) drawBullet(b);
  for (const s of enemyShots) drawEnemyShot(s);
  for (const a of asteroids) drawAsteroid(a);
  for (const e of enemies) drawEnemy(e);

  drawShip();

  if (gameOver) drawGameOver();

  requestAnimationFrame(tick);
}
  

function onResize() {
  fitToScreen();
  applyScale();
  // מעדכנים עולם משחק אחרי שינוי גודל
  ship.y = Math.round(H * LAYOUT.shipYRatio);

  ship.x = clamp(ship.x, ship.r, W - ship.r);

  // אם יש דברים קיימים על המסך, שלא יופיעו "תקועים" מחוץ למסך
  bullets = bullets.filter(b => b.y > -30 && b.y < H + 30);
  enemyShots = enemyShots.filter(s => s.y > -30 && s.y < H + 60);
  asteroids = asteroids.filter(a => a.y < H + 80 && a.x > -80 && a.x < W + 80);
  enemies = enemies.filter(e => e.x > -120 && e.x < W + 120);

  initStars();
}
// ---------- Mobile buttons (after functions, before start) ----------
document.addEventListener("DOMContentLoaded", () => {
  const btnLeft  = document.getElementById("btnLeft");
  const btnRight = document.getElementById("btnRight");
  const btnFire  = document.getElementById("btnFire");
  const btnReset = document.getElementById("btnReset");

  if (btnLeft) {
    btnLeft.addEventListener("touchstart", e => {
      e.preventDefault();
      btnLeftHeld = true;
    });
    btnLeft.addEventListener("touchend", () => btnLeftHeld = false);
    btnLeft.addEventListener("touchcancel", () => btnLeftHeld = false);
  }

  if (btnRight) {
    btnRight.addEventListener("touchstart", e => {
      e.preventDefault();
      btnRightHeld = true;
    });
    btnRight.addEventListener("touchend", () => btnRightHeld = false);
    btnRight.addEventListener("touchcancel", () => btnRightHeld = false);
  }

  if (btnFire) {
    btnFire.addEventListener("touchstart", e => {
      e.preventDefault();
      btnFireHeld = true;
    });
    btnFire.addEventListener("touchend", () => btnFireHeld = false);
    btnFire.addEventListener("touchcancel", () => btnFireHeld = false);
  }

  if (btnReset) {
    btnReset.addEventListener("click", resetGame);
  }
});

onResize();
window.addEventListener("resize", onResize);

// start
resetGame();
requestAnimationFrame(tick);
