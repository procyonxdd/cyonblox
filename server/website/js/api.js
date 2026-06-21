// CyonBlox API Client — shared by website, Studio, and Player app
// All data lives on the server. localStorage only stores the JWT token.

const API_BASE = window.CYONBLOX_SERVER_URL || window.CYONBLOX_API || "http://localhost:3000";

const API = {
  // ── AUTH TOKEN ─────────────────────────────────────────────────────────────
  getToken()       { return localStorage.getItem("cb_token"); },
  setToken(t)      { localStorage.setItem("cb_token", t); },
  clearToken()     { localStorage.removeItem("cb_token"); localStorage.removeItem("cb_me"); },
  getMe()          { try { return JSON.parse(localStorage.getItem("cb_me")); } catch { return null; } },
  setMe(u)         { localStorage.setItem("cb_me", JSON.stringify(u)); },
  isLoggedIn()     { return !!this.getToken(); },

  // ── FETCH HELPER ───────────────────────────────────────────────────────────
  async req(method, path, body) {
    const headers = { "Content-Type": "application/json" };
    const token = this.getToken();
    if (token) headers["Authorization"] = "Bearer " + token;
    try {
      const res = await fetch(API_BASE + path, {
        method,
        headers,
        body: body ? JSON.stringify(body) : undefined,
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Request failed");
      return data;
    } catch (e) {
      if (e.message === "Failed to fetch") throw new Error("Cannot connect to server at " + API_BASE + ". Is it running?");
      throw e;
    }
  },

  get(path)         { return this.req("GET",    path); },
  post(path, body)  { return this.req("POST",   path, body); },
  put(path, body)   { return this.req("PUT",    path, body); },
  del(path)         { return this.req("DELETE", path); },
  patch(path, body) { return this.req("PATCH",  path, body); },

  // ── AUTH ───────────────────────────────────────────────────────────────────
  async signup(username, password, avatar) {
    const data = await this.post("/api/signup", { username, password, avatar });
    this.setToken(data.token);
    this.setMe(data.user);
    return data.user;
  },

  async login(username, password) {
    const data = await this.post("/api/login", { username, password });
    this.setToken(data.token);
    this.setMe(data.user);
    return data.user;
  },

  logout() {
    this.clearToken();
  },

  async refreshMe() {
    const user = await this.get("/api/me");
    this.setMe(user);
    return user;
  },

  // ── USERS ──────────────────────────────────────────────────────────────────
  searchUsers(q)  { return this.get("/api/users/search?q=" + encodeURIComponent(q)); },
  getUser(id)     { return this.get("/api/users/" + id); },
  updateAvatar(av){ return this.put("/api/me/avatar", { avatar: av }); },

  // ── FRIENDS ────────────────────────────────────────────────────────────────
  getFriends()            { return this.get("/api/friends"); },
  getFriendRequests()     { return this.get("/api/friends/requests"); },
  sendFriendRequest(toId) { return this.post("/api/friends/request/" + toId); },
  respondFriendRequest(reqId, accept) { return this.post("/api/friends/respond/" + reqId, { accept }); },
  removeFriend(id)        { return this.del("/api/friends/" + id); },

  // ── GAMES ──────────────────────────────────────────────────────────────────
  getGames(params = {})   {
    const q = new URLSearchParams(params).toString();
    return this.get("/api/games" + (q ? "?" + q : ""));
  },
  getGame(id)             { return this.get("/api/games/" + id); },
  publishGame(game)       { return this.post("/api/games", game); },
  incrementPlays(id)      { return this.post("/api/games/" + id + "/play"); },
  rateGame(id, stars)     { return this.post("/api/games/" + id + "/rate", { stars }); },
  favoriteGame(id)        { return this.post("/api/games/" + id + "/favorite"); },
  postComment(id, text)   { return this.post("/api/games/" + id + "/comment", { text }); },

  // ── SHOP ───────────────────────────────────────────────────────────────────
  getShopItems(category)  { return this.get("/api/shop" + (category && category !== "all" ? "?category=" + category : "")); },
  uploadItem(item)        { return this.post("/api/shop", item); },
  buyItem(id)             { return this.post("/api/shop/" + id + "/buy"); },
  equipItem(id)           { return this.post("/api/shop/" + id + "/equip"); },
};

// ── HELPERS ────────────────────────────────────────────────────────────────
function escHtml(s) {
  return String(s || "").replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;");
}
function timeAgo(iso) {
  const s = Math.floor((Date.now() - new Date(iso)) / 1000);
  if (s < 60) return "just now";
  if (s < 3600) return Math.floor(s/60) + "m ago";
  if (s < 86400) return Math.floor(s/3600) + "h ago";
  return Math.floor(s/86400) + "d ago";
}
function fmtPeels(n) { return "🍋 " + Number(n || 0).toLocaleString(); }

function toast(msg, type="success") {
  let el = document.getElementById("toast");
  if (!el) { el = document.createElement("div"); el.id = "toast"; document.body.appendChild(el); }
  el.textContent = msg; el.className = "show " + type;
  clearTimeout(el._t); el._t = setTimeout(() => el.className = "", 3200);
}

// ── 2D CHARACTER RENDERER (canvas fallback for nav/small displays) ──────────
function rr(ctx,x,y,w,h,r){ctx.beginPath();ctx.moveTo(x+r,y);ctx.lineTo(x+w-r,y);ctx.arcTo(x+w,y,x+w,y+r,r);ctx.lineTo(x+w,y+h-r);ctx.arcTo(x+w,y+h,x+w-r,y+h,r);ctx.lineTo(x+r,y+h);ctx.arcTo(x,y+h,x,y+h-r,r);ctx.lineTo(x,y+r);ctx.arcTo(x,y,x+r,y,r);ctx.closePath();ctx.fill();}

function drawCharacter2D(canvas, av, size) {
  if (!canvas) return;
  av = av || {};
  const ctx = canvas.getContext("2d");
  const W = canvas.width, H = canvas.height;
  ctx.clearRect(0,0,W,H);
  const s = size/100, cx = W/2, cy = H/2;
  const body  = av.bodyColor  || "#4f8eff";
  const head  = av.headColor  || "#f5c518";
  const pants = av.pantsColor || "#1e222e";
  const shoes = av.shoeColor  || "#111";
  const eyes  = "#1a1a2e";
  ctx.fillStyle="rgba(0,0,0,.12)";ctx.beginPath();ctx.ellipse(cx,cy+38*s,18*s,5*s,0,0,Math.PI*2);ctx.fill();
  ctx.fillStyle=pants; rr(ctx,cx-14*s,cy+8*s,10*s,22*s,3*s); rr(ctx,cx+4*s,cy+8*s,10*s,22*s,3*s);
  ctx.fillStyle=shoes; rr(ctx,cx-16*s,cy+28*s,12*s,8*s,3*s); rr(ctx,cx+4*s,cy+28*s,12*s,8*s,3*s);
  ctx.fillStyle=body;  rr(ctx,cx-16*s,cy-16*s,32*s,28*s,5*s); rr(ctx,cx-26*s,cy-14*s,10*s,22*s,4*s); rr(ctx,cx+16*s,cy-14*s,10*s,22*s,4*s);
  ctx.fillStyle=head;  rr(ctx,cx-6*s,cy-22*s,12*s,8*s,2*s); rr(ctx,cx-18*s,cy-52*s,36*s,34*s,6*s);
  ctx.fillStyle=eyes;  rr(ctx,cx-11*s,cy-42*s,7*s,8*s,2*s); rr(ctx,cx+4*s,cy-42*s,7*s,8*s,2*s);
  ctx.fillStyle="rgba(255,255,255,.5)"; ctx.fillRect(cx-9*s,cy-41*s,2*s,2*s); ctx.fillRect(cx+6*s,cy-41*s,2*s,2*s);
  ctx.fillStyle=eyes; ctx.beginPath(); ctx.arc(cx,cy-28*s,5*s,0,Math.PI); ctx.fill();
  if (av.hatColor) { ctx.fillStyle=av.hatColor; rr(ctx,cx-20*s,cy-58*s,40*s,10*s,3*s); rr(ctx,cx-13*s,cy-78*s,26*s,22*s,4*s); }
}

// ── 3D CHARACTER ENGINE ────────────────────────────────────────────────────
window.CyonChar = (function() {
  const MC = {};
  function mt(c, e) {
    const k = c + (e||"");
    if (!MC[k]) {
      const m = new THREE.MeshLambertMaterial({ color: c });
      if (e) { m.emissive = new THREE.Color(e); m.emissiveIntensity = 0.15; }
      MC[k] = m;
    }
    return MC[k];
  }
  function bx(w,h,d,c,e) { return new THREE.Mesh(new THREE.BoxGeometry(w,h,d), mt(c,e)); }

  function build(av) {
    av = av || {};
    const body  = av.bodyColor  || "#4f8eff";
    const head  = av.headColor  || "#f5c518";
    const pants = av.pantsColor || "#1e222e";
    const shoes = av.shoeColor  || "#111111";
    const shirt = av.shirtColor || body;
    const hat   = av.hatColor   || null;
    const eye   = "#1a1a2e";

    const root = new THREE.Group();

    // Torso
    const torso = bx(1.0, 1.2, 0.5, shirt); torso.position.y = 1.4; torso.castShadow = true; root.add(torso); root._torso = torso;
    const stripe = bx(1.02, 0.15, 0.52, body); stripe.position.y = 0.2; torso.add(stripe);

    // Head
    const hg = new THREE.Group(); hg.position.set(0, 2.2, 0); root.add(hg); root._headGroup = hg;
    const hd = bx(0.9, 0.9, 0.9, head); hd.castShadow = true; hg.add(hd);
    const eL = bx(0.15,0.2,0.05,eye); eL.position.set(-0.22,0.05,0.46); hg.add(eL);
    const eR = bx(0.15,0.2,0.05,eye); eR.position.set(0.22,0.05,0.46); hg.add(eR);
    const sL = bx(0.06,0.06,0.02,"#fff"); sL.position.set(-0.18,0.1,0.49); hg.add(sL);
    const sR = bx(0.06,0.06,0.02,"#fff"); sR.position.set(0.26,0.1,0.49); hg.add(sR);
    const mo = bx(0.25,0.06,0.05,eye); mo.position.set(0,-0.22,0.46); hg.add(mo);
    const nk = bx(0.3,0.25,0.3,head); nk.position.set(0,1.82,0); root.add(nk);
    if (hat) { const br=bx(1.1,0.1,1.1,hat); br.position.set(0,0.55,0); hg.add(br); const tp=bx(0.7,0.6,0.7,hat); tp.position.set(0,1.0,0); hg.add(tp); }

    // Arms
    const laG = new THREE.Group(); laG.position.set(-0.75,2.2,0); root.add(laG); root._leftArmGroup = laG;
    const laU=bx(0.35,0.6,0.35,body); laU.position.y=-0.3; laU.castShadow=true; laG.add(laU);
    const laL=bx(0.33,0.55,0.33,head); laL.position.y=-0.9; laG.add(laL);
    const laH=bx(0.32,0.25,0.32,head); laH.position.y=-1.25; laG.add(laH);

    const raG = new THREE.Group(); raG.position.set(0.75,2.2,0); root.add(raG); root._rightArmGroup = raG;
    const raU=bx(0.35,0.6,0.35,body); raU.position.y=-0.3; raU.castShadow=true; raG.add(raU);
    const raL=bx(0.33,0.55,0.33,head); raL.position.y=-0.9; raG.add(raL);
    const raH=bx(0.32,0.25,0.32,head); raH.position.y=-1.25; raG.add(raH);

    // Legs
    const llG = new THREE.Group(); llG.position.set(-0.28,1.0,0); root.add(llG); root._leftLegGroup = llG;
    const llU=bx(0.42,0.6,0.42,pants); llU.position.y=-0.3; llU.castShadow=true; llG.add(llU);
    const llL=bx(0.4,0.55,0.4,pants); llL.position.y=-0.9; llG.add(llL);
    const llF=bx(0.45,0.22,0.6,shoes); llF.position.set(0,-1.22,0.08); llG.add(llF);

    const rlG = new THREE.Group(); rlG.position.set(0.28,1.0,0); root.add(rlG); root._rightLegGroup = rlG;
    const rlU=bx(0.42,0.6,0.42,pants); rlU.position.y=-0.3; rlU.castShadow=true; rlG.add(rlU);
    const rlL=bx(0.4,0.55,0.4,pants); rlL.position.y=-0.9; rlG.add(rlL);
    const rlF=bx(0.45,0.22,0.6,shoes); rlF.position.set(0,-1.22,0.08); rlG.add(rlF);

    root._animTime = 0;
    return root;
  }

  function animate(char, dt, spd, jumping) {
    if (!char) return;
    char._animTime = (char._animTime||0) + dt * Math.max(Math.abs(spd)*4, 0.5);
    const t = char._animTime;
    const walk = Math.abs(spd) > 0.01 ? Math.sin(t*6)*0.45 : 0;
    const sway = Math.abs(spd) > 0.01 ? Math.sin(t*6)*0.04 : 0;
    const breathe = Math.sin(t*1.5)*0.02;
    if (char._leftArmGroup)  char._leftArmGroup.rotation.x  =  walk + breathe;
    if (char._rightArmGroup) char._rightArmGroup.rotation.x = -walk + breathe;
    if (char._leftLegGroup)  char._leftLegGroup.rotation.x  = -walk;
    if (char._rightLegGroup) char._rightLegGroup.rotation.x =  walk;
    if (char._headGroup) { char._headGroup.rotation.z = sway; char._headGroup.position.y = 2.2 + (Math.abs(spd)>0.01?Math.abs(Math.sin(t*6))*0.04:0); }
    if (jumping) { if(char._leftLegGroup)char._leftLegGroup.rotation.x=-0.5; if(char._rightLegGroup)char._rightLegGroup.rotation.x=-0.5; if(char._leftArmGroup)char._leftArmGroup.rotation.x=-0.8; if(char._rightArmGroup)char._rightArmGroup.rotation.x=-0.8; }
  }

  function nameTag(name) {
    const c = document.createElement("canvas"); c.width=256; c.height=64;
    const ctx = c.getContext("2d");
    ctx.fillStyle="rgba(0,0,0,.6)"; ctx.beginPath(); ctx.roundRect?ctx.roundRect(4,4,248,56,10):ctx.fillRect(4,4,248,56); ctx.fill();
    ctx.fillStyle="#fff"; ctx.font="bold 28px Arial"; ctx.textAlign="center"; ctx.fillText(name, 128, 42);
    const tex = new THREE.CanvasTexture(c);
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({map:tex,transparent:true}));
    sp.scale.set(1.8, 0.45, 1); sp.position.y = 3.4;
    return sp;
  }

  // Render character to a canvas (static, for profile/shop previews)
  function renderToCanvas(canvas, av, bgHex) {
    if (!window.THREE || !canvas) return;
    const W = canvas.width, H = canvas.height;
    const renderer = new THREE.WebGLRenderer({ canvas, antialias:true, alpha:!bgHex });
    renderer.setSize(W, H);
    if (bgHex) renderer.setClearColor(bgHex, 1);
    else renderer.setClearAlpha(0);
    renderer.shadowMap.enabled = true;
    const scene = new THREE.Scene();
    const cam = new THREE.PerspectiveCamera(45, W/H, 0.1, 100);
    cam.position.set(0, 2.2, 6.5); cam.lookAt(0, 1.5, 0);
    scene.add(new THREE.AmbientLight(0xffffff, 0.85));
    const sun = new THREE.DirectionalLight(0xffffff, 1.0); sun.position.set(3,8,5); scene.add(sun);
    const char = build(av); scene.add(char);
    renderer.render(scene, cam);
    renderer.dispose();
  }

  return { build, animate, nameTag, renderToCanvas };
})();

// ── ISO THUMBNAIL ──────────────────────────────────────────────────────────
function render3DThumb(canvas, mapData) {
  if (!canvas || !mapData || !mapData.length) return;
  const ctx = canvas.getContext("2d"), W = canvas.width, H = canvas.height;
  ctx.fillStyle="#060810"; ctx.fillRect(0,0,W,H);
  const C={grass:"#4a9c2f",dirt:"#7a5328",stone:"#6b7280",sand:"#d4b55a",water:"#2563eb",lava:"#ea580c",wood:"#78522a",brick:"#9c3820",metal:"#64748b",glass:"#93c5fd",leaves:"#15803d",gold:"#eab308",dark:"#1e1b2e",cloud:"#e2e8f0",snow:"#f0f9ff",ice:"#bae6fd",spawn:"#22c55e",coin:"#facc15",goal:"#a855f7"};
  const rows=mapData.length,cols=mapData[0].length,cs=Math.min(W/cols*1.1,H/rows*1.8,12),iX=cs*.866,iY=cs*.5,offX=W/2,offY=H*.28;
  function sh(h,p){if(!h)return"#444";let r=parseInt(h.slice(1,3),16),g=parseInt(h.slice(3,5),16),b=parseInt(h.slice(5,7),16);r=Math.max(0,Math.min(255,r+Math.round(p*2.55)));g=Math.max(0,Math.min(255,g+Math.round(p*2.55)));b=Math.max(0,Math.min(255,b+Math.round(p*2.55)));return`#${r.toString(16).padStart(2,"0")}${g.toString(16).padStart(2,"0")}${b.toString(16).padStart(2,"0")}`;}
  for(let ro=rows-1;ro>=0;ro--)for(let co=0;co<cols;co++){const bk=mapData[ro][co];if(!bk||bk==="empty"||!C[bk])continue;const base=C[bk],sx=(co-ro)*iX+offX,sy=(co+ro)*iY+offY;if(sx<-cs*2||sx>W+cs||sy<-cs*2||sy>H+cs)continue;const bh=cs*.6;ctx.fillStyle=sh(base,25);ctx.beginPath();ctx.moveTo(sx,sy);ctx.lineTo(sx+iX,sy+iY);ctx.lineTo(sx,sy+cs*.5);ctx.lineTo(sx-iX,sy+iY);ctx.closePath();ctx.fill();ctx.fillStyle=sh(base,-15);ctx.beginPath();ctx.moveTo(sx+iX,sy+iY);ctx.lineTo(sx+iX,sy+iY+bh);ctx.lineTo(sx,sy+cs*.5+bh);ctx.lineTo(sx,sy+cs*.5);ctx.closePath();ctx.fill();ctx.fillStyle=sh(base,-35);ctx.beginPath();ctx.moveTo(sx-iX,sy+iY);ctx.lineTo(sx-iX,sy+iY+bh);ctx.lineTo(sx,sy+cs*.5+bh);ctx.lineTo(sx,sy+cs*.5);ctx.closePath();ctx.fill();}
}

function gameCardHTML(g, prefix="") {
  const tid = "gt-" + g.id;
  const html = `<a class="game-card" href="${prefix}pages/game.html?id=${encodeURIComponent(g.id)}">
    <div class="game-thumb"><canvas id="${tid}" width="220" height="120"></canvas></div>
    <div class="game-info">
      <div class="game-title-card">${escHtml(g.title)}</div>
      <div class="game-creator-card">by ${escHtml(g.creator)} <span class="uid-tag">#${g.creatorId||g.creator_id||"?"}</span></div>
      <div class="game-meta"><span class="plays">▶ ${g.plays||0}</span>${g.rating_count||g.ratingCount?`<span class="stars">${"★".repeat(Math.round(g.rating))}</span>`:""}<span class="tag tag-blue">${escHtml(g.genre||"Game")}</span></div>
    </div>
  </a>`;
  setTimeout(() => {
    const c = document.getElementById(tid);
    if (c && g.mapData) render3DThumb(c, g.mapData);
    else if (c) { const ctx=c.getContext("2d"); ctx.fillStyle="#1e222e"; ctx.fillRect(0,0,c.width,c.height); ctx.fillStyle="#545c74"; ctx.font="11px sans-serif"; ctx.textAlign="center"; ctx.fillText("No preview", c.width/2, c.height/2); }
  }, 0);
  return html;
}

function renderNav(active, prefix="") {
  const me = API.getMe();
  const links = [["Games","index.html"],["Shop","pages/shop.html"],["Friends","pages/friends.html"]];
  const tb = document.getElementById("topbar");
  if (!tb) return;
  tb.innerHTML = `
    <a id="logo" href="${prefix}index.html"><span class="cy">Cyon</span><span class="blox">Blox</span></a>
    <nav id="nav-links">${links.map(([n,h])=>`<a href="${prefix}${h}" class="${active===n?"active":""}">${n}</a>`).join("")}</nav>
    <div id="nav-right">
      ${me ? `
        <span class="peels-badge">${fmtPeels(me.peels)}</span>
        <a class="user-chip" href="${prefix}pages/profile.html?id=${me.id}">
          <canvas id="nav-ava" width="26" height="32" style="border-radius:50%;"></canvas>
          <span>${escHtml(me.username)}</span><span class="uid-tag">#${me.id}</span>
        </a>
        <button class="btn btn-ghost btn-sm" onclick="API.logout();window.location.reload()">Out</button>
      ` : `
        <a class="btn btn-ghost btn-sm" href="${prefix}pages/login.html">Log In</a>
        <a class="btn btn-primary btn-sm" href="${prefix}pages/signup.html">Sign Up</a>
      `}
    </div>`;
  if (me) setTimeout(() => {
    const c = document.getElementById("nav-ava");
    if (c) drawCharacter2D(c, me.avatar || {}, 26);
  }, 0);
}

function renderFooter() {
  const el = document.getElementById("footer");
  if (el) el.innerHTML = `<a href="#">About</a><a href="#">Terms</a><a href="#">Privacy</a><span class="copy">© 2026 CyonBlox</span>`;
}
