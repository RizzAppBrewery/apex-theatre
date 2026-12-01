import type { App } from '../game/App';
import { MAP_BY_ID } from '../data/maps';
import { h } from './dom';
import { topbar } from './screens';
import {
  SECTORS, SECTOR_BY_ID, PERKS, attackable, perksFor, held, enemySkill, loadConquest, newConquest, sectorSetup,
  type ConquestState, type ConquestOutcome,
} from '../game/conquest';

const SVG = 'http://www.w3.org/2000/svg';

/**
 * Strategic map for Dynamic Conquest: six sectors and their supply links, coloured by holder. Tap a sector for its
 * briefing; attack any enemy sector that borders yours, or answer a counter-attack first.
 */
export function conquestScreen(app: App, report?: ConquestOutcome): HTMLElement {
  const d = app.save.data;
  const st = loadConquest(d.conquest);
  if (!st) return conquestIntro(app);
  const targets = attackable(st);
  let sel: string = st.pending ?? targets[0] ?? st.last ?? SECTORS[0].id;

  const mapBox = h('div', { class: 'cq-map' });
  const side = h('div', { class: 'panel col cq-side' });
  const render = () => {
    mapBox.replaceChildren();
    const svg = document.createElementNS(SVG, 'svg');
    svg.setAttribute('viewBox', '0 0 100 100');
    svg.setAttribute('preserveAspectRatio', 'none');
    svg.classList.add('cq-links');
    const seen = new Set<string>();
    for (const s of SECTORS) for (const l of s.links) {
      const key = [s.id, l].sort().join('-');
      if (seen.has(key)) continue;
      seen.add(key);
      const o = SECTOR_BY_ID[l];
      const line = document.createElementNS(SVG, 'line');
      line.setAttribute('x1', String(s.x * 100)); line.setAttribute('y1', String(s.y * 100));
      line.setAttribute('x2', String(o.x * 100)); line.setAttribute('y2', String(o.y * 100));
      const front = st.owner[s.id] !== st.owner[l];
      line.setAttribute('class', front ? 'front' : st.owner[s.id] === 0 ? 'blue' : 'red');
      svg.appendChild(line);
    }
    mapBox.appendChild(svg);
    for (const s of SECTORS) {
      const own = st.owner[s.id];
      const cls = ['cq-node', own === 0 ? 'blue' : 'red', s.id === sel ? 'sel' : '', targets.includes(s.id) ? 'target' : '', st.pending === s.id ? 'threat' : '', s.hq !== undefined ? 'hq' : ''].join(' ');
      mapBox.appendChild(h('button', { class: cls, 'data-id': s.id, style: `left:${s.x * 100}%;top:${s.y * 100}%`, on: { click: () => { sel = s.id; render(); } } },
        h('span', { class: 'cq-icon' }, PERKS[s.perk].icon),
        h('b', null, s.name),
        h('small', null, st.pending === s.id ? 'UNDER ATTACK' : s.hq !== undefined ? (s.hq === 0 ? 'OUR HQ' : 'ENEMY HQ') : PERKS[s.perk].name)));
    }
    // briefing for the selected sector
    const sec = SECTOR_BY_ID[sel];
    const map = MAP_BY_ID[sec.map];
    const own = st.owner[sel];
    const canAttack = targets.includes(sel), mustDefend = st.pending === sel;
    const go = () => {
      app.startBattle(sectorSetup(st, sel, { quality: d.settings.quality, group: d.selected }));
    };
    const action = st.done !== null ? null
      : mustDefend ? h('button', { class: 'big-cta', 'data-act': 'go', style: 'background:var(--amber)', on: { click: go } }, 'Defend')
        : canAttack ? h('button', { class: 'big-cta', 'data-act': 'go', on: { click: go } }, 'Attack')
          : h('small', { class: 'muted' }, st.pending ? `Answer the counter-attack on ${SECTOR_BY_ID[st.pending].name} first.` : own === 0 ? 'Held. Attack an enemy sector on the front line.' : 'Not on the front line yet: take a bordering sector first.');
    side.replaceChildren(
      ...(report ? [h('div', { class: 'col cq-report' }, report.lines.map((l, i) => h('small', { style: `color:${report.won && i === 0 ? 'var(--green)' : 'var(--amber)'}` }, l)))] : []),
      ...(st.done !== null ? [h('b', { style: `font-size:20px;letter-spacing:3px;color:${st.done === 0 ? 'var(--green)' : 'var(--red)'}` }, st.done === 0 ? 'THEATRE LIBERATED' : 'CAMPAIGN LOST'),
        h('button', { class: 'big-cta', on: { click: () => { d.conquest = newConquest(); app.save.save(); app.setScreen(conquestScreen(app)); } } }, 'New campaign')] : []),
      h('div', { class: 'label' }, `${map.name} · ${sec.tod.toUpperCase()} · ${own === 0 ? 'HELD BY US' : 'ENEMY HELD'}`),
      h('b', { style: 'font-size:18px;letter-spacing:1px' }, sec.name),
    );
    if (action) side.appendChild(action);
    side.append(
      h('small', { class: 'muted' }, sec.desc),
      h('div', { class: 'kv' }, h('span', null, `${PERKS[sec.perk].icon} ${PERKS[sec.perk].name}`), h('span', null, own === 0 ? 'ours' : 'theirs')),
      h('small', null, PERKS[sec.perk].desc),
      h('div', { class: 'label', style: 'margin-top:6px' }, 'Perks in battle'),
      h('small', null, `Ours: ${ours.map((p) => PERKS[p].icon + ' ' + PERKS[p].name).join(', ') || 'none'}`),
      h('small', { class: 'muted' }, `Enemy: ${theirs.map((p) => PERKS[p].icon + ' ' + PERKS[p].name).join(', ') || 'none'}`),
      abandonButton(app));
  };
  const ours = perksFor(st, 0), theirs = perksFor(st, 1);
  render();

  const sBar = (label: string, v: number, col: string) => h('div', { class: 'cq-str' }, h('small', null, label), h('div', { class: 'bar' }, h('i', { style: `width:${v}%;background:${col}` })));
  const status = h('div', { class: 'panel row cq-status' },
    h('b', { style: 'white-space:nowrap' }, `TURN ${st.turn}`),
    h('span', { class: 'chip' }, `${held(st, 0)}/${SECTORS.length} sectors`),
    sBar('Our forces', st.strength[0], 'var(--blue, #4fb3ff)'),
    sBar(`Enemy · ${enemySkill(st).toUpperCase()}`, st.strength[1], 'var(--red)'));

  return h('div', { class: 'screen solid' },
    topbar(app, 'DYNAMIC CONQUEST', () => app.showMenu()),
    h('div', { class: 'row grow cq-wrap' }, h('div', { class: 'col cq-left' }, mapBox, status), side));
}

function abandonButton(app: App) {
  let armed = false;
  const b = h('button', { class: 'back', style: 'margin-top:4px' }, 'ABANDON CAMPAIGN') as HTMLButtonElement;
  b.addEventListener('click', () => {
    if (!armed) { armed = true; b.textContent = 'TAP AGAIN TO ABANDON'; b.style.borderColor = 'var(--red)'; return; }
    app.save.data.conquest = null;
    app.save.save();
    app.setScreen(conquestScreen(app));
  });
  return b;
}

function conquestIntro(app: App): HTMLElement {
  const start = () => {
    const st: ConquestState = newConquest();
    app.save.data.conquest = st;
    app.save.save();
    app.setScreen(conquestScreen(app));
  };
  return h('div', { class: 'screen solid' },
    topbar(app, 'DYNAMIC CONQUEST', () => app.showMenu()),
    h('div', { class: 'row grow scroll', style: 'align-items:flex-start;gap:14px;margin-top:10px;flex-wrap:wrap' },
      h('div', { class: 'panel col', style: 'flex:1 1 320px' },
        h('b', { style: 'font-size:18px;letter-spacing:2px' }, 'Liberate the theatre'),
        h('p', { style: 'margin:0;line-height:1.45' }, 'Six sectors, one battle at a time. You start with Kestrel FOB; the enemy holds the rest. Attack any enemy sector that borders yours. Every sector gives whoever holds it a perk in battle, and after every fight the enemy may counter-attack one of yours, which must be defended next.'),
        h('p', { style: 'margin:0;line-height:1.45' }, 'Take Red Command to win. Lose Kestrel FOB and the offensive is over. Progress saves after every battle, so you can stop and resume any time.')),
      h('div', { class: 'panel col', style: 'flex:1 1 240px' },
        h('div', { class: 'label' }, 'Sector perks'),
        Object.values(PERKS).map((p) => h('div', { class: 'kv' }, h('span', null, `${p.icon} ${p.name}`), h('small', null, p.desc))))),
    h('div', { class: 'row', style: 'justify-content:flex-end;margin-top:8px' }, h('button', { class: 'big-cta', on: { click: start } }, 'Begin campaign')));
}
