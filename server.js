const http = require("http");
const fs = require("fs");
const path = require("path");
const { WebSocketServer } = require("ws");

const PORT = process.env.PORT || 4173;
const WORLD_SIZE = 30;
const root = __dirname;

function generateWorld() {
  const world = [];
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
  return world;
}

const world = generateWorld();
const players = new Map();
const contentTypes = {
  ".html": "text/html",
  ".css": "text/css",
  ".js": "text/javascript"
};

const server = http.createServer((req, res) => {
  const pathname = req.url === "/" ? "/index.html" : req.url.split("?")[0];
  const filePath = path.join(root, pathname);
  if (!filePath.startsWith(root)) {
    res.writeHead(403).end();
    return;
  }
  fs.readFile(filePath, (error, data) => {
    if (error) {
      res.writeHead(404).end("Not found");
      return;
    }
    res.setHeader("Content-Type", contentTypes[path.extname(filePath)] || "application/octet-stream");
    res.end(data);
  });
});

const wss = new WebSocketServer({ server });

function broadcast(message) {
  const data = JSON.stringify(message);
  for (const client of wss.clients) {
    if (client.readyState === 1) client.send(data);
  }
}

function broadcastPlayers() {
  const snapshot = {};
  for (const [id, player] of players) snapshot[id] = player;
  broadcast({ type: "players", players: snapshot });
}

wss.on("connection", (socket) => {
  const id = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  socket.send(JSON.stringify({ type: "welcome", id, world }));

  socket.on("message", (data) => {
    let message;
    try {
      message = JSON.parse(data.toString());
    } catch {
      return;
    }
    if (message.type === "join") {
      const spawnPoints = [
        [13.5, 13.5], [16.5, 13.5], [13.5, 16.5], [16.5, 16.5],
        [15.5, 13.5], [13.5, 15.5], [16.5, 15.5], [15.5, 16.5]
      ];
      const occupied = new Set(
        [...players.values()].map((player) => `${player.x},${player.y}`)
      );
      const [x, y] = spawnPoints.find(([x, y]) => !occupied.has(`${x},${y}`)) || [15.5, 15.5];
      players.set(id, {
        name: String(message.name || "Player").slice(0, 16),
        x,
        y,
        angle: 0
      });
      broadcastPlayers();
    } else if (message.type === "move" && players.has(id)) {
      const player = players.get(id);
      player.x = Number.isFinite(message.x) ? message.x : player.x;
      player.y = Number.isFinite(message.y) ? message.y : player.y;
      player.angle = Number.isFinite(message.angle) ? message.angle : player.angle;
    } else if (message.type === "block") {
      const x = Math.floor(message.x);
      const y = Math.floor(message.y);
      if (x >= 0 && y >= 0 && x < WORLD_SIZE && y < WORLD_SIZE) {
        const value = Math.max(0, Math.min(4, Math.floor(message.value)));
        world[y][x] = value;
        broadcast({ type: "block", x, y, value });
      }
    }
  });

  socket.on("close", () => {
    players.delete(id);
    broadcast({ type: "player-left", id });
  });
});

setInterval(broadcastPlayers, 100);

server.listen(PORT, "0.0.0.0", () => {
  console.log(`Bloxxcraft multiplayer server: http://localhost:${PORT}`);
});
