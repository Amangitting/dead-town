/**
 * Runs the story (see story.js). Each act is one goal with several routes; all open routes run side
 * by side and the team picks by doing. The first route to finish completes the act. Every match the
 * director re-rolls the setup (where fuel and the battery are, which hiding place holds each clue,
 * which breakers are live, where Mara is, the dial order, which escape routes are open, the night's
 * twist), so the same story plays out differently each time. Host only; clients get snapshot().
 */
import { ACTS, TWISTS, CLUES } from './story.js';
import { locate } from './buildings.js';
import { feetOf } from './nav.js';

export const MISSIONS = ACTS;

const HOLD_RANGE = 2.4;
const SEARCH_SECS = 2;
const WRONG_SECS = 0.8;            // how long a wrong box/dial must be held before it goes off
const ALARM_ZOMBIES = 6;

/** Plain 'how to' tips per step type, shown under the mission line. */
const HOW = {
  search: 'Go to a yellow SEARCH marker and hold E (or the ✋ button) until the bar fills. Not every spot has it.',
  goto: 'Walk to the yellow marker. Press N for the map.',
  reach: 'Walk into the marked building.',
  hold: 'Stand at the marker and hold E until the bar fills. If you let go or get hit, it stops.',
  deliver: 'Pick it up with G, walk onto the yellow DROP HERE spot. You cannot shoot while carrying.',
  heavy: 'Hold E next to it to grab it, then walk. Two people move it faster.',
  defend: 'Stay inside the circle and keep zombies away until the bar is full.',
  pick: 'Walk to the marker and press G to pick it up.',
  sequence: 'Use the marked switches in the right order: hold E at each one.',
  blast: 'Throw a grenade (4) at it, or shoot a red barrel next to it.',
};

export class MissionDirector {
  constructor(game) {
    this.g = game;
    this.done = false;
    this.ai = 0;
    this.routes = [];
    this.roll = null;
    this.clues = [];
    this.spawnT = 2;
    this.warn = '';
  }

  get act() { return ACTS[this.ai]; }
  site(name) { return this.g.level.sites[name] || this.roll?.spots?.[name]; }
  itemId(name) { return this.g.level.items[name]; }
  teamSize() { return [...this.g.players.values()].length; }
  #alive() { return [...this.g.players.values()].filter((p) => p.state === 'alive'); }
  #at(p, pt, r) { return Math.hypot(p.x - pt.x, p.z - pt.z) < r && Math.abs(feetOf(p.y) - (pt.fy || 0)) < 1.5; }
  #push(ev) { this.g.events.push(ev); }
  #radio(text) { if (text) this.#push({ t: 'radio', text: this.#fill(text) }); }

  start() {
    this.done = false;
    this.ai = 0;
    this.clues = [];
    this.spawnT = 4;
    this.#roll();
    this.#startAct();
    if (this.roll.twist.text) this.#radio(this.roll.twist.text);
  }

  // ---- the roll: what is different this match ----------------------------------------
  #roll() {
    const rng = this.g.rng, L = this.g.level;
    const pick = (arr) => arr[Math.floor(rng.next() * arr.length)];
    const shuffle = (arr) => { const a = [...arr]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rng.next() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
    const stash = L.stash || [];
    // Hiding places spread out: a different building/floor each where possible.
    const spread = (n, filter = () => true) => {
      const pool = shuffle(stash.filter(filter)), out = [], used = new Set();
      for (const s of pool) { const k = s.bi < 0 ? `lot${s.x}` : s.bi; if (!used.has(k)) { used.add(k); out.push(s); } if (out.length >= n) return out; }
      for (const s of pool) { if (!out.includes(s)) out.push(s); if (out.length >= n) break; }
      return out;
    };
    const named = (s) => (s.bi < 0 ? 'the back lots' : `the ${s.name}${s.fy > 1 ? ' (upstairs)' : ''}`);
    const sw = shuffle(['switchA', 'switchB', 'switchC']);
    const SW_NAME = { switchA: 'Fuse box 1 (Corner house)', switchB: 'Fuse box 2 (General store)', switchC: 'Fuse box 3 (Garage)' };
    const DIAL = { radio1: 'A', radio2: 'B', radio3: 'C' };
    const order = shuffle(['radio1', 'radio2', 'radio3']);
    const maraAt = pick(stash.filter((s) => ['apartment', 'pharmacy', 'police', 'house'].includes(s.role))) || stash[0];
    const police = stash.filter((s) => s.role === 'police');
    const fuelA = spread(2, (s) => s.role !== 'police');
    const fuelB = spread(3);
    const r = {
      twist: pick(TWISTS),
      breakers: sw.slice(0, 2),
      order,
      maraAt,
      fuel: { fuel1: fuelA[0], fuel2: fuelA[1], fuel3: fuelB[0], fuel4: fuelB[1], fuel5: fuelB[2] },
      battery: pick(stash.filter((s) => s.fy < 1)),
      search: {
        wiring: { spots: spread(4, (s) => s.role !== 'police'), real: 1 },
        mara: { spots: spread(5, (s) => s !== maraAt), real: 2 },
        freq: { spots: [...shuffle(police).slice(0, 2), ...spread(1, (s) => s.role !== 'police')], real: 1 },
      },
      open3: shuffle(ACTS[2].routes.map((x) => x.key)).slice(0, ACTS[2].openRoutes ?? 3),
      spots: { mara: maraAt },
    };
    for (const k of Object.keys(r.search)) r.search[k].spots = shuffle(r.search[k].spots);   // which ones are real
    r.words = {
      breakerList: r.breakers.map((n) => SW_NAME[n]),
      order: order.map((n) => DIAL[n]).join(' → '),
      mara: named(maraAt),
      fuelAt: [...new Set(fuelA.filter(Boolean).map(named))].join(' and '),
      fuelAt2: [...new Set(fuelB.filter(Boolean).map(named))].join(', '),
    };
    this.roll = r;
    // Move the mission items to this match's hiding places.
    for (const [name, s] of Object.entries(r.fuel)) this.#place(name, s);
    this.#place('battery', r.battery);
  }

  #place(name, s) {
    const it = this.g.props.items[this.itemId(name)];
    if (!it || !s) return;
    it.body.setTranslation({ x: s.x, y: (s.fy || 0) + it.def.size[1] + 0.05, z: s.z }, true);
    it.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
  }

  /** {tokens} in story text, from the roll — but only what the team has found out so far. */
  #fill(text) {
    const w = this.roll?.words || {};
    return String(text).replace(/\{(\w+)\}/g, (m, k) => {
      if (k === 'found') return String(this.routes.find((x) => x.step?.clue === 'mara')?.found ?? 0);
      if (k === 'mara' && !this.#knowsMara()) return '???';
      if (k === 'breakers') {
        if (!this.#knows('wiring')) return 'find the wiring map first';
        return w.breakerList.slice(0, Math.min(2, Math.max(1, this.teamSize()))).join(' and ');
      }
      if (k === 'holdHow') {
        const st = this.routes.map((x) => x.step).find((s) => s?.type === 'hold');
        return st ? this.activePoints(st).map((n) => st.names?.[n] || n).join(' and ') : 'the marked switches';
      }
      if (k === 'order' && !this.#knows('freq')) return '? → ? → ?';
      return w[k] ?? m;
    });
  }

  #knows(clue) { return this.clues.some((c) => c.k === clue); }
  #knowsMara() { return this.#knows('mara') || this.routes.some((x) => x.key === 'trace' && x.si >= 2); }

  // ---- acts and routes --------------------------------------------------------------
  #startAct() {
    const act = this.act;
    const open = this.ai === 2 ? act.routes.filter((x) => this.roll.open3.includes(x.key)) : act.routes;
    this.routes = open.map((def) => ({ key: def.key, def, si: 0, progress: 0, data: {}, found: 0, get step() { return this.def.steps[this.si]; } }));
    this.#push({ t: 'mission', name: act.name, intro: act.intro });
    this.#radio(act.radio);
    if (act.blocked) for (const rt of act.routes) if (!this.roll.open3.includes(rt.key)) this.#radio(act.blocked[rt.key]);
  }

  update(dt) {
    if (this.done) return;
    this.warn = '';
    for (const rt of this.routes) {
      const st = rt.step;
      const fn = {
        reach: this.#reach, goto: this.#goto, hold: this.#hold, deliver: this.#deliver, heavy: this.#heavy, defend: this.#defend,
        search: this.#search, pick: this.#pick, sequence: this.#sequence, blast: this.#blast,
      }[st.type];
      fn.call(this, rt, st, dt);
      rt.progress = Math.max(0, Math.min(1, rt.progress));
      if (rt.progress >= 1 && this.#nextStep(rt)) return;
    }
    this.#spawn(dt);
  }

  /** A route moved on; returns true when it finished the whole act. */
  #nextStep(rt) {
    const doneText = this.#fill(rt.step.text);
    this.g.respawnDead();
    rt.si += 1;
    rt.progress = 0;
    rt.data = {};
    // Say what was just done and, if this way goes on, exactly what to do next.
    const next = rt.si < rt.def.steps.length ? this.#fill(rt.step.text) : null;
    this.#push({ t: 'stage', mission: this.act.name, route: rt.def.name, done: doneText, next, text: doneText });
    if (rt.si < rt.def.steps.length) { this.#radio(rt.step.radio); return false; }
    this.#radio(this.act.done?.[rt.key]);
    this.ai += 1;
    if (this.ai >= ACTS.length) { this.done = true; this.g.win(ACTS[ACTS.length - 1].done?.[rt.key] || ''); return true; }
    this.#startAct();
    return true;
  }

  // ---- step types --------------------------------------------------------------------
  #reach(rt, st) {
    const b = this.g.level.interiors[st.building];
    const alive = this.#alive();
    if (!b) { rt.progress = 1; return; }
    if (!alive.length) return;
    const inside = alive.filter((p) => { const w = locate([b], p.x, feetOf(p.y), p.z); return w && (!st.roof || w.floor === b.floors); }).length;
    rt.progress = inside / alive.length;
    if (inside && inside < alive.length) this.warn = `${alive.length - inside} still outside. Wait for your team!`;
  }

  #goto(rt, st) {
    const pt = this.site(st.at);
    const alive = this.#alive();
    if (!pt || !alive.length) return;
    const there = alive.filter((p) => this.#at(p, pt, st.r)).length;
    rt.progress = st.all ? there / alive.length : there ? 1 : 0;
    if (st.all && there && there < alive.length) this.warn = `${alive.length - there} still not here. Nobody gets left behind!`;
  }

  /** Hold points actually required: never more than there are players. */
  activePoints(st) { return st.points.slice(0, Math.max(1, Math.min(st.points.length, this.teamSize()))); }

  /** Which alive player is holding E at each point (one person per point). */
  #holders(points) {
    const used = new Set();
    return points.map((n) => {
      const pt = this.site(n);
      const who = pt && this.#alive().find((p) => !used.has(p.id) && p.e && this.#at(p, pt, HOLD_RANGE));
      if (who) used.add(who.id);
      return who || null;
    });
  }

  #hold(rt, st, dt) {
    const who = this.#holders(this.activePoints(st));
    const bonus = Math.min(...who.map((p) => (p ? this.g.survival?.holdBonus(p.id) ?? 1 : 1)));
    rt.data.manned = who.map(Boolean);
    if (who.every(Boolean)) rt.progress += (dt * bonus) / st.secs;
    else {
      rt.progress -= dt / (st.secs * 2);
      if (who.some(Boolean)) this.warn = 'A friend must hold E at the other marker at the same time!';
    }
  }

  #deliver(rt, st) {
    const zone = this.site(st.zone);
    const total = st.items.length;
    const type = this.g.props.items[this.itemId(st.items[0])]?.type;
    rt.data.got ??= 0;
    // Any can of the right kind counts, not just the marked ones. Walking into the zone carrying it
    // delivers it (no need to drop it), and so does one dropped or thrown close by.
    for (const it of this.g.props.items) {
      if (rt.data.got >= total) break;
      if (!it || it.type !== type || it.locked) continue;
      const carrier = it.carrier ? this.g.players.get(it.carrier) : null;
      const t = carrier || it.body.translation();
      if (Math.hypot(t.x - zone.x, t.z - zone.z) < st.radius + (carrier ? 1 : 1.5)) {
        this.g.props.lock(it.id);
        rt.data.got += 1;
        this.#push({ t: 'delivered', n: rt.data.got, of: total, what: st.what || 'Fuel can' });
      }
    }
    rt.progress = rt.data.got / total;
  }

  #heavy(rt, st) {
    const zone = this.site(st.zone);
    const it = this.g.props.items[this.itemId(st.item)];
    if (!it) { rt.progress = 1; return; }
    const t = it.body.translation();
    if (Math.hypot(t.x - zone.x, t.z - zone.z) < st.radius) { this.g.props.lock(it.id); rt.progress = 1; return; }
    if (it.holders === 1 && this.teamSize() > 1) this.warn = 'Heavy! It moves faster if a friend holds E on it too.';
  }

  #defend(rt, st, dt) {
    const zone = this.site(st.zone);
    const inside = this.#alive().some((p) => this.#at(p, zone, st.radius));
    if (inside) rt.progress += dt / st.secs;
    else if (rt.progress > 0) { rt.progress -= dt / (st.secs * 3); this.warn = 'Nobody is in the zone! Get back!'; }
  }

  /** Hold E at hiding places; the rolled ones hold the clue(s). */
  #search(rt, st, dt) {
    const S = this.roll.search[st.clue];
    const spots = S.spots.slice(0, st.count);
    const need = st.finds || 1;
    rt.data.t ??= spots.map(() => 0);
    rt.data.done ??= spots.map(() => false);
    spots.forEach((s, i) => {
      if (rt.data.done[i] || rt.found >= need) return;
      const who = this.#alive().find((p) => p.e && this.#at(p, s, 1.8));
      rt.data.t[i] = who ? rt.data.t[i] + dt : Math.max(0, rt.data.t[i] - dt);
      if (rt.data.t[i] < SEARCH_SECS) return;
      rt.data.done[i] = true;
      if (i < S.real) this.#clue(rt, st);
      else this.#push({ t: 'searched', pid: who?.id, text: 'Nothing useful here.' });
    });
    // Searched everywhere and missed (a real spot was unreachable): the last clue turns up anyway.
    if (rt.found < need && rt.data.done.every(Boolean)) while (rt.found < need) this.#clue(rt, st);
    rt.progress = rt.found >= need ? 1 : Math.min(0.99, (rt.found + Math.max(0, ...rt.data.t.filter((_, i) => !rt.data.done[i])) / SEARCH_SECS * 0.5) / need);
  }

  #clue(rt, st) {
    rt.found += 1;
    const src = CLUES[st.clue];
    const w = this.roll.words;
    const text = (Array.isArray(src) ? src[(rt.found - 1) % src.length] : src).replace(/\{(\w+)\}/g, (m, k) => w[k] ?? m);
    this.clues.push({ k: st.clue, text });
    this.#push({ t: 'clue', text });
  }

  /** Hold the right boxes together; holding a wrong one sets off an alarm (a horde comes). */
  #pick(rt, st, dt) {
    const need = Math.min(st.need, Math.max(1, this.teamSize()));
    const right = this.roll.breakers.slice(0, need);
    const who = this.#holders(st.points);
    rt.data.cool = Math.max(0, (rt.data.cool || 0) - dt);
    const wrongAt = st.points.find((n, i) => who[i] && !right.includes(n));
    rt.data.wrong = wrongAt ? (rt.data.wrong || 0) + dt : 0;
    if (rt.data.wrong > WRONG_SECS && !rt.data.cool) {
      this.#alarm(this.site(wrongAt), 'Wrong fuse box! An alarm went off and zombies are coming.');
      rt.data.cool = 8;
      rt.progress = Math.max(0, rt.progress - 0.5);
    }
    rt.data.manned = st.points.map((n, i) => !!who[i]);
    if (right.every((n) => who[st.points.indexOf(n)])) rt.progress += dt / st.secs;
    else {
      rt.progress -= dt / (st.secs * 2);
      if (who.some(Boolean) && !wrongAt) this.warn = this.#knows('wiring') ? 'Hold E on both working fuse boxes at the same time (one person each)!' : 'Not sure which boxes work? Find the wiring map first.';
    }
  }

  /** Turn the dials one after another in the rolled order; a wrong dial resets it with a screech. */
  #sequence(rt, st, dt) {
    const order = this.roll.order;
    const d = rt.data;
    d.k ??= 0; d.t ??= 0; d.wrong ??= 0;
    const who = this.#holders(st.points);
    const want = order[d.k];
    const wrong = st.points.some((n, i) => who[i] && n !== want && order.indexOf(n) >= d.k);
    d.wrong = wrong ? d.wrong + dt : 0;
    if (d.wrong > WRONG_SECS) {
      this.#alarm(this.site(want), 'Wrong order! The radio made a loud noise and zombies are coming. Start again.');
      Object.assign(d, { k: 0, t: 0, wrong: 0 });
    } else if (who[st.points.indexOf(want)]) {
      d.t += dt;
      if (d.t >= st.secs) { d.k += 1; d.t = 0; this.#push({ t: 'dial', k: d.k }); }
    } else d.t = Math.max(0, d.t - dt);
    d.manned = st.points.map((n) => order.indexOf(n) < d.k);
    rt.progress = (d.k + d.t / st.secs) / order.length;
    if (!this.#knows('freq') && who.some(Boolean)) this.warn = 'Without the frequency card you are guessing the order…';
  }

  #blast(rt) { if (rt.data.boom) rt.progress = 1; }

  /** Any explosion (grenade, barrel): the host calls this. */
  onBlast(x, z) {
    for (const rt of this.routes) {
      const st = rt.step;
      if (st?.type !== 'blast') continue;
      const pt = this.site(st.at);
      if (pt && Math.hypot(x - pt.x, z - pt.z) < st.r) { rt.data.boom = true; this.#alarm(pt, null, 10); }
    }
  }

  #alarm(pt, text, n = ALARM_ZOMBIES) {
    if (text) this.#push({ t: 'alarm', text, x: pt?.x, z: pt?.z });
    for (let i = 0; i < n; i++) this.g.spawnZombie(this.g.rng.next() < 0.3 ? 'runner' : 'walker', pt);
  }

  // ---- bots ----------------------------------------------------------------------------
  /** The step bots should help with: the route furthest along, shaped like the simple step types. */
  get stage() {
    if (this.done || !this.routes.length) return null;
    const rt = [...this.routes].sort((a, b) => (b.si + b.progress) / b.def.steps.length - (a.si + a.progress) / a.def.steps.length)[0];
    const st = rt.step;
    if (st.type === 'search') {
      const spots = this.roll.search[st.clue].spots.slice(0, st.count);
      const left = spots.filter((_, i) => !rt.data.done?.[i]);
      return left.length ? { type: 'goto', at: left, hold: true } : null;
    }
    if (st.type === 'pick') return this.#knows('wiring') ? { type: 'hold', points: this.roll.breakers } : null;
    if (st.type === 'sequence') return this.#knows('freq') ? { type: 'hold', points: [this.roll.order[rt.data.k || 0]] } : null;
    if (st.type === 'goto') return st.at === 'mara' && !this.#knowsMara() ? null : { type: 'goto', at: [this.site(st.at)], hold: false };
    if (st.type === 'blast') return null;
    return st;
  }

  // ---- the horde ---------------------------------------------------------------------
  #spawn(dt) {
    const tw = this.roll?.twist || {};
    const defend = this.routes.find((r) => r.step?.type === 'defend');
    const busy = this.routes.some((r) => ['hold', 'pick', 'sequence'].includes(r.step?.type));
    const surge = defend ? defend.step.surge : busy ? 1.4 : 1;
    const team = 0.5 + 0.125 * this.teamSize();
    const target = Math.min(this.g.maxZombies, Math.round((12 + this.ai * 6) * surge * team * (tw.count || 1)));
    this.spawnT -= dt;
    if (this.spawnT > 0 || this.g.zombies.count >= target) return;
    this.spawnT = Math.max(0.2, 0.85 - this.ai * 0.15 - (surge - 1) * 0.2);
    this.g.spawnZombie(this.#type(defend?.step), defend ? this.site(defend.step.zone) : null);
  }

  #type(st) {
    const tw = this.roll?.twist || {};
    const r = this.g.rng.next();
    // Animals: dogs come in packs, spiders and cats on their own. More of them as the night goes on.
    const animal = this.g.rng.next();
    if (animal < 0.09 + this.ai * 0.03 + (tw.dogs || 0)) return 'dog';
    if (animal < 0.15 + this.ai * 0.05 + (tw.dogs || 0)) return 'spider';
    if (animal < 0.20 + this.ai * 0.06 + (tw.dogs || 0)) return 'cat';
    const brute = (st?.brutes ? 0.15 : this.ai >= 1 ? 0.06 : 0.02) + (tw.brutes || 0);
    if (r < brute) return 'brute';
    if (r > 1 - (0.25 + this.ai * 0.12 + (tw.runners || 0))) return 'runner';
    return 'walker';
  }

  // ---- what the players see ---------------------------------------------------------
  /**
   * { m, mi, mn, text, r: [[route, step text, pct, stepNo, steps]], p, warn, hint, cl: [clue texts],
   *   tg: [[x, z, label, state(0 item|1 done|2 todo), fy, kind('hold'|''), action]], zone }
   */
  snapshot() {
    const cl = this.clues.map((c) => c.text);
    if (this.done) return { m: 'ESCAPED', mi: ACTS.length, mn: ACTS.length, text: 'You made it out together!', p: 1, r: [], tg: [], cl };
    const tg = [], r = [];
    let zone = null;
    for (const rt of this.routes) {
      const st = rt.step;
      const count = st.type === 'deliver' ? ` (${rt.data.got || 0} of ${st.items.length} done)` : '';
      r.push([rt.def.name, this.#fill(st.text) + count, Math.round(rt.progress * 100) / 100, rt.si + 1, rt.def.steps.length, this.#how(st)]);
      this.#markers(rt, st, rt.def.name, tg);
      if (st.type === 'defend' && !zone) zone = { ...this.site(st.zone), r: st.radius };
    }
    const best = Math.max(0, ...this.routes.map((x) => x.progress));
    const hint = this.routes.map((x) => x.step.hint).filter(Boolean).map((h) => this.#fill(h)).join(' · ');
    return { m: this.act.name, mi: this.ai + 1, mn: ACTS.length, text: this.act.goal, r, p: Math.round(best * 100) / 100, warn: this.warn, hint, tg, zone, cl };
  }

  /** A short 'how to do it' tip for a step: its own hint if it has one, plus what the controls are. */
  #how(st) {
    const own = st.hint ? this.#fill(st.hint) + '. ' : '';
    return own + (HOW[st.type] || 'Follow the yellow markers on screen and on the map (N).');
  }

  #markers(rt, st, tag, tg) {
    const label = (s) => `${tag}: ${s}`;
    const at = (pt, text, state = 2, kind = '', action = '') => { if (pt) tg.push([r1(pt.x), r1(pt.z), label(text), state, r1(pt.fy || 0), kind, action]); };
    if (st.type === 'reach') {
      const b = this.g.level.interiors[st.building];
      if (b) at(b.entrance, b.name.toUpperCase());
    } else if (st.type === 'goto') {
      if (!(st.at === 'mara' && !this.#knowsMara())) at(this.site(st.at), st.mark || 'GO');
    } else if (st.type === 'hold' || st.type === 'pick' || st.type === 'sequence') {
      const pts = st.type === 'hold' ? this.activePoints(st) : st.points;
      pts.forEach((n, i) => {
        const name = st.names?.[n] || 'switch';
        const action = st.type === 'sequence' ? `turn ${name}` : st.type === 'pick' ? `use ${name}` : pts.length > 1 ? `use the ${name} (friends hold the others at the same time)` : `use the ${name}`;
        at(this.site(n), name.toUpperCase(), rt.data.manned?.[i] ? 1 : 2, 'hold', action);
      });
    } else if (st.type === 'search') {
      this.roll.search[st.clue].spots.slice(0, st.count).forEach((s, i) => { if (!rt.data.done?.[i]) at(s, st.mark || 'SEARCH', 2, 'hold', 'search here'); });
    } else if (st.type === 'deliver') {
      // Every can of the right kind still lying around (any of them counts), not just the listed ones.
      const type = this.g.props.items[this.itemId(st.items[0])]?.type;
      const label = (st.what || 'Fuel can').toUpperCase();
      for (const it of this.g.props.items) {
        if (!it || it.type !== type || it.locked) continue;
        const t = it.body.translation();
        at({ x: t.x, z: t.z, fy: Math.max(0, t.y - 0.3) }, it.carrier ? 'CARRIED' : label, it.carrier ? 1 : 0, 'item');
      }
      at(this.site(st.zone), 'DROP HERE');
    } else if (st.type === 'heavy') {
      const it = this.g.props.items[this.itemId(st.item)];
      if (it) { const t = it.body.translation(); at({ x: t.x, z: t.z }, 'BATTERY', 0); }
      at(this.site(st.zone), 'RADIO TOWER');
    } else if (st.type === 'blast') {
      at(this.site(st.at), 'BLOW IT UP');
    } else if (st.type === 'defend') {
      at(this.site(st.zone), 'DEFEND');
    }
  }
}

const r1 = (v) => Math.round(v * 10) / 10;
