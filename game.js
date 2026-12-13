const canvas = document.getElementById("game");
const ctx = canvas.getContext("2d");
const mapCanvas = document.getElementById("map");
const mapCtx = mapCanvas.getContext("2d");

const menu = document.getElementById("menu");
const hud = document.getElementById("hud");
const nameInput = document.getElementById("name");
const hotbar = document.getElementById("hotbar");

const WORLD_SIZE = 30;
const FOV = Math.PI / 3;
const BLOCKS = [
  { name: "Grass", color: "#66b84e" },
  { name: "Stone", color: "#8d9699" },
  { name: "Brick", color: "#b86b50" },
  { name: "Wood",  color: "#9c6942" },
  { name: "Gold",  color: "#edbd54" }
];

let world;
let player;
let selected = 0;
let playing = false;
let keys = {};
let lastTime = 0;
let socket;
let players = {};
let selfId = null;
let lastNetworkSend = 0;

function resize() {
  canvas.width = innerWidth;
  canvas.height = innerHeight;
}
addEventListener("resize", resize);
resize();

function generateWorld() {
  world = [];
  for (let y = 0; y < WORLD_SIZE; y++) {
    world[y] = [];
    for (let x = 0; x < WORLD_SIZE; x++) {
      const edge = x === 0 || y === 0 || x === WORLD_SIZE - 1 || y === WORLD_SIZE - 1;
      if (edge) {
        world[y][x] = 3 + ((x + y) % 2);
      } else {
        const hill = Math.sin(x * 0.45) + Math.cos(y * 0.38);
        world[y][x] = hill > 1.25 ? 2 : 1;
        if (x > 10 && x < 18 && y > 10 && y < 18) world[y][x] = 1;
      }
    }
  }
  // Build a central courtyard and tower.
  for (let y = 12; y <= 17; y++) {
    for (let x = 12; x <= 17; x++) world[y][x] = 0;
  }
  for (const [x, y] of [[10,10],[19,10],[10,19],[19,19]]) {
    for (let yy = y - 1; yy <= y + 1; yy++) {
      for (let xx = x - 1; xx <= x + 1; xx++) {
        if (xx > 0 && yy > 0 && xx < WORLD_SIZE - 1 && yy < WORLD_SIZE - 1) world[yy][xx] = 3;
      }
    }
  }
  player = { x: 15.5, y: 15.5, angle: 0, height: 1.55, bob: 0 };
}

function connectMultiplayer(name) {
  const protocol = location.protocol === "https:" ? "wss:" : "ws:";
  socket = new WebSocket(`${protocol}//${location.host}`);
  socket.addEventListener("message", (event) => {
    const message = JSON.parse(event.data);
    if (message.type === "welcome") {
      selfId = message.id;
      world = message.world;
    } else if (message.type === "players") {
      players = message.players;
    } else if (message.type === "world") {
      world = message.world;
    } else if (message.type === "block") {
      if (world && world[message.y]) world[message.y][message.x] = message.value;
    } else if (message.type === "player-left") {
      delete players[message.id];
    }
  });
  socket.addEventListener("open", () => {
    socket.send(JSON.stringify({ type: "join", name }));
  });
}

function heightAt(x, y) {
  if (x < 0 || y < 0 || x >= WORLD_SIZE || y >= WORLD_SIZE) return 4;
  return world[y][x];
}

function createHotbar() {
  hotbar.innerHTML = "";
  BLOCKS.forEach((block, i) => {
    const slot = document.createElement("div");
    slot.className = "slot" + (i === selected ? " active" : "");
    slot.innerHTML = `<div class="swatch" style="background:${block.color}"></div>`;
    hotbar.appendChild(slot);
  });
}

document.getElementById("play").addEventListener("click", () => {
  const name = nameInput.value.trim() || "Player";
  document.getElementById("player-name").textContent = name;
  generateWorld();
  connectMultiplayer(name);
  createHotbar();
  menu.classList.add("hidden");
  hud.classList.remove("hidden");
  playing = true;
  canvas.requestPointerLock?.();
  lastTime = performance.now();
  requestAnimationFrame(loop);
});

document.addEventListener("pointerlockchange", () => {
  if (playing && document.pointerLockElement !== canvas) {
    // The game stays active; pressing the game requests pointer lock.
  }
});

canvas.addEventListener("click", () => {
  if (playing) canvas.requestPointerLock?.();
});

document.addEventListener("mousemove", (event) => {
  if (playing && document.pointerLockElement === canvas) {
    player.angle += event.movementX * 0.0022;
  }
});

document.addEventListener("keydown", (event) => {
  keys[event.code] = true;
  if (/^Digit[1-5]$/.test(event.code)) {
    selected = Number(event.code.slice(-1)) - 1;
    createHotbar();
  }
});
document.addEventListener("keyup", (event) => keys[event.code] = false);

canvas.addEventListener("mousedown", (event) => {
  if (!playing) return;
  if (!document.pointerLockElement) canvas.requestPointerLock?.();
  if (event.button === 0) mine();
  if (event.button === 2) build();
});
canvas.addEventListener("contextmenu", (event) => event.preventDefault());

function raycast(maxDistance = 6) {
  let rx = player.x;
  let ry = player.y;
  const dx = Math.cos(player.angle);
  const dy = Math.sin(player.angle);
  for (let i = 0; i < maxDistance * 20; i++) {
    rx += dx / 20;
    ry += dy / 20;
    const mapX = Math.floor(rx);
    const mapY = Math.floor(ry);
    if (heightAt(mapX, mapY) > 0) {
      return {
        x: mapX,
        y: mapY,
        distance: Math.hypot(rx - player.x, ry - player.y),
        side: Math.abs(rx - Math.round(rx)) < Math.abs(ry - Math.round(ry)) ? "x" : "y"
      };
    }
  }
  return null;
}

function mine() {
  const hit = raycast();
  if (!hit) return;
  if (heightAt(hit.x, hit.y) <= 1) world[hit.y][hit.x] = 0;
  else world[hit.y][hit.x]--;
  sendBlock(hit.x, hit.y, world[hit.y][hit.x]);
}

function build() {
  const hit = raycast();
  if (!hit) return;
  let bx = hit.x;
  let by = hit.y;
  if (hit.side === "x") bx += Math.cos(player.angle) > 0 ? -1 : 1;
  else by += Math.sin(player.angle) > 0 ? -1 : 1;
  if (bx > 0 && by > 0 && bx < WORLD_SIZE - 1 && by < WORLD_SIZE - 1) {
    const current = world[by][bx];
    if (current < 4) world[by][bx] = selected + 1;
    sendBlock(bx, by, world[by][bx]);
  }
}

function sendBlock(x, y, value) {
  if (socket?.readyState === WebSocket.OPEN) {
    socket.send(JSON.stringify({ type: "block", x, y, value }));
  }
}

function update(dt) {
  const forward = (keys.KeyW ? 1 : 0) - (keys.KeyS ? 1 : 0);
  const strafe = (keys.KeyD ? 1 : 0) - (keys.KeyA ? 1 : 0);
  const speed = (keys.ShiftLeft ? 5 : 3) * dt;
  if (forward || strafe) {
    const fx = Math.cos(player.angle);
    const fy = Math.sin(player.angle);
    const rx = -fy;
    const ry = fx;
    const dx = (fx * forward + rx * strafe) * speed;
    const dy = (fy * forward + ry * strafe) * speed;
    tryMove(player.x + dx, player.y);
    tryMove(player.x, player.y + dy);
    player.bob += dt * (speed > .06 ? 9 : 5);
  } else {
    player.bob *= 0.92;
  }
}

function tryMove(nx, ny) {
  const radius = 0.22;
  const positions = [[nx,ny],[nx-radius,ny],[nx+radius,ny],[nx,ny-radius],[nx,ny+radius]];
  const blocked = positions.some(([x,y]) => heightAt(Math.floor(x), Math.floor(y)) > 1);
  if (!blocked) {
    player.x = nx;
    player.y = ny;
  }
}

function drawSky() {
  const horizon = canvas.height / 2 + Math.sin(player.bob) * 3;
  const sky = ctx.createLinearGradient(0, 0, 0, horizon);
  sky.addColorStop(0, "#79c5f3");
  sky.addColorStop(1, "#d7eff4");
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, canvas.width, horizon);

  ctx.fillStyle = "#eef6a8";
  ctx.beginPath();
  ctx.arc(canvas.width * 0.78, canvas.height * 0.16, 38, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = "rgba(255,255,255,.85)";
  for (let i = 0; i < 7; i++) {
    const cx = ((i * 230 - performance.now() * 0.004) % (canvas.width + 300)) - 100;
    ctx.fillRect(cx, 70 + (i % 3) * 38, 90, 12);
    ctx.fillRect(cx + 15, 58 + (i % 3) * 38, 55, 16);
  }

  const ground = ctx.createLinearGradient(0, horizon, 0, canvas.height);
  ground.addColorStop(0, "#74a84b");
  ground.addColorStop(1, "#3e7739");
  ctx.fillStyle = ground;
  ctx.fillRect(0, horizon, canvas.width, canvas.height - horizon);
}

function castView() {
  const w = canvas.width;
  const h = canvas.height;
  const resolution = Math.max(1, Math.floor(w / 500));
  for (let column = 0; column < w; column += resolution) {
    const camera = (column / w - 0.5) * FOV;
    const rayAngle = player.angle + camera;
    const hit = raycastForAngle(rayAngle);
    if (!hit) continue;
    const corrected = hit.distance * Math.cos(camera);
    const wallHeight = hit.height * h * 0.34;
    const wallTop = h / 2 - wallHeight / 2 + (1.55 - player.height) * h * 0.25;
    const wallBottom = wallTop + wallHeight;
    const shade = Math.max(.38, 1 - corrected / 18) * (hit.side ? .82 : 1);
    ctx.fillStyle = shadeColor(hit.color, shade);
    ctx.fillRect(column, wallTop, resolution + 1, wallBottom - wallTop);
    ctx.fillStyle = shadeColor(hit.color, shade * .72);
    ctx.fillRect(column, wallBottom - 3, resolution + 1, 3);

    if (hit.height > 1) {
      ctx.fillStyle = `rgba(255,255,255,${Math.max(0, .12 - corrected / 300)})`;
      ctx.fillRect(column, wallTop, resolution + 1, 2);
    }
  }
}

function raycastForAngle(angle) {
  let rx = player.x;
  let ry = player.y;
  const dx = Math.cos(angle);
  const dy = Math.sin(angle);
  for (let i = 0; i < 400; i++) {
    rx += dx / 40;
    ry += dy / 40;
    const mx = Math.floor(rx);
    const my = Math.floor(ry);
    if (heightAt(mx, my) > 0) {
      const base = heightAt(mx, my);
      const color = BLOCKS[Math.min(base - 1, BLOCKS.length - 1)].color;
      return {
        distance: Math.hypot(rx - player.x, ry - player.y),
        height: base,
        color,
        side: Math.abs(rx - Math.round(rx)) < Math.abs(ry - Math.round(ry))
      };
    }
  }
  return null;
}

function shadeColor(hex, factor) {
  const r = parseInt(hex.slice(1,3), 16);
  const g = parseInt(hex.slice(3,5), 16);
  const b = parseInt(hex.slice(5,7), 16);
  return `rgb(${Math.floor(r*factor)},${Math.floor(g*factor)},${Math.floor(b*factor)})`;
}

function drawMinimap() {
  const size = mapCanvas.width;
  const scale = size / WORLD_SIZE;
  mapCtx.clearRect(0, 0, size, size);
  mapCtx.fillStyle = "#73a84f";
  mapCtx.fillRect(0, 0, size, size);
  for (let y = 0; y < WORLD_SIZE; y++) {
    for (let x = 0; x < WORLD_SIZE; x++) {
      if (world[y][x] > 0) {
        mapCtx.fillStyle = shadeColor(BLOCKS[Math.min(world[y][x]-1,4)].color, .8);
        mapCtx.fillRect(x * scale, y * scale, scale + 1, scale + 1);
      }
    }
  }
  mapCtx.save();
  mapCtx.translate(player.x * scale, player.y * scale);
  mapCtx.rotate(player.angle);
  mapCtx.fillStyle = "#fff";
  mapCtx.beginPath();
  mapCtx.moveTo(8, 0);
  mapCtx.lineTo(-5, -5);
  mapCtx.lineTo(-5, 5);
  mapCtx.closePath();
  mapCtx.fill();
  mapCtx.restore();
  for (const [id, other] of Object.entries(players)) {
    if (id === selfId) continue;
    mapCtx.fillStyle = "#ffb44a";
    mapCtx.beginPath();
    mapCtx.arc(other.x * scale, other.y * scale, 3, 0, Math.PI * 2);
    mapCtx.fill();
  }
}

function drawRemotePlayers() {
  for (const [id, other] of Object.entries(players)) {
    if (id === selfId) continue;
    const dx = other.x - player.x;
    const dy = other.y - player.y;
    const distance = Math.hypot(dx, dy);
    if (distance < 0.15 || distance > 16) continue;
    let relativeAngle = Math.atan2(dy, dx) - player.angle;
    while (relativeAngle > Math.PI) relativeAngle -= Math.PI * 2;
    while (relativeAngle < -Math.PI) relativeAngle += Math.PI * 2;
    if (Math.abs(relativeAngle) > FOV * 0.65) continue;
    const obstacle = raycastForAngle(player.angle + relativeAngle);
    if (obstacle && obstacle.distance < distance - 0.25) continue;
    const screenX = canvas.width / 2 + Math.tan(relativeAngle) / Math.tan(FOV / 2) * canvas.width / 2;
    const avatarHeight = Math.max(24, canvas.height * 0.28 / distance);
    const baseY = canvas.height / 2 + avatarHeight * 0.35;
    ctx.fillStyle = "#f0c29a";
    ctx.fillRect(screenX - avatarHeight * 0.12, baseY - avatarHeight, avatarHeight * 0.24, avatarHeight * 0.24);
    ctx.fillStyle = "#4e83c5";
    ctx.fillRect(screenX - avatarHeight * 0.18, baseY - avatarHeight * 0.76, avatarHeight * 0.36, avatarHeight * 0.76);
    ctx.fillStyle = "#294a78";
    ctx.fillRect(screenX - avatarHeight * 0.15, baseY - avatarHeight * 0.28, avatarHeight * 0.12, avatarHeight * 0.28);
    ctx.fillRect(screenX + avatarHeight * 0.03, baseY - avatarHeight * 0.28, avatarHeight * 0.12, avatarHeight * 0.28);
    ctx.fillStyle = "white";
    ctx.font = "900 13px Nunito, sans-serif";
    ctx.textAlign = "center";
    ctx.shadowColor = "#000";
    ctx.shadowBlur = 3;
    ctx.fillText(other.name || "Player", screenX, baseY - avatarHeight - 8);
    ctx.shadowBlur = 0;
  }
}

function loop(time) {
  if (!playing) return;
  const dt = Math.min((time - lastTime) / 1000, 0.05);
  lastTime = time;
  update(dt);
  drawSky();
  castView();
  drawRemotePlayers();
  drawMinimap();
  if (socket?.readyState === WebSocket.OPEN && time - lastNetworkSend > 80) {
    socket.send(JSON.stringify({ type: "move", x: player.x, y: player.y, angle: player.angle }));
    lastNetworkSend = time;
  }
  requestAnimationFrame(loop);
}
