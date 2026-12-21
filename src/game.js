'use strict';
const VERSION = '4.2';
const REPO = 'whiteli9htnin/boulder-town';
const $ = s => document.querySelector(s);

/* ---------- saved progress ---------- */
const KEY = 'boulderTown';
const DEF = {coins:0, up:{power:0,roll:0,start:0,gather:0,steer:0,boost:0,value:0}, best:{size:0,dist:0,coins:0,items:0}, sound:true, shake:true, shadows:true, runs:0, level:1, lvBest:0, saver:false, biome:0, lvs:{}, desertOpen:false, daily:null, seenHelp:false, hi:{}, legend:false};
let S;
try { S = Object.assign({}, DEF, JSON.parse(localStorage.getItem(KEY) || '{}')); S.up = Object.assign({}, DEF.up, S.up); S.best = Object.assign({}, DEF.best, S.best); } catch(e){ S = JSON.parse(JSON.stringify(DEF)); }
if (!S.upB){ S.upB = {0:S.up}; if (S.biome === 1){ S.up = Object.assign({}, DEF.up); S.upB[1] = S.up; } }   // older saves: what you had belongs to Green Valley
else { for (const b in S.upB) S.upB[b] = Object.assign({}, DEF.up, S.upB[b]); S.up = S.upB[S.biome || 0] || (S.upB[S.biome || 0] = Object.assign({}, DEF.up)); }
// each world has its own coins: older saves keep what they have in the world they are in, and other worlds start at 0
if (!S.coinsB) S.coinsB = {};
S.hi = Object.assign({}, S.hi); S.lvs = Object.assign({}, S.lvs);
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch(e){} };

/* ---------- phones: iPhone Safari, home screen apps and Android ---------- */
const IOS = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const STANDALONE = !!navigator.standalone || (window.matchMedia && matchMedia('(display-mode: standalone), (display-mode: fullscreen)').matches);
// ask the browser not to clear saved progress when the phone is low on space
try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {}); } catch(e){}
// Safari only lets sound start inside a tap, and pauses it after a call or when the app goes to the background
['touchend', 'click'].forEach(ev => addEventListener(ev, () => { if (S.sound) audio(); }, {passive:true}));
document.addEventListener('visibilitychange', () => {
  if (document.hidden){ save(); if (AC && AC.state === 'running') AC.suspend().catch(() => {}); }
  else { dailyEnsure(); updDot(); }
});
addEventListener('pagehide', save);
// Safari ignores user-scalable=no, so stop pinch zoom and double-tap zoom here
['gesturestart', 'gesturechange'].forEach(ev => document.addEventListener(ev, e => e.preventDefault(), {passive:false}));
let lastTouch = 0;
document.addEventListener('touchend', e => { const t = Date.now(); if (t - lastTouch < 300 && !(e.target.closest && e.target.closest('button'))) e.preventDefault(); lastTouch = t; }, {passive:false});

// desert names for the same upgrades
const DNAME = {power:'Catapult', roll:'Sand glide', start:'Bigger start', gather:'Sand magnet', steer:'Dune steering', boost:'Speed pads', value:'Gold rush'};
const uname = u => S.biome === 1 ? DNAME[u.k] : u.name;
const UPS = [
  {k:'power',  name:'Slingshot',    desc:'Launch faster',                 base:25},
  {k:'roll',   name:'Smooth roll',  desc:'Keep your speed longer',        base:35},
  {k:'start',  name:'Bigger start', desc:'Begin each run as a bigger rock', base:45},
  {k:'gather', name:'Gather',       desc:'Grow more from everything you flatten', base:40},
  {k:'steer',  name:'Steering',     desc:'Slide left and right farther',     base:20},
  {k:'boost',  name:'Speed pads',   desc:'Gold pads push you harder',     base:30},
  {k:'value',  name:'Coin value',   desc:'Every coin you earn is worth more', base:60},
];
// Each upgrade has 5 tiers of 12 levels. Past tier I every level counts half as much,
// and prices climb more gently so later tiers stay within reach.
const MAXLV = 12, TIERS = 5, TOP = MAXLV*TIERS;
const TIER = [
  {name:'I',   col:'#f2c46d', ink:'#2b1d02'},
  {name:'II',  col:'#5fd39a', ink:'#03240f'},
  {name:'III', col:'#6ab7ff', ink:'#04203d'},
  {name:'IV',  col:'#c38bff', ink:'#250742'},
  {name:'V',   col:'#ff7a85', ink:'#3d0409'},
];
const tierOf = n => Math.min(TIERS - 1, Math.floor(n/MAXLV));
const cost = u => { const n = S.up[u.k], t = Math.floor(n/MAXLV), lv = n - t*MAXLV;
  return (S.biome === 1 ? 3 : 1)*(t === 0 ? Math.round(u.base*.6*Math.pow(1.5, lv)) : Math.round(u.base*.6*Math.pow(1.5, MAXLV)*Math.pow(4, t - 1)*Math.pow(1.22, lv))); };
const eff = n => n <= MAXLV ? n : MAXLV + (n - MAXLV)*.5;
const L = k => eff(S.up[k]);
const MAXSPD = 2000, MAXMULT = 8, MAXR = 220, ROCKMAX = 400;
// levels: each is a course with a finish line, longer every time you clear one
const levelLen = lv => 300 + (lv - 1)*200;   // meters
const toKmh = v => Math.round(v/10*3.6);
// the Desert pays three times as much for everything
const biomeK = () => S.biome === 1 ? 3 : 1;
const coinMul = () => (1 + .25*L('value'))*biomeK();
const fmtX = v => '×' + (Math.round(v*100)/100);

/* ---------- helpers ---------- */
function rng(seed){ let a = seed >>> 0; return () => { a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
const pick = (R, arr) => arr[Math.floor(R()*arr.length)];
const clamp = (v,a,b) => v < a ? a : v > b ? b : v;

/* ---------- world things ----------
   The game runs on a flat 2D map (x, y); y going negative is "forward".
   In 3D, map y becomes z and height is the 3D y axis.
   r = footprint radius used for collisions, v = coins. */
const T = {
  flower:{r:3,v:1}, cone:{r:4,v:1}, person:{r:5,v:3,walk:60}, dog:{r:4,v:2,walk:80}, chicken:{r:3.5,v:2,walk:50},
  mailbox:{r:5,v:2}, hydrant:{r:5,v:2}, bin:{r:6,v:2}, bush:{r:9,v:4}, fence:{r:10,v:5}, hay:{r:10,v:5}, bench:{r:9,v:4},
  cow:{r:12,v:9,walk:30}, tree:{r:15,v:10}, car:{r:18,v:16,drive:1}, shed:{r:24,v:22}, truck:{r:27,v:30,drive:1}, silo:{r:22,v:20},
  house:{r:46,v:65}, container:{r:21,v:40}, warehouse:{r:80,v:170}, crane:{r:62,v:320}, barn:{r:58,v:85}, shop:{r:64,v:110}, apartment:{r:95,v:220}, tower:{r:140,v:450},
  pad:{r:22,v:0}, coin:{r:5,v:5}, gate:{r:0,v:0}, ramp:{r:36,v:0},
  // far zones (4 km and beyond)
  ferris:{r:70,v:420}, tent:{r:34,v:60}, stall:{r:14,v:18}, pine:{r:14,v:12}, cabin:{r:40,v:75}, logs:{r:12,v:8}, deer:{r:9,v:9,walk:70},
  turbine:{r:26,v:300}, solar:{r:22,v:28}, rocket:{r:44,v:650}, dish:{r:34,v:180}, hangar:{r:80,v:200},
  watertower:{r:24,v:60}, wagon:{r:18,v:24}, tumbleweed:{r:6,v:3,walk:90}, trex:{r:70,v:500}, digtent:{r:26,v:40}, bones:{r:8,v:6},
  suntower:{r:36,v:380}, pyramid:{r:120,v:900}, obelisk:{r:12,v:40}, legend:{r:110,v:20000}, warn:{r:0,v:0},
  // caves
  glowcap:{r:10,v:14}, bigcap:{r:24,v:60}, lantern:{r:7,v:12}, spire:{r:16,v:26}, bigspire:{r:34,v:90}, orecart:{r:14,v:32}, goldrock:{r:18,v:60}, minebeam:{r:38,v:70}
};
// the end of the world: 20 km out, in every world
const ENDD = 200000;
// ...and 160 m past it the ground simply stops: the edge of the world (on a section boundary)
const EDGE = 336*600, WARN = 180000;
const ZONES_GREEN = [
  {name:'Farmland', from:0,     ground:'#5f9a3c', ground2:'#4f8731'},
  {name:'Suburbs',  from:2000,  ground:'#55903c', ground2:'#467d33'},
  {name:'Town',     from:5500,  ground:'#8a8d84', ground2:'#7c7f76'},
  {name:'The City', from:10000, ground:'#6c7075', ground2:'#61656a'},
  {name:'The Harbor', from:20000, ground:'#80858b', ground2:'#767b81'},
  {name:'The Fairgrounds', from:40000, ground:'#6f9a4a', ground2:'#638c40', gen:'fair', big:['ferris','tent','tent','stall','stall','stall']},
  {name:'Pine Forest', from:70000, ground:'#4c7a3a', ground2:'#436e33', gen:'forest'},
  {name:'The Wind Farm', from:110000, ground:'#7aa04a', ground2:'#6e9442', gen:'wind'},
  {name:'The Space Center', from:160000, ground:'#8a8e92', ground2:'#7e8286', gen:'space', big:['hangar','dish','rocket','hangar','dish','rocket']},
  {name:'The End of the World', from:ENDD, ground:'#9ab070', ground2:'#8fa566', gen:'end'},
];
const ZONES_DESERT = [
  {name:'The Dunes',      from:0,     ground:'#dcbb7e', ground2:'#d0ac6c'},
  {name:'Oasis Village',  from:2000,  ground:'#d2b47e', ground2:'#c6a670'},
  {name:'Canyon Town',    from:5500,  ground:'#c89f6e', ground2:'#bc9362'},
  {name:'Mesa City',      from:10000, ground:'#ad9880', ground2:'#a18d76'},
  {name:'The Oil Fields', from:20000, ground:'#93806a', ground2:'#887660'},
  {name:'Ghost Town', from:40000, ground:'#c2a37a', ground2:'#b6976e', gen:'ghost', big:['shop','shop','watertower','house','wagon']},
  {name:'The Dinosaur Dig', from:70000, ground:'#c99868', ground2:'#bd8c5e', gen:'dig'},
  {name:'Solar Valley', from:110000, ground:'#d8c090', ground2:'#ccb484', gen:'solar'},
  {name:'The Pyramids', from:160000, ground:'#e0c488', ground2:'#d4b87c', gen:'pyramid'},
  {name:'The End of the World', from:ENDD, ground:'#e6d0a0', ground2:'#dac494', gen:'end'},
];
// colors of the sky and land around the course in each world
const WORLDS = [
  {name:'Green Valley', zones:ZONES_GREEN, amp:[46, 40, 30, 18, 10, 14, 40, 26, 8, 1], sky:'#a9d3f0', hemiG:'#5a7a44', outer:'#3f6a30', start:'#56903a', hill:['#3d6b30', '#477a36'], back:'#3d6b30'},
  {name:'The Desert', zones:ZONES_DESERT, amp:[64, 48, 34, 20, 12, 18, 30, 14, 36, 1], sky:'#f0dcb4', hemiG:'#a88456', outer:'#c79c62', start:'#d6b37a', hill:['#c4884e', '#b57a44'], back:'#b97f4a'},
];
let ZONES = ZONES_GREEN;
const W = () => WORLDS[S.biome] || WORLDS[0];
const zoneAt = d => { let z = 0; for (let i = 0; i < ZONES.length; i++) if (d >= ZONES[i].from) z = i; return z; };
const CH = 600, BACK = 160;
// the course gets wider each level, up to twice as wide by level 11
let WX = 1200;
const widthFor = lv => 1200 + Math.min(10, lv - 1)*120;

const SHIRTS = ['#e05a5a','#4f8fe0','#f2c46d','#5ec27a','#b07ae0','#ff9f5a','#e8e8e8','#3a3f4a'];
const PANTS = ['#2e3a55','#3a3a3a','#5a4a3a','#2a4a6a'];
const SKIN = ['#f1c9a5','#d9a27a','#a8714d','#6e4a32'];
const CONT = ['#c0392b','#2e6da4','#e2a33a','#3c8d5a','#7a4fa0','#d9682a','#5d6d7e'];
const CARS = ['#d94a4a','#3f7fd9','#e8e8e8','#2c2f36','#f2b83b','#4bb07a','#9aa2ad'];
const ROOFS = ['#a4553f','#7a4a3a','#3f5a74','#6d7177','#8a6a4a','#5a6b4a'];
const WALLS = ['#e8e0d0','#d8c8a8','#c8d4dc','#e8d8c8','#b8c0a8','#f0ece4'];
const FLOWERS = ['#ff7aa8','#ffd166','#c084fc','#ffffff','#ff6b4a'];
const BLDG = ['#b8aea4','#a4a8b0','#c4b8a8','#8a96a4','#b0a090'];
const AWN = ['#e05a5a','#4f8fe0','#5ec27a','#f2c46d'];

let chunks = [], runSeed = 1;

/* terrain: gentle rolling hills (flat at the start, lower in town) and ponds along the edges */
const smooth = (a, b, v) => { const t = clamp((v - a)/(b - a), 0, 1); return t*t*(3 - 2*t); };
let hs = [0, 0, 0];
const pondCache = new Map();
// Caves: a 240 m stretch under a rock roof, packed with things that pay double. One in every 16 sections,
// never where the finish line stands or near the end of the world.
const CAVEN = 4, caveCache = new Map();
const CAVES = [{name:'Glowcap Cave', ground:'#4b4a42', ground2:'#424139', rock:'#5d594f', dark:'#1b2019'}, {name:'Lantern Mine', ground:'#6d4c33', ground2:'#62432c', rock:'#80583a', dark:'#2a1a10'}];
function caveStart(b){
  let v = caveCache.get(b); if (v !== undefined) return v;
  v = b*16 + 7 + (rng(runSeed + b*977)()*5|0);
  const fc = Math.floor((endl ? ENDD : levelLen(S.level)*10)/CH);
  if ((fc >= v - 1 && fc <= v + CAVEN) || (v + CAVEN + 1)*CH > WARN) v = -1;
  caveCache.set(b, v); return v;
}
function caveAt(ci){ if (ci < 7) return 0; const v = caveStart(Math.floor(ci/16)); return v > 0 && ci >= v && ci < v + CAVEN ? ci - v + 1 : 0; }   // 1..4 inside, 0 outside
function pondsFor(ci){
  if (ci < 1 || caveAt(ci) || ci*CH >= ENDD - CH) return [];
  let p = pondCache.get(ci); if (p) return p;
  const R = rng(runSeed*31 + ci*7717), top = -(ci+1)*CH, zi = zoneAt(ci*CH), road = zi > 0 ? top + CH/2 : null;
  p = [];
  if (zi < 3 && R() < (zi === 0 ? .55 : .35)){
    const n = R() < .3 ? 2 : 1;
    for (let i = 0; i < n; i++){
      const az = road === null ? 80 + R()*70 : 60 + R()*30, ax = 120 + R()*130;
      const side = i === 0 || !p.length ? (R() < .5 ? -1 : 1) : -p[0].side;
      let lo = top + az + 20, hi = top + CH - az - 20;
      if (road !== null){ if (R() < .5) hi = road - az - 70; else lo = road + az + 70; }
      if (hi <= lo) continue;
      p.push({side, x:side*(WX - ax - 30 - R()*120), z:lo + R()*(hi - lo), ax, az});
    }
  }
  pondCache.set(ci, p); return p;
}
function hillH(x, z){
  const d = -z, AMP = W().amp;
  if (d >= EDGE - 200) return 0;   // flat run-up to the edge, and nothing past it
  let amp = AMP[0]; for (let i = 1; i < ZONES.length; i++) amp += (AMP[i] - AMP[i-1])*smooth(ZONES[i].from - 300, ZONES[i].from + 300, d);   // eases between zones, no steps
  amp *= smooth(250, 900, d);
  if (!amp) return 0;
  const edge = smooth(WX, WX - 320, Math.abs(x));
  return amp*edge*(.6*Math.sin(d*.0045 + hs[0]) + .4*Math.sin(d*.0017 + hs[1]) + .35*Math.sin(x*.004 + d*.002 + hs[2]));
}
function pondAt(x, z){
  const ci = Math.floor(-z/CH);
  for (let k = ci - 1; k <= ci + 1; k++) for (const p of pondsFor(k)){
    const q = ((x - p.x)/p.ax)**2 + ((z - p.z)/p.az)**2; if (q < 2) return {p, q};
  }
  return null;
}
function H(x, z){
  let h = hillH(x, z); const w = pondAt(x, z);
  if (w){ const hc = w.p.hc ?? (w.p.hc = hillH(w.p.x, w.p.z)); h += (hc - h)*smooth(2, 1, w.q); if (w.q < 1) h -= 26*(1 - w.q); }
  return h;
}
const inPond = (x, z) => { const w = pondAt(x, z); return w && w.q < .85 ? w.p : null; };
function add(c, t, x, y, extra){
  const o = Object.assign({t, x, y, r:T[t].r, a:0, dead:false, ph:Math.random()*6.28, slots:null}, extra || {});
  if (o.x - o.r < -WX || o.x + o.r > WX) return null;
  c.objs.push(o); return o;
}
function clearOf(c, x, y, r){ for (const o of c.objs) if (o.t !== 'pad' && o.t !== 'gate' && o.t !== 'ramp' && Math.hypot(o.x-x, o.y-y) < o.r + r) return false; return true; }

const WARNS = ['TURN BACK NOW', 'DANGER AHEAD', 'TURN BACK NOW', 'WORLD ENDS AHEAD', 'GO BACK', 'TURN BACK NOW', 'YOU HAVE BEEN WARNED', 'NO, SERIOUSLY', 'TURN BACK NOW', 'LAST CHANCE'];
function gen(ci){
  const R = rng(runSeed * 7919 + ci * 104729);
  const top = -(ci+1)*CH, bot = -ci*CH, d = ci*CH, zi = zoneAt(d);
  const c = {ci, top, bot, zi, road:null, objs:[], meshes:null, live:false};
  if (d >= EDGE){ c.void = true; return c; }   // past the edge of the world there is nothing at all
  // the last 2 km: warning signs on both sides, more urgent the closer you get
  if (d >= WARN){
    const k = Math.min(WARNS.length - 1, Math.floor((d - WARN)/(EDGE - WARN)*WARNS.length));
    for (const sd of [-1, 1]) c.objs.push({t:'warn', x:sd*(140 + R()*260), y:top + 100 + R()*(CH - 200), r:0, txt:d >= ENDD ? pick(R, ['TURN BACK NOW', 'LAST CHANCE', 'THE EDGE IS NEAR']) : WARNS[Math.max(0, k - (R() < .5 ? 1 : 0))], dead:false});
  }
  const rx = () => -WX + 30 + R()*(WX*2-60), ry = () => top + 20 + R()*(CH-40);
  const scatter = (t, n, ex) => { for (let i = 0; i < n; i++){ const x = rx(), y = ry(); if (ci === 0 && y > -220 && Math.abs(x) < 160) continue; if (clearOf(c, x, y, T[t].r)) add(c, t, x, y, Object.assign({a:R()*6.28}, ex ? ex(R) : {})); } };
  const fenceLine = (x1, x2, y) => { for (let x = x1; x <= x2; x += 26) add(c, 'fence', x, y, {a:0}); };
  const fenceCol = (x, y1, y2) => { for (let y = y1; y <= y2; y += 26) add(c, 'fence', x, y, {a:Math.PI/2}); };
  const person = R => ({shirt:pick(R, SHIRTS), skin:pick(R, SKIN), pants:pick(R, PANTS)});
  const flower = R => ({col:pick(R, FLOWERS)});

  c.cave = caveAt(ci);
  if (c.cave){
    // half of everything sits nearer the middle, where the boulder usually is
    const q = WX/1200, some = (t, n, ex) => { for (let i = 0; i < n*q; i++){ const x = i % 2 ? rx() : (R() - .5)*WX, y = ry(); if (clearOf(c, x, y, T[t].r)) add(c, t, x, y, Object.assign({a:R()*6.28}, ex ? ex(R) : {})); } };
    const flat = () => ({a:0});
    some('minebeam', S.biome ? 6 : 2, flat); some('bigspire', 4); some('goldrock', S.biome ? 9 : 5);
    if (S.biome) some('lantern', 22); else { some('bigcap', 9); some('glowcap', 34); }
    some('orecart', S.biome ? 10 : 5); some('spire', 14); some('person', 5, person);
  } else if (ci === 0){
    fenceLine(-260, 260, -330);
    scatter('flower', 50, flower);
    scatter('cone', 8); scatter('chicken', 10); scatter('person', 6, person); scatter('bush', 8); scatter('hay', 4);
  } else if (zi === 0){
    if (R() < .7){ const y = ry(), x1 = -WX + 60 + R()*600, x2 = x1 + 300 + R()*900; fenceLine(x1, Math.min(x2, WX-40), y); }
    if (R() < .4){ const x = rx(); fenceCol(x, top + 60, top + 60 + R()*400); }
    if (R() < .45){ const x = rx(), y = ry(); if (clearOf(c, x, y, 60)) add(c, 'barn', x, y, {a:R() < .5 ? 0 : Math.PI/2}); }
    if (R() < .4) scatter('silo', 1);
    if (R() < .5) scatter('shed', 1, R => ({roof:pick(R, ROOFS), wall:pick(R, WALLS)}));
    scatter('cow', 3 + R()*6|0); scatter('chicken', 4 + R()*6|0); scatter('hay', 2 + R()*5|0);
    scatter('tree', 5 + R()*8|0); scatter('bush', 6 + R()*6|0);
    scatter('flower', 40, flower);
    scatter('person', 2 + R()*3|0, person); scatter('dog', R()*2|0);
    if (d > 1200 && R() < .5) scatter('house', 1, R => ({roof:pick(R, ROOFS), wall:pick(R, WALLS), a:0, side:1}));
  } else if (ZONES[zi].gen && !ZONES[zi].big){
    const g = ZONES[zi].gen, place = (t, n, gap, ex) => { for (let i = 0; i < n; i++){ const x = rx(), y = ry(); if (clearOf(c, x, y, T[t].r + gap)) add(c, t, x, y, Object.assign({a:R()*6.28}, ex ? ex(R) : {})); } };
    const grid = (t, nx, ny, sx, sy) => { const x0 = rx(), y0 = ry(); for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++){ const x = x0 + i*sx, y = y0 + j*sy; if (y > top + 20 && y < bot - 20 && clearOf(c, x, y, T[t].r)) add(c, t, x, y, {a:0}); } };
    if (g === 'forest'){
      place('cabin', 1 + (R() < .5 ? 1 : 0), 30, R => ({a:R() < .5 ? 0 : Math.PI/2}));
      scatter('pine', 50 + R()*20|0); scatter('logs', 3 + R()*3|0); scatter('deer', 3 + R()*4|0);
      scatter('bush', 5); scatter('flower', 12, flower); scatter('person', 1 + R()*2|0, person);
    } else if (g === 'wind'){
      place('turbine', 3 + R()*3|0, 50);
      for (let k = 0, n = 1 + R()*2|0; k < n; k++) grid('solar', 3, 2, 48, 34);
      if (R() < .6){ const y = ry(), x1 = -WX + 60 + R()*600; fenceLine(x1, Math.min(x1 + 300 + R()*700, WX - 40), y); }
      scatter('cow', 3 + R()*4|0); scatter('hay', 2 + R()*4|0); scatter('tree', 2); scatter('flower', 24, flower); scatter('person', 2, person);
    } else if (g === 'solar'){
      for (let k = 0, n = 2 + R()*3|0; k < n; k++) grid('solar', 4, 2, 48, 34);
      if (R() < .5) place('suntower', 1, 60); place('turbine', R()*2|0, 50);
      scatter('tumbleweed', 4 + R()*3|0); scatter('bush', 4); scatter('tree', 2); scatter('person', 2, person);
    } else if (g === 'dig'){
      if (R() < .65) place('trex', 1, 40, () => ({a:R() < .5 ? 0 : Math.PI}));
      place('digtent', 1 + R()*3|0, 20); scatter('bones', 6 + R()*5|0); scatter('cone', 5);
      scatter('person', 3 + R()*3|0, person); scatter('tumbleweed', 3); scatter('tree', 3); scatter('bush', 3);
    } else if (g === 'pyramid'){
      place('pyramid', R() < .7 ? 1 : 0, 40, () => ({a:Math.PI/4})); if (R() < .25) place('pyramid', 1, 40, () => ({a:Math.PI/4}));
      place('obelisk', 2 + R()*3|0, 10, () => ({a:Math.PI/4}));
      scatter('cow', 3 + R()*4|0); scatter('tree', 3); scatter('bush', 4); scatter('person', 2, person); scatter('tumbleweed', 2);
    } else if (g === 'end'){
      // the golden boulder on its pedestal, ringed with coins, then nothing but open ground
      if (d < ENDD + CH){
        const ly = top + CH/2; add(c, 'legend', 0, ly, {a:0});
        for (let k = 0; k < 28; k++){ const a = k/28*Math.PI*2; add(c, 'coin', Math.cos(a)*200, ly + Math.sin(a)*200, {a:k*.4}); }
      }
      scatter('flower', 10, flower); scatter('bush', 2);
    }
  } else {
    const ry0 = top + CH/2; c.road = ry0;
    const big = ZONES[zi].big || (zi === 1 ? ['house','house','house','shed'] : zi === 2 ? ['house','shop','shop','house','apartment'] : zi === 3 ? ['apartment','tower','shop','apartment','tower'] : ['warehouse','warehouse','crane','container']);
    for (const side of [-1, 1]){
      let x = -WX + 40;
      while (x < WX - 40){
        const t = pick(R, big), r = T[t].r;
        const w = r*2 + 30 + R()*50 + (WX - 1200)*.06;   // wider courses spread the buildings out
        const cx = x + w/2, cy = ry0 + side*(70 + r);
        if (R() < .62) add(c, t, cx, cy, {roof:pick(R, ROOFS), wall:pick(R, WALLS), fac:pick(R, BLDG), aw:pick(R, AWN), a:0, side, cols:[pick(R, CONT), pick(R, CONT)].slice(0, 1 + (R()*2|0))});
        if (zi === 4){ if (R() < .5) add(c, 'cone', cx + r*0.7, ry0 + side*52); }
        else if (t === 'house'){
          if (R() < .6) for (let fx = cx - r; fx <= cx + r; fx += 26) add(c, 'fence', fx, ry0 + side*58, {a:0});
          add(c, 'mailbox', cx + r*0.8, ry0 + side*50);
          if (R() < .7) add(c, 'tree', cx - r - 8, cy + side*(r*0.6), {a:R()*6});
        } else {
          if (R() < .5) add(c, 'bench', cx, ry0 + side*54, {a:side > 0 ? 0 : Math.PI});
          if (R() < .5) add(c, pick(R, ['hydrant','bin']), cx + r*0.7, ry0 + side*52);
        }
        x += w + 20 + R()*60;
      }
    }
    const zg = ZONES[zi].gen;
    if (zg === 'fair'){ scatter('person', 10 + R()*6|0, person); scatter('stall', 3); scatter('flower', 10, flower); }
    if (zg === 'space'){ scatter('truck', 2, R => ({col:'#e8e8e8', a:R()*6})); scatter('cone', 6); }
    if (zg === 'ghost'){ scatter('tumbleweed', 6 + R()*4|0); scatter('wagon', 1 + R()*2|0); scatter('bones', 2); }
    // harbor: stacked container yards fill the open ground
    if (zi === 4){
      const yards = 4 + (R()*4|0);
      for (let k = 0; k < yards; k++){
        const x0 = rx(), y0 = ry(); if (Math.abs(y0 - ry0) < 70) continue;
        for (let i = 0; i < 3; i++) for (let j = 0; j < 2; j++){
          const x = x0 + i*44, y = y0 + j*20;
          if (clearOf(c, x, y, 20)) add(c, 'container', x, y, {a:0, cols:Array.from({length:1 + (R()*3|0)}, () => pick(R, CONT))});
        }
      }
      scatter('person', 3 + R()*3|0, person);
    }
    const lanes = [ry0 - 18, ry0 + 18];
    const nCars = (zi === 1 ? 3 : zi === 2 ? 5 : 7) + (R()*3|0);
    const truckP = zi === 1 ? .15 : zi === 4 ? .7 : .35;
    for (let i = 0; i < nCars; i++){
      const lane = i % 2, t = R() < truckP ? 'truck' : 'car';
      add(c, t, rx(), lanes[lane], {col:pick(R, CARS), dir:lane ? 1 : -1, spd:70 + R()*90, a:lane ? 0 : Math.PI});
    }
    scatter('person', (zi === 1 ? 4 : 8) + R()*5|0, person); scatter('dog', 1 + R()*2|0);
    scatter('cone', zi > 1 ? 6 : 2); scatter('bin', 3);
    scatter('flower', zi === 1 ? 30 : 8, flower);
    scatter('bush', zi === 1 ? 6 : 3); scatter('tree', zi === 1 ? 4 : 2);
  }
  // bonus gates: drive through one for a multiplier, bigger rock or more speed
  // at least one empty section between gates, and each one well to the side of the last, so they never line up and stack
  const endZ = ZONES[zi].gen === 'end';
  if (ci > 0 && !endZ && ci - gateLast.ci >= 3 && R() < .4){
    const kinds = zi === 0 ? ['x2','x2','grow','speed'] : zi === 1 ? ['x2','x2','grow','speed','x3'] : ['x2','x3','x3','grow','speed'];
    const gw = GATEW, gy = c.road !== null ? c.road : ry(), gx0 = () => -WX + 200 + R()*(WX*2 - 400);
    let gx = gx0(); for (let tr = 0; tr < 8 && Math.abs(gx - gateLast.x) < WX*.7; tr++) gx = gx0();
    gateLast = {ci, x:gx};
    const k1 = pick(R, kinds);
    if (R() < .3){
      let k2 = pick(R, kinds); if (k2 === k1) k2 = k1 === 'grow' ? 'x2' : 'grow';
      const a = {t:'gate', x:gx - gw/2 - 12, cx:gx, side:-1, y:gy, r:0, w:gw, kind:k1, dead:false}, b = {t:'gate', x:gx + gw/2 + 12, cx:gx, side:1, y:gy, r:0, w:gw, kind:k2, dead:false};
      a.pair = b; b.pair = a; c.objs.push(a, b);
    } else c.objs.push({t:'gate', x:gx, y:gy, r:0, w:gw, kind:k1, dead:false});
  }
  // trails of floating coins
  const trails = endZ ? 0 : c.cave ? 4 : ci === 0 ? 1 : (R() < .7 ? 1 : 0) + (R() < .3 ? 1 : 0);
  for (let i = 0; i < trails; i++){
    const x0 = ci === 0 ? 0 : -WX + 150 + R()*(WX*2 - 300), y0 = ci === 0 ? -120 : bot - 40 - R()*200, wob = (R() - .5)*80, n = 8 + (R()*6|0);
    for (let j = 0; j < n; j++){ const x = x0 + Math.sin(j*.5)*wob, y = y0 - j*24; if (y < top + 10) break; if (clearOf(c, x, y, 8)) add(c, 'coin', x, y, {a:j*.4}); }
  }
  const pads = ci === 0 || endZ ? 0 : 1 + (R() < .35 ? 1 : 0);
  for (let i = 0; i < pads; i++){ const x = -WX*0.7 + R()*WX*1.4, y = ry(); c.objs.unshift({t:'pad', x, y, r:22, a:-Math.PI/2 + (R()-.5)*0.6, dead:false, cool:0}); }
  // jump ramps: hit one to fly, and land for a shockwave
  const ramps = ci === 0 || endZ || c.cave || ci % 2 ? 0 : (R() < .4 ? 1 : 0);
  for (let i = 0; i < ramps; i++){
    const x = -WX*.75 + R()*WX*1.5, y = top + 120 + R()*(CH - 160);
    c.objs = c.objs.filter(o => o.t === 'coin' || o.t === 'gate' || o.t === 'pad' || o.t === 'ramp' || Math.abs(o.x - x) > RAMPW*1.3 + o.r || o.y > y + RAMPL*1.6 + o.r || o.y < y - RAMPL*1.2 - o.r);
    c.objs.unshift({t:'ramp', x, y, r:36, dead:false, cool:0, boost:R() < .05});
  }
  const ps = pondsFor(ci);
  if (ps.length) c.objs = c.objs.filter(o => { const w = o.t === 'gate' ? null : pondAt(o.x, o.y); if (w && o.t === 'ramp') return false; return !w || w.q > 1.25 + (o.r || 0)/150; });
  for (const g of c.objs) if (g.t === 'gate' && g.pair && !c.objs.includes(g.pair)) g.pair = null;
  return c;
}
let gateLast = {ci:-9, x:0};
const GATEW = 150, RAMPW = 64, RAMPL = 76, RAMPH = 24;
const makeRamp = (top, front, side, stripe) => {
  const W = RAMPW/2, L = RAMPL/2, h = RAMPH, A = [-W,0,L], B = [W,0,L], C = [-W,0,-L], D = [W,0,-L], E = [-W,h,-L], Fv = [W,h,-L];
  const tris = [[A,B,E,top],[B,Fv,E,top],[C,E,D,front],[D,E,Fv,front],[A,E,C,side],[B,D,Fv,side]];
  const pos = [], col = [];
  const cl = new THREE.Color();
  for (const [p, q, r, cc] of tris){ cl.set(cc); for (const v of [p, q, r]){ pos.push(...v); col.push(cl.r, cl.g, cl.b); } }
  // white stripes up the slope
  for (const sx of [-W*.55, 0, W*.55]){ const w = W*.09, y0 = .25, za = L, zb = -L, ha = 0, hb = h;
    const P = (x, z, y) => [x, y + y0, z], a = P(sx - w, za, ha), b = P(sx + w, za, ha), cc = P(sx + w, zb, hb), d = P(sx - w, zb, hb);
    for (const v of [a, b, d, b, cc, d]){ pos.push(...v); cl.set(stripe); col.push(cl.r, cl.g, cl.b); } }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.computeVertexNormals(); return g;
};
const rampGeo = makeRamp('#e2581a', '#7a3010', '#a84414', '#ffffff'), rampGeoB = makeRamp('#f2c22e', '#8a5a10', '#c8901c', '#e0402a');
let rampMat = null;
function placeRamp(o){ if (o.mesh){ o.mesh.scale.setScalar(objK); o.mesh.position.set(o.x, H(o.x, o.y) - .5, o.y); } }
// Signs and speed pads share one size at any moment: it grows smoothly as the boulder grows, so they stay easy
// to see from far back, but all of them grow together (none stuck small or huge from when it appeared).
let objK = 1, objKSet = 0;
const wantK = () => Math.min(3, Math.max(1 + (WX - 1200)/2400, Math.sqrt(rock.r/18)));
function placeGate(o){
  if (o.side) o.x = o.cx + o.side*(GATEW/2 + 12)*objK;
  o.ww = GATEW*objK;
  if (o.mesh){ o.mesh.scale.setScalar(objK); o.mesh.position.set(o.x, H(o.x, o.y), o.y); }
}
function placePad(o){ if (o.mesh){ o.mesh.scale.set(objK, 1, objK); o.mesh.position.y = (objK - 1)*2.5; } }
function updObjK(force){
  const k = Math.max(objK, wantK());
  if (!force && k < objK*1.01 + .001 && objKSet) return;
  objK = k; objKSet = 1;
  for (const c of chunks) if (c && c.live) for (const o of c.objs){ if (o.t === 'gate') placeGate(o); else if (o.t === 'pad') placePad(o); else if (o.t === 'ramp') placeRamp(o); }
}
function chunkAt(ci){ while (chunks.length <= ci) chunks.push(gen(chunks.length)); return chunks[ci]; }

/* =====================================================================
   3D
   ===================================================================== */
THREE.ColorManagement.legacyMode = false;
const cv = $('#c');
cv.addEventListener('webglcontextlost', e => { e.preventDefault(); save(); }, false);
cv.addEventListener('webglcontextrestored', () => location.reload(), false);
let renderer;
try { renderer = new THREE.WebGLRenderer({canvas:cv, antialias:true, powerPreference:'high-performance'}); }
catch(e){
  document.body.insertAdjacentHTML('beforeend', '<div class="sheet show"><div class="card glass"><h1>3D is turned off</h1><div class="mute">This browser could not start 3D graphics. Try Chrome or Edge, and make sure hardware acceleration is on in its settings.</div></div></div>');
  throw e;
}
const applyPixels = () => renderer.setPixelRatio(Math.min(S.saver ? 1 : 1.5, window.devicePixelRatio || 1));
applyPixels();
renderer.outputEncoding = THREE.sRGBEncoding;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
const scene = new THREE.Scene();
const SKY = new THREE.Color('#a9d3f0');
scene.background = SKY;
scene.fog = new THREE.Fog(SKY, 500, 1600);
const camera = new THREE.PerspectiveCamera(62, 1, 1, 6000);
function resize(){ const w = innerWidth, h = innerHeight; renderer.setSize(w, h, false); camera.aspect = w/h; camera.updateProjectionMatrix(); }
addEventListener('resize', resize); resize();

const hemi = new THREE.HemisphereLight('#dcefff', '#5a7a44', .75); scene.add(hemi);
const sun = new THREE.DirectionalLight('#fff4e0', 1.05); scene.add(sun); scene.add(sun.target);
sun.castShadow = true; sun.shadow.mapSize.set(S.saver ? 1024 : 2048, S.saver ? 1024 : 2048); sun.shadow.bias = -0.0008; sun.shadow.normalBias = 0.6;
function applyShadows(){ renderer.shadowMap.enabled = S.shadows; sun.castShadow = S.shadows; scene.traverse(o => { if (o.material) o.material.needsUpdate = true; }); }

/* unit shapes, all centered on the origin */
function prism(){
  const A=[-.5,-.5,-.5],B=[-.5,-.5,.5],C=[-.5,.5,0],D=[.5,-.5,-.5],E=[.5,-.5,.5],F=[.5,.5,0];
  const tris = [A,B,C, D,F,E, B,E,F, B,F,C, A,C,F, A,F,D];
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(tris.flat(), 3)); g.computeVertexNormals(); return g;
}
function windowTex(){
  const c = document.createElement('canvas'); c.width = 64; c.height = 128; const x = c.getContext('2d');
  x.fillStyle = '#fff'; x.fillRect(0, 0, 64, 128);
  for (let i = 0; i < 4; i++) for (let j = 0; j < 10; j++){ x.fillStyle = Math.random() < .2 ? '#d8d2b0' : '#5a6878'; x.fillRect(5 + i*15, 5 + j*12.2, 9, 7); }
  const t = new THREE.CanvasTexture(c); t.encoding = THREE.sRGBEncoding; t.anisotropy = 4; return t;
}
const stdMat = opts => new THREE.MeshStandardMaterial(Object.assign({color:'#fff', roughness:.92, metalness:0, flatShading:true}, opts || {}));
const KINDS = {
  box:  {geo:new THREE.BoxGeometry(1,1,1), cap:22000},
  cyl:  {geo:new THREE.CylinderGeometry(.5,.5,1,8), cap:4000},
  cone: {geo:new THREE.ConeGeometry(.5,1,8), cap:5000},
  sph:  {geo:new THREE.IcosahedronGeometry(.5,1), cap:9000},
  blob: {geo:new THREE.IcosahedronGeometry(.5,0), cap:3000},
  roof: {geo:prism(), cap:1200},
  pyr:  {geo:new THREE.ConeGeometry(.5,1,4), cap:400},
  glow: {geo:new THREE.IcosahedronGeometry(.5,1), cap:1500, mat:new THREE.MeshBasicMaterial()},   // shines in the dark
  bldg: {geo:new THREE.BoxGeometry(1,1,1), cap:600, mat:stdMat({map:windowTex(), flatShading:false})},
};
const ZERO = new THREE.Matrix4().makeScale(0, 0, 0);
for (const k in KINDS){
  const K = KINDS[k];
  K.mesh = new THREE.InstancedMesh(K.geo, K.mat || stdMat(), K.cap);
  K.mesh.frustumCulled = false; K.mesh.castShadow = true; K.mesh.receiveShadow = true;
  K.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  K.mesh.setColorAt(0, new THREE.Color('#fff')); K.mesh.count = 0;
  K.own = []; K.top = 0; K.dirty = false;
  scene.add(K.mesh);
}
// holder[key] stores the slot number, so when a slot moves its owner is told where it went
function alloc(k, holder, key){ const K = KINDS[k]; if (K.top >= K.cap) return -1; const i = K.top++; K.mesh.count = K.top; K.own[i] = [holder, key]; return i; }
function freeSlot(k, i){
  const K = KINDS[k], last = --K.top;
  if (i !== last){
    K.mesh.instanceMatrix.array.copyWithin(i*16, last*16, last*16 + 16); K.mesh.instanceColor.array.copyWithin(i*3, last*3, last*3 + 3);
    const own = K.own[last]; own[0][own[1]] = i; K.own[i] = own; K.cdirty = true;
  }
  K.own[last] = null; K.mesh.setMatrixAt(last, ZERO); K.mesh.count = K.top; K.dirty = true;
}

/* parts: [kind, x, y, z, sx, sy, sz, color, rz] in the thing's own space (x = its long axis) */
const P = (k, x, y, z, sx, sy, sz, col, rz) => [k, x, y, z, sx, sy, sz, col, rz || 0];
const hv = o => { const v = Math.sin(o.x*12.9898 + o.y*78.233)*43758.5453; return v - Math.floor(v); };
const DWALL = ['#e2b483','#d9a066','#e8c9a0','#c98a5e','#efd9b4'], DFAC = ['#e6c79a','#d9b07a','#cfa37a','#e8d3b0'], WOOD = ['#a8784a','#8a6038','#b88a58'];
const DP = {
  tree: o => { const G = '#4f7d3a', B = '#8a6a44';
    return hv(o) < .55
      ? [P('cyl',0,22,0,8,44,8,G), P('sph',0,44,0,8,6,8,G), P('cyl',7,22,0,5,12,5,G,Math.PI/2), P('cyl',12,30,0,5,17,5,G), P('cyl',-7,28,0,5,12,5,G,Math.PI/2), P('cyl',-12,35,0,5,14,5,G)]
      : [P('cyl',0,22,0,4.5,44,4.5,B), P('cyl',0,6,0,6.5,2,6.5,'#7a5a38'), P('blob',0,46,0,42,6,13,'#4f8a3a'), P('blob',0,46,0,13,6,42,'#4f8a3a'), P('blob',0,49,0,22,7,22,'#5e9a42'), P('sph',2.5,42,2.5,4,4,4,'#6a4a2a')]; },
  bush: o => hv(o) < .5 ? [P('sph',0,6,0,12,12,12,'#5f8a44'), P('sph',0,12.5,0,4,2,4,'#e0607a')] : [P('blob',0,6,0,19,11,18,'#9a8a52'), P('blob',3,8,-2,11,8,11,'#a89a5e')],
  hay: o => [P('blob',0,9,0,18,17,18,'#a8844e'), P('blob',0,9,0,14,19,15,'#c09a5e')],
  cow: o => { const C = '#c9a06a', D = '#b58e5c'; return [P('box',0,15,0,22,9,10,C), P('sph',-1,21,0,11,8,9,'#c09464'), P('box',-8,6,-3,2.5,12,2.5,D), P('box',8,6,-3,2.5,12,2.5,D), P('box',-8,6,3,2.5,12,2.5,D), P('box',8,6,3,2.5,12,2.5,D), P('box',12,20,0,4,12,4,C,-.5), P('box',15.5,25,0,7,4,4,C)]; },
  chicken: o => [P('box',0,1,0,8,1.6,3,'#7a9a4a'), P('box',-6,.8,0,6,1,1.2,'#6a8a3a'), P('box',4.6,1.4,0,2.6,1.6,2.4,'#7a9a4a')],
  dog: o => [P('box',0,4.5,0,9,4.5,4,'#b08a5a'), P('box',5,7,0,4,4,3.6,'#a07a4a'), P('box',0,1.5,0,7,3,3,'#8a6a3e')],
  barn: o => { const r = o.r, w = r*1.9, d = r*1.4, V = '#6a4a2a'; return [P('box',0,20,0,w,40,d,'#d4a06a'), P('box',0,41.5,0,w+4,3,d+4,'#b7834f'),
    P('cyl',w/2+3,34,-d*.25,2.2,7,2.2,V,Math.PI/2), P('cyl',w/2+3,34,d*.25,2.2,7,2.2,V,Math.PI/2), P('cyl',-w/2-3,34,-d*.25,2.2,7,2.2,V,Math.PI/2), P('cyl',-w/2-3,34,d*.25,2.2,7,2.2,V,Math.PI/2),
    P('box',w/2+.3,14,0,.8,28,22,'#6a4a2a'), P('box',-w/2-.3,14,0,.8,28,22,'#6a4a2a')]; },
  silo: o => { const L = '#6a4a2a'; return [P('box',-12,20,-12,3,40,3,L), P('box',12,20,-12,3,40,3,L), P('box',-12,20,12,3,40,3,L), P('box',12,20,12,3,40,3,L),
    P('cyl',0,52,0,40,26,40,'#8a6440'), P('cyl',0,46,0,40.8,1.5,40.8,'#3a3a3a'), P('cyl',0,58,0,40.8,1.5,40.8,'#3a3a3a'), P('cone',0,72,0,44,14,44,'#6a4a30')]; },
  shed: o => { const w = o.r*1.8, d = o.r*1.4; return [P('box',0,11,0,w,22,d,'#d8a872'), P('box',0,23,0,w+2,2.4,d+2,'#c09060'), P('box',0,8,d/2+.3,9,16,.6,'#5a3a22')]; },
  house: o => { const r = o.r, w = r*1.8, d = r*1.44, sd = o.side || 1, fz = -sd*(d/2 + .3), c = DWALL[hv(o)*DWALL.length|0], V = '#6a4a2a'; return [
    P('box',0,15,0,w,30,d,c), P('box',w*.2,37,sd*d*.1,w*.5,14,d*.6,c), P('box',0,30.8,0,w+2,1.6,d+2,'#b98656'), P('box',w*.2,44.8,sd*d*.1,w*.5+2,1.6,d*.6+2,'#b98656'),
    P('cyl',w/2+2.5,26,-d*.2,1.8,6,1.8,V,Math.PI/2), P('cyl',w/2+2.5,26,d*.2,1.8,6,1.8,V,Math.PI/2), P('cyl',-w/2-2.5,26,-d*.2,1.8,6,1.8,V,Math.PI/2), P('cyl',-w/2-2.5,26,d*.2,1.8,6,1.8,V,Math.PI/2),
    P('box',0,8,fz,10,16,.8,'#3a8a8a'), P('box',-w*.3,17,fz,9,9,.8,'#3a5a6a'), P('box',w*.3,17,fz,9,9,.8,'#3a5a6a')]; },
  shop: o => { const r = o.r, w = r*1.8, d = r*1.4, sd = o.side || 1, fz = -sd*(d/2), V = '#6a4a2a'; return [
    P('box',0,16,0,w,32,d,'#a8784a'), P('box',0,28,fz - sd*.8,w+4,56,1.6,'#9a6a3e'), P('box',0,46,fz - sd*1.8,w*.6,10,.8,'#f0d9a0'),
    P('box',0,24,fz - sd*8,w*.95,1.6,16,V), P('box',-w*.45,12,fz - sd*15,2,24,2,V), P('box',w*.45,12,fz - sd*15,2,24,2,V), P('box',0,10,fz - sd*1.6,12,14,.6,'#5a3a22')]; },
  apartment: o => partsFor(Object.assign({}, o, {fac:DFAC[hv(o)*DFAC.length|0]}), 1),
  tower: o => { const p = partsFor(Object.assign({}, o, {fac:DFAC[hv(o)*DFAC.length|0]}), 1), w = o.r*1.7, h = o.r*4; p.push(P('sph',0,h + 10,0,w*.6,w*.5,w*.6,'#d9a73a')); return p; },
  warehouse: o => partsFor(Object.assign({}, o, {wall:'#d9b483'}), 1),
  container: o => partsFor(Object.assign({}, o, {cols:o.cols.map((_, i) => WOOD[(hv(o)*3 + i)%3|0])}), 1),
  crane: o => { const r = o.r, Y = '#d9a73a', K = '#3a3f46'; o.pj = true; o.ph = hv(o)*6.28; return [P('box',0,4,0,r*1.6,8,26,'#5a5f66'), P('box',0,26,-8,4,44,4,K), P('box',0,26,8,4,44,4,K),
    P('box',0,50,0,r*1.7,6,7,Y,.12), P('box',r*.82,42,0,8,20,8,Y), P('box',-r*.62,22,0,14,14,18,K), P('cyl',r*.86,20,0,1.4,36,1.4,'#222'),
    P('cyl',-r*.2,10,-22,14,20,14,'#7a7e84'), P('cyl',-r*.2,21,-22,14.6,1.4,14.6,'#a8323a')]; },
};
// spinning parts (ferris wheel, wind turbine blades): each one circles the hub, and 'turn' parts also rotate with it
function spinSet(o){
  const p = o.parts, [hx, hy] = o.hub, sa = o.sa || 0;
  for (let i = 0; i < p.length; i++){ const b = o.spb[i]; if (!b) continue; const a = b.a + sa;
    p[i][1] = hx + Math.cos(a)*b.d; p[i][2] = hy + Math.sin(a)*b.d + (b.dy || 0); p[i][8] = b.turn ? b.rz + sa : 0; }
}
function spinObj(o, dt){ o.sa = (o.sa || 0) + dt*o.spin; spinSet(o); placeObj(o); }
function spinParts(o, hub, rate, fixed, moving){ o.hub = hub; o.spin = rate; o.spb = fixed.map(() => null).concat(moving.map(m => m[1])); const p = fixed.concat(moving.map(m => m[0])); o.parts = p; spinSet(o); return p; }
const FAIR = ['#e0475a','#3f8fe0','#f2c46d','#5ec27a','#b07ae0','#ff9f5a'];
function farParts(o){
  const r = o.r, B = '#efe6d0';
  switch (o.t){
    case 'ferris': { const hy = 84, W = '#f2f4f7', fixed = [P('box',0,3,0,70,6,36,'#8a8e94')];
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) fixed.push(P('box',sx*19,hy/2,sz*11,4,hy + 4,4,W,-sx*.42));
      fixed.push(P('sph',0,hy,0,10,10,30,'#3a3f46'));
      const mv = [];
      for (let i = 0; i < 12; i++){ const a = i/12*Math.PI*2; mv.push([P('box',0,0,0,33,3,14,'#e0475a'), {a, d:60, rz:Math.PI/2, turn:true}]); }
      for (let i = 0; i < 6; i++){ const a = i/6*Math.PI; mv.push([P('box',0,0,0,122,2,2,W), {a, d:0, rz:0, turn:true}]); }
      for (let i = 0; i < 8; i++){ const a = i/8*Math.PI*2; mv.push([P('box',0,0,0,11,9,11,FAIR[i % FAIR.length]), {a, d:62, dy:-8}]); }
      return spinParts(o, [0, hy], .35, fixed, mv); }
    case 'turbine': { const hy = 204, W = '#eef0f2', fixed = [P('cyl',0,hy/2,0,9,hy,9,W), P('box',0,hy + 2,2,11,10,24,'#e4e7ea'), P('sph',0,hy + 2,15,8,8,8,W)], mv = [];
      for (let i = 0; i < 3; i++){ const a = i/3*Math.PI*2 + hv(o)*6; mv.push([P('box',0,0,17,92,7,2,W), {a, d:48, rz:0, turn:true}]); }
      return spinParts(o, [0, hy + 2], 1.1 + hv(o)*.5, fixed, mv); }
    case 'tent': return [P('cyl',0,12,0,64,24,64,'#e0475a'), P('cyl',0,19,0,65,5,65,'#f2f4f7'), P('cone',0,38,0,74,28,74,'#f2f4f7'), P('cone',0,56,0,12,10,12,'#e0475a'), P('box',5,63,0,9,4,.6,'#f2c46d')];
    case 'stall': { const c = FAIR[hv(o)*FAIR.length|0]; return [P('box',0,6,0,24,12,14,'#f2f4f7'), P('box',0,20.5,0,27,1.6,17,c), P('box',-11,14,7,1.5,14,1.5,'#8a8e94'), P('box',11,14,7,1.5,14,1.5,'#8a8e94'), P('box',0,12.6,0,24.4,1.2,14.4,c)]; }
    case 'pine': return [P('cyl',0,6,0,4,12,4,'#5a3a22'), P('cone',0,22,0,30,24,30,'#2a5a34'), P('cone',0,36,0,23,20,23,'#2f6a3a'), P('cone',0,48,0,15,16,15,'#3a7a44')];
    case 'cabin': { const w = r*1.6, dp = r*1.2, L = '#6a4228'; return [P('box',0,14,0,w,28,dp,'#8a5a34'), P('box',0,6,0,w + 1,1.4,dp + 1,L), P('box',0,14,0,w + 1,1.4,dp + 1,L), P('box',0,22,0,w + 1,1.4,dp + 1,L),
      P('roof',0,40,0,w + 8,24,dp + 8,'#4a3020'), P('box',w*.3,48,dp*.15,7,22,7,'#7a6a5a'), P('box',0,10,dp/2 + .3,10,18,.8,'#3a2414')]; }
    case 'logs': return [P('cyl',0,3.5,-3.6,7,22,7,'#8a5a34',Math.PI/2), P('cyl',0,3.5,3.6,7,22,7,'#7a4e2e',Math.PI/2), P('cyl',0,9.5,0,7,22,7,'#946238',Math.PI/2)];
    case 'deer': { const C = '#a8743e', D = '#6a4a2a'; return [P('box',0,11,0,16,7,6,C), P('box',7,16,0,3,9,3,C,-.4), P('box',10,20,0,6,4,4,C), P('box',-6,4.5,-2,1.6,9,1.6,D), P('box',6,4.5,-2,1.6,9,1.6,D), P('box',-6,4.5,2,1.6,9,1.6,D), P('box',6,4.5,2,1.6,9,1.6,D),
      P('box',9,25,-2,1,6,1,'#e8dcc0',.3), P('box',9,25,2,1,6,1,'#e8dcc0',.3), P('sph',-8.5,12.5,0,3,3,3,'#f4f1ea')]; }
    case 'solar': return [P('box',0,10,0,40,1.6,26,'#1e3a6a',.35), P('box',0,10.9,0,40.6,.3,1.2,'#9ab0d0',.35), P('box',-14,4,0,2,8,2,'#8a8e94'), P('box',14,8,0,2,14,2,'#8a8e94')];
    case 'rocket': { const W = '#f2f4f7', Rd = '#e0475a', O = '#c8541e'; return [P('box',0,10,0,80,20,80,'#6a6e74'), P('cyl',0,120,0,30,200,30,W), P('cyl',0,170,0,30.6,8,30.6,Rd), P('cyl',0,70,0,30.6,8,30.6,'#3f6fb0'), P('cone',0,235,0,30,30,30,Rd),
      P('box',17,38,0,8,40,2,Rd), P('box',-17,38,0,8,40,2,Rd), P('box',0,38,17,2,40,8,Rd), P('box',0,38,-17,2,40,8,Rd), P('box',-52,120,0,10,220,10,O), P('box',-36,180,0,30,4,4,O), P('box',-36,120,0,30,4,4,O)]; }
    case 'dish': return [P('box',0,5,0,30,10,30,'#8a8e94'), P('cyl',0,25,0,8,30,8,'#cfd4da'), P('sph',0,50,0,66,14,66,'#eef0f2',.6), P('cyl',14,62,0,2,30,2,'#8a8e94',.6), P('sph',22,73,0,5,5,5,'#e0475a')];
    case 'hangar': return partsFor(Object.assign({}, o, {t:'warehouse', wall:'#cfd4da'}), 1);
    case 'watertower': { const L = '#6a4a2a'; return [P('box',-10,20,-10,3,40,3,L), P('box',10,20,-10,3,40,3,L), P('box',-10,20,10,3,40,3,L), P('box',10,20,10,3,40,3,L),
      P('cyl',0,52,0,34,24,34,'#8a6038'), P('cyl',0,46,0,34.8,1.5,34.8,'#3a3a3a'), P('cone',0,70,0,38,12,38,'#6a4a30')]; }
    case 'wagon': return [P('box',0,10,0,30,6,14,'#8a6038'), P('sph',0,17,0,28,18,15,'#efe6d0'), P('sph',-10,6,8,12,12,2,'#5a3a22'), P('sph',10,6,8,12,12,2,'#5a3a22'), P('sph',-10,6,-8,12,12,2,'#5a3a22'), P('sph',10,6,-8,12,12,2,'#5a3a22'), P('box',20,8,0,12,1.6,1.6,'#5a3a22')];
    case 'tumbleweed': return [P('blob',0,6,0,12,11,12,'#a8844e'), P('blob',0,6,0,9,12,10,'#c09a5e')];
    case 'trex': { const out = [P('box',0,3,0,124,6,42,'#a08060'), P('box',-8,25,-8,5,44,5,B), P('box',-8,25,8,5,44,5,B), P('box',0,52,0,64,6,6,B,.12),
      P('box',-52,42,0,52,4,4,B,-.3), P('box',36,64,0,22,4,4,B,.7), P('box',50,74,0,24,11,10,B), P('box',53,66,0,20,3,8,B), P('box',22,46,-5,2,10,2,B,.5), P('box',22,46,5,2,10,2,B,.5)];
      for (let i = 0; i < 5; i++) out.push(P('box',-14 + i*8,44 + i*1.2,0,2.5,15,18,B)); return out; }
    case 'digtent': return [P('box',0,10,0,44,20,34,'#c8b48a'), P('roof',0,26,0,48,12,38,'#b8a478'), P('box',0,7,17.3,12,14,.6,'#5a4a30')];
    case 'bones': return [P('box',0,1.5,0,14,2,2.5,B,.3), P('sph',-7,1,0,4,4,4,B), P('sph',7,3,0,4,4,4,B)];
    case 'suntower': return [P('cyl',0,6,0,60,12,60,'#a89878'), P('cyl',0,115,0,26,220,26,'#e8dcc4'), P('box',0,232,0,36,24,36,'#fff4c0'), P('cyl',0,246,0,10,6,10,'#e8dcc4')];
    case 'pyramid': return [P('pyr',0,80,0,240,160,240,'#d9b878'), P('pyr',0,152,0,30,20,30,'#f2c46d')];
    case 'obelisk': return [P('box',0,4,0,22,8,22,'#c8a878'), P('box',0,52,0,12,90,12,'#e0c898'), P('pyr',0,102,0,17,12,17,'#f2c46d')];
    case 'glowcap': { const g = ['#d2f56a','#ffc25a','#b4ef7c'][hv(o)*3|0]; return [P('cyl',0,6,0,3.4,12,3.4,'#d9cfb4'), P('glow',0,13,0,15,8,15,g), P('cyl',7,3.5,4,2.2,7,2.2,'#d9cfb4'), P('glow',7,7.5,4,8,5,8,g)]; }
    case 'bigcap': { const g = hv(o) < .5 ? '#d2f56a' : '#ffc25a'; return [P('cyl',0,24,0,10,48,10,'#d9cfb4'), P('glow',0,52,0,52,22,52,g), P('cyl',0,44,0,34,3,34,'#a99a78'), P('sph',12,60,8,7,4,7,'#fff6d6'), P('sph',-10,61,-6,8,4,8,'#fff6d6'), P('sph',2,60,-14,6,4,6,'#fff6d6')]; }
    case 'lantern': return [P('box',0,15,0,2.6,30,2.6,'#5a3a22'), P('box',4,29,0,10,2,2,'#5a3a22'), P('box',8,25.5,0,5,1.4,5,'#2c2a28'), P('glow',8,21.5,0,6.5,7.5,6.5,'#ffb648')];
    case 'spire': { const c = CAVES[S.biome].rock; return [P('cone',0,17,0,24,34,24,c), P('cone',9,9,5,14,18,14,c), P('cone',-8,7,-6,13,14,13,c)]; }
    case 'bigspire': { const c = CAVES[S.biome].rock; return [P('cone',0,50,0,48,100,48,c), P('cone',20,24,10,28,48,28,c), P('cone',-18,20,-12,30,40,30,c), P('cone',4,16,24,24,32,24,c)]; }
    case 'orecart': return [P('box',0,10,0,24,11,15,'#5b5f66'), P('box',0,15.6,0,26,1.6,17,'#3c3f45'), P('blob',-5,17,0,11,8,11,'#f2c046'), P('blob',5,18,1,12,9,11,'#ffd873'), P('sph',-7,4,8,8,8,2,'#2c2e33'), P('sph',7,4,8,8,8,2,'#2c2e33'), P('sph',-7,4,-8,8,8,2,'#2c2e33'), P('sph',7,4,-8,8,8,2,'#2c2e33')];
    case 'goldrock': { const c = CAVES[S.biome].rock; return [P('blob',0,12,0,34,28,32,c), P('blob',9,17,8,13,11,12,'#f2c046'), P('blob',-10,12,9,11,10,10,'#ffd873'), P('blob',2,24,-3,13,8,12,'#f2c046')]; }
    case 'minebeam': return [P('box',-32,34,0,7,68,7,'#7a5230'), P('box',32,34,0,7,68,7,'#7a5230'), P('box',0,70,0,80,8,9,'#8a5e38'), P('box',-23,58,0,24,4,4,'#6a4628',.8), P('box',23,58,0,24,4,4,'#6a4628',-.8), P('glow',0,59,0,8,10,8,'#ffb648'), P('box',0,65,0,2,6,2,'#2c2a28')];
    case 'legend': return [P('box',0,4,0,230,8,230,'#d8d4cc'), P('box',0,30,0,180,48,180,'#e8e4dc'), P('box',0,30,91,96,26,2,'#8a6a2a'), P('sph',0,138,0,170,160,165,'#f2c46d'),
      P('sph',-40,170,70,22,22,22,'#ff7a85'), P('sph',50,150,68,20,20,20,'#6ab7ff'), P('sph',10,215,30,22,22,22,'#5fd39a'), P('sph',-60,120,-50,20,20,20,'#c38bff')];
  }
  return null;
}
function partsFor(o, base){
  if (!base && S.biome === 1 && DP[o.t]) return DP[o.t](o);
  const far = farParts(o); if (far) return far;
  const r = o.r;
  switch (o.t){
    case 'coin': { const cc = COINCOL[gtier('value')]; return [P('cyl',0,13,0,11,2,11,cc[0],Math.PI/2), P('cyl',0,13,0,7,2.4,7,cc[1],Math.PI/2)]; }
    case 'flower': return [P('sph',0,2.2,0,3.2,3.2,3.2,o.col), P('cyl',0,1,0,.6,2,.6,'#3f8a3a')];
    case 'cone': return [P('cone',0,4.5,0,7,9,7,'#ff7a2a'), P('box',0,.5,0,8,1,8,'#ff7a2a'), P('cyl',0,5,0,4.6,1.4,4.6,'#ffffff')];
    case 'person': return [P('box',0,3.5,0,3.4,7,4.6,o.pants), P('box',0,10,0,4,7,6,o.shirt), P('sph',0,15.5,0,4.6,5,4.6,o.skin), P('box',0,10.5,3.8,1.6,6,1.6,o.skin), P('box',0,10.5,-3.8,1.6,6,1.6,o.skin)];
    case 'dog': return [P('box',0,4.5,0,9,4.5,4,'#9a6a3a'), P('box',5,7,0,4,4,3.6,'#8a5a2a'), P('box',0,1.5,0,7,3,3,'#7a4a22')];
    case 'chicken': return [P('sph',0,3,0,6,5,5,'#f4f1ea'), P('sph',2.6,6,0,3,3,3,'#f4f1ea'), P('box',3.4,7.6,0,1.5,1.5,.6,'#e0533a'), P('box',4.2,6,0,1.5,.8,.8,'#f2b83b')];
    case 'cow': return [P('box',0,11,0,22,10,11,'#f2f2f2'), P('box',-3,16.1,0,8,.4,8,'#2a2a2a'), P('box',13,13,0,7,7,7,'#f2f2f2'), P('box',16.6,11.5,0,1,3.5,5,'#e8b8a8'), P('box',0,3,0,18,6,9,'#3a3a3a')];
    case 'mailbox': return [P('cyl',0,5,0,1.4,10,1.4,'#6a4a2a'), P('box',0,11,0,6,4,3.6,'#3f6fb0'), P('box',2.4,13,1.9,.6,2.6,.4,'#e04a3a')];
    case 'hydrant': return [P('cyl',0,4.5,0,5,9,5,'#d33a2c'), P('sph',0,9,0,4.4,4,4.4,'#d33a2c'), P('cyl',0,5.5,0,7,1.6,1.6,'#b02a20',Math.PI/2)];
    case 'bin': return [P('cyl',0,6,0,10,12,10,'#4a6a4a'), P('cyl',0,12.4,0,10.6,1,10.6,'#3a5a3a')];
    case 'bush': return [P('blob',0,6,0,19,13,18,'#3f7a34'), P('blob',4,9,-2,12,10,12,'#4e8a3e')];
    case 'fence': return [P('box',-13,6,0,2,12,2,'#7a5230'), P('box',0,5,0,26,1.8,1.2,'#a5754a'), P('box',0,9.5,0,26,1.8,1.2,'#a5754a')];
    case 'hay': return [P('cyl',0,8,0,16,18,16,'#d8ae44',Math.PI/2), P('cyl',0,8,0,16.4,1.2,16.4,'#b48a2a',Math.PI/2)];
    case 'bench': return [P('box',0,5,0,18,1.6,6,'#8a5a34'), P('box',0,9,-2.6,18,6,1.2,'#8a5a34'), P('box',-7,2.2,0,1.6,4.4,6,'#3a3a3a'), P('box',7,2.2,0,1.6,4.4,6,'#3a3a3a')];
    case 'tree': return [P('cyl',0,12,0,5,24,5,'#6b4a2a'), P('blob',0,36,0,34,36,34,'#2f6a2c'), P('blob',-3,52,2,22,22,22,'#3d7f36')];
    case 'car': return [P('box',0,7.5,0,34,8,17,o.col), P('box',-2,14.5,0,18,7,15,'#2a3340'), P('box',-2,18.2,0,15,.8,14,o.col), P('box',0,3,0,28,6,18,'#202226'), P('box',17.1,8,5.5,.6,2,3,'#fff6c0'), P('box',17.1,8,-5.5,.6,2,3,'#fff6c0')];
    case 'truck': return [P('box',-6,16,0,38,22,21,'#ececec'), P('box',20,11,0,14,16,19,o.col), P('box',24,15,0,6.2,6,17,'#2a3340'), P('box',2,3,0,50,6,20,'#202226')];
    case 'silo': return [P('cyl',0,35,0,44,70,44,'#b8bcc2'), P('sph',0,70,0,44,26,44,'#9aa0a8'), P('cyl',0,20,0,44.6,2,44.6,'#8a9098')];
    case 'shed': { const w = r*1.8, dpt = r*1.4; return [P('box',0,11,0,w,22,dpt,o.wall), P('roof',0,29,0,w+3,14,dpt+3,o.roof), P('box',0,8,dpt/2+.3,10,16,.6,'#6a5040')]; }
    case 'house': { const w = r*1.8, dpt = r*1.44, fz = -(o.side || 1)*(dpt/2 + .3); return [
      P('box',0,15,0,w,30,dpt,o.wall), P('roof',0,42,0,w+6,24,dpt+6,o.roof), P('box',r*.45,46,-r*.25,7,18,7,'#7a6a62'),
      P('box',0,8,fz,10,16,.8,'#6a4a3a'), P('box',-w*.3,17,fz,11,9,.8,'#5a7088'), P('box',w*.3,17,fz,11,9,.8,'#5a7088')]; }
    case 'barn': { const w = r*1.9, dpt = r*1.4; return [P('box',0,20,0,w,40,dpt,'#a83a32'), P('roof',0,55,0,w+6,30,dpt+6,'#5a3a32'), P('box',w/2+.3,16,0,.8,30,24,'#f2ece0'), P('box',-w/2-.3,16,0,.8,30,24,'#f2ece0')]; }
    case 'shop': { const w = r*1.8, dpt = r*1.4, fz = -(o.side || 1)*(dpt/2); return [
      P('box',0,18,0,w,36,dpt,o.wall), P('box',0,37,0,w+2,3,dpt+2,'#9a9690'), P('box',-w*.2,41,0,14,8,12,'#8f9399'), P('box',w*.2,41,dpt*.2,14,8,12,'#8f9399'),
      P('box',0,24,fz - (o.side || 1)*5,w*.9,1.6,11,o.aw), P('box',0,11,fz - (o.side || 1)*.4,w*.7,14,.8,'#6a88a8')]; }
    case 'apartment': { const w = r*1.7, h = r*2.4; return [P('bldg',0,h/2,0,w,h,w,o.fac), P('box',0,h+1.5,0,w+2,3,w+2,'#8a8680'), P('box',w*.2,h+8,-w*.15,20,12,16,'#7a7e84')]; }
    case 'container': { const out = []; for (let l = 0; l < o.cols.length; l++){ const y = 8.5 + l*17; out.push(P('box',0,y,0,40,16.6,16,o.cols[l]), P('box',0,y + 7.6,0,40.6,1.4,16.6,'#3a3f46')); } return out; }
    case 'warehouse': { const w = r*1.9, dpt = r*1.3, fz = -(o.side || 1)*(dpt/2 + .3); return [
      P('box',0,22,0,w,44,dpt,o.wall), P('roof',0,52,0,w+4,16,dpt+4,'#8a9096'),
      P('box',-w*.25,16,fz,28,30,.8,'#c9a23a'), P('box',w*.25,16,fz,28,30,.8,'#c9a23a'), P('box',0,38,fz,w*.8,3,.8,'#3a4a5a')]; }
    case 'crane': { const w = r*1.5, dpt = r*1.1, h = 150, Y = '#e0a030'; return [
      P('box',-w/2,h/2,-dpt/2,6,h,6,Y), P('box',w/2,h/2,-dpt/2,6,h,6,Y), P('box',-w/2,h/2,dpt/2,6,h,6,Y), P('box',w/2,h/2,dpt/2,6,h,6,Y),
      P('box',0,h,0,w+20,10,dpt+6,Y), P('box',0,h*.45,0,w,4,4,'#c98a20'), P('box',w*.75,h+7,0,w*1.5,6,8,'#d08a20'),
      P('box',-w*.15,h-14,0,16,14,14,'#3a4048'), P('cyl',w*1.1,h-30,0,1,60,1,'#2a2a2a'), P('box',w*1.1,h-66,0,30,12,12,o.cols[0])]; }
    case 'tower': { const w = r*1.7, h = r*4; return [P('bldg',0,h/2,0,w,h,w,o.fac), P('box',0,h+2,0,w+3,4,w+3,'#6a6e74'), P('cyl',0,h+5,0,60,1,60,'#f2c46d'), P('cyl',w*.3,h+30,w*.3,2,50,2,'#cccccc')]; }
  }
  return [];
}

const _m = new THREE.Matrix4(), _m2 = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _v = new THREE.Vector3(), _s = new THREE.Vector3(), _c = new THREE.Color();
// oil pump: the beam rocks on its post, the horse head and pump rod ride with it, the weight swings opposite
function pumpObj(o, dt){
  o.ph += dt*1.6; const a = .2*Math.sin(o.ph), r = o.r, c = Math.cos(a), sn = Math.sin(a), p = o.parts;
  p[3][8] = .12 + a;
  const hx = .82*r*c + 8*sn, hy = 50 + .82*r*sn - 8*c; p[4][1] = hx; p[4][2] = hy; p[4][8] = a;
  const top = hy - 10; p[6][1] = hx + .04*r; p[6][2] = (top + 2)/2; p[6][5] = Math.max(4, top - 2);
  p[5][1] = -.62*r*c + 28*sn; p[5][2] = 50 - .62*r*sn - 28*c; p[5][8] = a;
  placeObj(o);
}
function placeObj(o){
  if (!o.slots) return;
  const bob = o.run ? Math.abs(Math.sin(o.ph))*1.6 : 0;
  const base = _m.makeRotationY(-o.a); base.setPosition(o.x, bob + (o.gy ?? (o.t === 'car' || o.t === 'truck' || T[o.t].walk ? H(o.x, o.y) : (o.gy = H(o.x, o.y)))), o.y);
  const ps = o.parts;
  for (let i = 0; i < ps.length; i++){
    const p = ps[i], slot = o.slots[i]; if (slot < 0) continue;
    _e.set(0, 0, p[8]); _q.setFromEuler(_e);
    _m2.compose(_v.set(p[1], p[2], p[3]), _q, _s.set(p[4], p[5], p[6]));
    _m2.premultiply(base);
    KINDS[p[0]].mesh.setMatrixAt(slot, _m2); KINDS[p[0]].dirty = true;
  }
}
function spawnObj(o){
  if (o.t === 'pad') return;
  o.parts = o.parts || partsFor(o);
  const sl = o.slots = new Array(o.parts.length);
  o.parts.forEach((p, i) => { const s = sl[i] = alloc(p[0], sl, i); if (s >= 0){ KINDS[p[0]].mesh.setColorAt(s, _c.set(p[7])); KINDS[p[0]].cdirty = true; } });
  placeObj(o);
}
function despawnObj(o){ if (!o.slots) return; o.parts.forEach((p, i) => { if (o.slots[i] >= 0) freeSlot(p[0], o.slots[i]); }); o.slots = null; }

/* ground, roads, pads, edge hills */
function roadTex(){
  const c = document.createElement('canvas'); c.width = 128; c.height = 128; const x = c.getContext('2d');
  x.fillStyle = '#c9c4b8'; x.fillRect(0, 0, 128, 128);
  x.fillStyle = '#9d9890'; for (let i = 0; i < 128; i += 16){ x.fillRect(i, 0, 1, 15); x.fillRect(i, 113, 1, 15); }
  x.fillStyle = '#3b3e44'; x.fillRect(0, 15, 128, 98);
  x.fillStyle = '#e8c860'; x.fillRect(0, 62, 64, 4);
  const t = new THREE.CanvasTexture(c); t.wrapS = THREE.RepeatWrapping; t.repeat.set(2*WX/100, 1); t.encoding = THREE.sRGBEncoding; t.anisotropy = 8; return t;
}
function padTex(){
  const c = document.createElement('canvas'); c.width = 64; c.height = 64; const x = c.getContext('2d');
  x.fillStyle = 'rgba(242,196,109,.35)'; x.fillRect(0, 0, 64, 64);
  x.strokeStyle = '#ffe0a3'; x.lineWidth = 7; x.lineCap = 'round'; x.lineJoin = 'round';
  x.beginPath(); x.moveTo(14, 44); x.lineTo(32, 24); x.lineTo(50, 44); x.stroke();
  const t = new THREE.CanvasTexture(c); t.wrapT = THREE.RepeatWrapping; t.repeat.set(1, 3); t.encoding = THREE.sRGBEncoding; return t;
}
const ROADTEX = roadTex(), PADTEX = padTex();
const roadMat = new THREE.MeshStandardMaterial({map:ROADTEX, roughness:1});
const padMat = new THREE.MeshBasicMaterial({map:PADTEX, transparent:true, depthWrite:false});
const waterGeo = new THREE.CircleGeometry(1, 40).rotateX(-Math.PI/2);
const waterMat = new THREE.MeshStandardMaterial({color:'#3f8fd0', roughness:.15, metalness:.1, transparent:true, opacity:.88});
let groundGeo = new THREE.PlaneGeometry(2*WX, CH, 60, 16).rotateX(-Math.PI/2);
const SAND = new THREE.Color('#d9c48e');
// lay a flat geometry (positions relative to x0,z0) over the terrain
function drape(g, x0, z0, off){ const p = g.attributes.position; for (let i = 0; i < p.count; i++) p.setY(i, H(x0 + p.getX(i), z0 + p.getZ(i)) + off); p.needsUpdate = true; g.computeVertexNormals(); return g; }
const groundMat = new THREE.MeshStandardMaterial({vertexColors:true, roughness:1});
function groundMesh(c){
  const g = groundGeo.clone(), pos = g.attributes.position, col = [], z = c.cave ? CAVES[S.biome] : ZONES[c.zi], a = new THREE.Color(z.ground), b = new THREE.Color(z.ground2), R = rng(c.ci*31 + 7);
  const zc = (c.top + c.bot)/2;
  for (let i = 0; i < pos.count; i++){ _c.copy(a).lerp(b, R()); const w = pondAt(pos.getX(i), zc + pos.getZ(i)); if (w && w.q < 1.5) _c.lerp(SAND, smooth(1.5, 1.05, w.q)*.85); col.push(_c.r, _c.g, _c.b); }
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); drape(g, 0, zc, 0);
  const m = new THREE.Mesh(g, groundMat); m.position.set(0, 0, zc); m.receiveShadow = true; return m;
}
const outerMat = new THREE.MeshStandardMaterial({color:'#3f6a30', roughness:1});
// grass beyond both sides of the course (the course itself has hills, so this must not reach inside it)
const outer = new THREE.Group(); scene.add(outer);
for (const sx of [-1, 1]){ const m = new THREE.Mesh(new THREE.PlaneGeometry(10000, 20000).rotateX(-Math.PI/2), outerMat); m.position.set(sx*(WX + 5000 - 2), -.5, 0); m.receiveShadow = true; m.userData.sx = sx; outer.add(m); }
const startGround = new THREE.Mesh(new THREE.PlaneGeometry(2*WX, BACK + 300).rotateX(-Math.PI/2), new THREE.MeshStandardMaterial({color:'#56903a', roughness:1}));
// paint the sky, light and surrounding land for the current world
function applyWorld(){
  const w = W(); ZONES = w.zones;
  SKY.set(w.sky); scene.background = SKY; scene.fog.color.copy(SKY);
  hemi.groundColor.set(w.hemiG); outerMat.color.set(w.outer); if (typeof cliffMat !== 'undefined'){ cliffMat.color.set(S.biome === 1 ? '#9a6a3a' : '#5a4632'); cliffLip.material.color.set(w.outer); } startGround.material.color.set(w.start);
  document.documentElement.style.setProperty('--world', w.sky);
}
startGround.position.set(0, 0, (BACK + 300)/2); startGround.receiveShadow = true; scene.add(startGround);
// start line
const startLine = new THREE.Mesh(new THREE.PlaneGeometry(240, 4).rotateX(-Math.PI/2), new THREE.MeshBasicMaterial({color:'#ffffff', transparent:true, opacity:.6}));
startLine.position.set(0, .3, -60); scene.add(startLine);
// hedge and hills behind the start so the back edge looks closed
let backHills = [];
for (let x = -WX; x <= WX; x += 90) backHills.push({x, y:BACK + 240, h:50 + Math.random()*60});

const GATES = {x2:{col:'#f2c46d', txt:'×2 COINS'}, x3:{col:'#ff9f5a', txt:'×3 COINS'}, grow:{col:'#4fa3e0', txt:'+50% SIZE'}, speed:{col:'#5ec27a', txt:'SPEED UP'}};
const gateMats = {};
function gateMat(kind){
  if (gateMats[kind]) return gateMats[kind];
  const g = GATES[kind], c = document.createElement('canvas'); c.width = 256; c.height = 96; const x = c.getContext('2d');
  x.fillStyle = g.col; x.globalAlpha = .55; x.fillRect(0, 0, 256, 96); x.globalAlpha = 1;
  x.strokeStyle = '#fff'; x.lineWidth = 6; x.strokeRect(3, 3, 250, 90);
  x.fillStyle = '#fff'; x.font = 'bold 46px Segoe UI, Roboto, sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
  x.shadowColor = 'rgba(0,0,0,.35)'; x.shadowBlur = 6; x.fillText(g.txt, 128, 50);
  const t = new THREE.CanvasTexture(c); t.encoding = THREE.sRGBEncoding;
  return gateMats[kind] = new THREE.MeshBasicMaterial({map:t, transparent:true, side:THREE.DoubleSide, depthWrite:false, fog:true});
}
const postMat = stdMat({color:'#f2f4f7'});
function gateMesh(o){
  // same size for every sign in a run (only wider courses get bigger signs), like the speed pads
  const s = 1, w = GATEW, h = 46;
  const g = new THREE.Group(), col = stdMat({color:GATES[o.kind].col}); col.userData.own = true;
  for (const sx of [-1, 1]){ const p = new THREE.Mesh(new THREE.BoxGeometry(4*s, h + 6*s, 4*s), postMat); p.position.set(sx*w/2, (h + 6*s)/2, 0); p.castShadow = true; g.add(p); }
  const bar = new THREE.Mesh(new THREE.BoxGeometry(w + 6*s, 5*s, 5*s), col); bar.position.y = h + 6*s; bar.castShadow = true; g.add(bar);
  const panel = new THREE.Mesh(new THREE.PlaneGeometry(w, w*96/256), gateMat(o.kind)); panel.position.y = h - w*48/256 + 3*s; g.add(panel);
  o.mesh = g; placeGate(o); return g;
}
// yellow and black warning boards on two posts, facing the boulder
const warnMats = {};
function warnMat(txt){
  if (warnMats[txt]) return warnMats[txt];
  const c = document.createElement('canvas'); c.width = 512; c.height = 224; const x = c.getContext('2d');
  x.fillStyle = '#f2c22e'; x.fillRect(0, 0, 512, 224);
  for (let i = -2; i < 22; i++){ x.fillStyle = '#16171a'; x.beginPath(); x.moveTo(i*28, 0); x.lineTo(i*28 + 14, 0); x.lineTo(i*28 - 6, 26); x.lineTo(i*28 - 20, 26); x.fill();
    x.beginPath(); x.moveTo(i*28, 198); x.lineTo(i*28 + 14, 198); x.lineTo(i*28 - 6, 224); x.lineTo(i*28 - 20, 224); x.fill(); }
  x.fillStyle = '#16171a'; x.textAlign = 'center'; x.textBaseline = 'middle';
  let f = 82; do { x.font = `900 ${f}px Segoe UI, Roboto, sans-serif`; f -= 4; } while (x.measureText(txt).width > 470 && f > 30);
  const words = txt.split(' '); if (f < 56 && words.length > 2){ const m = Math.ceil(words.length/2); x.font = '900 60px Segoe UI, Roboto, sans-serif'; x.fillText(words.slice(0, m).join(' '), 256, 82); x.fillText(words.slice(m).join(' '), 256, 146); }
  else x.fillText(txt, 256, 114);
  const t = new THREE.CanvasTexture(c); t.encoding = THREE.sRGBEncoding; t.anisotropy = 4;
  return warnMats[txt] = new THREE.MeshBasicMaterial({map:t, side:THREE.DoubleSide, fog:true});
}
const warnPost = stdMat({color:'#3a3d42'});
function warnMesh(o){
  const g = new THREE.Group(), w = 150, hb = w*224/512, k = Math.max(1.4, objK*1.2);
  for (const sx of [-1, 1]){ const p = new THREE.Mesh(new THREE.BoxGeometry(5, 70 + hb, 5), warnPost); p.position.set(sx*w*.36, (70 + hb)/2, -1); p.castShadow = true; g.add(p); }
  const b = new THREE.Mesh(new THREE.PlaneGeometry(w, hb), warnMat(o.txt)); b.position.y = 70 + hb/2; g.add(b);
  g.scale.setScalar(k); g.position.set(o.x, H(o.x, o.y), o.y); return g;
}
// the edge of the world: a rock cliff dropping into empty sky
const cliffMat = stdMat({color:'#5a4632'});
const cliff = new THREE.Mesh(new THREE.BoxGeometry(30000, 6000, 60), cliffMat); cliff.position.set(0, -3000.5, -EDGE + 30); scene.add(cliff);
const cliffLip = new THREE.Mesh(new THREE.BoxGeometry(30000, 14, 62), stdMat({color:'#3f6a30'})); cliffLip.position.set(0, -7, -EDGE + 30); scene.add(cliffLip);
// rock layers down the cliff face
for (const [y, hh, c] of [[-40, 26, '#7a5c40'], [-130, 40, '#4a3828'], [-260, 30, '#6a5038'], [-420, 60, '#3e3022'], [-700, 50, '#5a4430']]){ const m = new THREE.Mesh(new THREE.BoxGeometry(30000, hh, 4), stdMat({color:c})); m.position.set(0, y, -EDGE - 1); cliff.add(m); m.position.set(0, y + 3000.5, -31); }
function liveChunk(c){
  if (c.live) return; c.live = true;
  if (c.void){ c.meshes = []; c.hills = []; return; }
  c.meshes = [groundMesh(c)]; if (c.cave) c.meshes.push(caveMesh(c));
  if (c.road !== null){ const m = new THREE.Mesh(drape(new THREE.PlaneGeometry(2*WX, 100, 60, 2).rotateX(-Math.PI/2), 0, c.road, .6), roadMat); m.position.set(0, 0, c.road); m.receiveShadow = true; c.meshes.push(m); }
  for (const p of pondsFor(c.ci)){ const m = new THREE.Mesh(waterGeo, waterMat); m.scale.set(p.ax*.97, 1, p.az*.97); m.position.set(p.x, (p.hc ?? (p.hc = hillH(p.x, p.z))) - 3, p.z); c.meshes.push(m); }
  for (const o of c.objs){
    if (o.t === 'warn'){ c.meshes.push(warnMesh(o)); continue; }
    if (o.t === 'pad'){ const m = new THREE.Mesh(drape(new THREE.PlaneGeometry(36, 60, 3, 5).rotateX(-Math.PI/2).rotateY(-o.a - Math.PI/2), o.x, o.y, 1), padMat); m.position.set(o.x, 0, o.y); c.meshes.push(m); o.mesh = m; placePad(o); }
    else if (o.t === 'gate'){ if (!o.dead) c.meshes.push(gateMesh(o)); }
    else if (o.t === 'ramp'){ const m = new THREE.Mesh((o.boost ? rampGeoB : rampGeo).clone(), rampMat || (rampMat = stdMat({vertexColors:true, roughness:.7}))); m.castShadow = m.receiveShadow = true; o.mesh = m; placeRamp(o); c.meshes.push(m); }
    else if (!o.dead) spawnObj(o);
  }
  // hills along both side edges
  c.hills = [];
  const R = rng(c.ci*13 + 5);
  for (let y = c.top; y < c.bot; y += 110){ for (const sx of [-1, 1]){ const h = {k:'cone', x:sx*(WX + 50 + R()*40), y:y + R()*40, h:70 + R()*90, w:150 + R()*60}; h.slot = alloc('cone', h, 'slot'); c.hills.push(h); } }
  for (const h of c.hills){ if (h.slot < 0) continue; KINDS.cone.mesh.setColorAt(h.slot, _c.set(W().hill[R() < .5 ? 0 : 1])); _m.compose(_v.set(h.x, h.h/2, h.y), _q.identity(), _s.set(h.w, h.h, h.w)); KINDS.cone.mesh.setMatrixAt(h.slot, _m); }
  KINDS.cone.dirty = KINDS.cone.cdirty = true;
  for (const m of c.meshes) scene.add(m);
}
// one section of cave roof: a lumpy ceiling, walls at the sides, and a cliff face over the way in and the way out
// a dark curtain behind the first section keeps the mouth black from outside, and clears as you roll in
const shadeMat = new THREE.MeshBasicMaterial({transparent:true, depthWrite:false, fog:false});
const caveMat = stdMat({color:'#ffffff', side:THREE.DoubleSide});
let caveY = 240;
function caveMesh(c){
  const g = new THREE.Group(), zc = (c.top + c.bot)/2, w = 2*WX + 700, R = rng(runSeed + c.ci*53);
  caveMat.color.set(CAVES[S.biome].rock);
  const cg = new THREE.PlaneGeometry(w, CH, Math.round(w/110), 6).rotateX(Math.PI/2), p = cg.attributes.position;
  for (let i = 0; i < p.count; i++) p.setY(i, Math.abs(p.getZ(i)) > CH/2 - 1 ? 0 : (R() - .5)*46);
  cg.computeVertexNormals(); const roof = new THREE.Mesh(cg, caveMat); g.add(roof);
  const sides = [];
  for (const sx of [-1, 1]){ const m = new THREE.Mesh(new THREE.BoxGeometry(60, 1, CH), caveMat); m.position.set(sx*(WX + 60), 0, 0); g.add(m); sides.push(m); }
  const face = [];
  for (const [on, z] of [[c.cave === 1, CH/2], [c.cave === CAVEN, -CH/2]]) if (on){
    const n = Math.round(w/90), f = new THREE.PlaneGeometry(w, 1, n, 5), q = f.attributes.position, bump = Array.from({length:n + 1}, () => R());
    for (let i = 0; i < q.count; i++){ const u = q.getY(i) + .5, k = i % (n + 1); q.setZ(i, (z > 0 ? 1 : -1)*((R() - .3)*50 - u*90)); q.setY(i, u*(.65 + .5*bump[k]) - (u < .01 ? .05 + bump[k]*.09 : 0)); }
    f.computeVertexNormals(); const m = new THREE.Mesh(f, caveMat); m.position.z = z; g.add(m); face.push(m);
  }
  if (c.cave === 1){ const m = new THREE.Mesh(new THREE.PlaneGeometry(w, 1), shadeMat); m.position.z = -CH/2 + 40; m.renderOrder = 2; g.add(m); sides.push(m); }
  g.userData.cave = {roof, sides, face}; g.position.set(0, 0, zc); return g;
}
// the roof always clears the camera and the boulder, however big it gets or high it jumps
function placeCaves(dt){
  const want = Math.max(240, camera.position.y + 95 + rock.r*.3, H(rock.x, rock.y) + (phase === 'roll' ? rock.z : 0) + rock.r*2 + 60);
  caveY = want > caveY ? want : caveY + (want - caveY)*Math.min(1, dt*.6);
  for (let i = liveLo; i <= liveHi; i++){ const c = chunks[i]; if (!c || !c.cave || !c.live) continue;
    for (const m of c.meshes){ const u = m.userData.cave; if (!u) continue; u.roof.position.y = caveY; for (const x of u.sides){ x.scale.y = caveY + 40; x.position.y = caveY/2; } for (const x of u.face){ x.scale.y = caveY*.8 + 130; x.position.y = caveY; } } }
}
// 0 in daylight, 1 deep inside; fades over the first and last stretch
let caveK = 0, inCave = false;
const FOGC = new THREE.Color();
function caveLight(z, dt){
  let k = 0; const ci = Math.floor(-z/CH), n = z < 0 ? caveAt(ci) : 0;
  if (n){ const d = -z - (ci - n + 1)*CH; k = smooth(0, 260, d)*smooth(CAVEN*CH, CAVEN*CH - 420, d); }
  caveK += (k - caveK)*Math.min(1, dt*8); if (caveK < .002) caveK = 0;
  shadeMat.color.set(CAVES[S.biome].dark); shadeMat.opacity = Math.max(0, 1 - caveK*1.15); shadeMat.visible = shadeMat.opacity > .01;
  hemi.intensity = .75 - .27*caveK; sun.intensity = 1.05 - .72*caveK;
  FOGC.copy(SKY).lerp(_c.set(CAVES[S.biome].dark), caveK); scene.background = FOGC; scene.fog.color.copy(FOGC);
}
function killChunk(c){
  if (!c || !c.live) return; c.live = false;
  for (const m of c.meshes){ scene.remove(m);
    m.traverse(x => { if (x.geometry && x.geometry !== groundGeo) x.geometry.dispose(); if (x.material && x.material.userData.own) x.material.dispose(); }); }
  c.meshes = null;
  for (const o of c.objs) if (o.t !== 'pad' && o.t !== 'gate' && o.t !== 'warn') despawnObj(o);
  for (const h of c.hills) if (h.slot >= 0){ freeSlot('cone', h.slot); h.slot = -1; }
  c.hills = null;
}
/* finish line: checkered strip across the course and a banner on two tall posts */
const finish = new THREE.Group(); scene.add(finish);
(function(){
  const c = document.createElement('canvas'); c.width = 512; c.height = 32; const x = c.getContext('2d');
  for (let i = 0; i < 32; i++) for (let j = 0; j < 2; j++){ x.fillStyle = (i + j) % 2 ? '#1b1d22' : '#f2f4f7'; x.fillRect(i*16, j*16, 16, 16); }
  const t = new THREE.CanvasTexture(c); t.encoding = THREE.sRGBEncoding; t.wrapS = THREE.RepeatWrapping; t.repeat.set(5, 1);
  const strip = new THREE.Mesh(new THREE.PlaneGeometry(2*WX, 40, 60, 1).rotateX(-Math.PI/2), new THREE.MeshBasicMaterial({map:t})); finish.add(strip); finish.userData.strip = strip;
  const b = document.createElement('canvas'); b.width = 1024; b.height = 96; const y = b.getContext('2d');
  for (let i = 0; i < 64; i++) for (let j = 0; j < 6; j++){ y.fillStyle = (i + j) % 2 ? '#1b1d22' : '#f2f4f7'; y.fillRect(i*16, j*16, 16, 16); }
  const bt = new THREE.CanvasTexture(b); bt.encoding = THREE.sRGBEncoding;
  finish.userData.draw = txt => { if (finish.userData.txt === txt) return; finish.userData.txt = txt;
    for (let i = 0; i < 64; i++) for (let j = 0; j < 6; j++){ y.fillStyle = (i + j) % 2 ? '#1b1d22' : '#f2f4f7'; y.fillRect(i*16, j*16, 16, 16); }
    y.font = 'bold 60px Segoe UI, Roboto, sans-serif'; const w = y.measureText(txt).width + 70;
    y.fillStyle = 'rgba(242,196,109,.95)'; y.fillRect(512 - w/2, 8, w, 80);
    y.fillStyle = '#2b1d02'; y.textAlign = 'center'; y.textBaseline = 'middle'; y.fillText(txt, 512, 50); bt.needsUpdate = true; };
  finish.userData.draw('FINISH');
  const banner = new THREE.Mesh(new THREE.PlaneGeometry(2*WX - 80, 110), new THREE.MeshBasicMaterial({map:bt, side:THREE.DoubleSide})); banner.position.y = 300; finish.add(banner);
  const pm = stdMat({color:'#f2f4f7'});
  finish.userData.banner = banner; finish.userData.poles = [];
  for (const sx of [-1, 1]){ const p = new THREE.Mesh(new THREE.CylinderGeometry(9, 11, 360, 10), pm); p.position.set(sx*(WX - 40), 180, 0); p.castShadow = true; p.userData.sx = sx; finish.add(p); finish.userData.poles.push(p); }
})();
function setWidth(w){
  if (w === WX) return; const k = w/1200; WX = w;
  groundGeo.dispose(); groundGeo = new THREE.PlaneGeometry(2*WX, CH, Math.round(60*k), 16).rotateX(-Math.PI/2);
  ROADTEX.repeat.set(2*WX/100, 1);
  outer.children.forEach(m => m.position.x = m.userData.sx*(WX + 5000 - 2));
  startGround.scale.x = k;
  backHills = []; for (let x = -WX; x <= WX; x += 90) backHills.push({x, y:BACK + 240, h:50 + Math.random()*60});
  const st = finish.userData.strip; st.geometry.dispose(); st.geometry = new THREE.PlaneGeometry(2*WX, 40, Math.round(60*k), 1).rotateX(-Math.PI/2); st.material.map.repeat.set(5*k, 1);
  finish.userData.banner.scale.x = k; finish.userData.poles.forEach(p => p.position.x = p.userData.sx*(WX - 40));
}
let backSlots = [];
function spawnBack(){
  for (let i = 0; i < backSlots.length; i++) if (backSlots[i] >= 0){ freeSlot('cone', backSlots[i]); backSlots[i] = -1; }
  const bs = backSlots = [];
  backHills.forEach((h, j) => { const s = bs[j] = alloc('cone', bs, j); if (s >= 0){ KINDS.cone.mesh.setColorAt(s, _c.set(W().back)); _m.compose(_v.set(h.x, h.h/2, h.y), _q.identity(), _s.set(150, h.h, 150)); KINDS.cone.mesh.setMatrixAt(s, _m); } });
  KINDS.cone.dirty = KINDS.cone.cdirty = true;
}
let liveLo = 0, liveHi = -1;
function updateLive(limit){
  const rc = Math.max(0, Math.floor(-rock.y/CH));
  const ahead = Math.ceil(scene.fog.far/CH) + 1;
  const r = rock.r, behind = 1 + Math.ceil((36 + r*3.3 + r*r*.012)*1.6/CH);   // keep the ground the camera can see behind the rock
  const lo = Math.max(0, liveLo, rc - behind); let hi = rc + ahead;
  for (let i = liveLo; i <= liveHi; i++) if (i < lo || i > hi){ if (chunks[i]) killChunk(chunks[i]); if (i < lo) chunks[i] = null; }   // the rock never goes back, so drop what is behind
  let made = 0;
  for (let i = lo; i <= hi; i++){ const c = chunkAt(i); if (!c.live){ if (limit && made >= limit){ hi = i - 1; break; } liveChunk(c); made++; } }
  liveLo = lo; liveHi = hi;
}

/* the rock: a lumpy, flat-shaded ball */
const rockShade = [], rockDir = [], rockN = [];
function rockGeo(){
  const g = new THREE.IcosahedronGeometry(1, 4), pos = g.attributes.position, col = [];
  const R = rng(99), w = []; for (let i = 0; i < 8; i++) w.push([R()*6 - 3, R()*6 - 3, R()*6 - 3, R()*6.28]);
  for (let i = 0; i < pos.count; i++){
    _v.fromBufferAttribute(pos, i).normalize(); rockDir.push(_v.x, _v.y, _v.z);
    let n = 0; for (const q of w) n += Math.sin(_v.x*q[0] + _v.y*q[1] + _v.z*q[2] + q[3]); rockN.push(n);
    const k = 1 + n*.018; _v.multiplyScalar(k); pos.setXYZ(i, _v.x, _v.y, _v.z);
    const sh = .12 + n*.012 + (R() - .5)*.03; rockShade.push(sh); col.push(sh*1.04, sh*.98, sh*.9);
  }
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.computeVertexNormals(); return g;
}
const rockMesh = new THREE.Mesh(rockGeo(), new THREE.MeshStandardMaterial({vertexColors:true, roughness:.95, flatShading:true}));
rockMesh.castShadow = true; rockMesh.receiveShadow = true; scene.add(rockMesh);

/* the boulder's look follows your best upgrade tier: plain stone, then crystals that change with each tier */
// each upgrade's own tier: 0-4 for tiers I-V, 5 once mastered
const gtier = k => S.up[k] >= TOP ? 5 : tierOf(S.up[k]);
const GCOL = TIER.map(t => t.col).concat('#ffd77a');
// Smooth roll: the boulder starts lumpy and gets rounder and shinier each tier
const SMOOTH = [
  {lump:.07,  flat:true,  rough:.95, speck:1},
  {lump:.05,  flat:true,  rough:.9,  speck:.75},
  {lump:.032, flat:true,  rough:.8,  speck:.5},
  {lump:.018, flat:false, rough:.6,  speck:.25},
  {lump:.008, flat:false, rough:.45, speck:.1},
  {lump:.002, flat:false, rough:.3,  speck:0},
];
function shapeRock(){
  const sm = SMOOTH[gtier('roll')], g = rockMesh.geometry, pos = g.attributes.position;
  for (let i = 0; i < pos.count; i++){ const k = 1 + rockN[i]*sm.lump; pos.setXYZ(i, rockDir[i*3]*k, rockDir[i*3+1]*k, rockDir[i*3+2]*k); }
  pos.needsUpdate = true;
  if (sm.flat) g.computeVertexNormals();
  else { const nr = g.attributes.normal; for (let i = 0; i < nr.count; i++) nr.setXYZ(i, rockDir[i*3], rockDir[i*3+1], rockDir[i*3+2]); nr.needsUpdate = true; }
  if (rockMesh.material.flatShading !== sm.flat){ rockMesh.material.flatShading = sm.flat; rockMesh.material.needsUpdate = true; }
}
const LOOKS = [
  {name:'Stone',          tint:[1.04, .98, .9],  bright:1,   gem:null},
  {name:'Emerald',        tint:[.92, 1.08, .9],  bright:1.05, gem:'#3fd17f', n:16, size:.27},
  {name:'Sapphire',       tint:[.86, .96, 1.16], bright:1.05, gem:'#4aa8ff', n:20, size:.24},
  {name:'Amethyst',       tint:[1.02, .88, 1.14], bright:.95, gem:'#b06bff', n:26, size:.28, spike:true},
  {name:'Molten',         tint:[.95, .8, .76],   bright:.4,  gem:'#ff5a1f', n:30, size:.26, lava:true},
  {name:'Master',         tint:[2.6, 1.9, .7],   bright:1.6, gem:'#f2c46d', n:34, size:.27, spike:true, master:true},
];
const rockTier = () => UPS.every(u => S.up[u.k] >= TOP) ? 5 : Math.max(...UPS.map(u => tierOf(S.up[u.k])));
const gemGeo = new THREE.OctahedronGeometry(1, 0);
let lookNow = -1, gems = null, gemMats = [];
function applyRockLook(force){
  const t = rockTier(); if (t === lookNow && !force) return false; lookNow = t;
  // (force is used on travel, so the Desert skin swaps in and out)
  const L0 = LOOKS[t], col = rockMesh.geometry.attributes.color;
  const sp = SMOOTH[gtier('roll')].speck;
  // in the Desert the boulder is warm sandstone with faint layers
  const sand = S.biome === 1 && !L0.lava && !L0.master, SK = [1.48, 1.06, .64];
  for (let i = 0; i < col.count; i++){
    const b0 = .12 + rockN[i]*.012; let sh = (b0 + (rockShade[i] - b0)*sp)*L0.bright;
    if (sand){ sh *= 1 + .11*Math.sin(rockDir[i*3 + 1]*21 + rockN[i]*1.5); col.setXYZ(i, sh*L0.tint[0]*SK[0], sh*L0.tint[1]*SK[1], sh*L0.tint[2]*SK[2]); }
    else col.setXYZ(i, sh*L0.tint[0], sh*L0.tint[1], sh*L0.tint[2]);
  }
  col.needsUpdate = true;
  rockMesh.material.emissive.set(L0.lava ? '#120300' : '#000000');
  const sm = SMOOTH[gtier('roll')];
  rockMesh.material.roughness = Math.min(sm.rough, L0.master ? .35 : t >= 3 ? .7 : .95); rockMesh.material.metalness = L0.master ? .55 : 0;
  if (gems){ rockMesh.remove(gems); gemMats.forEach(m => m.dispose()); gems = null; gemMats = []; }
  if (!L0.gem) return true;
  gems = new THREE.Group(); rockMesh.add(gems);
  const R = rng(4242 + t), cols = L0.master ? LOOKS.slice(1, 5).map(l => l.gem).concat(L0.gem) : [L0.gem];
  gemMats = cols.map(c => L0.lava ? new THREE.MeshBasicMaterial({color:c})
    : new THREE.MeshStandardMaterial({color:c, emissive:c, emissiveIntensity:.35, roughness:.2, metalness:.15, flatShading:true}));
  for (let i = 0; i < L0.n; i++){
    // a point spread evenly over the sphere, with the crystal pointing outward
    const y = 1 - 2*(i + .5)/L0.n, rr = Math.sqrt(1 - y*y), a = i*2.39996 + R()*.4;
    const nrm = new THREE.Vector3(Math.cos(a)*rr, y, Math.sin(a)*rr).normalize();
    const g = new THREE.Mesh(gemGeo, gemMats[i % gemMats.length]);
    const sz = L0.size*(.6 + R()*.6);
    g.scale.set(sz*.45, sz*(L0.spike ? 1.6 : 1.05), sz*.45);
    g.quaternion.setFromUnitVectors(_v.set(0, 1, 0), nrm);
    g.position.copy(nrm).multiplyScalar(.98 + sz*.15);
    g.castShadow = true; gems.add(g);
  }
  return true;
}
applyRockLook(true);

/* slingshot */
const sling = new THREE.Group(); scene.add(sling);
sling.position.set(0, 0, -22);
// Slingshot: wood, then wrapped wood, steel, dark metal with crystal tips, black iron with twin glowing bands, then gold
const SLING = [
  {fork:'#7a4c26', rough:.9,  metal:0,   band:'#3a2a22', bt:.7,  wrap:null,      tip:null,      s:1},
  {fork:'#a0683a', rough:.6,  metal:0,   band:'#2f8f5a', bt:.85, wrap:'#5fd39a', tip:null,      s:1.08},
  {fork:'#c4ccd6', rough:.35, metal:.3,  band:'#2f6fb0', bt:1,   wrap:'#6ab7ff', tip:null,      s:1.16},
  {fork:'#4a4258', rough:.3,  metal:.3,  band:'#b06bff', bt:1.1, wrap:'#c38bff', tip:'#c38bff', s:1.24, glow:true},
  {fork:'#2e2624', rough:.4,  metal:.3,  band:'#ff6a2a', bt:1.2, wrap:'#ff7a85', tip:'#ff5a1f', s:1.32, glow:true, twin:true},
  {fork:'#ffd060', rough:.25, metal:.35, band:'#ffe0a3', bt:1.3, wrap:'#ffffff', tip:'#ffffff', s:1.4,  glow:true, twin:true, gold:true},
];
let slingNow = null;
const unitCyl = new THREE.CylinderGeometry(1, 1, 1, 8);
const band = new THREE.Group(); scene.add(band);
const bandMat = new THREE.MeshStandardMaterial({color:'#3a2a22', roughness:.8});
for (let i = 0; i < 4; i++){ const m = new THREE.Mesh(unitCyl, bandMat); m.castShadow = true; band.add(m); }
function buildSling(){
  const T0 = SLING[gtier('power')]; if (slingNow === T0) return; slingNow = T0;
  sling.children.slice().forEach(m => { sling.remove(m); if (m.geometry !== unitCyl && m.geometry !== gemGeo) m.geometry.dispose(); });
  const fork = new THREE.MeshStandardMaterial({color:T0.fork, roughness:T0.rough, metalness:T0.metal, flatShading:true});
  const stick = (x1, y1, x2, y2, t, mat) => { const m = new THREE.Mesh(new THREE.CylinderGeometry(t, t*1.1, 1, 8), mat); const dx = x2 - x1, dy = y2 - y1, l = Math.hypot(dx, dy); m.scale.y = l; m.position.set((x1+x2)/2, (y1+y2)/2, 0); m.rotation.z = -Math.atan2(dx, dy); m.castShadow = true; sling.add(m); };
  stick(-17, 0, -15, 27, 2.6, fork); stick(17, 0, 15, 27, 2.6, fork); stick(-18, 6, -15, 12, 1.4, fork); stick(18, 6, 15, 12, 1.4, fork);
  if (T0.wrap){ const w = new THREE.MeshStandardMaterial({color:T0.wrap, roughness:.5, emissive:T0.glow ? T0.wrap : '#000', emissiveIntensity:.25});
    for (const sx of [-1, 1]) for (let j = 0; j < 3; j++) stick(sx*16.6, 14 + j*2.6, sx*16.4, 15.6 + j*2.6, 3.1, w); }
  if (T0.tip){ const g = new THREE.MeshStandardMaterial({color:T0.tip, emissive:T0.tip, emissiveIntensity:.6, roughness:.2, flatShading:true});
    for (const sx of [-1, 1]){ const m = new THREE.Mesh(gemGeo, g); m.position.set(sx*15, 31, 0); m.scale.set(2.4, 4.2, 2.4); sling.add(m); } }
  if (T0.gold){ const base = new THREE.Mesh(new THREE.CylinderGeometry(19, 21, 3, 16), fork); base.position.y = 1.5; sling.add(base); }
  sling.scale.setScalar(T0.s);
  bandMat.color.set(T0.band); bandMat.emissive.set(T0.glow ? T0.band : '#000'); bandMat.emissiveIntensity = T0.glow ? .7 : 0;
  band.children.forEach((m, i) => m.visible = i < 2 || !!T0.twin);
}
function setCyl(m, ax, ay, az, bx, by, bz, t){
  _v.set(bx - ax, by - ay, bz - az); const l = _v.length() || .001;
  m.position.set((ax + bx)/2, (ay + by)/2, (az + bz)/2); m.scale.set(t, l, t);
  m.quaternion.setFromUnitVectors(_s.set(0, 1, 0), _v.multiplyScalar(1/l));
}

// Bigger start: a launch platform under the rock that grows and changes stone each tier
const PLAT = [null,
  {col:'#8d8a84', rim:'#5fd39a', r:34},
  {col:'#6f7c8c', rim:'#6ab7ff', r:40},
  {col:'#4a4058', rim:'#c38bff', r:46, glow:true},
  {col:'#3a2622', rim:'#ff7a2a', r:52, glow:true},
  {col:'#d9b060', rim:'#ffffff', r:58, glow:true, gold:true},
];
const plat = new THREE.Group(); scene.add(plat); plat.position.set(0, 0, 0);
let platK = 1;
function buildPlat(){
  plat.children.slice().forEach(m => { plat.remove(m); m.geometry.dispose(); m.material.dispose(); });
  const P0 = PLAT[gtier('start')]; if (!P0) return; platK = 1;
  const top = new THREE.Mesh(new THREE.CylinderGeometry(P0.r, P0.r + 3, 2, 32), new THREE.MeshStandardMaterial({color:P0.col, roughness:P0.gold ? .3 : .85, metalness:P0.gold ? .7 : 0, flatShading:true}));
  top.position.y = .2; top.receiveShadow = true; plat.add(top);
  const rim = new THREE.Mesh(new THREE.TorusGeometry(P0.r + 1, 1.2, 6, 40), new THREE.MeshStandardMaterial({color:P0.rim, emissive:P0.glow ? P0.rim : '#000', emissiveIntensity:.6, roughness:.4}));
  rim.rotation.x = Math.PI/2; rim.position.y = 1.3; plat.add(rim);
}

// Gather: pebbles that circle the boulder, more of them and brighter each tier
const orbs = [], orbGeo = new THREE.IcosahedronGeometry(1, 0), orbMat = new THREE.MeshStandardMaterial({color:'#fff', roughness:.4, flatShading:true});
for (let i = 0; i < 14; i++){ const m = new THREE.Mesh(orbGeo, orbMat); m.visible = false; m.castShadow = true; scene.add(m); orbs.push(m); }
let orbN = 0;
function buildOrbs(){
  const t = gtier('gather'); orbN = [0, 4, 6, 8, 11, 14][t];
  orbMat.color.set(GCOL[t]); orbMat.emissive.set(t >= 3 ? GCOL[t] : '#000'); orbMat.emissiveIntensity = .5;
  orbs.forEach((m, i) => m.visible = i < orbN);
}

// Steering: glowing tracks left behind the boulder, longer and brighter each tier
const TRN = 28, trail = [], trailPts = [];
for (let i = 0; i < TRN*2; i++){ const m = new THREE.Mesh(new THREE.SphereGeometry(1, 8, 6), new THREE.MeshBasicMaterial({color:'#fff', transparent:true, depthWrite:false})); m.visible = false; scene.add(m); trail.push(m); }
let trailN = 0, trailT = 0;
// reaching the golden boulder at the end of the world earns a rainbow trail in every world
function buildTrail(){ const t = gtier('steer'); trailN = S.legend ? TRN : [0, 10, 14, 18, 23, 28][t]; trail.forEach((m, i) => { if (S.legend) m.material.color.setHSL(((i >> 1)/TRN*1.5) % 1, .85, .62); else m.material.color.set(GCOL[t]).lerp(_c.set('#ffffff'), .4); m.visible = false; }); trailPts.length = 0; }

// Speed pads change color and get more arrows each tier
function drawPad(){
  const t = gtier('boost'), c = PADTEX.image, x = c.getContext('2d'), col = GCOL[t];
  x.clearRect(0, 0, 64, 64);
  x.fillStyle = col; x.globalAlpha = .35 + t*.06; x.fillRect(0, 0, 64, 64); x.globalAlpha = 1;
  x.strokeStyle = t >= 3 ? '#ffffff' : '#ffe0a3'; x.lineWidth = 7 - Math.min(t, 3); x.lineCap = 'round'; x.lineJoin = 'round';
  const n = [1, 1, 2, 2, 3, 3][t];
  for (let j = 0; j < n; j++){ const y = 44 - j*12 + (n - 1)*6; x.beginPath(); x.moveTo(14, y); x.lineTo(32, y - 20); x.lineTo(50, y); x.stroke(); }
  if (t >= 2){ x.fillStyle = '#ffffff'; x.globalAlpha = .5; x.fillRect(2, 0, 3, 64); x.fillRect(59, 0, 3, 64); x.globalAlpha = 1; }
  PADTEX.needsUpdate = true;
}

// Coin value: coins change metal each tier
const COINCOL = [['#f2c46d', '#ffe0a3'], ['#3fbf7a', '#b6f5d2'], ['#3f8fe0', '#bfe0ff'], ['#9b5ce6', '#e6ccff'], ['#e0475a', '#ffc2c8'], ['#ffffff', '#f2c46d']];

const GEAR_MSG = {
  power: ['', 'Your slingshot got wrapped grips and green bands', 'Your slingshot is now steel', 'Your slingshot grew amethyst tips', 'Your slingshot is black iron with twin bands', 'Your slingshot turned to gold'],
  roll:  ['', 'Your boulder got smoother', 'Your boulder got smoother still', 'Your boulder is now polished', 'Your boulder is almost glass smooth', 'Your boulder is perfectly round'],
  start: ['', 'You got a stone launch platform', 'Your launch platform got bigger', 'Your launch platform glows', 'Your launch platform is volcanic', 'Your launch platform turned to gold'],
  gather:['', 'Pebbles now circle your boulder', 'More pebbles circle your boulder', 'Your pebbles started glowing', 'A ring of fire pebbles circles you', 'A golden ring circles your boulder'],
  steer: ['', 'Your boulder leaves glowing tracks', 'Your tracks turned blue and longer', 'Your tracks turned purple', 'Your tracks burn red', 'Your tracks turned gold'],
  boost: ['', 'Speed pads turned green', 'Speed pads got double arrows', 'Speed pads turned purple', 'Speed pads got triple arrows', 'Speed pads turned gold'],
  value: ['', 'Coins turned to emerald', 'Coins turned to sapphire', 'Coins turned to amethyst', 'Coins turned to ruby', 'Coins turned to platinum'],
};
function applyGear(){ shapeRock(); applyRockLook(true); buildSling(); buildPlat(); buildOrbs(); buildTrail(); drawPad(); }
const dots = []; const dotMat = new THREE.MeshBasicMaterial({color:'#ffe0a3', transparent:true});
for (let i = 0; i < 14; i++){ const m = new THREE.Mesh(new THREE.SphereGeometry(1.6, 8, 6), dotMat.clone()); m.visible = false; scene.add(m); dots.push(m); }
applyGear();

/* debris */
const DEB = 700;
const debMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1,1,1), stdMat(), DEB);
debMesh.frustumCulled = false; debMesh.castShadow = false; debMesh.setColorAt(0, _c.set('#fff')); scene.add(debMesh);
let debs = [], debNext = 0;
for (let i = 0; i < DEB; i++) debMesh.setMatrixAt(i, ZERO);
function burst(x, z, y0, n, cols, sp, size){
  for (let i = 0; i < n; i++){
    const a = Math.random()*6.283, s = sp*(.3 + Math.random()), slot = debNext; debNext = (debNext + 1) % DEB;
    debMesh.setColorAt(slot, _c.set(pick(Math.random, cols)));
    const g0 = H(x, z); debs.push({slot, x, y:g0 + y0*Math.random(), z, g:g0, vx:Math.cos(a)*s, vy:sp*(.4 + Math.random()*.9), vz:Math.sin(a)*s, rx:Math.random()*6, ry:Math.random()*6, t:0, life:.7 + Math.random()*.6, s:size*(.5 + Math.random())});
  }
  debMesh.instanceColor.needsUpdate = true;
}

// Smashed things come apart into their own pieces, which are thrown ahead, bounce and tumble.
const SHN = 170, shKind = {box:0, bldg:0, roof:0, cyl:0};   // everything else breaks into rounder lumps
const shMesh = [new THREE.BoxGeometry(1,1,1), new THREE.IcosahedronGeometry(.55,0)].map(g => { const m = new THREE.InstancedMesh(g, stdMat(), SHN); m.frustumCulled = false; m.setColorAt(0, _c.set('#fff')); m.count = 0; scene.add(m); return m; });
let shards = [];
function shatter(o){
  if (!o.parts || o.r < rock.r*.1 || o.r < 4) return;
  const spd = Math.hypot(rock.vx, rock.vy), ca = Math.cos(o.a), sa = Math.sin(o.a), g0 = H(o.x, o.y), most = Math.min(o.r > rock.r*.4 ? 10 : 4, S.saver ? 4 : 10), lim = Math.max(7, rock.r*.95);
  const ps = o.parts.slice().sort((a, b) => b[4]*b[5]*b[6] - a[4]*a[5]*a[6]).slice(0, most);
  let made = 0;
  for (const p of ps){
    const d = [p[4], p[5], p[6]], ax = d[0] >= d[1] && d[0] >= d[2] ? 0 : d[1] >= d[2] ? 1 : 2, n = Math.min(3, Math.max(1, Math.round(d[ax]/Math.max(5, lim*.8))), most - made);
    const cr = Math.cos(p[8] || 0), sr = Math.sin(p[8] || 0);
    for (let i = 0; i < n; i++){
      const off = n > 1 ? ((i + .5)/n - .5)*d[ax] : 0;
      const lx = p[1] + (ax === 0 ? off*cr : ax === 1 ? -off*sr : 0), ly = p[2] + (ax === 0 ? off*sr : ax === 1 ? off*cr : 0), lz = p[3] + (ax === 2 ? off : 0);
      const x = o.x + ca*lx - sa*lz, z = o.y + sa*lx + ca*lz, sx = x - rock.x, len = Math.abs(sx) + rock.r*.5;
      const sc = d.map((v, j) => Math.min(lim, (j === ax ? v/n : v)*.92));
      if (shards.length >= SHN) shards.shift();
      shards.push({m:shKind[p[0]] === 0 ? 0 : 1, c:p[7], x, y:g0 + Math.max(2, ly), z, g:g0, h:Math.min(...sc)*.5, sc,
        vx:(sx/len)*(50 + spd*.3)*(.6 + Math.random()*.8), vy:(70 + spd*.2 + rock.r*1.2)*(.5 + Math.random()*.8), vz:rock.vy*(.55 + Math.random()*.6),
        rx:0, ry:-o.a, rz:p[8] || 0, wx:(Math.random() - .5)*13, wz:(Math.random() - .5)*13, t:0, life:1.1 + Math.random()*.7});
      if (++made >= most) return;
    }
  }
}
function moveShards(dt){
  if (!shards.length && !shMesh[0].count && !shMesh[1].count) return;
  const G = 520*Math.sqrt(1 + rock.r/60), n = [0, 0]; let j = 0;
  for (const p of shards){
    p.t += dt; if (p.t >= p.life) continue; shards[j++] = p;
    p.vy -= G*dt; p.x += p.vx*dt; p.y += p.vy*dt; p.z += p.vz*dt; p.rx += p.wx*dt; p.rz += p.wz*dt;
    if (p.y < p.g + p.h){ p.g = H(p.x, p.z); p.y = p.g + p.h; if (p.vy < 0){ p.vy *= -.38; p.vx *= .72; p.vz *= .72; p.wx *= .6; p.wz *= .6; } }
    const k = Math.min(1, (p.life - p.t)/.35), me = shMesh[p.m], i = n[p.m]++;
    _e.set(p.rx, p.ry, p.rz); _q.setFromEuler(_e); _m.compose(_v.set(p.x, p.y, p.z), _q, _s.set(p.sc[0]*k, p.sc[1]*k, p.sc[2]*k)); me.setMatrixAt(i, _m); me.setColorAt(i, _c.set(p.c));
  }
  shards.length = j;
  shMesh.forEach((m, i) => { m.count = n[i]; m.instanceMatrix.needsUpdate = m.instanceColor.needsUpdate = true; });
}

/* ---------- game state ---------- */
const rock = {x:0, y:0, vx:0, vy:0, r:10, area:0};
// endless: once every upgrade in a world is mastered, levels give way to chasing a high score
const endlessOf = b => UPS.every(u => ((b === S.biome ? S.up : S.upB[b]) || {})[u.k] >= TOP);
let endl = false, endPass = false, edgeEnd = false;
let inWater = false, phase = 'aim', shake = 0, stopT = 0, runCoins = 0, runItems = 0, maxDist = 0, lastZone = 0, runGates = 0;
let mult = 1, combo = 0, comboT = 0, bestBonus = 1;
const comboMul = () => 1 + Math.min(4, Math.floor(combo/8))*.5;
let aim = null, steer = 0, keys = {}, heading = -Math.PI/2;
const camPos = new THREE.Vector3(0, 40, 120), camLook = new THREE.Vector3(0, 10, -100);

const mastered = () => UPS.every(u => (S.upB[0] || S.up)[u.k] >= TOP);
function newRun(){
  applyWorld();
  for (const c of chunks) killChunk(c);
  endl = endlessOf(S.biome); endPass = edgeEnd = false;
  setWidth(widthFor(endl ? 11 : S.level));
  runSeed = (Math.random()*1e9)|0; chunks = []; gateLast = {ci:-9, x:0}; pondCache.clear(); caveCache.clear(); inCave = false; caveY = 240; { const R = rng(runSeed); hs = [R()*6.28, R()*6.28, R()*6.28]; } liveLo = 0; liveHi = -1;
  rock.x = 0; rock.y = 0; rock.vx = rock.vy = 0; rock.z = rock.vz = rock.peak = 0; rock.hill = false; rock.gh = null; rock.gv = 0; rock.fall = false; rock.fallT = 0; sw = null; swRing.visible = false; const fz = endl ? ENDD : levelLen(S.level)*10; finish.userData.draw(endl ? 'THE END OF THE WORLD' : 'FINISH'); finish.position.set(0, 0, -fz); drape(finish.userData.strip.geometry, 0, -fz, 1.5);
  rock.r = 10 + 2*L('start'); rock.area = Math.PI*rock.r*rock.r;
  rockMesh.quaternion.identity();
  phase = 'aim'; stopT = 0; runCoins = 0; runItems = 0; maxDist = 0; lastZone = 0; aim = null; heading = -Math.PI/2;
  mult = 1; combo = 0; comboT = 0; bestBonus = 1; runGates = 0; dailyEnsure();
  sling.visible = true; band.visible = true;
  objK = 1; objKSet = 0; updateLive(); updObjK(true); spawnBack();
  $('#hint').textContent = 'Drag down to pull back, sideways to aim, then let go'; $('#hint').style.opacity = 1;
  $('#chips').style.opacity = 0; setT('#status', 'Pull back the slingshot');
  shards.length = 0; pickQuick();
  if (Math.abs(camPos.z) > 2500){ camPos.set(0, 40, 120); camLook.set(0, 10, -100); }   // after a long roll, cut back to the start instead of flying there
  hideSheets(); updateHud();
}

/* ---------- sound ---------- */
let AC = null;
function audio(){
  if (!AC){ try { AC = new (window.AudioContext || window.webkitAudioContext)();
    const b = AC.createBuffer(1, 1, 22050), n = AC.createBufferSource(); n.buffer = b; n.connect(AC.destination); n.start(0);   // unlocks sound on older iPhones
  } catch(e){} }
  if (AC && AC.state !== 'running' && !document.hidden) AC.resume().catch(() => {});
  return AC;
}
let lastCrunch = 0;
function noise(dur, freq, vol){
  if (!S.sound) return; const a = audio(); if (!a) return;
  const n = a.createBufferSource(), b = a.createBuffer(1, Math.max(1, a.sampleRate*dur|0), a.sampleRate), d = b.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = (Math.random()*2-1) * Math.pow(1 - i/d.length, 2);
  n.buffer = b; const f = a.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = freq;
  const g = a.createGain(); g.gain.value = vol; n.connect(f); f.connect(g); g.connect(a.destination); n.start();
}
function tone(f1, f2, dur, vol, type){
  if (!S.sound) return; const a = audio(); if (!a) return;
  const o = a.createOscillator(), g = a.createGain(); o.type = type || 'sine';
  o.frequency.setValueAtTime(f1, a.currentTime); o.frequency.exponentialRampToValueAtTime(f2, a.currentTime + dur);
  g.gain.setValueAtTime(vol, a.currentTime); g.gain.exponentialRampToValueAtTime(.001, a.currentTime + dur);
  o.connect(g); g.connect(a.destination); o.start(); o.stop(a.currentTime + dur);
}
const crunch = r => { const t = performance.now(); if (t - lastCrunch < 35) return; lastCrunch = t; noise(.08 + r*.004, 2400 - Math.min(1900, r*40), .18 + Math.min(.3, r*.006)); };

/* ---------- input ---------- */
const MAXPULL = 46;
// the slingshot pulls back further as it is upgraded and for bigger rocks
// each Slingshot tier adds a big step (35% of the base pull), and each level inside a tier a little more
const pullK = () => { const n = S.up.power, t = gtier('power'), lv = t >= 5 ? MAXLV : n - t*MAXLV; return 1 + .35*t + .025*lv; };
const maxPull = () => (MAXPULL + Math.max(0, rock.r - 10)*.6)*pullK();
let steerDrag = null;
cv.addEventListener('pointerdown', e => {
  audio(); cv.setPointerCapture(e.pointerId);
  if (show){ endShowcase(); return; }
  if (phase === 'aim') aim = {sx:e.clientX, sy:e.clientY, px:0, py:0};
  else if (phase === 'roll') steerDrag = {x:e.clientX};
});
cv.addEventListener('pointermove', e => {
  if (phase === 'aim' && aim){
    const mp = maxPull(), k = 0.32 * 600 / Math.min(innerWidth, innerHeight, 900) * 1.4 * mp/MAXPULL;
    let px = (e.clientX - aim.sx)*k*.6, py = (e.clientY - aim.sy)*k;
    py = Math.max(py, 0); px = clamp(px, -py*1.1, py*1.1);
    const m = Math.hypot(px, py); if (m > mp){ px *= mp/m; py *= mp/m; }
    aim.px = px; aim.py = py;
  } else if (phase === 'roll' && steerDrag){
    steer = clamp((e.clientX - steerDrag.x) / (Math.min(innerWidth, 500)*0.25), -1, 1);
  }
});
function endPointer(){
  if (phase === 'aim' && aim){
    const m = Math.hypot(aim.px, aim.py), pow = m/maxPull();
    if (pow > .15){
      const v0 = Math.min(MAXSPD, 640*(1 + .14*L('power')))*pow;
      rock.vx = -aim.px/m*v0; rock.vy = -aim.py/m*v0;
      rock.x = aim.px; rock.y = aim.py;
      heading = Math.atan2(rock.vy, rock.vx);
      phase = 'roll'; growLo = rock.r; growPulse = 0; dadd('launch', 1); band.visible = false; dots.forEach(d => d.visible = false);
      tone(220, 70, .35, .25, 'triangle'); noise(.15, 900, .2);
      $('#hint').textContent = 'Drag left or right to steer'; setTimeout(() => { if (phase === 'roll') $('#hint').style.opacity = 0; }, 2600);
      $('#chips').style.opacity = 1;
    }
    aim = null;
  }
  steerDrag = null; steer = 0;
}
cv.addEventListener('pointerup', endPointer); cv.addEventListener('pointercancel', endPointer);
addEventListener('keydown', e => { keys[e.key] = true; if (e.key === ' ' && phase === 'over') newRun(); });
addEventListener('keyup', e => { keys[e.key] = false; });

/* ---------- update ---------- */
const COLS = o => o.parts ? o.parts.map(p => p[7]) : ['#8d939d'];
function step(dt){
  // people, animals and traffic in the loaded area
  for (let ci = liveLo; ci <= liveHi; ci++){
    const c = chunks[ci]; if (!c) continue;
    for (const o of c.objs){
      if (o.dead) continue;
      const tt = T[o.t];
      if (tt.walk){
        const dx = o.x - rock.x, dy = o.y - rock.y, dd = Math.hypot(dx, dy);
        let sp = tt.walk*0.35;
        if (phase === 'roll' && dd < 150 + rock.r*4 && o.r < rock.r*1.5){ o.a = Math.atan2(dy, dx) + Math.sin(o.ph*.3)*0.4; sp = tt.walk*1.6; o.run = true; }
        else { o.run = false; o.a += (Math.random() - .5)*dt*2; }
        o.ph += dt*(o.run ? 14 : 5);
        o.x = clamp(o.x + Math.cos(o.a)*sp*dt, -WX + 10, WX - 10); o.y = clamp(o.y + Math.sin(o.a)*sp*dt, c.top, c.bot);
        placeObj(o);
      } else if (tt.drive){
        o.x += o.dir*o.spd*dt; if (o.x > WX + 60) o.x = -WX - 60; if (o.x < -WX - 60) o.x = WX + 60;
        placeObj(o);
      }
      else if (o.t === 'coin' && o.slots){ o.a += dt*4; placeObj(o); }
      else if (o.pj && o.slots && S.biome === 1 && Math.abs(o.y - rock.y) < 2400) pumpObj(o, dt);
      else if (o.spin && o.slots && Math.abs(o.y - rock.y) < 2400) spinObj(o, dt);   // only the pumps you can see
      if (o.cool) o.cool = Math.max(0, o.cool - dt);
    }
  }

  if (phase === 'roll'){
    let spd = Math.hypot(rock.vx, rock.vy);
    let st = steer; if (keys.ArrowLeft || keys.a) st = -1; if (keys.ArrowRight || keys.d) st = 1;
    // forward speed only ever slows down; steering just slides the rock left or right,
    // and how far it can slide shrinks as it slows, so it never swings around
    let fwd = Math.max(0, -rock.vy);
    const air = rock.z > 0 || rock.vz > 0 || rock.fall; let sx = 0;
    if (rock.fall){
      // over the edge: nothing underneath any more
      rock.vz -= 900*dt; rock.z += rock.vz*dt; rock.fallT += dt; fwd *= Math.exp(-dt*1.4);
      if (rock.fallT > 3.4){ edgeEnd = true; endRun(); return; }
    } else if (air){
      // flying: no rolling friction or hills; fall back down and hit the ground with a shockwave
      const g = 900*Math.sqrt(1 + rock.r/60);
      // height is kept above sea level, so flying off a crest over a valley carries you high above the ground
      rock.vz -= g*(rock.hill ? HILLG : 1)*dt; rock.ab += rock.vz*dt; rock.z = rock.ab - H(rock.x, rock.y); rock.peak = Math.max(rock.peak, rock.z);
      fwd = Math.max(0, fwd - 8*dt);
      if (rock.z <= 0){ rock.z = 0; rock.vz = 0; if (rock.peak > 14) shockwave(rock.peak); else noise(.15, 500, .2); rock.peak = 0; rock.hill = false; rock.gh = null; rock.gv = 0; }
    } else {
    const A = Math.max(1.6, 22*Math.pow(.87, L('roll'))), B = Math.max(.014, .09*Math.pow(.92, L('roll')));
    const drag = rock.r*.35*Math.pow(.96, L('roll'));   // a bigger rock is heavier to keep rolling
    fwd = Math.min(MAXSPD, Math.max(0, fwd - (A + B*fwd + drag)*dt));   // top speed keeps the world able to load ahead
    // hills: rolling downhill speeds you up, uphill slows you down, and side slopes pull you sideways
    const sl = (H(rock.x, rock.y - 10) - H(rock.x, rock.y + 10))/20; sx = (H(rock.x + 10, rock.y) - H(rock.x - 10, rock.y))/20;
    fwd = Math.min(MAXSPD, Math.max(0, fwd - 420*sl*dt));
    // ponds: a small rock bogs down in the water; a big one just ploughs through
    }
    const wp = !air && inPond(rock.x, rock.y);
    if (wp && rock.r < wp.az*.9){
      fwd *= Math.exp(-dt*2.6);
      if (!wp.hit){ wp.hit = true; noise(.4, 700, .35); popup('Splash!', rock.x, rock.r*2.4 + 10, rock.y, true); }
      if (Math.random() < dt*30) burst(rock.x, rock.y, rock.r*.3, 4, ['#9fd3ff', '#ffffff'], 60 + fwd*.08, 2.5);
      inWater = true;
    } else inWater = false;
    const maxSide = Math.min(fwd*.55, 140 + 30*L('steer'));
    const want = st*maxSide, ease = st ? 3 + .3*L('steer') : 1.5;
    rock.vx += (want - rock.vx)*(1 - Math.exp(-dt*ease)) - 260*sx*dt;
    if (Math.abs(rock.vx) > Math.max(maxSide, 40)) rock.vx *= Math.exp(-dt*4);   // sideways bumps fade out
    rock.vy = -fwd;
    const subs = Math.min(10, Math.max(1, Math.ceil(Math.hypot(rock.vx, rock.vy)*dt/Math.max(12, rock.r*.6)))), sdt = dt/subs;
    for (let si = 0; si < subs; si++){
      const ox = rock.x, oy = rock.y;
      rock.x += rock.vx*sdt; rock.y += rock.vy*sdt;
      if (rock.x - rock.r < -WX){ rock.x = -WX + rock.r; rock.vx = Math.abs(rock.vx)*.6; crunch(20); }
      if (rock.x + rock.r > WX){ rock.x = WX - rock.r; rock.vx = -Math.abs(rock.vx)*.6; crunch(20); }
      if (rock.vy > 0) rock.vy = 0;
      // spin the rock the way it is rolling
      const mx = rock.x - ox, mz = rock.y - oy, ml = Math.hypot(mx, mz);
      if (ml > 0){ _v.set(mz/ml, 0, -mx/ml); _q.setFromAxisAngle(_v, ml/rock.r); rockMesh.quaternion.premultiply(_q); }

      const c0 = Math.max(0, Math.floor((-rock.y - rock.r - 160)/CH)), c1 = Math.floor((-rock.y + rock.r + 160)/CH);
      for (let ci = c0; ci <= c1; ci++){
        const c = chunkAt(ci); if (!c) continue;
        for (const o of c.objs){
          if (o.dead) continue;
          const dx = rock.x - o.x, dy = rock.y - o.y, d = Math.hypot(dx, dy);
          if (o.t === 'coin'){
            if (d < rock.r + 10){ o.dead = true; despawnObj(o); const got = Math.round(2*mult*coinMul()); runCoins += got; popSum += got; tone(1200 + Math.random()*300, 1800, .12, .08, 'sine'); burst(o.x, o.y, 14, 4, ['#f2c46d','#ffe0a3'], 50, 2); }
            continue;
          }
          if (o.t === 'warn') continue;   // warning signs are only for looking at
          if (air && o.t !== 'gate') continue;   // flying over everything
          if (o.t === 'ramp'){
            if (!o.cool && Math.abs(dx) < RAMPW/2*objK + rock.r*.25 && Math.abs(dy) < RAMPL/2*objK + rock.r*.2) launch(o);
            continue;
          }
          if (o.t === 'gate'){
            if (oy > o.y && rock.y <= o.y && Math.abs(rock.x - o.x) < (o.ww || o.w)/2 + rock.r*.6) useGate(o);
            continue;
          }
          if (o.t === 'pad'){
            if (d < rock.r + o.r*objK && !o.cool){
              o.cool = 1.2; const push = 230*(1 + .16*Math.min(MAXLV, L('boost')))/(1 + rock.r/150);   // big rocks get less from pads
              rock.vx += Math.cos(o.a)*push; rock.vy += Math.sin(o.a)*push;
              tone(300, 900, .25, .15, 'sine'); burst(o.x, o.y, 4, 14, ['#f2c46d','#ffe0a3'], 120, 3);
            }
            continue;
          }
          const reach = rock.r + o.r*.85;
          if (d >= reach) continue;
          if (rock.r >= o.r*.92){
            o.dead = true; despawnObj(o); smashed(o, true);
            const m = Math.PI*o.r*o.r, M = rock.r**3;
            rock.area += m*Math.min(.8, .14 + .03*L('gather'))/(1 + rock.r/200)*(inCave ? .3 : 1);   // growth tapers off as the rock gets huge
            rock.area = Math.min(rock.area, Math.PI*ROCKMAX*ROCKMAX); rock.r = Math.sqrt(rock.area/Math.PI);
            const k = M/(M + o.r**3*.3)*.996; rock.vx *= k; rock.vy *= k;   // everything flattened costs a little speed
            gain(T[o.t].v, o.x, o.y, o.r);
            burst(o.x, o.y, o.r*1.2, 3 + Math.min(18, o.r|0), COLS(o), 40 + o.r*3, Math.max(1.5, o.r*.22));
            crunch(o.r);
            if (o.r > 30) addShake(o.r*.12);
          } else {
            const nx = dx/(d || 1), ny = dy/(d || 1), vn = rock.vx*nx + rock.vy*ny;
            if (-vn > 150 && rock.r > o.r*.3){
              o.dead = true; despawnObj(o); smashed(o, true);
              gain(Math.round(T[o.t].v*.6), o.x, o.y, o.r);
              rock.vx *= .7; rock.vy *= .7;
              burst(o.x, o.y, o.r*1.5, 40, COLS(o), 90 + o.r*2, Math.max(3, o.r*.14));
              noise(.35, 900, .45); addShake(6 + o.r*.06);
            } else {
              if (vn < 0){ rock.vx -= 1.4*vn*nx; rock.vy -= 1.4*vn*ny; rock.vx *= .82; rock.vy *= .82; if (-vn > 40){ crunch(o.r); addShake(2); } }
              rock.x = o.x + nx*reach; rock.y = o.y + ny*reach;
            }
          }
        }
      }
    }
    // hills: rush up a slope and over the top fast enough and the ground falls away, so the boulder flies.
    // Off a hill the pull down is lighter (HILLG) so the jumps feel big.
    if (!rock.fall && !(rock.z > 0) && rock.vz <= 0){
      const gNow = H(rock.x, rock.y);
      if (rock.gh != null && dt > 0){
        const vg = (gNow - rock.gh)/dt, gk = 900*Math.sqrt(1 + rock.r/60)*HILLG;
        if (rock.gv > 45 && vg < rock.gv - gk*dt && !inPond(rock.x, rock.y)){
          rock.vz = Math.min(480, rock.gv*1.2); rock.ab = gNow + .01; rock.z = .01; rock.peak = 0; rock.hill = true;
          if (rock.gv > 120) popup('Airborne!', rock.x, rock.r*2.6 + 14, rock.y, true);
        }
        rock.gv = vg;
      }
      rock.gh = gNow;
    }
    growCheck(dt);
    { const was = inCave; inCave = !!caveAt(Math.floor(-rock.y/CH)) && rock.y < 0; if (inCave && !was){ toast(CAVES[S.biome].name + ': smashing pays double'); tone(180, 120, .8, .16, 'sine'); } }
    const dist = Math.max(0, -rock.y); maxDist = Math.max(maxDist, dist);
    if (!endl && maxDist >= levelLen(S.level)*10){ finishLevel(); return; }
    if (!endPass && maxDist >= ENDD){ endPass = true; popup('The end of the world', rock.x, rock.r*2.6 + 20, rock.y, true); tone(400, 800, .4, .14, 'triangle'); }
    if (!rock.fall && maxDist >= EDGE){
      rock.fall = true; rock.fallT = 0; rock.vz = Math.max(0, rock.vz); rock.z = Math.max(0, rock.z);
      popup('You went where no one has gone before', rock.x, rock.r*3 + 30, rock.y, true);
      toast('You went where no one has gone before.'); tone(600, 80, 2.6, .2, 'sine'); noise(1.2, 300, .25);
    }
    const zi = zoneAt(dist);
    if (zi > lastZone){ lastZone = zi; toast('Now entering ' + ZONES[zi].name); }
    if (rock.vy > 0) rock.vy = 0;               // never roll backwards
    if (-rock.vy < 15 && !(rock.z > 0) && !rock.fall){ stopT += dt; if (stopT > .35) endRun(); } else stopT = 0;   // stopped going forward: run over
    if (comboT > 0){ comboT -= dt; if (comboT <= 0) combo = 0; }
    updateLive(1); updObjK();
    updateHud();
  }

  // debris
  for (const p of debs){ p.t += dt; p.vy -= 400*dt; p.x += p.vx*dt; p.y = Math.max(p.g + p.s/2, p.y + p.vy*dt); p.z += p.vz*dt; if (p.y <= p.g + p.s/2){ p.vx *= .9; p.vz *= .9; p.vy = Math.abs(p.vy)*.3; } p.rx += dt*6; }
  { let j = 0; for (const p of debs){ if (p.t < p.life) debs[j++] = p; else debMesh.setMatrixAt(p.slot, ZERO); } debs.length = j; }
  for (const p of debs){ const k = 1 - Math.max(0, (p.t - p.life*.6)/(p.life*.4)); _e.set(p.rx, p.ry + p.rx, 0); _q.setFromEuler(_e); _m.compose(_v.set(p.x, p.y, p.z), _q, _s.setScalar(p.s*k)); debMesh.setMatrixAt(p.slot, _m); }
  debMesh.instanceMatrix.needsUpdate = true;
  moveShards(dt);
  shake = Math.max(0, shake - dt*25);
  PADTEX.offset.y -= dt*1.2;
  if (phase === 'roll') flushPops(dt); else popSum = 0;
}
// Growth meter: fill it by smashing things. Each time it fills the boulder bulks up and surges forward.
const GSTEP = 1.25;
let growLo = 10, growPulse = 0;
function growCheck(dt){
  growPulse = Math.max(0, growPulse - dt*2.2);
  if (rock.fall || rock.r < growLo*GSTEP) return;
  while (rock.r >= growLo*GSTEP) growLo *= GSTEP;
  growPulse = 1; const f = -rock.vy; if (f > 0) rock.vy = -Math.max(f, Math.min(MAXSPD, f*1.04 + 35));
  popup('Bulked up!', rock.x, rock.r*3 + 22, rock.y, true); burst(rock.x, rock.y, rock.r*1.4, 16, ['#ffe0a3', '#f2c46d', '#ffffff'], 90 + rock.r*2, 1.5 + rock.r*.07);
  tone(330, 660, .16, .14, 'triangle'); setTimeout(() => tone(495, 990, .22, .13, 'triangle'), 80);
}
const growEl = $('#grow');
function drawGrow(rx, y, rz, r){
  const on = phase === 'roll' && !rock.fall && growLo*GSTEP < ROCKMAX; setP('#grow', 'on', on); if (!on) return;
  const lo = growLo*growLo, hi = lo*GSTEP*GSTEP; setP('#growFill', 'transform', 'scaleX(' + Math.round(Math.max(0, Math.min(1, (r*r - lo)/(hi - lo)))*50)/50 + ')');
  _v.set(rx, y, rz).project(camera); growEl.style.transform = `translate(${((_v.x*.5 + .5)*innerWidth).toFixed(1)}px,${((-_v.y*.5 + .5)*innerHeight).toFixed(1)}px) translate(-50%,-50%)`;
}
const HILLG = .4;
function launch(o){
  o.cool = 2;
  const fwd = -rock.vy, k = Math.sqrt(1 + rock.r/60);
  const bk = o.boost ? 1.5 : 1;
  rock.vz = Math.min(760, Math.max(170, 120 + fwd*.45))*k*bk; rock.z = .01; rock.ab = H(rock.x, rock.y) + .01; rock.peak = 0; rock.hill = false;
  rock.vy = -Math.min(MAXSPD, o.boost ? fwd*1.4 + 200 : fwd*1.08 + 40);
  popup(o.boost ? 'Super jump!' : 'Jump!', rock.x, rock.r*2.6 + 14, rock.y, true);
  if (o.boost) burst(o.x, o.y, 10, 30, ['#f2c22e', '#ffffff', '#e0402a'], 180, 3);
  tone(260, 820, .35, .16, 'triangle'); noise(.2, 1400, .2);
}
// landing: everything near the boulder is flattened, wider and tougher things the higher you fell from
const swRing = new THREE.Mesh(new THREE.RingGeometry(.82, 1, 72).rotateX(-Math.PI/2), new THREE.MeshBasicMaterial({color:'#fff', transparent:true, depthWrite:false, side:THREE.DoubleSide}));
swRing.visible = false; scene.add(swRing);
let sw = null;
function shockwave(hp){
  const R = rock.r*1.5 + hp*1.6, power = rock.r*(1 + hp/110);
  let n = 0; const before = runCoins;
  const c0 = Math.max(0, Math.floor((-rock.y - R - 160)/CH)), c1 = Math.floor((-rock.y + R + 160)/CH);
  for (let ci = c0; ci <= c1; ci++){
    const c = chunkAt(ci); if (!c) continue;
    for (const o of c.objs){
      if (o.dead || o.t === 'pad' || o.t === 'gate' || o.t === 'ramp' || o.t === 'warn') continue;
      const d = Math.hypot(rock.x - o.x, rock.y - o.y); if (d > R + o.r) continue;
      if (o.t === 'coin'){ o.dead = true; despawnObj(o); const got = Math.round(2*mult*coinMul()); runCoins += got; popSum += got; continue; }
      if (o.r > power*.92) continue;
      o.dead = true; despawnObj(o); smashed(o, n < 14); n++;
      rock.area += Math.PI*o.r*o.r*Math.min(.8, .14 + .03*L('gather'))*.5/(1 + rock.r/200)*(inCave ? .3 : 1);
      gain(T[o.t].v, o.x, o.y, o.r);
      if (n < 40) burst(o.x, o.y, o.r, 3 + Math.min(10, o.r/4|0), COLS(o), 60 + o.r*3, Math.max(1.5, o.r*.2));
    }
  }
  rock.area = Math.min(rock.area, Math.PI*ROCKMAX*ROCKMAX); rock.r = Math.sqrt(rock.area/Math.PI);
  sw = {x:rock.x, z:rock.y, R, t:0};
  burst(rock.x, rock.y, 4, 30, ['#cfc3a8', '#ffffff', '#a89b80'], 160 + R, 3 + rock.r*.08);
  addShake(4 + Math.min(8, hp*.04)); noise(.6, 380, .5); tone(110, 40, .5, .3, 'sine');
  dprog('jump', Math.round(hp)/10); dprog('shock', n);
  popup(n ? 'Shockwave! ' + n + ' smashed' : 'Thud!', rock.x, rock.r*3.6 + 30, rock.y, true);
  if (runCoins - before > 0){ popSum = 0; popup('+' + (runCoins - before).toLocaleString(), rock.x, rock.r*2.2 + 8, rock.y, true); }
}
function gain(v, x, y, r){
  const before = comboMul(); combo++; comboT = 1.6;
  const cm = comboMul(); if (cm > before) popup('Combo ×' + cm, rock.x, rock.r*2.6 + 10, rock.y, true);
  const got = Math.round(v*mult*cm*coinMul()*(inCave ? 2 : 1)); runCoins += got; runItems++;   // caves pay double
  bestBonus = Math.max(bestBonus, mult*cm);
  dprog('items', runItems); dprog('combo', cm);
  popSum += got;
}
// coins from flattened things are added up and shown as one number every third of a second
let popSum = 0, popT = 0;
function flushPops(dt){ popT += dt; if (popT < .33) return; popT = 0; if (popSum >= 2){ popup('+' + popSum.toLocaleString(), rock.x + (Math.random() < .5 ? -1 : 1)*(rock.r*1.5 + 6), rock.r*1.5 + 4, rock.y, popSum >= 50); } popSum = 0; }
function useGate(o){
  for (const g of o.pair ? [o, o.pair] : [o]){ g.dead = true; if (g.mesh) g.mesh.visible = false; }
  const k = o.kind; let msg;
  if (k === 'x2' || k === 'x3'){ mult = Math.min(MAXMULT, mult*(k === 'x2' ? 2 : 3)); msg = 'Coins ×' + mult + (mult >= MAXMULT ? ' (max)' : ''); }
  else if (k === 'grow'){ if (rock.r < MAXR){ rock.area = Math.min(rock.area*1.5, Math.PI*MAXR*MAXR); rock.r = Math.sqrt(rock.area/Math.PI); } msg = 'Bigger rock'; }
  else { const sp = Math.hypot(rock.vx, rock.vy), ns = Math.max(sp, Math.min(sp*1.4 + 150, 2600)); rock.vx *= ns/sp; rock.vy *= ns/sp; msg = 'Speed up'; }
  runGates++; dprog('gates', runGates);
  popup(msg, rock.x, rock.r*2.6 + 14, rock.y, true);
  tone(500, 1000, .18, .15, 'triangle'); setTimeout(() => tone(750, 1500, .2, .12, 'triangle'), 90);
  burst(o.x, o.y, 40, 30, [GATES[k].col, '#ffffff'], 120, 3);
}
const GROUP = {person:'people', tree:'trees', pine:'trees', car:'cars', truck:'cars'};
function smashed(o, pieces){
  if (o.t === 'legend') legendHit(o);
  if (pieces) shatter(o);
  if (GROUP[o.t]) dadd(GROUP[o.t], 1);
  if (inCave) dadd('cave', 1);
}
function legendHit(o){
  const first = !S.legend; S.legend = true; save(); buildTrail();
  const got = Math.round(50000*coinMul()); runCoins += got;
  popup('LEGEND!', rock.x, rock.r*3 + 40, rock.y, true); popup('+' + got.toLocaleString(), rock.x, rock.r*2.2 + 10, rock.y, true);
  for (let i = 0; i < 4; i++) burst(o.x, o.y, 120, 40, ['#ff7a85','#c38bff','#6ab7ff','#5fd39a','#f2c46d'], 260, 5);
  addShake(10); [523, 659, 784, 1047].forEach((f, i) => setTimeout(() => tone(f, f*2, .4, .14, 'triangle'), i*140));
  setTimeout(() => toast(first ? 'You found the golden boulder at the end of the world! Your boulder now leaves a rainbow trail.' : 'The golden boulder, flattened again!'), 600);
}
function addShake(n){ if (S.shake) shake = Math.min(10, shake + n); }

let lastFinish = null;
function finishLevel(){
  const lv = S.level, share = Math.min(1, .5 + .03*lv), bonus = Math.round((100 + 60*lv)*coinMul() + runCoins*share); lastFinish = {bonus, share};
  runCoins += bonus; S.level++; S.lvBest = 0;
  popup('Level clear +' + bonus.toLocaleString(), rock.x, rock.r*2.6 + 14, rock.y, true);
  tone(500, 1000, .25, .15, 'triangle'); setTimeout(() => tone(750, 1500, .25, .13, 'triangle'), 120); setTimeout(() => tone(1000, 2000, .35, .12, 'triangle'), 240);
  burst(rock.x, rock.y, rock.r, 60, ['#f2c46d', '#ffffff', '#5fd39a'], 220, 4);
  endRun(lv);
}
function endRun(cleared){
  phase = 'over';
  if (!cleared && !endl) S.lvBest = Math.max(S.lvBest || 0, Math.min(1, maxDist/(levelLen(S.level)*10)));
  S.coins += runCoins; S.runs++; dadd('total', maxDist/10);
  const size = rock.r*2/10, dist = maxDist/10;
  const newSize = size > S.best.size, newDist = dist > S.best.dist, oldHi = S.hi[S.biome] || 0, newHi = endl && dist > oldHi;
  if (endl) S.hi[S.biome] = Math.max(oldHi, dist);
  S.best.size = Math.max(S.best.size, size); S.best.dist = Math.max(S.best.dist, dist); S.best.coins = Math.max(S.best.coins, runCoins); S.best.items = Math.max(S.best.items || 0, runItems);
  save(); updateHud();
  $('#sSize b').textContent = fmtM(size); $('#sDist b').textContent = fmtDist(dist);
  $('#sSize').classList.toggle('new', newSize); $('#sDist').classList.toggle('new', newDist);
  $('#sItems').textContent = runItems.toLocaleString(); $('#sCoins').textContent = '+' + runCoins.toLocaleString();
  const pct = Math.round(Math.min(1, maxDist/(levelLen(cleared || S.level)*10))*100);
  $('#endTitle').textContent = cleared ? `Level ${cleared} complete` : inWater ? 'Stuck in a pond' : newSize || newDist ? 'New record' : 'Rolled to a stop';
  $('#endSub').textContent = cleared ? `Finish bonus +${lastFinish.bonus.toLocaleString()} (+${Math.round(lastFinish.share*100)}% of the run). Level ${S.level} is ${levelLen(S.level).toLocaleString()} m long.` : `You made it ${pct}% of the way through level ${S.level}.` + (newDist ? ' Your farthest roll yet.' : '');
  if (endl){
    $('#endTitle').textContent = edgeEnd ? 'The end of the world' : newHi ? 'New high score' : inWater ? 'Stuck in a pond' : 'Rolled to a stop';
    $('#endSub').textContent = (edgeEnd ? 'You went where no one has gone before, right off the edge of the world. ' : '') + `High score in ${W().name}: ${fmtDist(S.hi[S.biome])}.` + (newHi && oldHi ? ` Up from ${fmtDist(oldHi)}.` : '');
  }
  if (bestBonus > 1) $('#endSub').textContent += ` Top bonus ×${Math.round(bestBonus*10)/10}.`;
  setTimeout(() => { if (phase === 'over') showSheet('#endSheet'); }, 600);
  setT('#status', 'Run over');
}

/* ---------- tier-up showcase ----------
   When an upgrade reaches a new tier the shop steps aside, the camera flies to the thing that
   changes, it shakes, then flashes into its new look with a ring and sparks. Tap to skip. */
let show = null;
const showRing = new THREE.Mesh(new THREE.TorusGeometry(1, .05, 8, 56), new THREE.MeshBasicMaterial({color:'#fff', transparent:true, depthWrite:false}));
showRing.visible = false; showRing.rotation.x = Math.PI/2; scene.add(showRing);
const showRing2 = showRing.clone(); showRing2.material = showRing.material.clone(); scene.add(showRing2);
const showPad = new THREE.Mesh(new THREE.PlaneGeometry(36, 60).rotateX(-Math.PI/2), padMat); showPad.visible = false; scene.add(showPad);
const coinA = new THREE.MeshStandardMaterial({roughness:.3, metalness:.2}), coinB = coinA.clone();
const showCoin = new THREE.Group(); showCoin.visible = false; scene.add(showCoin);
{ const a = new THREE.Mesh(new THREE.CylinderGeometry(11, 11, 2, 28), coinA), b = new THREE.Mesh(new THREE.CylinderGeometry(7, 7, 2.6, 28), coinB);
  a.rotation.x = b.rotation.x = Math.PI/2; a.castShadow = true; showCoin.add(a, b); }
const setShowCoin = t => { const cc = COINCOL[t]; coinA.color.set(cc[0]); coinB.color.set(cc[1]); coinB.emissive.set(cc[1]); coinB.emissiveIntensity = .25; };
const SHOW_FLASH = 1, SHOW_END = 2.9;
function startShowcase(k, title, msg, lookMsg){
  if (phase !== 'aim') newRun();
  hideSheets(); aim = null;
  const t = gtier(k);
  show = {k, t:0, done:false, title, msg, lookMsg, col:GCOL[t]};
  const side = rock.r*1.6 + 45;
  if (k === 'boost'){ showPad.position.set(side, 1.5, 10); showPad.scale.setScalar(1); showPad.visible = true; }
  if (k === 'value'){ setShowCoin(Math.max(0, t - 1)); showCoin.position.set(side, 22, 10); showCoin.visible = true; }
  $('#hint').textContent = 'Tap to skip'; $('#hint').style.opacity = 1;
  toast(title);
}
function showTarget(rx, rz, r){
  const k = show.k;
  if (k === 'power'){ const sc = sling.scale.x; return {x:0, y:16*sc, z:sling.position.z, d:58*sc, ring:24*sc}; }
  if (k === 'start') return {x:0, y:r*.4, z:0, d:r*2.6 + 110, ring:(PLAT[gtier('start')] || {r:40}).r*platK*Math.max(1, r/12)};
  if (k === 'boost') return {x:showPad.position.x, y:4, z:showPad.position.z, d:85, ring:34};
  if (k === 'value') return {x:showCoin.position.x, y:22, z:showCoin.position.z, d:62, ring:20};
  if (k === 'steer') return {x:rx, y:r*.6, z:rz + r + 20, d:r*3 + 70, ring:r*1.4};
  return {x:rx, y:r, z:rz, d:r*3.4 + 34, ring:r*1.5};
}
function showFlash(T){
  show.done = true; show.flashT = show.t;
  applyGear(); if (show.k === 'value') setShowCoin(gtier('value'));
  const c = show.col;
  [showRing, showRing2].forEach(m => { m.material.color.set(c); m.visible = true; m.position.set(T.x, T.k === 'power' ? 2 : T.y*.2 + 2, T.z); });
  burst(T.x, T.z, T.y + 6, 26, [c, '#ffffff', c], 70 + T.ring*1.5, .9 + T.ring*.02);
  tone(600, 1200, .25, .16, 'triangle'); setTimeout(() => tone(900, 1800, .3, .14, 'triangle'), 90); setTimeout(() => tone(1200, 2400, .45, .12, 'sine'), 180);
  noise(.25, 3000, .12);
  if (show.msg) toast(show.msg);
  if (show.lookMsg){ const lm = show.lookMsg; setTimeout(() => toast(lm), 1500); }
}
function endShowcase(){
  if (!show) return;
  if (!show.done) showFlash(showTarget(rock.x, rock.y, rock.r));
  const k = show.k, quick = show.quick; show = null;
  showPad.visible = showCoin.visible = showRing.visible = showRing2.visible = false;
  $('#hint').textContent = 'Drag down to pull back, sideways to aim, then let go';
  if (quick) return pickQuick();
  showSheet('#shopSheet');
  const row = $('#ups').querySelector(`[data-k="${k}"]`); if (row) row.closest('.row').classList.add('up');
}
// runs inside render while a showcase plays: moves the camera, shakes then pops the changing thing
function showStep(dt, rx, rz, r){
  show.t += dt;
  const T = showTarget(rx, rz, r); T.k = show.k;
  if (!show.done && show.t >= SHOW_FLASH) showFlash(T);
  if (show.t >= SHOW_END){ endShowcase(); return; }
  const a = .35 + show.t*.45;
  _want.set(T.x + Math.sin(a)*T.d, T.y + T.d*.42, T.z + Math.cos(a)*T.d); _want.y = Math.max(_want.y, H(_want.x, _want.z) + 12);
  _look.set(T.x, T.y, T.z);
  // before the flash it trembles and swells; after, it pops and settles
  const pre = show.done ? 0 : show.t/SHOW_FLASH, since = show.done ? show.t - show.flashT : 0;
  const pop = show.done ? 1 + .32*Math.exp(-since*6)*Math.cos(since*14) : 1 + .07*pre + .035*pre*Math.sin(show.t*48);
  const k = show.k;
  if (k === 'power') sling.scale.multiplyScalar(pop);
  else if (k === 'start') plat.scale.set(plat.scale.x*pop, 1, plat.scale.z*pop);
  else if (k === 'boost') showPad.scale.setScalar(pop);
  else if (k === 'value'){ showCoin.scale.setScalar(pop); showCoin.rotation.y += dt*(show.done ? 3 : 9); showCoin.position.y = 22 + Math.sin(show.t*3)*2; }
  else rockMesh.scale.setScalar(r*pop);
  if (show.done){
    const e = Math.min(1, since/.8);
    showRing.scale.setScalar(T.ring*(.4 + 2.2*e)); showRing.material.opacity = 1 - e;
    const e2 = Math.min(1, Math.max(0, since - .15)/.9);
    showRing2.scale.setScalar(T.ring*(.3 + 1.6*e2)); showRing2.material.opacity = .8*(1 - e2);
  }
}

/* ---------- camera and render ---------- */
const _look = new THREE.Vector3(), _want = new THREE.Vector3();
function render(dt){
  const r = rock.r;
  let rx = rock.x, rz = rock.y;
  if (phase === 'aim' && aim){ rx = aim.px; rz = aim.py; }
  const gh = phase === 'aim' ? 0 : H(rx, rz), wp = phase === 'roll' && inPond(rx, rz);
  if (lookNow >= 4){ const k = .5 + .5*Math.sin(performance.now()*.004); if (lookNow === 4) rockMesh.material.emissive.setRGB(.035 + .05*k, .006 + .008*k, 0); else gemMats.forEach(m => m.emissiveIntensity = .3 + .35*k); }
  const rzz = phase === 'roll' ? rock.z : 0; rockMesh.position.set(rx, r + gh + rzz - (wp ? Math.min(r*.5, 14) : 0), rz); rockMesh.scale.setScalar(r*(1 + .16*Math.sin(growPulse*Math.PI)));

  // slingshot bands and aim dots
  if (phase === 'aim'){
    // the slingshot and platform grow with a big starting rock so it still sits between the prongs
    const gk = Math.max(1, r/12), sc = slingNow.s*gk, sz = -(r + 12*gk), back = Math.min(r*.9, 8*gk), bt = slingNow.bt*sc, B = band.children;
    sling.scale.setScalar(sc); sling.position.z = sz; plat.scale.set(platK*gk, 1, platK*gk);
    setCyl(B[0], -15*sc, 27*sc, sz, rx, r, rz + back, bt); setCyl(B[1], 15*sc, 27*sc, sz, rx, r, rz + back, bt);
    if (slingNow.twin){ setCyl(B[2], -15*sc, 23*sc, sz, rx, r*.8, rz + back, bt*.8); setCyl(B[3], 15*sc, 23*sc, sz, rx, r*.8, rz + back, bt*.8); }
    const m = aim ? Math.hypot(aim.px, aim.py) : 0;
    dots.forEach((d, i) => {
      d.visible = m > 6;
      if (!d.visible) return;
      const dx = -aim.px/m, dz = -aim.py/m, t = r + 14 + i*(10 + m*.9);
      d.position.set(rx + dx*t, 2, rz + dz*t); d.material.opacity = 1 - i/dots.length;
    });
  }

  // gather pebbles circle the boulder
  if (orbN){ const tm = performance.now()*.001, os = Math.max(1.4, r*.13);
    for (let i = 0; i < orbN; i++){ const a = tm*(1.6 + (i%3)*.25) + i*6.283/orbN, R0 = r*(1.35 + .12*Math.sin(tm*2 + i));
      orbs[i].position.set(rx + Math.cos(a)*R0, r*(.55 + .35*Math.sin(tm*1.7 + i*1.3)) + gh + rzz, rz + Math.sin(a)*R0); orbs[i].scale.setScalar(os); orbs[i].rotation.set(tm*2 + i, tm*3, 0); } }
  // steering tracks: glowing dots left on the ground behind the boulder
  if (trailN){
    if (phase === 'roll'){ const q = trailPts[0]; if (!q || Math.hypot(rx - q[0], rz - q[1]) > Math.max(5, r*.45)){ trailPts.unshift([rx, rz, r]); if (trailPts.length > trailN) trailPts.length = trailN; } }
    else if (show && show.k === 'steer'){ trailPts.length = 0; for (let i = 0; i < trailN; i++) trailPts.push([rx + Math.sin(i*.45 - show.t*4)*r*.8, rz + r + 12 + i*Math.max(6, r*.5), r]); }
    else trailPts.length = 0;
    for (let i = 0; i < TRN; i++){ const p = trailPts[i], on = !!p && i < trailN;
      for (let sd = 0; sd < 2; sd++){ const m = trail[i*2 + sd]; m.visible = on; if (!on) continue;
        const ox = (sd ? 1 : -1)*p[2]*.55, k = 1 - i/trailN; m.position.set(p[0] + ox, H(p[0] + ox, p[1]) + 1, p[1]); m.scale.setScalar(Math.max(1.5, p[2]*.09)*(.5 + .5*k)); m.material.opacity = .85*k; } } }

  // chase camera: behind the rock, looking where it is heading
  const spd = Math.hypot(rock.vx, rock.vy);
  heading = -Math.PI/2;   // camera always faces straight ahead
  const hx = Math.cos(heading), hz = Math.sin(heading);
  const tall = camera.aspect < 1 ? 1.6 : 1, dist = (36 + r*3.3 + r*r*.012)*(tall > 1 ? 1.5 : 1), h = (17 + r*2 + r*r*.006)*tall*(tall > 1 ? 1.25 : 1);   // pulls back faster as the boulder grows, so a big one shows more of the town
  if (show && phase === 'aim'){ showStep(dt, rx, rz, r); }
  else if (phase === 'aim'){ _want.set(rx*.3, 40 + r*1.9 + rz*.5, 95 + r*3 + rz); _want.y += Math.max(0, H(_want.x, _want.z)); _look.set(rx*.2, 4 + r*.2, -110 - r + rz*.6); }
  else { const cx = rx - hx*dist, cz = rz - hz*dist; _want.set(cx, h + rzz*.55 + Math.max(gh, H(cx, cz), H((cx + rx)/2, (cz + rz)/2) + 4), cz); _look.set(rx + rock.vx*.15, r*.7 + gh + rzz*.7, rz + hz*(40 + r*2.5)); }
  // falling off the world: the camera swings out over the void and looks back at the cliff as the boulder drops away
  if (rock.fall && phase !== 'aim'){ _want.set(rx + 260 + r*3, 160 + r*1.5, -EDGE - 1000 - r*6); _look.set(rx*.5, rzz*.3 - 120, -EDGE + 60); }
  if (sw){ sw.t += dt; const k = Math.min(1, sw.t/.55); swRing.visible = k < 1; swRing.scale.setScalar(Math.max(1, sw.R*(1 - Math.pow(1 - k, 3)))); swRing.position.set(sw.x, H(sw.x, sw.z) + 2, sw.z); swRing.material.opacity = .85*(1 - k); if (k >= 1) sw = null; }
  const f = 1 - Math.exp(-dt*(phase === 'aim' ? 6 : 4));
  camPos.lerp(_want, f); camLook.lerp(_look, 1 - Math.exp(-dt*6));
  camera.position.copy(camPos);
  if (shake){ camera.position.x += (Math.random() - .5)*shake; camera.position.y += (Math.random() - .5)*shake; }
  camera.lookAt(camLook);
  const fov = (camera.aspect < 1 ? 70 : 62) + Math.min(14, spd*.012);
  if (Math.abs(camera.fov - fov) > .05){ camera.fov += (fov - camera.fov)*f; camera.updateProjectionMatrix(); }

  // fog and sun follow the rock as it grows
  scene.fog.near = 380 + r*10; scene.fog.far = 1500 + r*28; camera.far = scene.fog.far + 400; camera.updateProjectionMatrix();
  const sz = 220 + r*5;
  sun.position.set(rx + 160 + r*2, 320 + r*4, rz + 90 + r); sun.target.position.set(rx + hx*sz*.5, gh, rz + hz*sz*.5); sun.position.y += gh;
  const sc = sun.shadow.camera; if (sc.right !== sz){ sc.left = -sz; sc.right = sz; sc.top = sz; sc.bottom = -sz; sc.far = 1400 + r*10; sc.updateProjectionMatrix(); }
  placeCaves(dt); caveLight(rz, dt);
  outer.position.z = Math.max(rz, -EDGE + 10000);   // the side ground stops at the edge too

  for (const k in KINDS){ const K = KINDS[k]; if (K.dirty){ K.mesh.instanceMatrix.needsUpdate = true; K.dirty = false; } if (K.cdirty){ K.mesh.instanceColor.needsUpdate = true; K.cdirty = false; } }
  renderer.render(scene, camera);
  drawPops(dt); drawGrow(rx, gh + rzz + r*2.35 + 5, rz, r);
}

/* floating "+coins" numbers */
const pops = [], popEls = [];
for (let i = 0; i < 24; i++){ const d = document.createElement('div'); d.className = 'pop'; d.style.opacity = 0; document.body.appendChild(d); popEls.push(d); }
let popNext = 0;
function popup(txt, x, y, z, big){ const el = popEls[popNext]; popNext = (popNext + 1) % popEls.length; el.textContent = txt; el.className = 'pop' + (big ? ' big' : ''); pops.push({el, x, y:y + H(x, z), z, t:0}); if (pops.length > popEls.length) pops.shift(); }
function drawPops(dt){
  for (let i = pops.length - 1; i >= 0; i--){
    const p = pops[i]; p.t += dt; p.y += dt*25;
    _v.set(p.x, p.y, p.z).project(camera);
    if (p.t > 1 || _v.z > 1){ p.el.style.opacity = 0; pops.splice(i, 1); continue; }
    p.el.style.opacity = 1 - p.t;
    p.el.style.transform = `translate(${(_v.x*.5 + .5)*innerWidth}px,${(-_v.y*.5 + .5)*innerHeight}px) translate(-50%,-50%)`;
  }
}

/* ---------- HUD and sheets ---------- */
const fmtM = m => m < 10 ? m.toFixed(1) + ' m' : Math.round(m) + ' m';
const fmtDist = m => m < 1000 ? Math.round(m) + ' m' : (m/1000).toFixed(2) + ' km';
// big numbers are shortened (1.58M) so the top bar never grows and covers the stats row
const fmtN = n => n < 1e5 ? Math.round(n).toLocaleString() : n < 999500 ? parseFloat((n/1e3).toFixed(1)) + 'K' : n < 999.5e6 ? parseFloat((n/1e6).toFixed(2)) + 'M' : parseFloat((n/1e9).toFixed(2)) + 'B';
// keep the stats row just under the top bar, whatever its height
const topBar = document.querySelector('.top');
const placeChips = () => { $('#chips').style.top = (topBar.getBoundingClientRect().bottom + 6) + 'px'; };
if (window.ResizeObserver) new ResizeObserver(placeChips).observe(topBar); addEventListener('resize', placeChips); placeChips();
// the HUD only touches the page when a value actually changes (rewriting it every frame costs battery)
const _el = {}, _hv = {};
const el = q => _el[q] || (_el[q] = $(q));
const setT = (q, v) => { if (_hv[q] !== v){ _hv[q] = v; el(q).textContent = v; } };
const setP = (q, k, v) => { const key = q + k; if (_hv[key] !== v){ _hv[key] = v; if (k === 'hidden') el(q).hidden = v; else if (k === 'on') el(q).classList.toggle('on', v); else el(q).style[k] = v; } };
function updateHud(){
  setT('#coins', fmtN(S.coins + (phase === 'roll' ? runCoins : 0)));
  setT('#cSize', fmtM(rock.r*2/10));
  setT('#cDist', fmtDist(maxDist/10));
  setT('#cEarn', fmtN(runCoins));
  const bonus = mult*comboMul(); setP('#chipMult', 'hidden', bonus <= 1); setT('#cMult', '×' + (Math.round(bonus*10)/10));
  if (phase === 'roll'){ setT('#status', inCave ? CAVES[S.biome].name : `${endl ? 'Endless' : 'Level ' + S.level} · ${ZONES[lastZone].name}`); dprog('dist', maxDist/10); dprog('size', rock.r*2/10); dprog('coins', runCoins); }
  else if (phase === 'aim') setT('#status', endl ? `Endless · high score ${fmtDist(S.hi[S.biome] || 0)}` : `Level ${S.level} · ${fmtDist(levelLen(S.level))}`);
  // the side bar shows the way to the finish, or in endless mode the way to the end of the world
  const goal = endl ? ENDD : levelLen(S.level)*10, mark = endl ? Math.min(1, (S.hi[S.biome] || 0)*10/ENDD) : (S.lvBest || 0);
  const p = phase === 'over' ? 1 : Math.min(1, maxDist/goal);
  if (phase !== 'over'){ setP('#progFill', 'height', (Math.round(p*1000)/10) + '%'); setP('#progBest', 'bottom', (Math.round(mark*1000)/10) + '%'); setP('#progBest', 'hidden', !mark); setT('#progLv', endl ? '∞' : String(S.level)); setP('#progLvL', 'hidden', endl); setT('#progPct', Math.floor(p*100) + '%'); setP('#progPct', 'bottom', (Math.round(p*1000)/10) + '%'); }
  setQuick(phase === 'aim' && !aim && !show && !endl);
  const kmh = phase === 'roll' ? toKmh(Math.hypot(rock.vx, rock.vy)) : 0;
  setT('#spdNum', String(kmh)); setP('#spdArc', 'strokeDashoffset', String(Math.round(188*(1 - Math.min(1, kmh/720)))));
  setP('#hud2', 'on', phase === 'roll');
}
function showSheet(id){ hideSheets(); $(id).classList.add('show'); if (id === '#shopSheet') renderShop(); if (id === '#setSheet') renderSettings(); if (id === '#dailySheet') renderDaily(); }
function hideSheets(){ document.querySelectorAll('.sheet').forEach(s => s.classList.remove('show')); }
function travel(b){
  if (b === S.biome || (b === 1 && !S.desertOpen)) return;
  S.lvs[S.biome] = {level:S.level, lvBest:S.lvBest};
  S.coinsB[S.biome] = S.coins; S.coins = S.coinsB[b] || 0;
  S.biome = b; const L0 = S.lvs[b] || {level:1, lvBest:0}; S.level = L0.level; S.lvBest = L0.lvBest;
  S.up = S.upB[b] || (S.upB[b] = Object.assign({}, DEF.up)); applyRockLook(true); applyGear();
  save(); hideSheets(); newRun(); toast('Welcome to ' + W().name);
  tone(400, 800, .3, .14, 'triangle'); setTimeout(() => tone(600, 1200, .35, .12, 'triangle'), 140);
}
function renderWorlds(){
  const card = $('#worldShop'), other = S.biome === 1 ? 0 : 1;
  card.hidden = !S.desertOpen;
  if (S.desertOpen){ $('#worldT').textContent = other === 1 ? 'The Desert is open' : 'You are in the Desert';
    $('#worldM').textContent = other === 1 ? 'Everything there pays 3× coins. It has its own coins and upgrades, starting from zero.' : 'Things here pay 3× coins, with their own coins and upgrades. Green Valley keeps yours.';
    $('#worldGo').textContent = other === 1 ? 'Travel' : 'Go back'; }
  $('#worlds').innerHTML = WORLDS.map((w, i) => {
    const here = i === S.biome, open = i === 0 || S.desertOpen, lv = here ? S.level : (S.lvs[i] || {level:1}).level;
    const where = endlessOf(i) ? 'Endless · best ' + fmtDist(S.hi[i] || 0) : 'Level ' + lv;
    return `<div class="row"><div class="grow"><b>${w.name}</b><div class="mute">${open ? where + (i === 1 ? ' · 3× coins' : '') : 'Master every upgrade to unlock'}</div></div>
      <button data-w="${i}" ${here || !open ? 'disabled' : ''}>${here ? 'Here' : open ? 'Travel' : 'Locked'}</button></div>`;
  }).join('');
  $('#worlds').querySelectorAll('button').forEach(b => b.onclick = () => travel(+b.dataset.w));
}
function renderShop(){
  renderWorlds();
  $('#shopCoins').textContent = S.coins.toLocaleString();
  $('#shopMsg').textContent = endlessOf(S.biome) ? 'Everything here is mastered. Levels are done: every run is now for a high score. How far can you go?' : 'Spend coins from your runs to roll farther and grow bigger.';
  $('#ups').innerHTML = UPS.map(u => {
    const n = S.up[u.k], max = n >= TOP, c = cost(u), t = tierOf(n), lv = max ? MAXLV : n - t*MAXLV, T0 = TIER[t];
    const nextVal = u.k === 'value' ? ` (now ${fmtX(coinMul())}${max ? '' : `, next ${fmtX((1 + .25*eff(n + 1))*biomeK())}`})` : '';
    const prev = t > 0 ? TIER[t - 1].col : 'rgba(255,255,255,.12)';
    return `<div class="row tier${t}${max ? ' maxed' : ''}" style="--tc:${T0.col};--ti:${T0.ink};--tp:${prev}">
      <div class="grow"><div class="tname"><b>${uname(u)}</b><span class="tb">${max ? 'Mastered' : 'Tier ' + T0.name}</span></div>
      <div class="mute">${u.desc}${nextVal}</div>
      <div class="lv">${Array.from({length:MAXLV}, (_, k) => `<i class="${k < lv ? 'on' : ''}"></i>`).join('')}</div></div>
      <button data-k="${u.k}" class="${!max && S.coins >= c ? 'primary' : ''}" ${max || S.coins < c ? 'disabled' : ''}>${max ? 'Maxed' : c.toLocaleString()}</button></div>`;
  }).join('');
  $('#ups').querySelectorAll('button').forEach(b => b.onclick = () => buyUp(b.dataset.k, false));
}
function buyUp(key, quick){
    const u = UPS.find(x => x.k === key), c = cost(u);
    if (S.coins < c || S.up[u.k] >= TOP || show || buyWait) return;
    const wasEndless = endlessOf(S.biome);
    S.coins -= c; S.up[u.k]++; save(); renderShop(); renderQuick(); updateHud();
    if (!wasEndless && endlessOf(S.biome)) setTimeout(() => toast('Endless mode! No more levels: roll as far as you can for a high score.'), S.biome === 0 && !S.desertOpen ? 8500 : 4200);
    if (mastered() && !S.desertOpen){ S.desertOpen = true; save(); setTimeout(() => { toast('The Desert is open! Travel there from Upgrades.'); renderShop(); }, 4200); }
    if (S.up[u.k] % MAXLV === 0){   // finished a tier
      const nt = S.up[u.k]/MAXLV, rt = rockTier();
      const title = nt >= TIERS ? uname(u) + ' mastered' : uname(u) + ' reached Tier ' + TIER[nt].name;
      const lm = rt === lookNow ? null : rt === 5 ? 'Your boulder turned to gold' : rt === 4 ? 'Your boulder turned molten' : `Your boulder grew ${LOOKS[rt].name.toLowerCase()} crystals`;
      tone(500, 1000, .2, .15, 'triangle');
      const row = $('#ups').querySelector(`[data-k="${u.k}"]`).closest('.row'); row.classList.add('up');
      if (u.k === 'start' && phase === 'aim'){ rock.r = 10 + 2*L('start'); rock.area = Math.PI*rock.r*rock.r; }
      buyWait = true; setTimeout(() => { buyWait = false; if (phase === 'roll') return applyGear(); startShowcase(u.k, title, GEAR_MSG[u.k][gtier(u.k)], lm); if (show) show.quick = quick; }, 450);
    } else tone(500, 1000, .15, .12);
    if (u.k === 'start' && phase === 'aim'){ rock.r = 10 + 2*L('start'); rock.area = Math.PI*rock.r*rock.r; }
}
let buyWait = false;
// the three cheapest upgrades, one tap away on the launch screen (the picks hold still until the next run, so a double tap never buys the wrong one)
let quickKeys = [];
function pickQuick(){ quickKeys = UPS.filter(u => S.up[u.k] < TOP).sort((a, b) => cost(a) - cost(b)).slice(0, 3).map(u => u.k); renderQuick(); }
function renderQuick(){
  $('#quick').innerHTML = quickKeys.map(k => { const u = UPS.find(x => x.k === k), n = S.up[k], max = n >= TOP, c = max ? 0 : cost(u), t = tierOf(n), T0 = TIER[t], ok = !max && S.coins >= c;
    return `<button class="glass${ok ? ' ok' : ''}" data-k="${k}" style="--tc:${T0.col}" ${ok ? '' : 'disabled'}><b>${uname(u)}</b><span>Lv ${n}</span><i>${max ? 'Maxed' : fmtN(c)}</i></button>`; }).join('');
  $('#quick').querySelectorAll('button').forEach(b => b.onclick = () => buyUp(b.dataset.k, true));
}
function setQuick(on){ on = on && quickKeys.length > 0; setP('#quick', 'on', on); setP('#hint', 'on', on); }
function renderSettings(){
  renderWorlds();
  $('#sndSw').classList.toggle('on', S.sound); $('#shkSw').classList.toggle('on', S.shake); $('#shdSw').classList.toggle('on', S.shadows); $('#batSw').classList.toggle('on', !!S.saver);
  $('#verNow').textContent = 'Boulder Town ' + VERSION;
  $('#iosAdd').hidden = !(IOS && !STANDALONE && location.protocol.startsWith('http'));
  $('#records').innerHTML = `Biggest rock: <b style="color:var(--text)">${fmtM(S.best.size)}</b><br>Farthest roll: <b style="color:var(--text)">${fmtDist(S.best.dist)}</b><br>Best run: <b style="color:var(--text)">${S.best.coins.toLocaleString()} coins</b> · Runs: ${S.runs}` + WORLDS.map((w, i) => S.hi[i] ? `<br>High score, ${w.name}: <b style="color:var(--text)">${fmtDist(S.hi[i])}</b>` : '').join('') + (S.legend ? '<br><b style="color:var(--acc)">Legend: you reached the end of the world</b>' : '');
}
/* ---------- daily chest and challenges ----------
   A free chest once a day (bigger each day in a row, up to 7) and five challenges that change at midnight:
   three for a single run and two that add up all day.
   Targets and rewards follow your own records, so they stay a fair stretch as you get stronger. */
const today = () => { const d = new Date(); return d.getFullYear()*10000 + (d.getMonth() + 1)*100 + d.getDate(); };
const dayNo = k => Math.round(Date.UTC(k/10000|0, ((k/100|0)%100) - 1, k%100)/864e5);
const nice = n => { const p = Math.pow(10, Math.max(0, Math.floor(Math.log10(Math.max(1, n))) - 1)); return Math.max(1, Math.round(n/p)*p); };
const CH_T = {
  items: {txt:n => `Flatten ${n.toLocaleString()} things in one run`, tgt:() => nice(Math.max(40, (S.best.items || 80)*.75))},
  dist:  {txt:n => `Roll ${fmtDist(n)} in one run`,                   tgt:() => nice(Math.max(150, S.best.dist*.8))},
  coins: {txt:n => `Earn ${fmtN(n)} coins in one run`,                tgt:() => nice(Math.max(150, S.best.coins*.7))},
  size:  {txt:n => `Grow to ${fmtM(n)} across`,                       tgt:() => Math.max(3, Math.round(S.best.size*.85))},
  jump:  {txt:n => `Jump ${n} m high off a ramp`,                     tgt:R => 4 + (R()*5|0)},
  shock: {txt:n => `Flatten ${n} things with one landing`,            tgt:R => 4 + (R()*8|0)},
  gates: {txt:n => `Go through ${n} bonus signs in one run`,          tgt:() => S.best.dist > 1500 ? 3 : 2},
  combo: {txt:n => `Reach a ×${n} combo`,                             tgt:R => R() < .5 ? 2 : 2.5},
  // these add up over every run of the day
  people:{sum:1, txt:n => `Bowl over ${n} people today`,           tgt:() => dayT(.25, 20, 400)},
  trees: {sum:1, txt:n => `Knock down ${n} trees today`,           tgt:() => dayT(.2, 20, 300)},
  cars:  {sum:1, txt:n => `Crush ${n} cars and trucks today`,      tgt:() => dayT(.1, 8, 150)},
  cave:  {sum:1, txt:n => `Smash ${n} things in caves today`,      tgt:() => dayT(.3, 30, 400)},
  total: {sum:1, txt:n => `Roll ${fmtDist(n)} in total today`,      tgt:() => nice(Math.max(600, S.best.dist*3))},
  launch:{sum:1, txt:n => `Launch ${n} times today`,                tgt:R => 8 + (R()*3|0)*2},
};
const dayT = (k, lo, hi) => nice(Math.min(hi, Math.max(lo, (S.best.items || 80)*k)));
const farEnough = k => (k !== 'gates' && k !== 'cave') || S.best.dist >= 800;
function addTasks(ch, R, n, sum){
  const pool = Object.keys(CH_T).filter(k => !!CH_T[k].sum === sum && farEnough(k));
  while (n-- > 0){ const k = pool.splice(R()*pool.length|0, 1)[0]; ch.push({k, n:CH_T[k].tgt(R), p:0, done:false, got:false, rw:nice(rewardBase()*(.8 + R()*.4))}); }
}
const dadd = (k, n) => { const D = S.daily; if (D) for (const c of D.ch) if (c.k === k && !c.done) dprog(k, c.p + n); };
const fmtV = (k, v) => k === 'dist' || k === 'total' ? fmtDist(v) : k === 'size' || k === 'jump' ? fmtM(v) : k === 'combo' ? '×' + v : k === 'coins' || k === 'items' ? fmtN(v) : String(v);
const rewardBase = () => Math.max(120, S.best.coins*.3);
const chestAmt = st => nice(Math.max(150, S.best.coins*.4)*(1 + .25*(Math.min(7, st) - 1)));
function dailyEnsure(){
  const d = today(); if (S.daily && S.daily.day === d){ if (!S.daily.ch.some(c => CH_T[c.k].sum)){ addTasks(S.daily.ch, rng(d*7 + 14), 2, true); save(); } return; }
  const old = S.daily || {}, R = rng(d*7 + 13);
  const ch = []; addTasks(ch, R, 3, false); addTasks(ch, R, 2, true);
  S.daily = {day:d, ch, chestDay:old.chestDay || 0, streak:old.streak || 0};
  save(); updDot();
}
const nextStreak = () => { const D = S.daily; return D.chestDay && dayNo(D.day) - dayNo(D.chestDay) === 1 ? D.streak + 1 : 1; };
function updDot(){ const D = S.daily; $('#dayDot').hidden = !D || !(D.chestDay !== D.day || D.ch.some(c => c.done && !c.got)); }
function dprog(k, v){
  const D = S.daily; if (!D) return;
  for (const c of D.ch){
    if (c.k !== k || c.done || !(v > c.p)) continue;
    c.p = v;
    if (v >= c.n){ c.done = true; save(); updDot(); toast('Challenge done! Claim it in Daily');
      tone(660, 1320, .2, .14, 'triangle'); setTimeout(() => tone(880, 1760, .25, .12, 'triangle'), 120); }
  }
}
function renderDaily(){
  dailyEnsure(); const D = S.daily, can = D.chestDay !== D.day, st = can ? nextStreak() : D.streak;
  $('#dayCoins').textContent = fmtN(S.coins);
  $('#chestMsg').textContent = can ? `Day ${st} streak · +${fmtN(chestAmt(st))} coins` : `Opened. Come back tomorrow for day ${D.streak + 1}.`;
  $('#streak').innerHTML = Array.from({length:7}, (_, i) => `<i class="${i < Math.min(7, can ? st - 1 : D.streak) ? 'on' : ''}"></i>`).join('');
  $('#chestGo').disabled = !can; $('#chestGo').classList.toggle('primary', can); $('#chestGo').textContent = can ? 'Open' : 'Opened';
  $('#chs').innerHTML = D.ch.map((c, i) => `<div class="row ${c.got ? 'claimed' : c.done ? 'done' : ''}"><div class="grow"><b>${CH_T[c.k].txt(c.n)}</b>
    <div class="mute">${c.got ? 'Claimed' : c.done ? 'Done!' : (CH_T[c.k].sum ? 'So far: ' : 'Best today: ') + fmtV(c.k, Math.round(c.p*10)/10)} · +${fmtN(c.rw)} coins</div>
    <div class="bar"><i style="width:${Math.min(100, c.p/c.n*100)}%"></i></div></div>
    <button data-i="${i}" class="${c.done && !c.got ? 'primary' : ''}" ${c.done && !c.got ? '' : 'disabled'}>${c.got ? 'Claimed' : 'Claim'}</button></div>`).join('');
  $('#chs').querySelectorAll('button').forEach(b => b.onclick = () => {
    const c = D.ch[+b.dataset.i]; if (!c.done || c.got) return;
    c.got = true; S.coins += c.rw; save(); updateHud(); updDot(); renderDaily(); toast('+' + c.rw.toLocaleString() + ' coins');
    tone(900, 1800, .15, .12, 'sine'); setTimeout(() => tone(1200, 2400, .2, .1, 'sine'), 90);
  });
  const now = new Date(), mid = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1), m = Math.max(1, Math.round((mid - now)/6e4));
  $('#dayNext').textContent = `New challenges in ${m >= 60 ? (m/60|0) + 'h ' : ''}${m%60}m`;
}
$('#chestGo').onclick = () => {
  const D = S.daily; if (!D || D.chestDay === D.day) return;
  const st = nextStreak(), amt = chestAmt(st);
  D.chestDay = D.day; D.streak = st; save(); $('#chestGo').disabled = true;
  $('#chest').classList.remove('shake'); void $('#chest').offsetWidth; $('#chest').classList.add('shake');
  tone(300, 600, .15, .12, 'triangle'); setTimeout(() => tone(400, 800, .15, .12, 'triangle'), 200); setTimeout(() => tone(500, 1000, .15, .12, 'triangle'), 400);
  setTimeout(() => { S.coins += amt; save(); updateHud(); updDot(); renderDaily(); toast('+' + amt.toLocaleString() + ' coins');
    tone(700, 1400, .3, .15, 'triangle'); setTimeout(() => tone(1050, 2100, .4, .12, 'triangle'), 120); }, 700);
};
$('#dayBtn').onclick = () => showSheet('#dailySheet');
$('#dayClose').onclick = () => { hideSheets(); if (phase === 'over') newRun(); };
const closeHelp = () => { S.seenHelp = true; save(); hideSheets(); };
$('#helpGo').onclick = closeHelp; $('#helpClose').onclick = closeHelp;
$('#helpBtn').onclick = () => showSheet('#helpSheet');
$('#shopBtn').onclick = () => showSheet('#shopSheet');
$('#setBtn').onclick = () => showSheet('#setSheet');
$('#endShop').onclick = () => showSheet('#shopSheet');
$('#again').onclick = newRun;
$('#worldGo').onclick = () => travel(S.biome === 1 ? 0 : 1);
if (mastered() && !S.desertOpen){ S.desertOpen = true; save(); }
$('#shopClose').onclick = () => { hideSheets(); if (phase === 'over') newRun(); };
$('#setClose').onclick = () => { hideSheets(); if (phase === 'over') newRun(); };
$('#sndSw').onclick = () => { S.sound = !S.sound; save(); renderSettings(); };
$('#shkSw').onclick = () => { S.shake = !S.shake; save(); renderSettings(); };
$('#batSw').onclick = () => { S.saver = !S.saver; save(); applyPixels(); resize(); const n = S.saver ? 1024 : 2048; sun.shadow.mapSize.set(n, n); if (sun.shadow.map){ sun.shadow.map.dispose(); sun.shadow.map = null; } renderSettings(); };
$('#shdSw').onclick = () => { S.shadows = !S.shadows; save(); applyShadows(); renderSettings(); };
$('#reset').onclick = () => { if (confirm('Clear all coins, upgrades and records? This cannot be undone.')){ const k = S.sound; S = JSON.parse(JSON.stringify(DEF)); S.sound = k; S.upB = {0:S.up}; S.coinsB = {}; S.hi = {}; S.lvs = {}; ZONES = ZONES_GREEN; save(); buildTrail(); applyRockLook(); applyGear(); renderSettings(); newRun(); toast('Progress cleared'); } };
let tt; function toast(m){ const t = $('#toast'); t.textContent = m; t.classList.add('show'); clearTimeout(tt); tt = setTimeout(() => t.classList.remove('show'), 2000); }

/* ---------- self-update from GitHub releases ---------- */
const verParts = v => String(v).replace(/^v/, '').split('.').map(n => parseInt(n) || 0);
const newer = (a, b) => { const x = verParts(a), y = verParts(b); for (let i = 0; i < Math.max(x.length, y.length); i++){ if ((x[i]||0) !== (y[i]||0)) return (x[i]||0) > (y[i]||0); } return false; };
let upd = null;
const APP = window.Android && Android.update ? Android : null;   // set inside the Android app
// called by the Android app while it downloads and installs an update
let updBusy = false;
const updLabel = t => document.querySelectorAll('.updGo').forEach(b => b.textContent = t);
window.updateProgress = p => { updLabel(p >= 100 ? 'Installing…' : `Downloading ${p}%`); $('#verMsg').textContent = p >= 100 ? 'Downloaded. Tap Update when your phone asks.' : `Downloading ${p}%`; };
window.updateNeedsPermission = () => { $('#verMsg').textContent = 'Turn on "Allow from this source" for Boulder Town, then come back. The update will continue.'; };
window.updateInstalling = () => { updLabel('Installing…'); };
window.updateFailed = msg => { updBusy = false; updLabel('Update'); $('#verMsg').textContent = (msg || 'The download did not finish.') + ' Try again, or use Download in browser.'; toast('Update failed'); $('#updWeb').hidden = false; };
async function checkUpdate(force){
  let last = 0; try { last = +localStorage.getItem('btUpdChecked') || 0; } catch(e){}
  if (!force && Date.now() - last < 4*36e5) return;
  if (force) $('#verMsg').textContent = 'Checking…';
  try {
    const r = await fetch(`https://api.github.com/repos/${REPO}/releases/latest`, {cache:'no-store'});
    if (!r.ok) throw 0;
    const rel = await r.json();
    try { localStorage.setItem('btUpdChecked', Date.now()); } catch(e){}
    if (newer(rel.tag_name, VERSION)){
      const a = (rel.assets || []).find(x => APP ? /\.apk$/i.test(x.name) : /\.html?$/i.test(x.name));
      if (APP && !a) throw 0;
      upd = {tag:rel.tag_name, notes:(rel.name || '').replace(/^v[\d.]+\s*-\s*/, ''), url:a && a.browser_download_url};
      document.querySelectorAll('.updTxt').forEach(e => e.textContent = `${upd.tag}: ${upd.notes}`);
      $('#updEnd').hidden = $('#updSet').hidden = false;
      $('#verMsg').textContent = `${upd.tag} is ready.`;
    } else $('#verMsg').textContent = force ? 'You have the latest version.' : 'Updates come from GitHub automatically.';
  } catch(e){ if (force) $('#verMsg').textContent = 'Could not reach GitHub. Try again later.'; }
}
document.querySelectorAll('.updGo').forEach(b => b.onclick = () => {
  if (!upd) return;
  if (APP){ if (upd.url && !updBusy){ updBusy = true; APP.update(upd.url); updLabel('Starting…'); $('#verMsg').textContent = 'Starting the download…'; } }
  else if (location.protocol.startsWith('http')) location.replace(location.pathname + '?v=' + encodeURIComponent(upd.tag));
  else if (upd.url) location.href = upd.url;
});
$('#verCheck').onclick = () => checkUpdate(true);
$('#updWebBtn').onclick = () => { location.href = `https://github.com/${REPO}/releases/latest`; };
setTimeout(() => checkUpdate(false), 2500);

/* ---------- loop ---------- */
let last = performance.now();
function frame(t){
  // never draw faster than needed: 60 a second (30 on Battery saver), and only 15 while a menu covers a still screen
  const menu = !show && phase !== 'roll' && document.querySelector('.sheet.show');
  const gap = 1000/(menu ? 15 : S.saver ? 30 : 60);
  if (t - last < gap - 6){ requestAnimationFrame(frame); return; }
  const dt = Math.min(1/30, (t - last)/1000); last = t;
  step(dt); render(dt);
  requestAnimationFrame(frame);
}
applyShadows();
newRun();
if (!S.seenHelp){ if (S.runs > 0){ S.seenHelp = true; save(); } else showSheet('#helpSheet'); }
updDot();
requestAnimationFrame(frame);
