/**
 * Runs the story chapters (see story.js), built from objectives that one player cannot finish alone:
 *  - hold:    stand at points far apart and hold E at the same time
 *  - deliver: carry items to a zone (a carrier cannot shoot, so others must cover)
 *  - heavy:   two or more players lift and walk a heavy item together
 *  - defend:  keep someone inside a zone while the horde surges
 * Host only. Also decides how many zombies are around.
 */
import { CHAPTERS, ENDING } from './story.js';
import { locate } from './buildings.js';
import { feetOf } from './nav.js';

export const MISSIONS = CHAPTERS;

const HOLD_RANGE = 2.4;

export class MissionDirector {
  constructor(game) {
    this.g = game;
    this.mi = 0;
    this.si = 0;
    this.progress = 0;
    this.warn = '';
    this.spawnT = 2;
    this.awayT = 0;
    this.done = false;
  }

  get mission() { return MISSIONS[this.mi]; }
  get stage() { return this.mission?.stages[this.si]; }
  site(name) { return this.g.level.sites[name]; }
  itemId(name) { return this.g.level.items[name]; }
  teamSize() { return [...this.g.players.values()].length; }

  start() {
    Object.assign(this, { mi: 0, si: 0, progress: 0, warn: '', spawnT: 4, done: false });
    this.g.events.push({ t: 'mission', name: this.mission.name, intro: this.mission.intro });
    this.#radio();
  }

  #radio() { if (this.stage?.radio) this.g.events.push({ t: 'radio', text: this.stage.radio }); }

  /** Hold points actually required: never more than there are players. */
  activePoints(st = this.stage) {
    return st.points.slice(0, Math.max(1, Math.min(st.points.length, this.teamSize())));
  }

  update(dt) {
    if (this.done) return;
    const st = this.stage;
    this.warn = '';
    const fn = { reach: this.#reach, hold: this.#hold, deliver: this.#deliver, heavy: this.#heavy, defend: this.#defend }[st.type];
    fn.call(this, st, dt);
    this.progress = Math.max(0, Math.min(1, this.progress));
    if (this.progress >= 1) this.#advance();
    this.#spawn(dt);
  }

  #alive() { return [...this.g.players.values()].filter((p) => p.state === 'alive'); }

  /** Everyone alive has to get there: nobody gets left on the street. */
  #reach(st) {
    const b = this.g.level.interiors[st.building];
    const alive = this.#alive();
    if (!b) { this.progress = 1; return; }
    if (!alive.length) return;               // a wiped squad must not "finish" the step (that revived everyone)
    const inside = alive.filter((p) => {
      const w = locate([b], p.x, feetOf(p.y), p.z);
      return w && (!st.roof || w.floor === b.floors);
    }).length;
    this.progress = inside / alive.length;
    if (inside && inside < alive.length) this.warn = `${alive.length - inside} still outside. Wait for your team!`;
  }

  #at(p, pt, r) { return Math.hypot(p.x - pt.x, p.z - pt.z) < r && Math.abs(feetOf(p.y) - (pt.fy || 0)) < 1.5; }

  #hold(st, dt) {
    const pts = this.activePoints(st).map((n) => this.site(n));
    const used = new Set();
    this.manned = pts.map((pt) => {
      const who = this.#alive().find((p) => !used.has(p.id) && p.e && this.#at(p, pt, HOLD_RANGE));
      if (who) used.add(who.id);
      return who || null;
    });
    // Wrenches speed it up: the slowest of the people holding decides.
    const bonus = Math.min(...this.manned.map((p) => (p ? this.g.survival?.holdBonus(p.id) ?? 1 : 1)));
    this.manned = this.manned.map(Boolean);
    if (this.manned.every(Boolean)) this.progress += (dt * bonus) / st.secs;
    else {
      this.progress -= dt / (st.secs * 2);
      if (this.manned.some(Boolean)) this.warn = 'Someone must hold the other point at the same time!';
    }
  }

  #deliver(st, dt) {
    const zone = this.site(st.zone);
    let n = 0;
    for (const name of st.items) {
      const it = this.g.props.items[this.itemId(name)];
      if (it.locked) { n++; continue; }
      const t = it.body.translation();
      if (!it.carrier && Math.hypot(t.x - zone.x, t.z - zone.z) < st.radius) { this.g.props.lock(it.id); n++; this.g.events.push({ t: 'delivered' }); }
    }
    this.progress = n / st.items.length;
    void dt;
  }

  #heavy(st, dt) {
    const zone = this.site(st.zone);
    const it = this.g.props.items[this.itemId(st.item)];
    const t = it.body.translation();
    const d = Math.hypot(t.x - zone.x, t.z - zone.z);
    if (d < st.radius) { this.g.props.lock(it.id); this.progress = 1; return; }
    this.progress = Math.max(this.progress, 1 - Math.min(1, d / 120)) * 0.999;
    if (it.holders === 1) this.warn = 'Too heavy for one person: get a teammate to hold E too!';
    void dt;
  }

  #defend(st, dt) {
    const zone = this.site(st.zone);
    const inside = this.#alive().some((p) => this.#at(p, zone, st.radius));
    if (inside) { this.progress += dt / st.secs; this.awayT = 0; }
    else { this.awayT += dt; this.progress -= dt / (st.secs * 3); this.warn = 'Nobody is in the zone! Get back!'; }
  }

  #advance() {
    this.g.events.push({ t: 'stage', mission: this.mission.name, text: this.stage.text });
    this.g.respawnDead();
    this.progress = 0;
    this.si += 1;
    if (this.si >= this.mission.stages.length) {
      this.si = 0;
      this.mi += 1;
      if (this.mi >= MISSIONS.length) { this.done = true; this.g.win(ENDING); return; }
      this.g.events.push({ t: 'mission', name: this.mission.name, intro: this.mission.intro });
    }
    this.#radio();
  }

  // ---- the horde ---------------------------------------------------------------------
  #spawn(dt) {
    const st = this.stage;
    const surge = st.type === 'defend' ? st.surge : st.type === 'hold' ? 1.4 : 1;
    const team = 0.5 + 0.125 * this.teamSize();
    const target = Math.min(this.g.maxZombies, Math.round((12 + this.mi * 6) * surge * team));
    this.spawnT -= dt;
    if (this.spawnT > 0 || this.g.zombies.count >= target) return;
    this.spawnT = Math.max(0.2, 0.85 - this.mi * 0.15 - (surge - 1) * 0.2);
    const near = st.type === 'defend' ? this.site(st.zone) : null;
    this.g.spawnZombie(this.#type(st), near);
  }

  #type(st) {
    const r = this.g.rng.next();
    const brute = st.brutes ? 0.15 : this.mi >= 1 ? 0.06 : 0.02;
    if (r < brute) return 'brute';
    if (r > 1 - (0.25 + this.mi * 0.12)) return 'runner';
    return 'walker';
  }

  // ---- what the players see ---------------------------------------------------------
  /** Objective tracker + map markers: { m, s, n, text, hint, p, warn, tg: [[x, z, label, state]] } */
  snapshot() {
    if (this.done) return { m: 'ESCAPED', s: 3, n: 3, text: 'You made it out together!', p: 1, tg: [] };
    const total = MISSIONS.length;
    const st = this.stage, tg = [];
    if (st.type === 'reach') {
      const b = this.g.level.interiors[st.building];
      if (b) {
        const roof = st.roof && b.rooms.find((r) => r.roof);
        tg.push(roof ? [r1(roof.x), r1(roof.z), 'ROOF', 2, roof.y] : [r1(b.entrance.x), r1(b.entrance.z), b.name.toUpperCase(), 2, 0]);
      }
    } else if (st.type === 'hold') {
      this.activePoints(st).forEach((n, i) => { const s = this.site(n); tg.push([s.x, s.z, 'HOLD E', this.manned?.[i] ? 1 : 2, s.fy || 0]); });
    } else if (st.type === 'deliver') {
      for (const name of st.items) {
        const it = this.g.props.items[this.itemId(name)];
        if (it.locked) continue;
        const t = it.body.translation();
        tg.push([r1(t.x), r1(t.z), it.carrier ? 'CARRIED' : 'FUEL', it.carrier ? 1 : 0, r1(Math.max(0, t.y - 0.3))]);
      }
      const z = this.site(st.zone); tg.push([z.x, z.z, 'DROP HERE', 2]);
    } else if (st.type === 'heavy') {
      const t = this.g.props.items[this.itemId(st.item)].body.translation();
      tg.push([r1(t.x), r1(t.z), 'BATTERY (2 people)', 0]);
      const z = this.site(st.zone); tg.push([z.x, z.z, 'RADIO TOWER', 2]);
    } else {
      const z = this.site(st.zone); tg.push([z.x, z.z, 'DEFEND', 2]);
    }
    return { m: this.mission.name, s: this.si + 1, n: this.mission.stages.length, mi: this.mi + 1, mn: total, text: st.text, hint: st.hint || '', p: Math.round(this.progress * 100) / 100, warn: this.warn, tg, zone: st.zone ? { ...this.site(st.zone), r: st.radius } : null };
  }
}

const r1 = (v) => Math.round(v * 10) / 10;
