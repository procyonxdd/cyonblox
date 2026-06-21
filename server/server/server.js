// CyonBlox Server — SQLite + REST API + Socket.io
const express  = require("express");
const http     = require("http");
const { Server } = require("socket.io");
const Database = require("better-sqlite3");
const bcrypt   = require("bcryptjs");
const jwt      = require("jsonwebtoken");
const path     = require("path");
const fs       = require("fs");
const crypto   = require("crypto");

const JWT_SECRET = process.env.JWT_SECRET || "cyonblox-secret-change-in-prod";
const DB_PATH    = process.env.DB_PATH || path.join(__dirname, "cyonblox.db");

// ── DATABASE SETUP ──────────────────────────────────────────────────────────
const db = new Database(DB_PATH);
db.pragma("journal_mode = WAL");
db.pragma("foreign_keys = ON");

db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    username   TEXT    UNIQUE NOT NULL COLLATE NOCASE,
    password   TEXT    NOT NULL,
    avatar     TEXT    NOT NULL DEFAULT '{}',
    peels      INTEGER NOT NULL DEFAULT 1000,
    inventory  TEXT    NOT NULL DEFAULT '[]',
    equipped   TEXT    NOT NULL DEFAULT '[]',
    created_at TEXT    NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS friends (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id    INTEGER NOT NULL REFERENCES users(id),
    friend_id  INTEGER NOT NULL REFERENCES users(id),
    status     TEXT    NOT NULL DEFAULT 'pending',
    created_at TEXT    NOT NULL DEFAULT (datetime('now')),
    UNIQUE(user_id, friend_id)
  );

  CREATE TABLE IF NOT EXISTS games (
    id          TEXT    PRIMARY KEY,
    title       TEXT    NOT NULL,
    description TEXT    NOT NULL DEFAULT '',
    genre       TEXT    NOT NULL DEFAULT 'Adventure',
    creator_id  INTEGER NOT NULL REFERENCES users(id),
    creator     TEXT    NOT NULL,
    map_data    TEXT    NOT NULL DEFAULT '[]',
    map3d       TEXT,
    cols        INTEGER NOT NULL DEFAULT 32,
    rows        INTEGER NOT NULL DEFAULT 20,
    layers      INTEGER NOT NULL DEFAULT 8,
    scripts     TEXT    NOT NULL DEFAULT '[]',
    settings    TEXT    NOT NULL DEFAULT '{}',
    plays       INTEGER NOT NULL DEFAULT 0,
    favorites   INTEGER NOT NULL DEFAULT 0,
    rating      REAL    NOT NULL DEFAULT 0,
    rating_count INTEGER NOT NULL DEFAULT 0,
    created_at  TEXT    NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS comments (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    game_id    TEXT    NOT NULL REFERENCES games(id),
    user_id    INTEGER NOT NULL REFERENCES users(id),
    username   TEXT    NOT NULL,
    text       TEXT    NOT NULL,
    created_at TEXT    NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS shop_items (
    id          TEXT    PRIMARY KEY,
    name        TEXT    NOT NULL,
    description TEXT    NOT NULL DEFAULT '',
    category    TEXT    NOT NULL DEFAULT 'other',
    price       INTEGER NOT NULL DEFAULT 100,
    color       TEXT    NOT NULL DEFAULT '#4f8eff',
    icon        TEXT    NOT NULL DEFAULT '🎁',
    creator_id  INTEGER NOT NULL REFERENCES users(id),
    creator     TEXT    NOT NULL,
    sales       INTEGER NOT NULL DEFAULT 0,
    created_at  TEXT    NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS ratings (
    user_id  INTEGER NOT NULL REFERENCES users(id),
    game_id  TEXT    NOT NULL REFERENCES games(id),
    stars    INTEGER NOT NULL,
    PRIMARY KEY (user_id, game_id)
  );
`);

// ── HELPERS ─────────────────────────────────────────────────────────────────
const j = (v) => typeof v === "string" ? JSON.parse(v || "null") : v;
const s = (v) => JSON.stringify(v);

function parseUser(u) {
  if (!u) return null;
  return { ...u, avatar: j(u.avatar), inventory: j(u.inventory), equipped: j(u.equipped) };
}
function parseGame(g) {
  if (!g) return null;
  return {
    ...g,
    mapData:  j(g.map_data),
    map3d:    g.map3d ? j(g.map3d) : null,
    scripts:  j(g.scripts),
    settings: j(g.settings),
    createdAt: g.created_at,
    creatorId: g.creator_id,
    COLS: g.cols, ROWS: g.rows, LAYERS: g.layers,
  };
}
function publicUser(u) {
  if (!u) return null;
  const p = parseUser(u);
  return { id: p.id, username: p.username, avatar: p.avatar, peels: p.peels, inventory: p.inventory, equipped: p.equipped, createdAt: p.created_at };
}

function authMiddleware(req, res, next) {
  const token = req.headers.authorization?.replace("Bearer ", "");
  if (!token) return res.status(401).json({ error: "No token" });
  try {
    req.user = jwt.verify(token, JWT_SECRET);
    next();
  } catch {
    res.status(401).json({ error: "Invalid token" });
  }
}

// ── EXPRESS ──────────────────────────────────────────────────────────────────
const app    = express();
const server = http.createServer(app);
const io     = new Server(server, { cors: { origin: "*" } });

app.use(express.json({ limit: "10mb" }));
app.use((req, res, next) => {
  res.header("Access-Control-Allow-Origin", "*");
  res.header("Access-Control-Allow-Headers", "Content-Type, Authorization");
  res.header("Access-Control-Allow-Methods", "GET,POST,PUT,DELETE,PATCH,OPTIONS");
  if (req.method === "OPTIONS") return res.sendStatus(200);
  next();
});

// Serve website
const websitePath = path.join(__dirname, "website");
if (!fs.existsSync(websitePath)) {
  console.warn(`\n⚠️  WARNING: website folder not found at ${websitePath}`);
  console.warn(`   Static pages will 404. Make sure website/ is copied into server/ before deploying.\n`);
}
app.use(express.static(websitePath));
app.get("/health", (req,res) => res.json({ ok:true, users: db.prepare("SELECT COUNT(*) as c FROM users").get().c }));

// ── AUTH ROUTES ──────────────────────────────────────────────────────────────
app.post("/api/signup", (req, res) => {
  const { username, password, avatar } = req.body;
  if (!username || !password) return res.status(400).json({ error: "Missing fields" });
  if (!/^[a-zA-Z0-9_]{3,20}$/.test(username)) return res.status(400).json({ error: "Invalid username" });
  if (password.length < 6) return res.status(400).json({ error: "Password too short" });

  const hash = bcrypt.hashSync(password, 10);
  try {
    const result = db.prepare(
      "INSERT INTO users (username, password, avatar) VALUES (?, ?, ?)"
    ).run(username, hash, s(avatar || {}));
    const user = db.prepare("SELECT * FROM users WHERE id = ?").get(result.lastInsertRowid);
    const token = jwt.sign({ id: user.id, username: user.username }, JWT_SECRET, { expiresIn: "30d" });
    res.json({ token, user: publicUser(user) });
  } catch (e) {
    if (e.message.includes("UNIQUE")) return res.status(400).json({ error: "Username taken" });
    res.status(500).json({ error: e.message });
  }
});

app.post("/api/login", (req, res) => {
  const { username, password } = req.body;
  if (!username || !password) return res.status(400).json({ error: "Missing fields" });
  const user = db.prepare("SELECT * FROM users WHERE username = ?").get(username);
  if (!user || !bcrypt.compareSync(password, user.password))
    return res.status(401).json({ error: "Invalid credentials" });
  const token = jwt.sign({ id: user.id, username: user.username }, JWT_SECRET, { expiresIn: "30d" });
  res.json({ token, user: publicUser(user) });
});

app.get("/api/me", authMiddleware, (req, res) => {
  const user = db.prepare("SELECT * FROM users WHERE id = ?").get(req.user.id);
  res.json(publicUser(user));
});

app.put("/api/me/avatar", authMiddleware, (req, res) => {
  const { avatar } = req.body;
  db.prepare("UPDATE users SET avatar = ? WHERE id = ?").run(s(avatar), req.user.id);
  res.json({ ok: true });
});

// ── USER ROUTES ───────────────────────────────────────────────────────────────
app.get("/api/users/search", authMiddleware, (req, res) => {
  const q = req.query.q || "";
  let rows;
  if (/^\d+$/.test(q)) {
    rows = db.prepare("SELECT * FROM users WHERE id = ? LIMIT 20").all(parseInt(q));
  } else {
    rows = db.prepare("SELECT * FROM users WHERE username LIKE ? LIMIT 20").all("%" + q + "%");
  }
  res.json(rows.map(publicUser));
});

app.get("/api/users/:id", (req, res) => {
  const user = db.prepare("SELECT * FROM users WHERE id = ?").get(req.params.id);
  if (!user) return res.status(404).json({ error: "Not found" });
  res.json(publicUser(user));
});

// ── FRIENDS ROUTES ─────────────────────────────────────────────────────────────
app.get("/api/friends", authMiddleware, (req, res) => {
  const friends = db.prepare(`
    SELECT u.* FROM users u
    JOIN friends f ON (f.friend_id = u.id AND f.user_id = ? AND f.status = 'accepted')
                   OR (f.user_id = u.id AND f.friend_id = ? AND f.status = 'accepted')
  `).all(req.user.id, req.user.id);
  res.json(friends.map(publicUser));
});

app.get("/api/friends/requests", authMiddleware, (req, res) => {
  const reqs = db.prepare(`
    SELECT f.id as req_id, f.created_at, u.* FROM friends f
    JOIN users u ON u.id = f.user_id
    WHERE f.friend_id = ? AND f.status = 'pending'
  `).all(req.user.id);
  res.json(reqs.map(r => ({ reqId: r.req_id, date: r.created_at, fromUser: publicUser(r) })));
});

app.post("/api/friends/request/:toId", authMiddleware, (req, res) => {
  const toId = parseInt(req.params.toId);
  if (toId === req.user.id) return res.status(400).json({ error: "Cannot add yourself" });
  const toUser = db.prepare("SELECT id FROM users WHERE id = ?").get(toId);
  if (!toUser) return res.status(404).json({ error: "User not found" });
  // Check already friends
  const existing = db.prepare(`
    SELECT * FROM friends WHERE
    (user_id = ? AND friend_id = ?) OR (user_id = ? AND friend_id = ?)
  `).get(req.user.id, toId, toId, req.user.id);
  if (existing) return res.status(400).json({ error: existing.status === "accepted" ? "Already friends" : "Request already sent" });
  try {
    db.prepare("INSERT INTO friends (user_id, friend_id, status) VALUES (?, ?, 'pending')").run(req.user.id, toId);
    res.json({ ok: true });
  } catch(e) {
    res.status(400).json({ error: e.message });
  }
});

app.post("/api/friends/respond/:reqId", authMiddleware, (req, res) => {
  const { accept } = req.body;
  const fr = db.prepare("SELECT * FROM friends WHERE id = ? AND friend_id = ?").get(req.params.reqId, req.user.id);
  if (!fr) return res.status(404).json({ error: "Request not found" });
  if (accept) {
    db.prepare("UPDATE friends SET status = 'accepted' WHERE id = ?").run(fr.id);
  } else {
    db.prepare("DELETE FROM friends WHERE id = ?").run(fr.id);
  }
  res.json({ ok: true });
});

app.delete("/api/friends/:friendId", authMiddleware, (req, res) => {
  const fid = parseInt(req.params.friendId);
  db.prepare(`DELETE FROM friends WHERE
    (user_id = ? AND friend_id = ?) OR (user_id = ? AND friend_id = ?)
  `).run(req.user.id, fid, fid, req.user.id);
  res.json({ ok: true });
});

// ── GAMES ROUTES ──────────────────────────────────────────────────────────────
app.get("/api/games", (req, res) => {
  const { sort = "new", limit = 50, creator_id } = req.query;
  let query = "SELECT * FROM games";
  const params = [];
  if (creator_id) { query += " WHERE creator_id = ?"; params.push(creator_id); }
  if (sort === "popular") query += " ORDER BY plays DESC";
  else if (sort === "top")     query += " ORDER BY rating DESC";
  else                         query += " ORDER BY created_at DESC";
  query += ` LIMIT ${parseInt(limit) || 50}`;
  const games = db.prepare(query).all(...params);
  res.json(games.map(parseGame));
});

app.get("/api/games/:id", (req, res) => {
  const game = db.prepare("SELECT * FROM games WHERE id = ?").get(req.params.id);
  if (!game) return res.status(404).json({ error: "Not found" });
  const comments = db.prepare("SELECT * FROM comments WHERE game_id = ? ORDER BY created_at DESC LIMIT 50").all(req.params.id);
  res.json({ ...parseGame(game), comments });
});

app.post("/api/games", authMiddleware, (req, res) => {
  const { title, description, genre, mapData, map3d, COLS, ROWS, LAYERS, scripts, settings } = req.body;
  if (!title) return res.status(400).json({ error: "Title required" });
  const id = Date.now().toString() + Math.random().toString(36).slice(2,6);
  const user = db.prepare("SELECT username FROM users WHERE id = ?").get(req.user.id);
  // Remove old game with same title+creator if republishing
  db.prepare("DELETE FROM games WHERE title = ? AND creator_id = ?").run(title, req.user.id);
  db.prepare(`INSERT INTO games (id, title, description, genre, creator_id, creator, map_data, map3d, cols, rows, layers, scripts, settings)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
    id, title, description||"", genre||"Adventure",
    req.user.id, user.username,
    s(mapData||[]), map3d ? s(map3d) : null,
    COLS||32, ROWS||20, LAYERS||8,
    s(scripts||[]), s(settings||{})
  );
  res.json({ ok: true, id });
});

app.post("/api/games/:id/play", (req, res) => {
  db.prepare("UPDATE games SET plays = plays + 1 WHERE id = ?").run(req.params.id);
  res.json({ ok: true });
});

app.post("/api/games/:id/rate", authMiddleware, (req, res) => {
  const { stars } = req.body;
  if (!stars || stars < 1 || stars > 5) return res.status(400).json({ error: "Invalid stars" });
  try {
    db.prepare("INSERT OR IGNORE INTO ratings (user_id, game_id, stars) VALUES (?,?,?)").run(req.user.id, req.params.id, stars);
  } catch {}
  // Recalculate
  const agg = db.prepare("SELECT AVG(stars) as avg, COUNT(*) as cnt FROM ratings WHERE game_id = ?").get(req.params.id);
  db.prepare("UPDATE games SET rating = ?, rating_count = ? WHERE id = ?").run(agg.avg||0, agg.cnt, req.params.id);
  res.json({ ok: true, rating: agg.avg, ratingCount: agg.cnt });
});

app.post("/api/games/:id/favorite", authMiddleware, (req, res) => {
  db.prepare("UPDATE games SET favorites = favorites + 1 WHERE id = ?").run(req.params.id);
  res.json({ ok: true });
});

app.post("/api/games/:id/comment", authMiddleware, (req, res) => {
  const { text } = req.body;
  if (!text?.trim()) return res.status(400).json({ error: "Empty comment" });
  const user = db.prepare("SELECT username FROM users WHERE id = ?").get(req.user.id);
  db.prepare("INSERT INTO comments (game_id, user_id, username, text) VALUES (?,?,?,?)").run(
    req.params.id, req.user.id, user.username, text.trim().slice(0,500)
  );
  res.json({ ok: true });
});

// ── SHOP ROUTES ───────────────────────────────────────────────────────────────
app.get("/api/shop", (req, res) => {
  const { category } = req.query;
  let query = "SELECT * FROM shop_items";
  const params = [];
  if (category && category !== "all") { query += " WHERE category = ?"; params.push(category); }
  query += " ORDER BY created_at DESC";
  res.json(db.prepare(query).all(...params));
});

app.post("/api/shop", authMiddleware, (req, res) => {
  const { name, description, category, price, color, icon } = req.body;
  if (!name || !price) return res.status(400).json({ error: "Missing fields" });
  const user = db.prepare("SELECT username FROM users WHERE id = ?").get(req.user.id);
  const id = "item_" + Date.now() + Math.random().toString(36).slice(2,5);
  db.prepare(`INSERT INTO shop_items (id, name, description, category, price, color, icon, creator_id, creator)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(id, name, description||"", category||"other", parseInt(price), color||"#4f8eff", icon||"🎁", req.user.id, user.username);
  res.json({ ok: true, id });
});

app.post("/api/shop/:id/buy", authMiddleware, (req, res) => {
  const item = db.prepare("SELECT * FROM shop_items WHERE id = ?").get(req.params.id);
  if (!item) return res.status(404).json({ error: "Item not found" });
  const user = db.prepare("SELECT * FROM users WHERE id = ?").get(req.user.id);
  const inv = j(user.inventory) || [];
  if (inv.includes(item.id)) return res.status(400).json({ error: "Already owned" });
  if ((user.peels||0) < item.price) return res.status(400).json({ error: "Not enough Peels" });
  // Spend peels
  db.prepare("UPDATE users SET peels = peels - ? WHERE id = ?").run(item.price, req.user.id);
  // Add to inventory
  inv.push(item.id);
  db.prepare("UPDATE users SET inventory = ? WHERE id = ?").run(s(inv), req.user.id);
  // 70% to creator
  if (item.creator_id !== req.user.id) {
    db.prepare("UPDATE users SET peels = peels + ? WHERE id = ?").run(Math.floor(item.price * 0.7), item.creator_id);
  }
  db.prepare("UPDATE shop_items SET sales = sales + 1 WHERE id = ?").run(item.id);
  res.json({ ok: true, newPeels: user.peels - item.price });
});

app.post("/api/shop/:id/equip", authMiddleware, (req, res) => {
  const user = db.prepare("SELECT * FROM users WHERE id = ?").get(req.user.id);
  const inv  = j(user.inventory) || [];
  const eq   = j(user.equipped)  || [];
  if (!inv.includes(req.params.id)) return res.status(400).json({ error: "Not owned" });
  const newEq = eq.includes(req.params.id) ? eq.filter(i=>i!==req.params.id) : [...eq, req.params.id];
  db.prepare("UPDATE users SET equipped = ? WHERE id = ?").run(s(newEq), req.user.id);
  res.json({ ok: true, equipped: newEq });
});

// ── SOCKET.IO MULTIPLAYER ────────────────────────────────────────────────────
const rooms = new Map();
const COLORS = [0x4f8eff,0xe8242a,0xff6600,0x22c55e,0xa855f7,0xf5c518,0xec4899,0x14b8a6];

io.on("connection", socket => {
  const { gameId, token } = socket.handshake.query;
  let username = "Guest" + Math.floor(Math.random()*9999);
  let userId = null;
  let avatar = {};
  if (token) {
    try {
      const decoded = jwt.verify(token, JWT_SECRET);
      const user = db.prepare("SELECT * FROM users WHERE id = ?").get(decoded.id);
      if (user) { username = user.username; userId = user.id; avatar = j(user.avatar)||{}; }
    } catch {}
  }
  if (!rooms.has(gameId)) rooms.set(gameId, new Map());
  const room = rooms.get(gameId);
  const player = { id:socket.id, username, userId, avatar, x:0, y:3, z:0.5, yaw:0, spd:0, color:COLORS[room.size%COLORS.length] };
  room.set(socket.id, player);
  socket.join(gameId);
  socket.emit("roomState", { players:[...room.values()], gameId });
  socket.to(gameId).emit("playerJoined", player);
  io.to(gameId).emit("playerCount", room.size);
  socket.on("pm", d => { const p=room.get(socket.id); if(!p)return; Object.assign(p,{x:+d.x||0,y:+d.y||0,z:+d.z||0,yaw:+d.yaw||0,spd:+d.spd||0}); socket.to(gameId).emit("pm",{id:socket.id,x:p.x,y:p.y,z:p.z,yaw:p.yaw,spd:p.spd}); });
  socket.on("chatMessage", d => { const t=String(d.text||"").slice(0,200).replace(/[<>"']/g,""); if(t) io.to(gameId).emit("chatMessage",{username,text:t}); });
  socket.on("collectCoin", d => socket.to(gameId).emit("coinCollected",{id:socket.id,...d}));
  socket.on("gameEvent",   d => socket.to(gameId).emit("gameEvent",{id:socket.id,...d}));
  socket.on("disconnect", () => { room.delete(socket.id); io.to(gameId).emit("playerLeft",{id:socket.id}); io.to(gameId).emit("playerCount",room.size); if(!room.size)rooms.delete(gameId); });
});

// Catch-all → website
app.get("*", (req,res) => {
  if (req.path.startsWith("/api/")) return res.status(404).json({ error: "Not found" });
  res.sendFile(path.join(__dirname,"website/index.html"));
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log(`\n╔══════════════════════════════════╗`);
  console.log(`║  CyonBlox Server                 ║`);
  console.log(`║  http://localhost:${PORT}            ║`);
  console.log(`║  DB: ${DB_PATH.split("/").pop().padEnd(26)}║`);
  console.log(`╚══════════════════════════════════╝\n`);
});
