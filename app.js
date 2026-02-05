// feral text garden — canvas web artwork
// Implemented spec:
// - background #DDFFDE, text #000000, gothic, ~7pt, vertical writing
// - 9 tree-like dendrograms randomly placed (forest)
// - words grow upward from the bottom
// - "simultaneous" clusters + time-lag attachments (probabilistic)
// - some words fall like leaves; disappear after 8 seconds

const cfg = {
  fontPx: 9.33, // ~7pt
  fontFamily: '"Noto Sans JP","Hiragino Kaku Gothic ProN","Hiragino Sans",system-ui,sans-serif',
  color: '#000000',

  forestCount: 9,
  baseMarginX: 24,
  baseMarginBottom: 18,

  spawnPerSecond: 18,      // across the forest
  maxActiveNodes: 1600,    // cap for perf
  branchAngle: 0.55,
  branchJitter: 0.35,
  branchLength: [26, 58],
  maxDepth: 9,

  // co-appearance / time-lag
  clusterChance: 0.45,     // if true, attach 1–2 extra nodes "at once"

  // falling leaves
  fallAfterSec: [9, 22],
  fallChancePerSec: 0.08,
  fallLifeSec: 8.0,        // disappear 8 seconds after falling starts

  sway: 0.55,
  flutter: 0.9,
  gravity: 18,
  drift: 10,
  hazeAlpha: 0.04,
  grainAlpha: 0.03,

  showHintMs: 2600,
};

const canvas = document.getElementById('c');
const ctx = canvas.getContext('2d', { alpha:false });

let W=0,H=0,DPR=1;

const state = {
  pool: [],
  poolIdx: 0,
  trees: [],
  falling: [],
  lastTs: 0,
  hintTs: performance.now(),
  paused: false,
};

function clamp(v,a,b){ return Math.max(a, Math.min(b, v)); }
function rand(a=1,b=null){ return b===null ? Math.random()*a : a + Math.random()*(b-a); }
function nrand(){ return (Math.random()+Math.random()+Math.random()+Math.random()-2)*0.5; }

function resize(){
  DPR = Math.min(2, window.devicePixelRatio || 1);
  W = Math.floor(window.innerWidth);
  H = Math.floor(window.innerHeight);
  canvas.width = Math.floor(W*DPR);
  canvas.height = Math.floor(H*DPR);
  canvas.style.width = W+'px';
  canvas.style.height = H+'px';
  ctx.setTransform(DPR,0,0,DPR,0,0);
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'center';
}
window.addEventListener('resize', resize, { passive:true });

async function loadWords(){
  const res = await fetch('./words.json', { cache:'no-store' });
  const data = await res.json();
  const items = (data.items || []).filter(x => x && x.t && String(x.t).trim().length);

  // pick "all": no weighting; shuffle then cycle
  for (let i=items.length-1;i>0;i--){
    const j = (Math.random()*(i+1))|0;
    [items[i], items[j]] = [items[j], items[i]];
  }
  state.pool = items.length ? items : [{t:'feral',freq:1,lastSeen:Date.now()}];
  state.poolIdx = 0;
}

function nextWord(){
  const w = state.pool[state.poolIdx % state.pool.length];
  state.poolIdx++;
  return w;
}

// Vertical writing: characters stacked
function drawVerticalText(text, x, y, alpha){
  ctx.globalAlpha = alpha;
  const s = String(text);
  const lh = cfg.fontPx * 1.05;
  const total = (s.length-1) * lh;
  let yy = y - total/2;
  for (let i=0;i<s.length;i++){
    ctx.fillText(s[i], x, yy);
    yy += lh;
  }
}

class Node{
  constructor(word, x, y, depth, born){
    this.word = word;
    this.x=x; this.y=y;
    this.depth=depth;
    this.born=born;
    this.parent=null;
    this.children=[];
    this.eligibleAt = born + rand(cfg.fallAfterSec[0], cfg.fallAfterSec[1]) * 1000;
    this.fallen=false;
  }
}

class Tree{
  constructor(id, baseX, baseY, z){
    this.id=id;
    this.baseX=baseX;
    this.baseY=baseY;
    this.z=z;
    this.nodes=[];
    this.root = new Node('', baseX, baseY, 0, performance.now());
    this.root.eligibleAt = Infinity;
    this.nodes.push(this.root);
    this.phase = rand(0, Math.PI*2);
  }

  pickAttachNode(){
    const candidates = this.nodes.filter(n => !n.fallen && n.depth < cfg.maxDepth);
    if (!candidates.length) return this.root;
    const now = performance.now();
    let best = candidates[0], bestScore = -1;
    for (const n of candidates){
      const rec = clamp(1 - (now - n.born)/12000, 0, 1);
      const depthW = (cfg.maxDepth - n.depth)/cfg.maxDepth;
      const score = depthW*0.7 + rec*0.3 + Math.random()*0.15;
      if (score > bestScore){ bestScore=score; best=n; }
    }
    return best;
  }

  attach(wordObj, now){
    const parent = this.pickAttachNode();
    const depth = parent.depth + 1;
    const len = rand(cfg.branchLength[0], cfg.branchLength[1]) * (1 - depth*0.04);

    const side = (Math.random() < 0.5) ? -1 : 1;
    const a = (cfg.branchAngle + nrand()*cfg.branchJitter) * side;

    const dx = Math.sin(a) * len;
    const dy = -Math.cos(a) * len;

    const x = parent.x + dx;
    const y = parent.y + dy;

    const node = new Node(wordObj.t, x, y, depth, now);
    node.parent = parent;
    parent.children.push(node);
    this.nodes.push(node);
    return node;
  }

  update(dt, now){
    // gentle sway
    const sway = Math.sin((now*0.001)+this.phase) * cfg.sway * (0.35 + (1-this.z)*0.65);
    for (const n of this.nodes){
      if (n === this.root || n.fallen) continue;
      n.x += sway * dt * (0.2 + n.depth*0.06);
    }

    // falling leaves
    for (const n of this.nodes){
      if (n === this.root || n.fallen) continue;
      if (now >= n.eligibleAt && Math.random() < cfg.fallChancePerSec * dt){
        n.fallen = true;
        state.falling.push({
          t: n.word,
          x: n.x, y: n.y,
          vx: rand(-cfg.drift, cfg.drift) * (0.4 + (1-this.z)*0.7),
          vy: rand(4, 10),
          rot: rand(0, Math.PI*2),
          vr: rand(-1.2, 1.2),
          born: now,
        });
      }
    }

    // cap (remove oldest fallen nodes)
    if (this.nodes.length > cfg.maxActiveNodes){
      const fallen = this.nodes.filter(n => n.fallen && n !== this.root).sort((a,b)=>a.born-b.born);
      const remove = new Set(fallen.slice(0, Math.max(0, fallen.length - 260)));
      this.nodes = this.nodes.filter(n => !remove.has(n));
    }
  }

  draw(now){
    // branches
    ctx.strokeStyle = 'rgba(0,0,0,0.18)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (const n of this.nodes){
      if (n === this.root || n.fallen || !n.parent) continue;
      ctx.moveTo(n.parent.x, n.parent.y);
      ctx.lineTo(n.x, n.y);
    }
    ctx.stroke();

    // words
    ctx.font = `${cfg.fontPx}px ${cfg.fontFamily}`;
    ctx.fillStyle = cfg.color;
    for (const n of this.nodes){
      if (n === this.root || n.fallen) continue;
      const age = clamp((now - n.born)/14000, 0, 1);
      const a = 0.85 - age*0.35;
      ctx.shadowColor = 'rgba(0,0,0,0.25)';
      ctx.shadowBlur = 1.2;
      drawVerticalText(n.word, n.x, n.y, a);
      ctx.shadowBlur = 0;
    }
  }
}

function initForest(){
  state.trees = [];
  const bases = [];
  for (let i=0;i<cfg.forestCount;i++){
    bases.push({
      x: rand(cfg.baseMarginX, W - cfg.baseMarginX),
      y: H - rand(cfg.baseMarginBottom, cfg.baseMarginBottom+10),
    });
  }
  bases.sort((a,b)=>a.x-b.x);
  for (let i=0;i<cfg.forestCount;i++){
    state.trees.push(new Tree(i, bases[i].x, bases[i].y, rand(0.15, 1.0)));
  }
}

function update(dt, now){
  const totalSpawn = Math.floor(cfg.spawnPerSecond * dt);
  for (let i=0;i<totalSpawn;i++){
    const t = state.trees[(Math.random()*state.trees.length)|0];
    t.attach(nextWord(), now);
    // co-appearance cluster
    if (Math.random() < cfg.clusterChance){
      const k = (Math.random() < 0.65) ? 1 : 2;
      for (let j=0;j<k;j++) t.attach(nextWord(), now);
    }
  }

  for (const t of state.trees) t.update(dt, now);

  // falling update
  const out = [];
  for (const f of state.falling){
    const age = (now - f.born)/1000;
    f.rot += f.vr * dt;
    f.vx += nrand()*0.6*dt;
    const flutter = Math.sin((now*0.002) + f.rot) * cfg.flutter;
    f.x += (f.vx + flutter) * dt;
    f.vy += cfg.gravity * dt * 0.12;
    f.y += f.vy * dt;
    if (age < cfg.fallLifeSec && f.y < H + 80) out.push(f);
  }
  state.falling = out;
}

function drawBackground(){
  const bg = getComputedStyle(document.documentElement).getPropertyValue('--bg') || '#DDFFDE';
  ctx.fillStyle = bg;
  ctx.fillRect(0,0,W,H);

  const g = ctx.createLinearGradient(0,0,0,H);
  g.addColorStop(0, 'rgba(0,0,0,0.00)');
  g.addColorStop(0.65, `rgba(0,0,0,${cfg.hazeAlpha})`);
  g.addColorStop(1, `rgba(0,0,0,${cfg.hazeAlpha*1.25})`);
  ctx.fillStyle = g;
  ctx.fillRect(0,0,W,H);
}

function drawGrain(){
  const n = Math.floor((W*H)/26000);
  ctx.globalAlpha = cfg.grainAlpha;
  ctx.fillStyle = '#000';
  for (let i=0;i<n;i++){
    ctx.fillRect((Math.random()*W)|0, (Math.random()*H)|0, 1, 1);
  }
  ctx.globalAlpha = 1;
}

function draw(now){
  drawBackground();

  const ordered = state.trees.slice().sort((a,b)=>a.z-b.z);
  for (const t of ordered) t.draw(now);

  // falling leaves on top
  ctx.font = `${cfg.fontPx}px ${cfg.fontFamily}`;
  ctx.fillStyle = cfg.color;
  for (const f of state.falling){
    const age = (now - f.born)/1000;
    const a = clamp(1 - age/cfg.fallLifeSec, 0, 1) * 0.75;
    ctx.save();
    ctx.translate(f.x, f.y);
    ctx.rotate(f.rot*0.12);
    ctx.shadowColor = 'rgba(0,0,0,0.22)';
    ctx.shadowBlur = 1.0;
    drawVerticalText(f.t, 0, 0, a);
    ctx.restore();
  }

  drawGrain();

  const hint = document.getElementById('hint');
  if (hint){
    const t = performance.now() - state.hintTs;
    hint.style.opacity = t < cfg.showHintMs ? '1' : String(clamp(1 - (t-cfg.showHintMs)/1200, 0, 1));
  }
}

function tick(ts){
  if (!state.lastTs) state.lastTs = ts;
  const dt = Math.min(0.05, (ts - state.lastTs)/1000);
  state.lastTs = ts;

  if (!state.paused) update(dt, ts);
  draw(ts);
  requestAnimationFrame(tick);
}

canvas.addEventListener('click', () => {
  state.paused = !state.paused;
  state.hintTs = performance.now();
}, { passive:true });

(async function main(){
  resize();
  await loadWords();
  initForest();

  // prefill
  const now = performance.now();
  for (let i=0;i<220;i++){
    const t = state.trees[(Math.random()*state.trees.length)|0];
    t.attach(nextWord(), now);
  }

  requestAnimationFrame(tick);
})();
