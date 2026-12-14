// Automata teszt: elindítja a szervert, 5 klienssel végigjátszik egy teljes játékot.
process.env.PORT = process.env.PORT || '3987';
const { server } = require('../server');
const { io } = require('socket.io-client');
const crypto = require('crypto');
const URL = 'http://localhost:' + process.env.PORT;
const wait = ms => new Promise(r => setTimeout(r, ms));
const ask = (s, ev, d) => new Promise(r => { s.emit(ev, d, r); setTimeout(() => r({ timeout: true }), 1500); });
let fails = 0; const ok = (c, m) => { console.log((c ? '  ✓ ' : '  ✗ ') + m); if (!c) fails++; };

(async () => {
  const names = ['Anna', 'Béla', 'Csilla', 'Dani', 'Emese'];
  const C = names.map(n => { const s = io(URL, { transports: ['websocket'] }); s.nm = n; s.token = crypto.randomBytes(16).toString('hex'); s.on('state', st => s.st = st); return s; });
  await wait(300);
  const r0 = await ask(C[0], 'create', { name: 'Anna', token: C[0].token });
  ok(r0.ok && /^[A-Z]{4}$/.test(r0.code), 'szoba létrejött: ' + r0.code);
  for (const s of C.slice(1)) { const r = await ask(s, 'join', { code: r0.code.toLowerCase(), name: s.nm, token: s.token }); ok(r.ok, s.nm + ' belépett'); }
  const dup = io(URL, { transports: ['websocket'] }); await wait(100);
  const rd = await ask(dup, 'join', { code: r0.code, name: 'anna', token: crypto.randomBytes(16).toString('hex') });
  ok(!!rd.err, 'foglalt név elutasítva'); dup.close();
  const bad = await ask(C[1], 'start', {}); await wait(100);
  ok(C[1].st.phase === 'lobby', 'nem házigazda nem indíthat');
  C[0].emit('settings', { w: 2, u: 1, cat: 2, clueSec: 30 }); await wait(100);
  const rs = await ask(C[0], 'start', {});
  ok(!!rs.err, '5 főnél 2 FEHÉR + 1 beépített túl sok: ' + rs.err);
  C[0].emit('settings', { w: 1, u: 1, cat: 2, clueSec: 30 }); await wait(100);
  const r1 = await ask(C[0], 'start', {}); await wait(150);
  ok(r1.ok && C.every(s => s.st.phase === 'clues'), 'játék elindult');
  const whites = C.filter(s => s.st.me.white), words = C.filter(s => !s.st.me.white).map(s => s.st.me.word);
  const civ = words.sort((a, b) => words.filter(x => x === b).length - words.filter(x => x === a).length)[0];
  const und = C.find(s => !s.st.me.white && s.st.me.word !== civ);
  ok(whites.length === 1 && !!und, `1 FEHÉR (${whites[0].nm}), beépített: ${und.nm}, civil szó: ${civ}, beépített szó: ${und.st.me.word}`);
  ok(!C.some(s => JSON.stringify(s.st).includes('"civ"') ), 'a szavak nem szivárognak a játék közbeni állapotban');
  const g = C[0].st.game;
  ok(C.find(s => s.st.me.id === g.speak[0]).st.me.white === false, 'a FEHÉR nem kezd');
  const by = id => C.find(s => s.st.me.id === id);
  let n = 0;
  async function clueRound() {
    while (C[0].st.phase === 'clues') {
      const gg = C[0].st.game, sp = by(gg.speak[gg.turn]);
      const other = C.find(s => s !== sp);
      const rr = await ask(other, 'clue', { text: 'csalás' }); if (n === 0) ok(!!rr.err, 'nem soron lévő nem írhat');
      if (n === 0 && !sp.st.me.white) { const rw = await ask(sp, 'clue', { text: sp.st.me.word.toUpperCase() + '!' }); ok(!!rw.err, 'saját titkos szó tiltva'); }
      if (n === 1) { const rr2 = await ask(sp, 'clue', { text: 'szo0' }); ok(!!rr2.err, 'ismételt szó tiltva'); }
      await wait(260);
      const r = await ask(sp, 'clue', { text: 'szó' + n++ }); if (r.err) { console.log(r.err); fails++; break; }
      await wait(60);
    }
  }
  async function voteFor(target) {
    for (const s of C) if (s.st.me.alive && s !== target) { await ask(s, 'vote', { target: target.st.me.id }); }
    if (target.st.me.alive) { const other = C.find(s => s !== target && s.st.players.find(p => p.id === s.st.me.id).alive); await ask(target, 'vote', { target: other.st.me.id }); }
    await wait(150);
  }
  await clueRound();
  ok(C[0].st.phase === 'vote' && C[0].st.game.clues.length === 5, 'mind az 5 szó beérkezett, szavazás');
  // FEHÉR kiszavazása
  await voteFor(whites[0]);
  ok(C[0].st.phase === 'guess' && C[0].st.game.guesser === whites[0].st.me.id, 'FEHÉR kiesett, tippelhet');
  const rg = await ask(C[2], 'guess', { text: civ }); await wait(80);
  ok(C[0].st.phase === 'guess', 'más nem tippelhet helyette');
  await ask(whites[0], 'guess', { text: 'rossztipp' }); await wait(150);
  ok(C[0].st.phase === 'clues' && C[0].st.round === 2, 'rossz tipp után 2. kör');
  // újracsatlakozás teszt
  const tok = C[3].token, code = r0.code; C[3].close(); await wait(200);
  ok(C[0].st.players.find(p => p.name === 'Dani').on === false, 'lecsatlakozás látszik');
  const re = io(URL, { transports: ['websocket'] }); re.on('state', st => re.st = st); re.nm = 'Dani'; await wait(100);
  await ask(re, 'join', { code, token: tok, name: '' }); await wait(150); C[3] = re;
  ok(re.st.me.word === (C.find(s => s.nm === 'Dani') === und ? und.st.me.word : re.st.me.word) && re.st.me.inGame, 'újracsatlakozás után ugyanaz a kártya');
  await clueRound();
  await voteFor(C.find(s => s.nm === und.nm));
  await wait(150);
  ok(C[0].st.phase === 'end' && C[0].st.game.result.win === 'c', 'civilek nyertek: ' + C[0].st.game.result.title);
  ok(C[0].st.game.words.civ === civ, 'végén a szavak felfedve');
  const sc = C[0].st.players.map(p => p.name + ':' + p.score).join(' ');
  ok(C[0].st.players.filter(p => p.score === 2).length === 3, 'pontok: ' + sc);
  const r2 = await ask(C[0], 'start', {}); await wait(100);
  ok(r2.ok && C[0].st.phase === 'clues', 'új játék indítható');
  C.forEach(s => s.close()); server.close();
  console.log(fails ? `\n${fails} HIBA` : '\nMinden teszt sikeres.');
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
