/** Turns host game events into what this player sees, hears and feels (messages, kill feed, effects, sounds, ragdolls). */
import { CFG } from '../config.js';
import { ZOMBIE_TYPES } from '../sim/zombies.js';
import { ITEMS } from '../sim/items.js';
import { Assets } from '../render/assets.js';

/** Kill feed lines: the silly part. {k} = killer, {z} = zombie type. */
const KILL_LINES = {
  shot: ['{k} dropped a {z}', '{k} got a {z}'],
  head: ['{k} HEADSHOT a {z}', '{k} popped a {z}\'s head off', '{k} gave a {z} a haircut'],
  boom: ['{k} blew up a {z} 💥', 'A {z} went to space thanks to {k} 🚀'],
  cone: ['{k} bonked a {z} with a traffic cone 🚧'],
  tire: ['{k} yeeted a tyre at a {z} 🛞'],
  bin: ['{k} took out the trash (a {z}) 🗑'],
  smallcrate: ['{k} delivered a box to a {z}\'s face 📦'],
  barrel: ['{k} bowled a {z} over with a barrel'],
  fuel: ['{k} threw the FUEL CAN at a {z}?! ⛽'],
};
const pick = (a) => a[Math.floor(Math.random() * a.length)];

export class EventPresenter {
  constructor(game) { this.g = game; }

  handle(ev) {
    const g = this.g;
    const mine = ev.pid === g.localId;
    switch (ev.t) {
      case 'start':
        g.loadout.refill();
        for (const gun of Object.values(g.loadout.guns)) gun.mag = gun.def.mag;
        g.player.setStance('stand');
        break;
      case 'mission':
        g.hud.message(`${ev.name}\n${ev.intro}`, 4);
        g.sfx?.chime();
        break;
      case 'stage':
        g.hud.message(ev.next ? `✔ Step done!\nNext: ${ev.next}` : `✔ ${ev.route || 'STEP'} DONE`, ev.next ? 5 : 3);
        g.sfx?.chime();
        break;
      case 'delivered':
        g.sfx?.chime();
        g.hud.message(ev.n >= ev.of ? `⛽ ${ev.what} ${ev.n} of ${ev.of} delivered. All done!` : `⛽ ${ev.what} ${ev.n} of ${ev.of} delivered. Bring ${ev.of - ev.n} more`, 3.5);
        break;
      case 'radio': g.hud.radio(ev.text); g.sfx?.radio(); break;
      case 'clue': g.hud.message('📜 CLUE FOUND', 2.5); g.hud.radio(ev.text, 12); g.sfx?.chime(); break;
      case 'searched': if (ev.pid === g.localId) { g.hud.message(`🔍 ${ev.text}`, 2.5); g.sfx?.hit(); } break;
      case 'alarm': g.hud.message(`⚠ ${ev.text}`, 3.5); if (g.effects) g.effects.shake = Math.max(g.effects.shake || 0, 0.4); break;
      case 'dial': g.hud.feed(`📻 Dial ${ev.k}/3 set`); g.sfx?.pickup(); break;
      case 'won':
        g.hud.message(`YOU ESCAPED! · ${ev.kills} kills · ${Math.floor(ev.time / 60)}m ${ev.time % 60}s`, 10);
        if (ev.ending) g.hud.radio(ev.ending, 14);
        g.sfx?.chime();
        g.player.emote();
        setTimeout(() => g.showResults(ev), 4500);
        break;
      case 'pickup': g.hud.feed(`${ev.target === g.localId ? 'You' : g.name(ev.target)} got picked up by ${ev.pid === g.localId ? 'you' : g.name(ev.pid)}`); break;
      case 'putdown':
        if (ev.target === g.localId) g.player.placeAt(ev.x, ev.y, ev.z);
        break;
      case 'door': if (!mine) g.sfx?.door(); break;
      // ---- backpack and tools ----
      case 'looted': if (mine) { const d = ITEMS[ev.type]; g.hud.feed(`+ ${d.icon} ${d.name}${ev.n > 1 ? ` ×${ev.n}` : ''}`); g.sfx?.pickup(); } break;
      case 'bagfull': if (mine) { g.hud.message('Backpack full! Drop something (🎒) or find a bigger backpack', 2.5); g.sfx?.fail(); } break;
      case 'ammo':
        if (mine) { const got = g.loadout.addRounds(ev.rounds); g.hud.feed(got ? `+ 📦 ${got} rifle rounds` : 'Rifle ammo already full'); g.sfx?.pickup(); }
        break;
      case 'actstart': if (mine) g.actLabel = ev.label; break;
      case 'actstop': if (mine) g.hud.message(ev.why === 'hurt' ? 'Interrupted: you got hit!' : 'Stopped: you moved away', 1.5); break;
      case 'healed': if (mine) { g.hud.feed(`${ITEMS[ev.type].icon} Healed to ${ev.hp} HP`); g.sfx?.chime(); } break;
      case 'cantheal': if (mine) g.hud.message(ev.boost ? 'Your boost is already full' : `${ITEMS[ev.type].name} can't heal you any further`, 2); break;
      case 'boosted': if (mine) { g.hud.feed(`${ITEMS[ev.type].icon} Boost ${ev.boost}%: healing over time${ev.boost >= CFG.BOOST.fastAt ? ', running faster' : ''}`); g.sfx?.chime(); } break;
      case 'opened': if (mine) { g.hud.feed('🧰 Toolbox: hammer, nails, screwdriver, tape!'); g.sfx?.chime(); } break;
      case 'boarded': g.hud.feed(`🔨 ${mine ? 'You' : g.name(ev.pid)} boarded up a door`); g.sfx?.bash(); break;
      case 'unboarded': g.hud.feed(`⛏️ ${mine ? 'You' : g.name(ev.pid)} pried the planks off a door`); g.sfx?.bash(); break;
      case 'repaired': g.hud.feed(`🪛 ${mine ? 'You' : g.name(ev.pid)} put a door back on`); g.sfx?.door(); break;
      case 'cut': if (mine) { g.hud.feed(`🪚 Sawed it into ${ev.planks} planks`); } g.sfx?.bash(); break;
      case 'swing': if (mine && ev.hit) g.sfx?.hit(); break;
      case 'doorbash': g.sfx?.bash([ev.x, ev.z]); break;
      case 'doorbroke': g.sfx?.boom([ev.x, ev.z]); g.hud.feed('💥 Zombies broke down a door!'); break;
      case 'grab': if (!mine && ev.pid) g.hud.feed(`${g.name(ev.pid)} picked something up`); break;
      case 'mark': g.marker.set(ev.pid, ev.x, ev.z); break;
      case 'respawn':
        if (mine) { g.player.teleport(ev.x, ev.z); g.loadout.refill(); }
        break;
      case 'wave': g.hud.message(`WAVE ${ev.n}`, 2.5); break;
      case 'cleared': g.hud.message(`Wave ${ev.n} cleared!`, 2.5); break;
      case 'hurt':
        if (mine) {
          g.sfx?.hurt();
          g.hud.damageFlash(ev.dmg);
          g.player.push(ev.dx, ev.dz, ev.push);
          g.effects.shake = Math.max(g.effects.shake, 0.25);
        }
        break;
      case 'downed': g.sfx?.fail(); g.hud.message(mine ? 'You are down! Call your team!' : `${g.name(ev.pid)} is down! Revive them!`, 3); break;
      case 'revived': g.hud.message(mine ? 'You were revived!' : `${g.name(ev.by)} revived ${g.name(ev.pid)}`, 2); break;
      case 'died_player': {
        const left = ev.lives > 0 ? `${ev.lives} ${ev.lives === 1 ? 'life' : 'lives'} left` : 'no lives left';
        g.hud.message(mine ? `You died · ${left}` : `${g.name(ev.pid)} died · ${left}`, 2.5);
        break;
      }
      case 'died': {
        const type = ZOMBIE_TYPES[ev.type];
        // Rigged zombies play their own death clip; physics ragdolls are only drawn for block zombies.
        if (!Assets.models.has('zombie') && !CFG.ZOMBIE_TYPES[type]?.body) g.ragdolls.spawn(ev, CFG.ZOMBIE_TYPES[type]?.scale ?? 1);
        g.effects.blood([ev.x, ev.y + 0.4, ev.z], [ev.dx, 0, ev.dz], 14);
        if (ev.by) {
          const how = ev.how?.startsWith('throw:') ? ev.how.slice(6) : ev.how || 'shot';
          const line = pick(KILL_LINES[how] || KILL_LINES.shot);
          g.hud.feed(line.replace('{k}', ev.by === g.localId ? 'You' : g.name(ev.by)).replace('{z}', type || 'zombie'));
        }
        break;
      }
      case 'zhit': {
        const z = g.view.zombies.find((o) => o.id === ev.id);
        if (z) g.effects.blood([z.x, z.y + 0.4, z.z], [0, 0, 0], 4);
        break;
      }
      case 'shot':
        if (!mine) { g.views.shotBy(ev.pid); g.effects.tracer(ev.o, ev.p); g.effects.muzzle(ev.o); g.sfx?.shot([ev.o[0], ev.o[2]], ev.w); }
        break;
      case 'fire': g.throwView.fire(ev.x, ev.y, ev.z, ev.r, ev.life); g.sfx?.boom([ev.x, ev.z]); break;
      case 'thrown': if (!mine) g.sfx?.throwIt(); break;
      case 'boom':
        g.effects.explosion([ev.x, ev.y, ev.z]);
        g.sfx?.boom([ev.x, ev.z]);
        g.ragdolls.blast(ev.x, ev.y, ev.z, (ev.r || CFG.BARREL.radius) * 1.3, CFG.BARREL.impulse * 4);
        break;
      case 'over': g.sfx?.fail(); g.hud.message('EVERYONE IS DOWN', 3); setTimeout(() => g.showResults(ev), 3000); break;
      default: break;
    }
  }
}
