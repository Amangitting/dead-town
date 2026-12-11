/**
 * Runs one player's game: the fixed-step simulation (local movement, stances, shooting, carrying,
 * physics) and the per-frame presentation (models, camera, effects, HUD, mission markers, voice).
 * Works the same whether this browser is the host or a client; the session hides the difference.
 */
import * as THREE from 'three';
import { CFG } from '../config.js';
import { GROUPS } from '../sim/physics.js';
import { LocalPlayer } from '../sim/localPlayer.js';
import { Loadout } from '../sim/weapons.js';
import { RagdollSet } from '../sim/ragdoll.js';
import { buildLevelView } from '../render/levelView.js';
import { EntityViews } from '../render/entityViews.js';
import { Effects } from '../render/effects.js';
import { CameraRig } from '../render/cameraRig.js';
import { MissionView } from '../render/missionView.js';
import { BuildingView } from '../render/buildingView.js';
import { LootView } from '../render/lootView.js';
import { addShopSigns } from '../render/shopSigns.js';
import { ThrowView } from '../render/throwView.js';
import { ThrowAimView } from '../render/throwAimView.js';
import { ThrowController } from './throwController.js';
import { locate } from '../sim/buildings.js';
import { ObjectiveView } from '../ui/objectiveView.js';
import { JournalView } from '../ui/journalView.js';
import { AimController } from './aimController.js';
import { MarkerController } from './markerController.js';
import { GameMenu } from '../ui/gameMenu.js';
import { RouteView } from '../render/routeView.js';
import { EventPresenter } from './eventPresenter.js';
import { CarryController } from './carryController.js';
import { InventoryController } from './inventoryController.js';
import { InventoryView } from '../ui/inventoryView.js';
import { MapView } from '../ui/mapView.js';
import { ITEMS } from '../sim/items.js';
import { LobbyStage } from '../render/lobbyStage.js';
import { ResultsView } from '../ui/resultsView.js';
import { DeathPanel } from '../ui/deathPanel.js';

const P = CFG.PLAYER;
const AIM_ASSIST = 0.07;     // radians (~4°), touch only
const PROP_NAMES = { fuel: 'fuel can', smallcrate: 'box', redbarrel: 'explosive barrel (careful!)' };

export class GameController {
  constructor({ renderer, input, hud, session, phys, level, voice, sfx, touch }) {
    Object.assign(this, { renderer, input, hud, session, phys, level, voice, sfx, touch });
    renderer.setLamps(level.lamps);
    this.hud.onMic = () => this.voice?.toggleMute();
    this.localId = session.localId;
    this.mode = 'lobby';
    this.t = 0;
    this.player = new LocalPlayer(phys, level.playerSpawns[0]);
    this.loadout = new Loadout();
    this.sights = new AimController(input);
    this.ragdolls = new RagdollSet(phys);
    this.carry = new CarryController(session, this.localId);
    this.items = new InventoryController(session);
    this.throws = new ThrowController(session, this.items);
    this.bag = new InventoryView({
      onUse: (type) => { if (ITEMS[type]?.kind === 'throw') this.throws.hold(type); else this.items.use(type); this.#toggleBag(false); },
      onDrop: (type, n) => this.items.drop(type, n),
      onClose: () => this.#toggleBag(false),
    });
    this.job = null;
    this.stage = new LobbyStage();
    this.results = new ResultsView(() => this.session.toLobby(), () => this.onLeave?.());
    this.deathPanel = new DeathPanel(() => this.onLeave?.());
    this.menu = new GameMenu({ onLeave: () => this.onLeave?.(), isHost: () => !!this.session.isHost });
    this.street = buildLevelView(renderer.scene, level);
    this.views = new EntityViews(renderer.scene, renderer.camera);
    this.effects = new Effects(renderer.scene);
    this.throwView = new ThrowView(renderer.scene);
    this.aimView = new ThrowAimView(renderer.scene);
    this.missionView = new MissionView(renderer.scene, level.sites);
    this.buildingView = new BuildingView(renderer.scene, level.interiors, level.notes);
    addShopSigns(renderer.scene, level.interiors);
    this.map = new MapView(level, { onClose: () => this.#toggleMap(false), onMark: (x, z, near) => this.marker.toggle(this.localId, x, z, Math.max(4, near)) });
    this.marker = new MarkerController({ phys, level, getNav: () => session.game?.nav, send: (x, z) => this.session.sendMark(x, z) });
    this.routeView = new RouteView(renderer.scene);
    this.lootView = new LootView(renderer.scene, (obj, x, y, z) => this.buildingView.attach(obj, x, y, z));
    this.objectives = new ObjectiveView({ onOpen: () => this.#toggleJournal(true) });
    this.journal = new JournalView({ onClose: () => this.#toggleJournal(false), onTrack: (name) => this.objectives.setTrack(name) });
    this.rig = new CameraRig(renderer.camera, (from, dir, max) => {
      const hit = phys.raycast(from, dir, max, GROUPS.sight);
      return hit ? hit.toi : max;
    });
    this.aim = { origin: new THREE.Vector3(), dir: new THREE.Vector3(0, 0, -1) };
    this.ammoCooldown = new Map();
    this.view = { players: [], zombies: [], game: null };
    this.presenter = new EventPresenter(this);
    this.prompt = '';
    this.groanT = 2;
    this.v3 = new THREE.Vector3();
  }

  enterGame() {
    this.results.hide();
    this.#warmUp();
    this.mode = 'game';
    this.hud.show(true);
    this.hud.message('Stick together!', 2.5);
  }

  /** What's in my hands (pose.w): 0 gun on back, 1 rifle, 2 pistol, 3 grenade / molotov. */
  #hands() { return this.throws.held ? 3 : this.loadout.inHand; }

  /** Compile every shader and upload every texture now, so walking into a building for the first
   *  time doesn't freeze the game for a moment. */
  #warmUp() {
    if (this.warmed) return;
    this.warmed = true;
    const r = this.renderer, hidden = [];
    r.scene.traverse((o) => { if (!o.visible) { hidden.push(o); o.visible = true; } });
    const culled = [];
    r.scene.traverse((o) => { if (o.isMesh && o.frustumCulled) { culled.push(o); o.frustumCulled = false; } });
    try {
      r.gl.compile(r.scene, r.camera);
      r.gl.render(r.scene, r.camera);          // one hidden full draw uploads every model to the GPU
      const seen = new Set();
      r.scene.traverse((o) => {
        for (const m of [].concat(o.material || [])) {
          for (const t of [m.map, m.normalMap, m.roughnessMap, m.emissiveMap]) if (t && !seen.has(t)) { seen.add(t); r.gl.initTexture(t); }
        }
      });
    } finally {
      for (const o of hidden) o.visible = false;
      for (const o of culled) o.frustumCulled = true;
    }
    this.buildingView.cut = null;     // re-apply which interiors are drawn
  }

  /** Back to the squad lobby after a match (the 3D squad stage replaces the town). */
  enterLobby() {
    this.mode = 'lobby';
    this.results.hide();
    this.bag.show(false);
    this.map.show(false);
    this.journal.show(false);
    this.objectives.clear();
    this.marker.clear();
    this.sights.drop();
    this.renderer.setZoom(1);
    this.hud.scope(false);
    this.hud.show(false);
    this.input.stick.x = this.input.stick.y = 0;
    if (!this.input.touch) document.exitPointerLock?.();
  }

  /** Match over: the results board (shown a moment after the last shot). */
  showResults(ev) {
    if (this.mode !== 'game') return;
    this.bag.show(false);
    this.map.show(false);
    this.touch?.setVisible(false);
    this.input.stick.x = this.input.stick.y = 0;
    if (!this.input.touch) document.exitPointerLock?.();
    this.results.show(ev, this.session.isHost, this.localId);
  }

  me() { return this.view.players.find((p) => p.id === this.localId); }
  name(id) { return this.session.names.get(id) || 'Someone'; }

  // ---- fixed-step simulation ----------------------------------------------------
  simTick(dt) {
    this.t += dt;
    const inp = this.input.consume();
    const playing = this.mode === 'game';
    const live = playing && this.input.active;
    const me = this.me();
    if (me) { this.player.state = me.state; this.player.hp = me.hp; }
    const pl = this.player;
    const mateOnBack = this.carry.carryingMate(this.view.players);
    const held = this.carry.held() || this.carry.dragging() || mateOnBack;
    pl.carrying = !!this.carry.held() || !!mateOnBack;
    pl.dragging = !!this.carry.dragging();
    const ended = ['over', 'won'].includes(this.view.game?.ph);

    if (inp.mute) this.voice?.toggleMute();
    this.voice?.setPtt(inp.ptt);
    if (inp.weapon1 || inp.weapon2 || inp.swap || inp.holster) this.throws.put();   // back to the gun
    if (inp.weapon1) this.loadout.switchTo('rifle');
    if (inp.weapon2) this.loadout.switchTo('pistol');
    if (inp.swap) this.loadout.switchTo(this.loadout.currentKey === 'rifle' ? 'pistol' : 'rifle');
    if (inp.throwable && !this.throws.cycle()) this.hud.message('No grenades or molotovs. Try the police station or the garage.', 2.5);
    if (inp.reload) this.loadout.reload();
    if (inp.holster) { this.loadout.toggleHolster(); this.hud.message(this.loadout.holstered ? 'Gun on your back: you run faster' : 'Gun out', 1.2); }
    this.throws.update(dt);
    // Aim down sights: right mouse held / 🔭 toggle; not while sprinting, reloading, in menus or holding things.
    if (inp.aim) this.sights.toggle();
    const menus = this.map.open || this.journal.open || this.bag.open;
    const canAim = live && pl.state === 'alive' && !held && !this.throws.held && !this.loadout.holstered
      && this.loadout.reloading <= 0 && !inp.sprint && !menus;
    this.sights.update(dt, { can: canAim, wants: inp.aimHeld, scope: this.#scope(), weapon: this.loadout.current.def });
    pl.hands = this.#hands();
    this.touch?.setSlung?.(this.loadout.holstered);
    const tIcon = ITEMS[this.throws.held || this.throws.available()[0]]?.icon || null;
    this.touch?.setThrowable?.(tIcon, !!this.throws.held);

    if (live && pl.state === 'alive' && !ended) {
      if (inp.crouch && !pl.toggleStance('crouch')) this.hud.message('No room to stand up here', 1);
      if (inp.prone && !pl.toggleStance('prone')) this.hud.message('No room to get up here', 1);
      if (inp.emote) { pl.emote(); this.sfx?.boing(); }
      if (inp.interact) this.#grabOrThrow();
      if (inp.heal) this.#quickHeal(me);
      if (inp.melee && !held) { this.items.melee(); this.sfx?.throwIt(); }
      if (inp.tool) {
        if (this.job?.kind) this.items.doTool(this.job);
        else this.hud.message(this.job?.need || 'Nothing to fix here. Tools work on doors and furniture.', 2.5);
      }
    }
    if (inp.bag) this.#toggleBag(!this.bag.open);
    if (inp.map) this.#toggleMap(!this.map.open);
    if (inp.journal) this.#toggleJournal(!this.journal.open);
    if (inp.menu) this.menu.show(!this.menu.open);

    const still = { ...inp, forward: 0, right: 0, jump: false, sprint: false };
    // Reviving someone: you kneel and stay put until you let go (like a battlefield revive).
    const reviving = live && inp.use && pl.state === 'alive' && !held && this.carry.downedMate(this.view.players, pl.pos, CFG.PLAYER.reviveRange);
    if (reviving && pl.stance === 'stand') pl.setStance('crouch');
    if (!reviving && this.wasReviving && pl.stance === 'crouch') pl.setStance('stand');
    this.wasReviving = !!reviving;
    const carrier = me?.cb ? this.view.players.find((o) => o.id === me.cb) : null;
    if (carrier) pl.placeAt(carrier.x, carrier.y + 0.6, carrier.z);   // riding on a teammate's shoulders
    else pl.update(dt, live && !reviving ? inp : still);
    this.loadout.update(dt);
    if (!inp.fireHeld) this.fireLock = false;          // a throw doesn't turn into a shot
    if (live && pl.state === 'alive') {
      if (held && inp.firePressed) { this.#grabOrThrow(); this.fireLock = true; }
      else if (!held && this.throws.held) { if (inp.firePressed && this.throws.throw(pl.pos, pl.eyeY, pl.yaw, pl.pitch)) this.sfx?.throwIt(); }
      else if (!held && !this.fireLock && this.loadout.tryFire(inp.fireHeld, inp.firePressed)) this.#shoot();
    }

    this.session.sendPose(pl.pose(live && inp.use, { w: this.#hands(), rl: Math.round(this.loadout.reloadPct * 100) / 100 }));
    this.session.tick(dt);
    this.view = this.session.view();
    this.session.syncMirrors(this.view, dt);
    this.ragdolls.update(dt);
    this.phys.step();
    for (const ev of this.session.takeEvents()) this.presenter.handle(ev);
    if (playing) this.#ammoPickup(dt);
  }

  #grabOrThrow() {
    // Loot comes first when your hands are free and nobody needs carrying, unless a mission item
    // (fuel can, battery) is right in front of you: that's what you came for.
    const pl = this.player, players = this.view.players;
    const missionItem = this.carry.candidate(pl.pos, pl.yaw)?.def?.mission;
    if (!missionItem && !this.carry.held() && !this.carry.dragging() && !this.carry.carryingMate(players) && !this.carry.downedMate(players, pl.pos, 2.2)) {
      const loot = this.items.lootNear(pl.pos, pl.feetY);
      if (loot) { this.items.take(loot); return; }
    }
    const did = this.carry.press(this.player.pos, this.player.yaw, this.aim.dir, this.view.players);
    if (did === 'pickup' || did === 'putdown') this.sfx?.pickup();
    if (did === 'grab') this.sfx?.pickup();
    if (did === 'throw') this.sfx?.throwIt();
    if (did === 'letgo') this.sfx?.hit();
    if (did === 'door') this.sfx?.door();
  }

  #shoot() {
    const g = this.loadout.current.def;
    const d = this.aim.dir.clone();
    if (this.input.touch) this.#assist(d);
    const spread = g.spread * this.player.spreadMul * this.sights.spreadMul * (this.player.speed > 3 ? 1.6 : 1);
    d.x += (Math.random() - 0.5) * spread * 2;
    d.y += (Math.random() - 0.5) * spread * 2;
    d.z += (Math.random() - 0.5) * spread * 2;
    d.normalize();
    const o = this.aim.origin;
    const hit = this.phys.raycast(o, d, g.range, GROUPS.bullet);
    const end = hit ? hit.point : { x: o.x + d.x * g.range, y: o.y + d.y * g.range, z: o.z + d.z * g.range };
    const muzzle = this.#muzzlePos();
    this.effects.muzzle(muzzle);
    this.views.shotBy(this.localId);
    this.effects.tracer(muzzle, [end.x, end.y, end.z]);
    this.sfx?.shot(null, this.loadout.currentKey);
    let hitTag = null;
    if (hit?.tag?.kind === 'zombie') {
      const head = hit.tag.part === 'head';
      hitTag = { kind: 'zombie', id: hit.tag.id, part: hit.tag.part };
      this.effects.blood([end.x, end.y, end.z], [d.x, d.y, d.z], head ? 16 : 8);
      this.hud.hitMarker(head);
      if (head) this.sfx?.headshot(); else this.sfx?.hit();
    } else if (hit?.tag?.kind === 'prop') {
      hitTag = { kind: 'prop', id: hit.tag.id };
      this.effects.sparks([end.x, end.y, end.z]);
    } else if (hit) {
      this.effects.sparks([end.x, end.y, end.z], 4);
    }
    this.sights.kick(g, this.player.spreadMul, this.input.touch);
    this.session.sendShot({ o: muzzle.map(r2), p: [r2(end.x), r2(end.y), r2(end.z)], w: this.loadout.currentKey, hit: hitTag });
  }

  /** Touch aim assist: bend the shot toward a zombie's chest if it is within a few degrees. */
  #assist(d) {
    const o = this.aim.origin;
    let best = null, bestA = AIM_ASSIST;
    for (const z of this.view.zombies) {
      this.v3.set(z.x - o.x, z.y + 0.35 - o.y, z.z - o.z);
      if (this.v3.length() > 45) continue;
      const a = this.v3.angleTo(d);
      if (a < bestA) { bestA = a; best = this.v3.clone().normalize(); }
    }
    if (best) d.lerp(best, 0.75).normalize();
  }

  #muzzlePos() {
    const p = this.player.pos, yaw = this.player.yaw;
    const fx = -Math.sin(yaw), fz = -Math.cos(yaw), rx = Math.cos(yaw), rz = -Math.sin(yaw);
    return [p.x + rx * 0.3 + fx * 0.8, this.player.eyeY - 0.22 + Math.sin(this.player.pitch) * 0.6, p.z + rz * 0.3 + fz * 0.8];
  }

  #ammoPickup(dt) {
    for (const [k, v] of this.ammoCooldown) { if (v - dt <= 0) this.ammoCooldown.delete(k); else this.ammoCooldown.set(k, v - dt); }
    if (this.player.state !== 'alive') return;
    this.level.ammo.forEach((a, i) => {
      if (this.ammoCooldown.has(i)) return;
      if (Math.hypot(a.x - this.player.pos.x, a.z - this.player.pos.z) > 1.8) return;
      const rifle = this.loadout.guns.rifle;
      if (rifle.reserve >= rifle.def.reserve) return;
      this.loadout.refill();
      this.ammoCooldown.set(i, 20);
      this.sfx?.pickup();
      this.hud.message('Ammo refilled', 1.2);
    });
  }

  // ---- per-frame presentation ---------------------------------------------------------
  frame(dt, alpha = 1) {
    const r = this.renderer;
    if (this.mode === 'lobby') {
      this.stage.update(dt, this.session.roster(), this.localId);
      this.stage.render(r.gl);
      return;
    }
    const p = this.player;
    const now = performance.now() / 1000;
    // Draw myself between the last two physics ticks (no judder), everyone else from the session view.
    const d = p.drawPos(alpha);
    const feetD = d.y - (p.pos.y - p.feetY), eyeD = d.y + (p.eyeY - p.pos.y);
    this.drawn = { x: d.x, z: d.z, feet: feetD };
    const players = this.view.players.map((v) => (v.id === this.localId
      ? { ...v, x: d.x, y: d.y, z: d.z, feet: feetD, yaw: p.yaw, pitch: p.pitch, spd: p.speed, st: ['stand', 'crouch', 'prone'].indexOf(p.stance), em: p.emoteT > 0 ? 1 : 0, w: this.#hands(), rl: this.loadout.reloadPct }
      : v));
    for (let i = 0; i < players.length; i++) {
      const o = players[i];
      if (!o.cb) continue;
      const c = players.find((q) => q.id === o.cb);
      if (c) players[i] = { ...o, x: c.x, z: c.z, feet: (c.feet ?? c.y - 0.9) + 0.95, yaw: c.yaw + Math.PI / 2, spd: 0 };
    }
    const carriers = new Set();
    for (const it of this.session.props.items) {
      if (!it.alive) continue;
      if (it.carrier) carriers.add(it.carrier);
      for (const k of it.draggers.keys()) carriers.add(k);
    }
    for (const o of players) if (o.cb) carriers.add(o.cb);
    this.views.updatePlayers(players, this.session.names, this.localId, dt, carriers);
    this.views.updateZombies(this.view.zombies, dt);
    this.views.updateRagdolls(this.ragdolls.list);
    this.views.updateProps(this.session.props, this.#heldPose(), dt, (x, y, z) => this.buildingView.shown(x, y, z));
    this.effects.update(dt);
    this.throwView.update(this.view.thrown, dt);
    const aiming = this.mode === 'game' && p.state === 'alive' ? this.throws.arc(this.phys, p.pos, p.eyeY, p.yaw, p.pitch) : null;
    this.aimView.update(aiming, this.throws.radius);
    this.where = this.mode === 'game' && p.state !== 'dead' ? locate(this.level.interiors, p.pos.x, p.feetY, p.pos.z) : null;
    this.buildingView.update(this.session.doors, this.where, d);
    // Upstairs indoors you can't see outside (windows are painted on): skip drawing the street.
    this.street.visible = !(this.where && this.where.floor >= 1 && this.where.floor < this.where.b.floors);
    const indoors = this.where && this.where.floor < this.where.b.floors;
    this.rig.setIndoor(!!indoors);
    r.setRoomLight(indoors ? { x: d.x, y: feetD + 2.6, z: d.z } : null);
    const ms = this.view.game?.ms;
    this.missionView.update(this.mode === 'game' ? ms : null, now);

    if (this.mode !== 'game' || p.state !== 'dead') this.deathPanel.update(null);
    if (this.mode !== 'game') {
      this.rig.orbit(now);
      r.followShadows(0, 0);
    } else if (p.state === 'dead') {
      const mate = players.find((o) => o.state !== 'dead' && o.id !== this.localId) || players[0];
      if (mate) this.rig.spectate(mate, now);
      if (!this.input.touch && this.input.locked) document.exitPointerLock?.();   // free the mouse for Leave
      const meRow = players.find((o) => o.id === this.localId);
      this.deathPanel.update(mate && mate.id !== this.localId && mate.state !== 'dead' ? this.name(mate.id) : '', { respawn: meRow?.respawn, lives: meRow?.lives });
      r.followShadows(mate?.x ?? 0, mate?.z ?? 0);
      r.followLamps(mate?.x ?? 0, mate?.z ?? 0, dt);
    } else {
      const eye = { x: d.x, y: eyeD, z: d.z };
      this.#showSights();
      const aim = this.rig.update(eye, p.yaw, p.pitch, dt, this.effects.shake, p.state === 'down');
      this.aim.origin.copy(aim.origin);
      this.aim.dir.copy(aim.dir);
      r.followShadows(d.x, d.z);
      r.followLamps(d.x, d.z, dt);
      const fl = r.flashlight;
      fl.position.set(eye.x, eye.y + 0.1, eye.z);
      fl.target.position.copy(aim.origin).addScaledVector(aim.dir, 20);
    }
    this.sfx?.setListener(p.pos.x, p.pos.z);
    this.#groans(dt);

    this.job = this.items.toolJob(p.pos, p.feetY, p.yaw);
    this.prompt = this.#prompt(players);
    if (this.voice) {
      const pos = new Map(players.map((o) => [o.id, { x: o.x, z: o.z }]));
      this.voice.updateSpatial({ x: p.pos.x, z: p.pos.z, yaw: p.yaw }, pos);
    }
    if (this.mode === 'game') {
      const speaking = this.voice?.speaking() ?? new Map();
      this.hud.update(dt, {
        me: players.find((o) => o.id === this.localId), gun: this.loadout.current, reloading: this.loadout.reloading > 0, ping: this.session.ping,
        game: this.view.game, prompt: this.prompt, players, names: this.session.names, speaking, localId: this.localId,
        mic: this.#micStatus(speaking),
      });
      const meRow = players.find((o) => o.id === this.localId);
      this.actionUi = meRow?.act > 0 ? { pct: meRow.act, label: this.actLabel || 'Working…' } : null;
      // High boost: a little faster. Bandaging or drinking on the move: slow walk (like PUBG).
      this.player.speedMul = ((meRow?.boost || 0) >= CFG.BOOST.fastAt ? CFG.BOOST.fast : 1) * (this.actionUi ? 0.5 : 1);
      this.#reviveUi(players);
      this.bag.render(this.items.state());
      if (this.map.open) this.map.draw(this.#mapLive(players));
      this.lootView.update(this.session.loot, dt);
      this.#torch();
      this.marker.update(dt, { x: p.pos.x, z: p.pos.z, feetY: p.feetY }, this.localId);
      this.routeView.update(this.marker.route, this.marker.mine(this.localId), dt);
      this.objectives.update(ms, (x, y, z) => r.project(this.v3.set(x, y, z)), { x: p.pos.x, z: p.pos.z, fy: p.feetY }, dt, this.#markTargets(players));
      this.journal.update(ms);
      this.#notes();
      this.hud.setLocked(this.input.active);
      this.touch?.setLabels(this.#touchLabels(players));
    }
    r.render();
  }

  /** Open or close the backpack (desktop: free the mouse so you can click it). */
  #toggleBag(on) {
    this.bag.show(on);
    this.touch?.setVisible(!on);          // the buttons would cover the backpack
    this.input.stick.x = this.input.stick.y = 0;
    if (!this.input.touch) { if (on) document.exitPointerLock?.(); else this.input.lock(); }
  }

  /** Open or close the town map (closes the backpack; desktop: free the mouse to drag/zoom). */
  #toggleMap(on) {
    if (on && this.bag.open) this.#toggleBag(false);
    this.map.show(on);
    this.touch?.setVisible(!on);
    this.input.stick.x = this.input.stick.y = 0;
    if (!this.input.touch) { if (on) document.exitPointerLock?.(); else this.input.lock(); }
  }

  /** Open or close the mission journal (closes map and backpack; desktop: free the mouse). */
  #toggleJournal(on) {
    if (on && this.map.open) this.#toggleMap(false);
    if (on && this.bag.open) this.#toggleBag(false);
    this.journal.show(on);
    this.touch?.setVisible(!on);
    this.input.stick.x = this.input.stick.y = 0;
    if (!this.input.touch) { if (on) document.exitPointerLock?.(); else this.input.lock(); }
  }

  /** Best scope in the backpack (only fits the rifle). */
  #scope() { return AimController.bestScope((k) => this.items.has(k)); }

  /** Camera, zoom, scope overlay, my own body (hidden at the eye) and the 🔭 button. */
  #showSights() {
    const s = this.sights;
    this.rig.setAim(s.scoped ? 2 : s.ads ? 1 : 0);
    this.renderer.setZoom(s.zoom);
    this.hud.scope(s.scoped);
    this.views.hideLocal = s.scoped;
    this.touch?.setAim(!!this.#scope() && this.loadout.current.def.scope && !this.loadout.holstered, s.ads);
  }

  /** Carrying a mission item: where to take it and how far, in plain words. */
  #deliverHint(held, p) {
    const name = PROP_NAMES[held.type] || held.type;
    const drop = (this.view.game?.ms?.tg || []).find((t) => /DROP HERE$/.test(t[2]));
    if (!drop) return `Carrying a ${name}.`;
    const d = Math.round(Math.hypot(drop[0] - p.pos.x, drop[1] - p.pos.z));
    return d > 4
      ? `Carrying a ${name}: walk to the yellow DROP HERE marker (${d} m). It's delivered when you get there. (${this.input.touch ? 'Tap ✋' : 'G'} to put it down)`
      : `Almost there! Step onto the DROP HERE spot.`;
  }

  /** What the map shows right now: me, teammates and the current objectives. */
  #mapLive(players) {
    const p = this.player;
    const mates = players.filter((o) => o.id !== this.localId && o.state !== 'dead' && o.state !== 'gone').map((o) => ({
      x: o.x, z: o.z, yaw: o.yaw, color: CFG.PLAYER.colors[(o.slot ?? 0) % 4], name: this.name(o.id), down: o.state === 'down',
    }));
    const targets = (this.view.game?.ms?.tg || []).map((t) => [t[0], t[1], t[2]]);
    const marks = [...this.marker.marks].map(([pid, m]) => ({ ...m, color: this.#colorOf(players, pid), name: pid === this.localId ? null : this.name(pid) }));
    return { me: { x: p.pos.x, z: p.pos.z, yaw: p.yaw }, mates, targets, marks, route: this.marker.route };
  }

  #colorOf(players, pid) { return CFG.PLAYER.colors[(players.find((o) => o.id === pid)?.slot ?? 0) % 4]; }

  /** On-screen pins for everyone's map markers (always shown, on top of mission markers). */
  #markTargets(players) {
    return [...this.marker.marks].map(([pid, m]) => [m.x, m.z, pid === this.localId ? '📍 MY MARKER' : `📍 ${this.name(pid)}`, 2, 0]);
  }

  /** 💊 button: use the best healing item for how hurt you are. */
  #quickHeal(me) {
    const pick = this.items.bestHeal(me?.hp ?? 100);
    if (pick.type) this.items.use(pick.type);
    else this.hud.message(pick.why, 2);
  }

  /** A big flashlight in the backpack makes the torch much brighter and longer. */
  #torch() {
    const fl = this.renderer.flashlight, big = this.items.has('flashlight');
    fl.intensity = big ? 45 : 18;
    fl.distance = big ? 55 : 32;
  }

  /** Revive ring (for the reviver and the one being revived) and markers over downed teammates. */
  #reviveUi(players) {
    const p = this.player, me = players.find((o) => o.id === this.localId);
    const proj = (x, y, z) => this.renderer.project(this.v3.set(x, y, z));
    const downed = players.filter((o) => o.state === 'down' && o.id !== this.localId && !o.cb);
    this.hud.helpMarkers(downed.map((o) => ({ x: o.x, y: o.y, z: o.z, name: this.name(o.id), bleed: o.bleed, d: Math.round(Math.hypot(o.x - p.pos.x, o.z - p.pos.z)) })), proj);
    const mine = downed.find((o) => o.reviver === this.localId && o.revive > 0);
    if (me?.state === 'down' && me.revive > 0) this.hud.ring(me.revive, `Being revived by ${this.name(me.reviver)}`);
    else if (mine) this.hud.ring(mine.revive, `Reviving ${this.name(mine.id)}`);
    else if (this.actionUi) this.hud.ring(this.actionUi.pct, this.actionUi.label, '#f5c26b');
    else this.hud.ring(null);
  }

  /** Read a note by walking up to it. */
  #notes() {
    const p = this.player;
    this.readNotes ??= new Set();
    for (const n of this.level.notes) {
      if (this.readNotes.has(n.id) || Math.abs(n.fy - p.feetY) > 1.2 || Math.hypot(n.x - p.pos.x, n.z - p.pos.z) > 1.4) continue;
      this.readNotes.add(n.id);
      this.hud.note(n.text, this.readNotes.size, this.level.notes.length);
      this.sfx?.pickup();
    }
  }

  /** My carried object drawn at my hands right now, instead of where the host last saw it. */
  #heldPose() {
    const it = this.carry.held();
    if (!it) return null;
    const p = this.player, fx = -Math.sin(p.yaw), fz = -Math.cos(p.yaw);
    const hand = p.stance === 'prone' ? 0.3 : p.stance === 'crouch' ? 0.8 : 1.15;
    const at = this.drawn || { x: p.pos.x, z: p.pos.z, feet: p.feetY };
    return { id: it.id, x: at.x + fx * 0.75, y: at.feet + hand, z: at.z + fz * 0.75, yaw: p.yaw };
  }

  #groans(dt) {
    this.groanT -= dt;
    if (this.groanT > 0 || !this.view.zombies.length || !this.sfx) return;
    this.groanT = 1.2 + Math.random() * 2.5;
    const z = this.view.zombies[Math.floor(Math.random() * this.view.zombies.length)];
    this.sfx.groan([z.x, z.z]);
  }

  /** Context labels for the touch buttons. */
  #touchLabels(players) {
    const p = this.player;
    const downed = players.some((o) => o.state === 'down' && o.id !== this.localId && Math.hypot(o.x - p.pos.x, o.z - p.pos.z) < P.reviveRange);
    const canCarry = !this.carry.carryingMate(players) && this.carry.downedMate(players, p.pos, 2.2);
    let use = 'E';
    if (downed) use = 'REVIVE';
    else if (this.carry.heavyNear(p.pos)) use = 'LIFT';
    else if (this.#holdPointNear()) use = 'HOLD';
    const interact = this.carry.carryingMate(players) ? '⬇' : canCarry ? '🧍' : this.carry.held() ? '🤾' : this.carry.dragging() ? '🖐' : '✋';
    const melee = this.items.has('bat') ? '🏏' : this.items.has('crowbar') ? '⛏️' : this.items.has('hammer') ? '🔨' : '👊';
    return { use, interact, mic: this.voice?.muted ? '🔇' : '🎙', tool: this.job?.kind ? this.job.icon : null, melee };
  }

  #holdPointNear() {
    const ms = this.view.game?.ms;
    if (!ms?.tg) return null;
    return ms.tg.find((g) => g[5] === 'hold' && Math.hypot(g[0] - this.player.pos.x, g[1] - this.player.pos.z) < 2.4 && Math.abs((g[4] || 0) - this.player.feetY) < 1.5) || null;
  }

  #prompt(players) {
    const p = this.player;
    const touch = this.input.touch;
    const ph = this.view.game?.ph;
    const useKey = touch ? 'HOLD' : 'E';
    if (ph === 'over' || ph === 'won') return '';
    if (p.state === 'down') {
      const me = players.find((o) => o.id === this.localId);
      if (me?.cb) return `${this.name(me.cb)} is carrying you!${me.revive > 0 ? '' : ' Hang on…'}`;
      return `You are down! Bleeding out in ${me?.bleed ?? 0}s. A teammate must hold ${touch ? 'REVIVE' : 'E'} next to you.${me?.revive > 0 ? `  Reviving ${Math.round(me.revive * 100)}%` : ''}`;
    }
    if (p.state === 'dead') {
      const me = players.find((o) => o.id === this.localId);
      if (me?.respawn > 0) return `You died. Back in ${me.respawn}s · ${me.lives} ${me.lives === 1 ? 'life' : 'lives'} left`;
      return 'Out of lives. You come back when your team finishes the next objective.';
    }
    const onBack = this.carry.carryingMate(players);
    if (onBack) return `Carrying ${this.name(onBack.id)} to safety. ${touch ? 'Tap ✋' : 'G'} to put them down, then revive.`;
    const downed = this.carry.downedMate(players, p.pos, 2.2);
    if (downed) {
      if (downed.revive > 0 && downed.reviver === this.localId) return `Reviving ${this.name(downed.id)}… stay still!`;
      return `Hold ${touch ? 'REVIVE' : 'E'} to revive ${this.name(downed.id)}, or ${touch ? 'tap ✋' : 'press G'} to carry them`;
    }
    const dragged = this.carry.dragging();
    if (dragged) {
      const n = dragged.draggers.size;
      const heavy = dragged.def.mass > 80;
      return `${n > 1 ? `Moving the ${dragged.type} together!` : `Holding the ${dragged.type}`}: walk to push, back up to pull. ${heavy && n < 2 ? 'Too heavy! Get a teammate to grab it too. ' : ''}${touch ? 'Tap ✋' : 'G'} to let go`;
    }
    const held = this.carry.held();
    if (held) {
      return held.def.mission
        ? this.#deliverHint(held, p)
        : `Holding a ${PROP_NAMES[held.type] || held.type}. ${touch ? 'Tap 🤾 or fire' : 'G or click'} to throw it at zombies!`;
    }
    const near = this.carry.candidate(p.pos, p.yaw);
    if (near?.def?.mission && !near.locked) return `${touch ? 'Tap ✋' : 'Press G'} to pick up the ${PROP_NAMES[near.type] || near.type} (mission item)`;
    const loot = this.items.lootNear(p.pos, p.feetY);
    if (loot) {
      const def = ITEMS[loot.type];
      return `${touch ? 'Tap ✋' : 'Press G'} to pick up ${def.icon} ${def.name}${loot.count > 1 ? ` ×${loot.count}` : ''}${def.hint ? ` (${def.hint.toLowerCase()})` : ''}`;
    }
    if (this.job?.kind) return `${touch ? `Tap ${this.job.icon}` : 'Press T'} to ${this.job.label}`;
    const hp = this.#holdPointNear();
    if (hp) return `Hold ${useKey} to ${hp[6] || 'use this'}`;
    const heavy = this.carry.heavyNear(p.pos);
    if (heavy) return heavy.lifted ? 'Lifting together! Walk to the radio tower' : `Hold ${touch ? 'LIFT' : 'E'}: you need a teammate on it too`;
    const cand = this.carry.candidate(p.pos, p.yaw);
    const door = this.carry.door(p.pos, p.yaw);
    if (door && door.d.state === 3) return `Boarded up. Zombies need a long time to break it.${this.job?.need ? ` ${this.job.need}` : ''}`;
    if (door && (!cand || Math.hypot(door.c.x - p.pos.x, door.c.z - p.pos.z) < 1.4)) {
      if (this.job?.need && door.d.state === 0 && this.items.has('hammer')) return `${touch ? 'Tap ✋' : 'Press G'} to open. ${this.job.need}`;
      return `${touch ? 'Tap ✋' : 'Press G'} to ${door.d.state === 1 ? 'close' : 'open'} the door${door.d.state === 1 ? ' (block it with furniture to keep zombies out!)' : ''}`;
    }
    if (cand) return cand.def.drag
      ? `${touch ? 'Tap ✋' : 'Press G'} to grab the ${cand.type} and push or pull it${cand.def.mass > 80 ? ' (heavy: bring a friend)' : ''}`
      : `${touch ? 'Tap ✋' : 'Press G'} to pick up the ${PROP_NAMES[cand.type] || cand.type}`;
    const g = this.loadout.current;
    if (g.mag === 0 && g.reserve === 0) return 'Out of ammo! Swap to the pistol, or find an ammo crate (yellow)';
    return '';
  }

  #micStatus(speaking) {
    const v = this.voice;
    if (!v) return { label: 'Voice: off (solo)', talking: false };
    if (v.micState === 'denied') return { label: '🎙 Mic blocked: you can still hear', talking: false };
    if (v.micState !== 'live') return { label: '🎙 No mic: listening only', talking: false };
    if (v.muted) return { label: '🔇 Muted: tap or M to talk', talking: false, muted: true };
    if (v.mode === 'ptt' && !v.pttHeld) return { label: '🎙 Hold V to talk', talking: false };
    return { label: '🎙 Mic on: tap or M to mute', talking: !!speaking.get('self') };
  }
}

const r2 = (v) => Math.round(v * 100) / 100;
