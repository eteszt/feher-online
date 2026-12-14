'use strict';
// FEHÉR – online társasjáték szerver (Node.js + Socket.IO)
const express = require('express');
const http = require('http');
const path = require('path');
const crypto = require('crypto');
const { Server } = require('socket.io');
const { CATS, pairsOf } = require('./words');

const PORT = process.env.PORT || 3000;
const MAX_PLAYERS = 20;
const DISCONNECTED_TURN_SEC = 20;   // ennyi után ugorjuk át a lecsatlakozott játékos körét
const GUESS_SEC = 60;               // ennyi ideje van a kiesett FEHÉR-nek tippelni
const HOST_HANDOVER_SEC = 30;       // ennyi után adjuk át a házigazda szerepet, ha lecsatlakozott
const ROOM_IDLE_MIN = 30;           // üres szobák törlése ennyi perc után

const app = express();
app.disable('x-powered-by');
app.use(express.static(path.join(__dirname, 'public'), { maxAge: '1h' }));
app.get('/health', (_q, r) => r.type('text').send('ok'));
app.get(/^\/[A-Za-z]{4}$/, (_q, r) => r.sendFile(path.join(__dirname, 'public', 'index.html')));

const server = http.createServer(app);
const io = new Server(server, { pingInterval: 15000, pingTimeout: 20000, maxHttpBufferSize: 1e4 });

/* ---------- segédek ---------- */
const rooms = new Map();
const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
const rid = () => crypto.randomBytes(8).toString('hex');
const rint = n => crypto.randomInt(n);
const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = rint(i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const norm = s => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
const clean = (s, n) => String(s ?? '').replace(/[\u0000-\u001f\u007f​-‏‪-‮⁦-⁩]/g, '').replace(/\s+/g, ' ').trim().slice(0, n);
const maxImp = n => Math.floor((n - 1) / 2);
const ROLE = { c: 'civil', u: 'beépített', w: 'FEHÉR' };

function newCode() {
  let c;
  do { c = Array.from({ length: 4 }, () => LETTERS[rint(LETTERS.length)]).join(''); } while (rooms.has(c));
  return c;
}
function mkRoom() {
  const r = { code: newCode(), host: null, players: [], phase: 'lobby', settings: { w: 1, u: 0, cat: 0, clueSec: 45 },
    round: 0, g: null, chat: [], timer: null, deadline: 0, hostTimer: null, emptySince: 0 };
  rooms.set(r.code, r);
  return r;
}
const P = (r, id) => r.players.find(p => p.id === id);
function sys(r, text) { r.chat.push({ sys: true, text, t: Date.now() }); if (r.chat.length > 120) r.chat.splice(0, r.chat.length - 120); }
function clearTimer(r) { clearTimeout(r.timer); r.timer = null; r.deadline = 0; }

/* ---------- állapot kiküldése (mindenkinek a saját nézete) ---------- */
function view(r, me) {
  const g = r.g, end = r.phase === 'end';
  const myWord = g && me.inGame && me.role !== 'w' ? (me.role === 'u' ? g.und : g.civ) : null;
  return {
    code: r.code, phase: r.phase, round: r.round, now: Date.now(), cats: CATS, settings: r.settings,
    me: { id: me.id, host: r.host === me.id, inGame: !!me.inGame, alive: !!me.alive, white: !!(me.inGame && me.role === 'w'), word: myWord },
    players: r.players.map(p => ({
      id: p.id, name: p.name, on: p.on, host: r.host === p.id, inGame: !!p.inGame, alive: !!p.alive, score: p.score,
      role: p.inGame && (end || !p.alive) ? p.role : null,
      voted: r.phase === 'vote' && p.alive && !!p.vote
    })),
    game: g ? {
      seats: g.seats, speak: g.speak, turn: g.turn, clues: g.clues, cands: g.cands, revote: g.revote,
      guesser: g.guesser, deadline: r.deadline, myVote: me.vote || null, result: g.result,
      words: end ? { civ: g.civ, und: g.hasU ? g.und : null } : null
    } : null,
    chat: r.chat.slice(-80)
  };
}
function push(r) {
  for (const p of r.players) if (p.sock) io.to(p.sock).emit('state', view(r, p));
}

/* ---------- játékmenet ---------- */
function startGame(r) {
  const ps = r.players.filter(p => p.on);
  const n = ps.length;
  if (n < 3) return 'Legalább 3 csatlakozott játékos kell (a legjobb 5–10 fővel).';
  const { w, u, cat } = r.settings;
  if (w + u > maxImp(n)) return `${n} játékosnál legfeljebb ${maxImp(n)} FEHÉR és beépített lehet összesen.`;
  const pairs = pairsOf(cat);
  const pair = pairs[rint(pairs.length)];
  const flip = rint(2) === 1;
  r.players.forEach(p => { p.inGame = false; p.alive = false; p.role = null; p.vote = null; });
  const mix = shuffle([...ps]);
  mix.forEach((p, i) => { p.inGame = true; p.alive = true; p.role = i < w ? 'w' : i < w + u ? 'u' : 'c'; });
  const seats = ps.map(p => p.id); // csatlakozási sorrend = ülésrend
  const okStart = seats.filter(id => P(r, id).role !== 'w');
  r.g = { civ: flip ? pair[1] : pair[0], und: flip ? pair[0] : pair[1], hasU: u > 0, seats,
    startId: okStart[rint(okStart.length)], speak: [], turn: 0, clues: [], used: new Set(),
    cands: [], revote: false, guesser: null, result: null };
  r.round = 1;
  sys(r, `Új játék indult ${n} játékossal. Témakör: ${CATS[cat]}.`);
  beginClues(r);
  return null;
}

function aliveSeats(r) { return r.g.seats.filter(id => { const p = P(r, id); return p && p.alive; }); }

function beginClues(r) {
  const g = r.g;
  r.phase = 'clues';
  g.revote = false; g.cands = []; g.guesser = null;
  r.players.forEach(p => { p.vote = null; });
  // a kezdő marad, ha él; ha kiesett, a következő élő játékos kezd
  const seats = g.seats;
  let si = seats.indexOf(g.startId);
  for (let k = 0; k < seats.length; k++) {
    const p = P(r, seats[(si + k) % seats.length]);
    if (p && p.alive) { si = (si + k) % seats.length; break; }
  }
  g.startId = seats[si];
  g.speak = [];
  for (let k = 0; k < seats.length; k++) { const id = seats[(si + k) % seats.length]; const p = P(r, id); if (p && p.alive) g.speak.push(id); }
  g.turn = 0;
  armTurn(r);
}

function armTurn(r) {
  clearTimer(r);
  const g = r.g;
  if (g.turn >= g.speak.length) return beginVote(r);
  const id = g.speak[g.turn];
  const p = P(r, id);
  let sec = r.settings.clueSec;
  if (!p || !p.on) sec = sec ? Math.min(sec, DISCONNECTED_TURN_SEC) : DISCONNECTED_TURN_SEC;
  if (sec) {
    r.deadline = Date.now() + sec * 1000;
    r.timer = setTimeout(() => { if (r.phase === 'clues' && r.g === g && g.speak[g.turn] === id) { addClue(r, id, null); push(r); } }, sec * 1000);
  }
}

function addClue(r, id, text) {
  const g = r.g;
  g.clues.push({ id, round: r.round, text });
  if (text) g.used.add(norm(text));
  else { const p = P(r, id); sys(r, `${p ? p.name : 'Valaki'} kimaradt ebből a körből.`); }
  g.turn++;
  armTurn(r);
}

function beginVote(r) {
  clearTimer(r);
  r.phase = 'vote';
  r.g.cands = aliveSeats(r);
  r.g.revote = false;
  r.players.forEach(p => { p.vote = null; });
  sys(r, `${r.round}. kör: mindenki mondott szót. Beszéljétek meg, aztán szavazzatok!`);
}

function tryTally(r, force) {
  const g = r.g;
  if (r.phase !== 'vote') return;
  const voters = r.players.filter(p => p.alive);
  if (!force && voters.some(p => p.on && !p.vote)) return;
  const count = {};
  voters.forEach(p => { if (p.vote && g.cands.includes(p.vote)) count[p.vote] = (count[p.vote] || 0) + 1; });
  const list = voters.filter(p => p.vote).map(p => `${p.name} → ${P(r, p.vote)?.name ?? '?'}`).join(', ');
  if (list) sys(r, `Szavazatok: ${list}.`);
  const max = Math.max(0, ...Object.values(count));
  if (!max) { sys(r, 'Senki nem szavazott, ebben a körben senki nem esik ki.'); return nextRound(r); }
  const top = Object.keys(count).filter(id => count[id] === max);
  if (top.length === 1) return eliminate(r, top[0]);
  if (!g.revote) {
    g.revote = true; g.cands = top;
    r.players.forEach(p => { p.vote = null; });
    sys(r, `Döntetlen: ${top.map(id => P(r, id).name).join(' és ')}. Újraszavazás csak köztük.`);
    return;
  }
  sys(r, 'Ismét döntetlen, ebben a körben senki nem esik ki.');
  nextRound(r);
}

function eliminate(r, id) {
  const p = P(r, id), g = r.g;
  p.alive = false;
  sys(r, `${p.name} kiesett. Szerepe: ${ROLE[p.role]}.`);
  if (p.role === 'w') {
    r.phase = 'guess'; g.guesser = id; clearTimer(r);
    r.deadline = Date.now() + GUESS_SEC * 1000;
    r.timer = setTimeout(() => { if (r.phase === 'guess' && g.guesser === id) { sys(r, `${p.name} nem tippelt időben.`); g.guesser = null; checkEnd(r); push(r); } }, GUESS_SEC * 1000);
    sys(r, `${p.name} a FEHÉR volt, most egyszer tippelhet a titkos szóra.`);
    return;
  }
  checkEnd(r);
}

function checkEnd(r) {
  const alive = r.players.filter(p => p.alive);
  const imp = alive.filter(p => p.role !== 'c').length;
  const civ = alive.length - imp;
  if (imp === 0) return finish(r, 'c', 'Minden FEHÉR és beépített kiesett.');
  if (civ <= 1) return finish(r, 'i', 'Már csak egy civil maradt.');
  nextRound(r);
}
function nextRound(r) { r.round++; beginClues(r); }

function finish(r, win, text) {
  clearTimer(r);
  r.phase = 'end';
  if (win) r.players.forEach(p => {
    if (!p.inGame) return;
    if (win === 'c' && p.role === 'c') p.score += 2;
    if (win === 'i' && p.role === 'u') p.score += 10;
    if ((win === 'i' || win === 'w') && p.role === 'w') p.score += 6;
  });
  const title = !win ? 'A játékot a házigazda lezárta' : win === 'c' ? 'A civilek nyertek' : win === 'w' ? 'A FEHÉR nyert' : (r.g.hasU ? 'A FEHÉR és a beépítettek nyertek' : 'A FEHÉR nyert');
  r.g.result = { win, title, text };
  sys(r, `${title}. A civilek szava: ${r.g.civ}${r.g.hasU ? `, a beépítetteké: ${r.g.und}` : ''}.`);
}

/* ---------- kapcsolatok ---------- */
function setHost(r) {
  const cur = P(r, r.host);
  if (cur && cur.on) return;
  const next = r.players.find(p => p.on) || (!cur && r.players[0]);
  if (next && next.id !== r.host) { r.host = next.id; sys(r, `Az új házigazda: ${next.name}.`); }
}

io.on('connection', socket => {
  let room = null, me = null;
  let lastMsg = 0;
  const limited = () => { const t = Date.now(); if (t - lastMsg < 250) return true; lastMsg = t; return false; };
  const fail = (ack, msg) => { if (typeof ack === 'function') ack({ err: msg }); };
  const okToken = t => typeof t === 'string' && /^[a-f0-9]{16,64}$/.test(t);

  function bind(r, p) {
    if (p.sock && p.sock !== socket.id) {
      const old = io.sockets.sockets.get(p.sock);
      if (old) { old.emit('bye', 'Ezzel a névvel egy másik ablakban léptél be.'); old.disconnect(true); }
    }
    room = r; me = p; p.sock = socket.id; p.on = true;
    r.emptySince = 0;
    socket.join(r.code);
    if (!r.host) r.host = p.id;
    clearTimeout(r.hostTimer);
    setHost(r);
  }

  socket.on('create', (d, ack) => {
    if (limited() || me) return;
    const name = clean(d && d.name, 20);
    if (!name) return fail(ack, 'Adj meg egy nevet.');
    if (!okToken(d.token)) return fail(ack, 'Hibás kérés, frissítsd az oldalt.');
    const r = mkRoom();
    const p = { id: rid(), token: d.token, name, on: false, sock: null, score: 0 };
    r.players.push(p); r.host = p.id;
    bind(r, p);
    sys(r, `${name} létrehozta a szobát.`);
    if (typeof ack === 'function') ack({ ok: true, code: r.code });
    push(r);
  });

  socket.on('join', (d, ack) => {
    if (limited() || me) return;
    const r = rooms.get(String(d && d.code || '').toUpperCase().trim());
    if (!r) return fail(ack, 'Nincs ilyen szoba. Ellenőrizd a kódot.');
    if (!okToken(d.token)) return fail(ack, 'Hibás kérés, frissítsd az oldalt.');
    let p = r.players.find(x => x.token === d.token);
    if (!p) {
      const name = clean(d.name, 20);
      if (!name) return fail(ack, 'Adj meg egy nevet.');
      if (r.players.length >= MAX_PLAYERS) return fail(ack, `A szoba megtelt (legfeljebb ${MAX_PLAYERS} fő).`);
      if (r.players.some(x => norm(x.name) === norm(name))) return fail(ack, 'Ez a név már foglalt ebben a szobában. Válassz másikat.');
      p = { id: rid(), token: d.token, name, on: false, sock: null, score: 0 };
      r.players.push(p);
      sys(r, r.phase === 'lobby' || r.phase === 'end' ? `${name} csatlakozott.` : `${name} csatlakozott, a következő játéktól játszik.`);
    } else if (!p.on) sys(r, `${p.name} visszatért.`);
    bind(r, p);
    if (typeof ack === 'function') ack({ ok: true, code: r.code });
    push(r);
  });

  const isHost = () => room && me && room.host === me.id;

  socket.on('settings', d => {
    if (!isHost() || !(room.phase === 'lobby' || room.phase === 'end') || !d) return;
    const s = room.settings;
    const int = (v, lo, hi, def) => { v = Number(v); return Number.isInteger(v) ? Math.max(lo, Math.min(hi, v)) : def; };
    s.w = int(d.w, 1, 3, s.w); s.u = int(d.u, 0, 3, s.u);
    s.cat = int(d.cat, 0, CATS.length - 1, s.cat);
    s.clueSec = [0, 30, 45, 60, 90].includes(Number(d.clueSec)) ? Number(d.clueSec) : s.clueSec;
    push(room);
  });

  socket.on('start', (_d, ack) => {
    if (!isHost()) return fail(ack, 'Csak a házigazda indíthat játékot.');
    if (!(room.phase === 'lobby' || room.phase === 'end')) return fail(ack, 'Már folyik egy játék.');
    const err = startGame(room);
    if (err) return fail(ack, err);
    if (typeof ack === 'function') ack({ ok: true });
    push(room);
  });

  socket.on('clue', (d, ack) => {
    if (!room || room.phase !== 'clues') return fail(ack, 'Most nem lehet szót írni.');
    if (limited()) return fail(ack, 'Kicsit lassabban!');
    const g = room.g;
    if (g.speak[g.turn] !== me.id) return fail(ack, 'Most nem te következel.');
    const text = clean(d && d.text, 30);
    if (!text) return fail(ack, 'Írj be egy szót.');
    const n = norm(text);
    if (!n) return fail(ack, 'Betűket is írj bele.');
    if (me.role !== 'w') {
      const w = norm(me.role === 'u' ? g.und : g.civ);
      if (n.includes(w) || (n.length >= 4 && w.includes(n))) return fail(ack, 'Ez túl közel van a titkos szóhoz. Mondj valami mást!');
    }
    if (g.used.has(n)) return fail(ack, 'Ezt a szót már valaki mondta. Válassz másikat.');
    addClue(room, me.id, text);
    if (typeof ack === 'function') ack({ ok: true });
    push(room);
  });

  socket.on('vote', (d, ack) => {
    if (!room || room.phase !== 'vote' || !me.alive) return;
    const t = String(d && d.target || '');
    if (t === me.id) return fail(ack, 'Magadra nem szavazhatsz.');
    if (!room.g.cands.includes(t)) return fail(ack, 'Rá most nem lehet szavazni.');
    me.vote = t;
    if (typeof ack === 'function') ack({ ok: true });
    tryTally(room, false);
    push(room);
  });

  socket.on('guess', (d, ack) => {
    if (!room || room.phase !== 'guess' || room.g.guesser !== me.id || limited()) return;
    const text = clean(d && d.text, 40);
    if (!text) return fail(ack, 'Írd be a tippedet.');
    const g = room.g;
    clearTimer(room);
    g.guesser = null;
    if (norm(text) === norm(g.civ)) {
      sys(room, `${me.name} tippje: „${text}”. Talált!`);
      finish(room, 'w', `${me.name} kitalálta a titkos szót.`);
    } else {
      sys(room, `${me.name} tippje: „${text}”. Nem talált.`);
      checkEnd(room);
    }
    if (typeof ack === 'function') ack({ ok: true });
    push(room);
  });

  socket.on('chat', d => {
    if (!room || limited()) return;
    const text = clean(d && d.text, 200);
    if (!text) return;
    room.chat.push({ id: me.id, name: me.name, text, t: Date.now() });
    if (room.chat.length > 120) room.chat.splice(0, room.chat.length - 120);
    push(room);
  });

  socket.on('host', d => {
    if (!isHost() || !d) return;
    const r = room, a = d.action;
    if (a === 'skip' && r.phase === 'clues') { addClue(r, r.g.speak[r.g.turn], null); }
    else if (a === 'closeVote' && r.phase === 'vote') { tryTally(r, true); }
    else if (a === 'skipGuess' && r.phase === 'guess') { clearTimer(r); sys(r, 'A házigazda kihagyta a tippet.'); r.g.guesser = null; checkEnd(r); }
    else if (a === 'abort' && ['clues', 'vote', 'guess'].includes(r.phase)) { finish(r, null, 'A játékot pontozás nélkül lezártátok.'); }
    else if (a === 'lobby' && r.phase === 'end') { r.phase = 'lobby'; }
    else if (a === 'kick' && (r.phase === 'lobby' || r.phase === 'end')) {
      const p = P(r, d.id);
      if (!p || p.id === me.id) return;
      r.players = r.players.filter(x => x !== p);
      const s = p.sock && io.sockets.sockets.get(p.sock);
      if (s) { s.emit('bye', 'A házigazda eltávolított a szobából.'); s.disconnect(true); }
      sys(r, `${p.name} el lett távolítva.`);
    }
    else if (a === 'resetScores' && (r.phase === 'lobby' || r.phase === 'end')) { r.players.forEach(p => { p.score = 0; }); sys(r, 'A pontok nullázva.'); }
    else return;
    push(r);
  });

  socket.on('leave', () => {
    if (!room) return;
    const r = room, p = me;
    if (r.phase === 'lobby' || r.phase === 'end' || !p.inGame) { r.players = r.players.filter(x => x !== p); sys(r, `${p.name} kilépett.`); if (r.host === p.id) { r.host = null; setHost(r); } }
    socket.disconnect(true);
  });

  socket.on('disconnect', () => {
    if (!room || !me || me.sock !== socket.id) return;
    const r = room, p = me;
    p.on = false; p.sock = null;
    if (r.players.includes(p)) sys(r, `${p.name} lecsatlakozott.`);
    if (!r.players.some(x => x.on)) r.emptySince = Date.now();
    if (r.host === p.id) {
      clearTimeout(r.hostTimer);
      r.hostTimer = setTimeout(() => { setHost(r); push(r); }, HOST_HANDOVER_SEC * 1000);
    }
    if (r.phase === 'clues' && r.g.speak[r.g.turn] === p.id) armTurn(r);
    if (r.phase === 'vote') tryTally(r, false);
    push(r);
  });
});

// üres szobák takarítása
setInterval(() => {
  const limit = Date.now() - ROOM_IDLE_MIN * 60000;
  for (const [code, r] of rooms) if (r.emptySince && r.emptySince < limit) { clearTimer(r); clearTimeout(r.hostTimer); rooms.delete(code); }
}, 60000).unref();

server.listen(PORT, () => console.log(`FEHÉR szerver fut: http://localhost:${PORT}`));
module.exports = { server, rooms };
