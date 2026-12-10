/**
 * End-of-match results: ESCAPED / WIPED OUT, chapter reached, time, team kills and a row per
 * survivor (kills, revives). The host gets "Back to lobby" (it brings the whole squad); friends
 * wait for it. UI only.
 */
import { CFG } from '../config.js';

const $ = (id) => document.getElementById(id);

export class ResultsView {
  /** onLobby(): host pressed Back to lobby. */
  constructor(onLobby, onLeave) {
    this.root = $('results');
    $('res-lobby').onclick = () => onLobby();
    $('res-leave').onclick = () => onLeave?.();
  }

  get open() { return !this.root.hidden; }
  hide() { this.root.hidden = true; }

  /** ev: the 'won' or 'over' event; isHost decides the button. */
  show(ev, isHost, localId) {
    const won = ev.t === 'won';
    this.root.hidden = false;
    this.root.classList.toggle('won', won);
    $('res-title').textContent = won ? 'YOU ESCAPED!' : 'SQUAD WIPED OUT';
    $('res-sub').textContent = won ? 'The whole town will hear about this.' : `You reached chapter ${ev.mission ?? 1} of 3.`;
    const t = ev.time ?? 0;
    $('res-stats').innerHTML = '';
    for (const [k, v] of [['Time survived', `${Math.floor(t / 60)}m ${String(t % 60).padStart(2, '0')}s`], ['Zombies killed', ev.kills ?? 0], ['Chapter', won ? '3/3' : `${ev.mission ?? 1}/3`]]) {
      const d = document.createElement('div');
      const b = document.createElement('b'); b.textContent = String(v);
      const s = document.createElement('span'); s.textContent = k;
      d.append(b, s);
      $('res-stats').append(d);
    }
    const team = [...(ev.team || [])].sort((a, b) => b.kills - a.kills);
    const best = team[0]?.kills > 0 ? team[0].id : null;
    const body = $('res-team');
    body.innerHTML = '';
    for (const p of team) {
      const tr = document.createElement('tr');
      if (p.id === localId) tr.className = 'me';
      const cells = [`${p.name}${p.id === best ? ' ⭐' : ''}`, p.kills, p.revives, p.alive ? 'Alive' : 'Down'];
      cells.forEach((c, i) => {
        const td = document.createElement('td');
        td.textContent = String(c);
        if (i === 0) td.style.borderLeft = `4px solid ${CFG.PLAYER.colors[p.slot % 4]}`;
        tr.append(td);
      });
      body.append(tr);
    }
    $('res-lobby').hidden = !isHost;
    $('res-wait').hidden = isHost;
  }
}
