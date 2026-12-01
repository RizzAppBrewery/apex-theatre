import type { App } from '../game/App';
import { MAX_SCALE, SCALE_OPTIONS, defaultScale, missionScale, missionReserve } from '../game/scale';
import { BETA_UNLOCK_ALL } from '../game/beta';
import { DEFAULT_SKILL } from '../game/difficulty';
import { reserveFor } from '../sim/ai/BattleDirector';
import { defaultCamo } from '../game/App';
import { VEHICLES, VEHICLE_BY_ID, byBranch, type VehicleDef } from '../data/vehicles';
import { MAPS, MAP_BY_ID, type TimeOfDay } from '../data/maps';
import { CLIMATE, WEATHER, type WeatherKind } from '../sim/world/Weather';
import { SHELLS, WEAPONS, shellPenAt, type Domain, type ShellDef } from '../data/weapons';
import { MISSIONS, type MissionDef } from '../sim/missions/missions';
import { CAMOS, BRANCH_CAMOS } from '../render/models';
import { Unit } from '../sim/world/Unit';
import { getLayout } from '../sim/damage/layout';
import { resolveImpact, type ImpactReport } from '../sim/damage/DamageModel';
import { penKind } from '../sim/ballistics/armor';
import { Rng } from '../core/math';
import type { Skill } from '../sim/ai/AI';
import type { BattleMode, BattleResult, BattleSetup } from '../game/types';
import { levelFor, canUnlock, requiredLevel, RANKS, MEDALS, dailyChallenges, today, type Applied } from '../game/progression';
import { h, seg, rangeRow, toggleRow } from './dom';
import { conquestScreen } from './conquestScreen';
import { loadConquest, held, SECTOR_BY_ID, type ConquestOutcome } from '../game/conquest';
import { fmtTime } from './hud/Hud';
import type { QualityName } from '../render/engine/Renderer';

const DOMAINS: Domain[] = ['ground', 'air', 'naval'];
const TODS: { v: TimeOfDay; label: string }[] = [
  { v: 'dawn', label: 'Dawn' }, { v: 'noon', label: 'Noon' }, { v: 'dusk', label: 'Dusk' }, { v: 'storm', label: 'Storm' }, { v: 'night', label: 'Night' },
];

export function topbar(app: App, title: string, back: () => void, extra?: HTMLElement) {
  const d = app.save.data;
  const lv = levelFor(d.xp);
  return h('div', { class: 'topbar' },
    h('div', { class: 'row' }, h('button', { class: 'back', on: { click: back } }, '‹ BACK'), h('b', { style: 'letter-spacing:3px;font-size:16px' }, title)),
    h('div', { class: 'row' }, extra ?? null,
      h('span', { class: 'chip' }, 'CR ', h('b', { class: 'num' }, d.credits.toLocaleString())),
      h('span', { class: 'chip' }, h('b', null, lv.name))));
}

// ===================================================================== main menu
export function mainMenu(app: App): HTMLElement {
  const d = app.save.data;
  const lv = levelFor(d.xp);
  const item = (label: string, sub: string, cls: string, fn: () => void) =>
    h('button', { class: `mbtn ${cls}`, on: { click: fn } }, h('span', null, label), h('small', null, sub));
  const group = DOMAINS.map((dm) => VEHICLE_BY_ID[d.selected[dm]]?.short ?? '—').join(' · ');
  const ch = dailyChallenges(today());
  const prog = d.career.challengeDay === today() ? d.career.challengeProgress : {};
  return h('div', { class: 'screen dim' },
    h('div', { class: 'topbar' },
      h('div', { class: 'brand' }, h('h1', null, 'APEX ', h('b', null, 'THEATER')), h('small', null, BETA_UNLOCK_ALL ? 'MODERN ARMS · BETA' : 'MODERN ARMS')),
      h('div', { class: 'row' },
        h('span', { class: 'chip' }, 'CR ', h('b', { class: 'num' }, d.credits.toLocaleString())),
        h('span', { class: 'chip' }, h('b', null, lv.name), h('span', { class: 'num' }, ` ${lv.into}/${lv.need}`)))),
    h('div', { class: 'col grow', style: 'align-items:flex-start;gap:10px;min-height:0' },
      h('div', { class: 'menu-grid' },
        item('Combined Arms Ops', `Hot-swap · ${group}`, 'primary', () => app.setScreen(battleSetup(app, 'ops'))),
        item('Dynamic Conquest', conquestSub(app), 'primary', () => app.setScreen(conquestScreen(app))),
        item('Boot Camp', d.tutorialDone ? 'Replay the tutorial' : 'Start here · +1,500 CR', d.tutorialDone ? 'alt' : 'sel', () => app.startBattle(bootcampSetup(app))),
        item('Campaign', `${Object.values(d.campaign).filter((c) => c.stars > 0).length}/${MISSIONS.length} missions`, '', () => app.setScreen(campaignScreen(app))),
        item('Skirmish', 'Custom battle', '', () => app.setScreen(battleSetup(app, 'skirmish'))),
        item('Firing Range', 'Practice targets', 'alt', () => app.setScreen(battleSetup(app, 'range'))),
        item('Spectate', 'AI vs AI · cinematic cams', 'alt', () => app.setScreen(battleSetup(app, 'spectate'))),
        item('Hangar', 'Vehicles · X-ray', 'alt', () => app.setScreen(hangar(app, 'ground'), true, 0.22)),
        item('Career', `${d.career.medals.length}/${MEDALS.length} medals`, 'warn', () => app.setScreen(careerScreen(app))),
        item('Settings', 'Controls · graphics', 'warn', () => app.setScreen(settingsScreen(app)))),
      h('div', { class: 'panel col challenges' },
        h('div', { class: 'label' }, 'Daily challenges'),
        ch.map((c) => {
          const done = d.career.challengeDay === today() && d.career.challengesDone.includes(c.id);
          const p = Math.min(c.goal, prog[c.id] ?? 0);
          return h('div', { class: 'col', style: 'gap:3px' },
            h('div', { class: 'kv', style: 'border:0;padding:0' }, h('span', null, c.label), h('span', { class: 'num', style: done ? 'color:var(--green)' : '' }, done ? '✓' : `${p}/${c.goal}`)),
            h('div', { class: 'bar' }, h('i', { style: `width:${(p / c.goal) * 100}%` })));
        }))));
}

/** Boot camp always runs on the littoral range with the player's selected strike group. */
export function bootcampSetup(app: App): BattleSetup {
  const sel = app.save.data.selected;
  return {
    mode: 'bootcamp', map: 'hormuz', tod: 'noon', seed: 4242, group: { ground: sel.ground, air: sel.air, naval: sel.naval }, start: 'ground',
    scale: 0, skill: 'recruit', domains: ['ground', 'air', 'naval'], reserve: [0, 0], timeLimit: 0,
  };
}

// ===================================================================== battle setup (ops / skirmish / range)
export function battleSetup(app: App, mode: BattleMode): HTMLElement {
  const d = app.save.data;
  const q = d.settings.quality;
  const st = {
    map: 'hormuz', tod: 'noon' as TimeOfDay, weather: 'dynamic' as WeatherKind | 'dynamic', scale: defaultScale(mode, q), skill: DEFAULT_SKILL as Skill,
    domains: new Set<Domain>(mode === 'skirmish' ? ['ground', 'air'] : DOMAINS),
    group: { ...d.selected } as Record<Domain, string>, start: 'ground' as Domain,
  };
  const body = h('div', { class: 'col grow scroll', style: 'margin-top:10px' });
  const title = mode === 'ops' ? 'COMBINED ARMS OPS' : mode === 'skirmish' ? 'SKIRMISH' : mode === 'spectate' ? 'SPECTATE · AI VS AI' : 'FIRING RANGE';
  const render = () => {
    body.replaceChildren();
    const map = MAP_BY_ID[st.map];
    if (!map.hasSea) { st.domains.delete('naval'); if (st.start === 'naval') st.start = 'ground'; }
    body.append(
      h('div', { class: 'label' }, 'Theater'),
      h('div', { class: 'grid-cards' }, MAPS.map((m) => h('button', { class: `vcard ${m.id === st.map ? 'on' : ''}`, on: { click: () => { st.map = m.id; render(); } } },
        h('b', null, m.name), h('small', null, `${m.region}${m.hasSea ? '' : ' · land only'}`)))),
      h('small', { class: 'muted' }, map.desc),
    );
    if (mode !== 'range') {
      body.append(
        h('div', { class: 'setrow' }, h('span', { class: 'label' }, 'Time of day'), seg(TODS, st.tod, (v) => { st.tod = v; })),
        h('div', { class: 'setrow' }, h('span', { class: 'label' }, 'Weather'), seg([{ v: 'dynamic' as WeatherKind | 'dynamic', label: 'Dynamic' },
          ...CLIMATE[map.kind].map((k) => ({ v: k as WeatherKind | 'dynamic', label: WEATHER[k].label.replace('TROPICAL ', '').toLowerCase().replace(/^./, (c) => c.toUpperCase()) }))],
        CLIMATE[map.kind].includes(st.weather as WeatherKind) ? st.weather : 'dynamic', (v) => { st.weather = v; })),
        h('div', { class: 'setrow' }, h('span', { class: 'label' }, 'Battle scale'),
          seg(SCALE_OPTIONS.filter((o) => o.v <= MAX_SCALE[q]), st.scale, (v) => { st.scale = v; })),
        h('div', { class: 'setrow' }, h('span', { class: 'label' }, mode === 'spectate' ? 'AI skill' : 'Enemy skill'), seg([{ v: 'recruit', label: 'Recruit' }, { v: 'veteran', label: 'Veteran' }, { v: 'ace', label: 'Ace' }], st.skill, (v) => { st.skill = v as Skill; })),
      );
    }
    if (mode === 'skirmish') {
      body.append(h('div', { class: 'setrow' }, h('span', { class: 'label' }, 'Domains in play'),
        h('div', { class: 'seg' }, DOMAINS.filter((dm) => dm !== 'naval' || map.hasSea).map((dm) => h('button', { class: st.domains.has(dm) ? 'on' : '', on: { click: () => {
          if (st.domains.has(dm) && st.domains.size > 1) st.domains.delete(dm); else st.domains.add(dm);
          if (!st.domains.has(st.start)) st.start = [...st.domains][0];
          render();
        } } }, dm.toUpperCase())))));
    }
    if (mode === 'spectate') {
      body.append(h('small', { class: 'muted', style: 'margin-top:6px' },
        'Both sides are AI. Track, cockpit, missile, deck and free cameras; the auto director follows the action. Drag to look around, use the stick to fly the free camera.'));
      return;
    }
    // strike group
    const doms = DOMAINS.filter((dm) => (mode === 'skirmish' || mode === 'range' ? st.domains.has(dm) || mode === 'range' : true) && (dm !== 'naval' || map.hasSea));
    body.append(h('div', { class: 'label', style: 'margin-top:6px' }, mode === 'ops' ? 'Strike group (hot-swap between them in battle)' : 'Your vehicles'),
      h('div', { class: 'grid-cards' }, doms.map((dm) => {
        const def = VEHICLE_BY_ID[st.group[dm]];
        return h('div', { class: `vcard ${st.start === dm ? 'on' : ''}` },
          h('small', null, dm.toUpperCase() + (st.start === dm ? ' · STARTS HERE' : '')),
          h('b', null, def.name),
          h('div', { class: 'row', style: 'gap:6px;margin-top:4px' },
            h('button', { class: 'back', on: { click: () => { st.group[dm] = nextOwned(app, dm, st.group[dm]); render(); } } }, 'CHANGE'),
            h('button', { class: 'back', disabled: st.start === dm, on: { click: () => { st.start = dm; render(); } } }, 'START')));
      })));
  };
  render();
  const deploy = () => {
    const doms = mode === 'ops' || mode === 'range' || mode === 'spectate' ? DOMAINS : [...st.domains];
    const map = MAP_BY_ID[st.map];
    const domains = doms.filter((dm) => dm !== 'naval' || map.hasSea);
    const group: Partial<Record<Domain, string>> = {};
    if (mode !== 'spectate') for (const dm of domains) group[dm] = st.group[dm];
    const setup: BattleSetup = {
      mode, map: st.map, tod: mode === 'range' ? 'noon' : st.tod, seed: (Date.now() % 100000) + 1, group, start: domains.includes(st.start) ? st.start : domains[0],
      scale: st.scale, skill: st.skill, domains, reserve: [reserveFor(st.scale), reserveFor(st.scale)], timeLimit: mode === 'range' ? 0 : 1200,
      weather: CLIMATE[MAP_BY_ID[st.map].kind].includes(st.weather as WeatherKind) ? st.weather : 'dynamic',
    };
    app.startBattle(setup);
  };
  return h('div', { class: 'screen solid' },
    topbar(app, title, () => app.showMenu()),
    body,
    h('div', { class: 'row', style: 'justify-content:flex-end;margin-top:8px' }, h('button', { class: 'big-cta', on: { click: deploy } }, mode === 'spectate' ? 'Watch' : 'Deploy')));
}

function nextOwned(app: App, dm: Domain, cur: string) {
  const list = byBranch(dm).filter((v) => app.save.isUnlocked(v.id));
  const i = list.findIndex((v) => v.id === cur);
  return list[(i + 1) % list.length]?.id ?? cur;
}

// ===================================================================== campaign
export function campaignScreen(app: App): HTMLElement {
  const d = app.save.data;
  const list = h('div', { class: 'grid-cards scroll grow', style: 'margin-top:10px;align-content:start' });
  MISSIONS.forEach((m, i) => {
    const prev = i === 0 || (d.campaign[MISSIONS[i - 1].id]?.stars ?? 0) > 0 || d.settings.sandbox || BETA_UNLOCK_ALL;
    const stars = d.campaign[m.id]?.stars ?? 0;
    list.appendChild(h('button', { class: `vcard ${prev ? '' : 'locked'}`, disabled: !prev, on: { click: () => app.setScreen(briefing(app, m)) } },
      h('small', null, `${String(i + 1).padStart(2, '0')} · ${MAP_BY_ID[m.map].name} · ${m.tod.toUpperCase()}`),
      h('b', null, m.name),
      h('span', { class: 'stars' }, '★'.repeat(stars) + '☆'.repeat(3 - stars)),
      h('small', null, prev ? Object.values(m.group).map((id) => VEHICLE_BY_ID[id!].short).join(' · ') : 'Complete the previous mission')));
  });
  return h('div', { class: 'screen solid' }, topbar(app, 'CAMPAIGN', () => app.showMenu()), list);
}

function briefing(app: App, m: MissionDef): HTMLElement {
  const map = MAP_BY_ID[m.map];
  const deploy = () => app.startBattle({
    mode: 'campaign', map: m.map, tod: m.tod, seed: 100 + MISSIONS.indexOf(m) * 17, group: m.group, start: m.start,
    scale: missionScale(m.scale, app.save.data.settings.quality), skill: DEFAULT_SKILL, domains: m.domains,
    reserve: missionReserve(m.reserve, missionScale(m.scale, app.save.data.settings.quality)),
    timeLimit: m.timeLimit, mix: m.mix, enemyPool: m.enemyPool, mission: m,
  });
  return h('div', { class: 'screen solid' },
    topbar(app, m.name.toUpperCase(), () => app.setScreen(campaignScreen(app))),
    h('div', { class: 'row grow scroll', style: 'align-items:flex-start;gap:14px;margin-top:10px;flex-wrap:wrap' },
      h('div', { class: 'panel col', style: 'flex:1 1 300px' },
        h('div', { class: 'label' }, `${map.name} · ${map.region} · ${m.tod}`),
        h('p', { style: 'margin:0;line-height:1.45' }, m.brief),
        h('div', { class: 'label' }, 'Objectives'),
        m.objectives.map((o) => h('div', { class: 'kv' }, h('span', null, o.label), h('span', null, o.optional ? 'optional' : 'required'))),
        h('div', { class: 'kv' }, h('span', null, 'Par time (3rd star)'), h('span', { class: 'num' }, fmtTime(m.par)))),
      h('div', { class: 'panel col', style: 'flex:1 1 220px' },
        h('div', { class: 'label' }, 'Strike group'),
        Object.entries(m.group).map(([dm, id]) => h('div', { class: 'kv' }, h('span', null, dm.toUpperCase() + (dm === m.start ? ' · start' : '')), h('span', null, VEHICLE_BY_ID[id!].name))),
        h('div', { class: 'kv' }, h('span', null, 'Reward'), h('span', { class: 'num' }, `${m.reward.credits} CR · ${m.reward.xp} XP`)))),
    h('div', { class: 'row', style: 'justify-content:flex-end;margin-top:8px' }, h('button', { class: 'big-cta', on: { click: deploy } }, 'Deploy')));
}

// ===================================================================== hangar
export function hangar(app: App, branch: Domain, selId?: string): HTMLElement {
  const d = app.save.data;
  let sel = VEHICLE_BY_ID[selId ?? d.selected[branch]] ?? byBranch(branch)[0];
  app.showroom.mode = 'model';
  app.showVehicle(sel.id);
  const list = h('div', { class: 'col scroll', style: 'width:min(240px,32vw);gap:6px' });
  const info = h('div', { class: 'panel col', style: 'width:min(300px,40vw);max-height:100%;overflow:auto' });
  const stage = h('div', { class: 'stage grow' });
  const pa = { shell: '', dist: 500, report: null as ImpactReport | null, t: 0, raf: 0 };

  const renderList = () => {
    list.replaceChildren(...byBranch(branch).sort((a, b) => a.rank - b.rank || a.cost - b.cost).map((v) => {
      const owned = app.save.isUnlocked(v.id);
      return h('button', { class: `vcard ${v.id === sel.id ? 'on' : ''} ${owned ? '' : 'locked'}`, on: { click: () => { sel = v; app.showVehicle(v.id); renderList(); renderInfo(); } } },
        h('b', null, v.short, d.selected[branch] === v.id ? h('span', { style: 'color:var(--green)' }, ' ●') : null),
        h('small', null, `${v.role} · Tier ${v.rank}${owned ? '' : ` · ${v.cost.toLocaleString()} CR`}`));
    }));
  };
  const shellsFor = (v: VehicleDef) => {
    // rounds that can hit this vehicle class from every branch, for analysis
    const ids = new Set<string>();
    for (const w of Object.values(WEAPONS)) for (const s of w.shells ?? []) ids.add(s);
    return [...ids].map((id) => SHELLS[id]).filter((s) => s.pen > 0 && (v.branch === 'ground' ? s.caliber >= 20 : true)).sort((a, b) => b.pen - a.pen);
  };
  const renderInfo = () => {
    const owned = app.save.isUnlocked(sel.id);
    const un = canUnlock(d, sel);
    const camos = BRANCH_CAMOS[branch];
    const curCamo = d.camo[sel.id] ?? defaultCamo(branch);
    const a = sel.armor;
    const mode = app.showroom.mode;
    info.replaceChildren(h('div', { class: 'col' },
      h('div', { class: 'label' }, `${sel.role} · ${sel.faction === 'west' ? 'Western' : 'Eastern'} · Tier ${sel.rank}`),
      h('b', { style: 'font-size:18px;letter-spacing:1px' }, sel.name),
      h('small', { class: 'muted' }, sel.desc),
      h('div', { class: 'stat' },
        h('span', null, 'Top speed'), h('span', { class: 'num' }, sel.branch === 'naval' ? `${(sel.maxSpeed * 1.944).toFixed(0)} kn` : `${Math.round(sel.maxSpeed * 3.6)} km/h`),
        h('span', null, 'Armor front KE/CE'), h('span', { class: 'num' }, `${a.front.ke}/${a.front.ce} mm${a.front.era ? ' +ERA' : ''}`),
        h('span', null, 'Armor side'), h('span', { class: 'num' }, `${a.side.ke}/${a.side.ce} mm`),
        h('span', null, 'Crew'), h('span', { class: 'num' }, String(sel.crew)),
        h('span', null, 'Radar / optics'), h('span', { class: 'num' }, `${sel.radar ? (sel.radar / 1000).toFixed(0) + ' km' : 'none'} · Gen ${sel.thermal}`),
        h('span', null, 'Defenses'), h('span', { class: 'num' }, [sel.aps ? `APS ${sel.aps}` : '', sel.smoke ? `smoke ${sel.smoke}` : '', sel.countermeasures ? `CM ${sel.countermeasures}` : ''].filter(Boolean).join(' · ') || 'none'),
        h('span', null, 'Mastery'), h('span', { class: 'num' }, `${d.mastery[sel.id] ?? 0} XP`)),
      h('div', { class: 'label' }, 'Armament'),
      sel.mounts.map((m) => h('div', { class: 'kv' }, h('span', null, WEAPONS[m.weapon]?.name ?? m.weapon), h('span', { class: 'num' }, `×${m.ammo}`))),
      h('div', { class: 'row', style: 'flex-wrap:wrap;gap:6px' },
        owned ? h('button', { class: 'big-cta', disabled: d.selected[branch] === sel.id, on: { click: () => { d.selected[branch] = sel.id; app.save.save(); renderList(); renderInfo(); } } }, d.selected[branch] === sel.id ? 'Selected' : 'Select')
          : h('button', { class: 'big-cta', disabled: !un.ok, on: { click: () => { if (!canUnlock(d, sel).ok) return; d.credits -= sel.cost; d.unlocked.push(sel.id); app.save.save(); app.toast(`${sel.name} unlocked`); app.setScreen(hangar(app, branch, sel.id), true, 0.22); } } }, un.ok ? un.why : un.why),
        h('button', { class: 'back', on: { click: () => { const i = camos.indexOf(curCamo); d.camo[sel.id] = camos[(i + 1) % camos.length]; app.save.save(); app.showVehicle(sel.id); renderInfo(); } } }, `CAMO: ${CAMOS[curCamo % CAMOS.length].name}`)),
      h('div', { class: 'seg' },
        h('button', { class: mode === 'model' ? 'on' : '', on: { click: () => setMode('model') } }, 'MODEL'),
        h('button', { class: mode === 'xray' ? 'on' : '', on: { click: () => setMode('xray') } }, 'X-RAY'),
        h('button', { class: mode === 'armor' ? 'on' : '', on: { click: () => setMode('armor') } }, 'PROTECTION')),
      mode === 'armor' ? protectionPanel() : null,
      !owned && requiredLevel(sel) > levelFor(d.xp).level ? h('small', { style: 'color:var(--amber)' }, `Reach ${RANKS[requiredLevel(sel)]} to unlock`) : null,
    ));
  };
  const protectionPanel = () => {
    const shells = shellsFor(sel);
    if (!pa.shell || !SHELLS[pa.shell]) pa.shell = shells[0]?.id ?? '';
    const sh = SHELLS[pa.shell];
    const select = h('select', { class: 'sel', on: { change: (e: Event) => { pa.shell = (e.target as HTMLSelectElement).value; updateArmor(); renderInfo(); } } },
      shells.map((s) => h('option', { value: s.id, selected: s.id === pa.shell }, `${s.name} · ${s.type} · ${s.pen} mm`)));
    const res = pa.report;
    return h('div', { class: 'col' },
      h('small', { class: 'muted' }, 'Colors show whether the round defeats each plate from your viewing angle. Tap the vehicle to fire a test round.'),
      select,
      rangeRow('Range', 100, 3000, 50, pa.dist, (v) => `${v} m`, (v) => { pa.dist = v; updateArmor(); }),
      h('div', { class: 'kv' }, h('span', null, 'Penetration at range'), h('span', { class: 'num' }, sh ? `${Math.round(effPen(sh, pa.dist))} mm` : '—')),
      res ? h('div', { class: 'panel col', style: 'padding:6px 8px' },
        h('b', { style: `color:${res.result === 'pen' ? 'var(--red)' : res.result === 'ricochet' ? 'var(--cyan)' : 'var(--green)'}` }, res.result === 'pen' ? (res.killed ? 'PENETRATION · KNOCKOUT' : 'PENETRATION') : res.result === 'ricochet' ? 'RICOCHET' : res.result === 'nonpen' ? 'NON-PENETRATION' : 'MODULE HIT'),
        h('small', null, `${res.part} ${res.face} · ${res.angleDeg.toFixed(0)}° · armor ${res.effThickness.toFixed(0)} mm vs ${res.effPen.toFixed(0)} mm${res.eraTriggered ? ' · ERA' : ''}`),
        res.damaged.length ? h('small', null, `Damaged: ${[...new Set(res.damaged.map((x) => getLayout(sel).modules[x.idx].name))].join(', ')}`) : null) : null);
  };
  const updateArmor = () => {
    const sh = SHELLS[pa.shell];
    if (sh) app.showroom.xray.setArmorView(app.showroom.mode === 'armor', effPen(sh, pa.dist), penKind(sh.type));
  };
  const setMode = (m: 'model' | 'xray' | 'armor') => {
    app.showroom.mode = m;
    pa.report = null;
    app.showroom.xray.clearShot();
    if (m !== 'armor') app.showroom.xray.setArmorView(false, 0, 'KE');
    renderInfo();
    updateArmor();
  };
  app.showroom.onTap = null;
  // tap to test-fire in protection analysis
  const testFire = (nx: number, ny: number) => {
    if (app.showroom.mode !== 'armor') return;
    const sh = SHELLS[pa.shell];
    if (!sh) return;
    const { origin, dir } = app.showroom.xray.pick(nx, ny);
    const u = new Unit(sel, 1);
    u.pos.set(0, 0, 0);
    const kind = penKind(sh.type);
    const rep = resolveImpact(u, origin, dir, 2000, { kind, pen: kind === 'KE' ? effPen(sh, pa.dist) : sh.pen, dmg: sh.dmg, explosive: sh.explosive, label: sh.name }, new Rng(Date.now() % 9999), null, 0);
    if (!rep) { app.toast('Missed the vehicle'); return; }
    pa.report = rep;
    pa.t = 0;
    const frac = new Float32Array(u.modHp.length);
    for (let i = 0; i < frac.length; i++) frac[i] = u.modHp[i] / u.modMax[i];
    app.showroom.xray.setArmorView(false, 0, 'KE');
    app.showroom.xray.setModuleHealth(frac, new Set(rep.damaged.map((x) => x.idx)));
    app.showroom.mode = 'xray';
    cancelAnimationFrame(pa.raf);
    const anim = () => {
      pa.t += 1 / 60;
      app.showroom.xray.showShot(rep, Math.min(1, pa.t / 0.6), Math.max(0, Math.min(1, (pa.t - 0.6) / 0.8)));
      if (pa.t < 1.6 && document.body.contains(stage)) pa.raf = requestAnimationFrame(anim);
      else { app.showroom.mode = 'armor'; app.showroom.xray.setArmorView(true, effPen(sh, pa.dist), kind); }
    };
    anim();
    renderInfo();
  };
  renderList();
  renderInfo();
  const tabs = h('div', { class: 'seg' }, DOMAINS.map((b) => h('button', { class: b === branch ? 'on' : '', on: { click: () => app.setScreen(hangar(app, b), true, 0.22) } }, b.toUpperCase())));
  const root = h('div', { class: 'screen' },
    topbar(app, 'HANGAR', () => { app.showroom.mode = 'model'; app.showroom.xray.setArmorView(false, 0, 'KE'); app.showMenu(); }, tabs),
    h('div', { class: 'row grow', style: 'align-items:stretch;gap:10px;margin-top:8px;min-height:0' }, list, stage, info));
  queueMicrotask(() => { app.showroom.onTap = testFire; });
  return root;
}

function effPen(s: ShellDef, dist: number) { return s.type === 'APFSDS' || s.type === 'AP' || s.type === 'API' ? shellPenAt(s, dist) : s.pen; }

// ===================================================================== settings
export function settingsScreen(app: App): HTMLElement {
  const s = app.save.data.settings;
  const save = () => app.save.save();
  const io = h('textarea', { class: 'io', placeholder: 'Paste a save backup here to import', rows: 3 }) as HTMLTextAreaElement;
  let resetArmed = false;
  const resetBtn = h('button', { class: 'back', style: 'border-color:var(--red)' }, 'RESET PROGRESS');
  resetBtn.addEventListener('click', () => {
    if (!resetArmed) { resetArmed = true; resetBtn.textContent = 'TAP AGAIN TO ERASE'; setTimeout(() => { resetArmed = false; resetBtn.textContent = 'RESET PROGRESS'; }, 3000); return; }
    app.save.reset(); app.toast('Progress reset'); app.showMenu();
  });
  const section = (t: string, ...rows: (HTMLElement | null)[]) => h('div', { class: 'panel col' }, h('div', { class: 'label' }, t), rows);
  return h('div', { class: 'screen solid' },
    topbar(app, 'SETTINGS', () => app.showMenu()),
    h('div', { class: 'settings scroll grow' },
      section('Graphics',
        h('div', { class: 'setrow' }, h('span', { class: 'label' }, 'Quality'), seg([{ v: 'low', label: 'Low' }, { v: 'medium', label: 'Medium' }, { v: 'high', label: 'High' }, { v: 'ultra', label: 'Ultra' }], s.quality, (v) => { s.quality = v as QualityName; save(); app.applyQuality(); })),
        h('small', { class: 'muted' }, 'Low 0.75× · Medium 1.0× · High 1.25× + shadows · Ultra 1.5× + 40 units. Resolution adapts to hold 60 FPS.'),
        toggleRow('FPS / draw-call counter', s.fps, (v) => { s.fps = v; save(); }),
        toggleRow('Cinematic kill cam and camera shake', s.cinematic, (v) => { s.cinematic = v; save(); })),
      section('Controls',
        rangeRow('Aim sensitivity', 0.3, 2.5, 0.05, s.sensitivity, (v) => v.toFixed(2), (v) => { s.sensitivity = v; save(); }),
        toggleRow('Invert vertical aim', s.invertY, (v) => { s.invertY = v; save(); }),
        toggleRow('Aim assist (touch)', s.aimAssist, (v) => { s.aimAssist = v; save(); }),
        toggleRow('Gyro fine-aim while zoomed', s.gyro, (v) => { s.gyro = v; save(); }),
        h('div', { class: 'setrow' }, h('span', { class: 'label' }, 'Jet flight model'), seg([{ v: 'instructor', label: 'Instructor (aim to fly)' }, { v: 'ace', label: 'Ace (direct stick)' }], s.flightMode, (v) => { s.flightMode = v as 'instructor' | 'ace'; save(); })),
        rangeRow('HUD scale', 0.8, 1.4, 0.05, s.hudScale, (v) => v.toFixed(2), (v) => { s.hudScale = v; save(); }),
        rangeRow('HUD opacity', 0.4, 1, 0.02, s.hudOpacity, (v) => `${Math.round(v * 100)}%`, (v) => { s.hudOpacity = v; save(); }),
        toggleRow('Haptics', s.haptics, (v) => { s.haptics = v; save(); app.haptic('medium'); }),
        toggleRow('Auto smoke on laser warning', s.autoSmoke, (v) => { s.autoSmoke = v; save(); }),
        toggleRow('Auto flares / decoys on missile warning', s.autoCm, (v) => { s.autoCm = v; save(); })),
      section('Audio',
        rangeRow('Master', 0, 1, 0.05, s.master, (v) => `${Math.round(v * 100)}%`, (v) => { s.master = v; save(); }),
        rangeRow('Effects', 0, 1, 0.05, s.sfx, (v) => `${Math.round(v * 100)}%`, (v) => { s.sfx = v; save(); }),
        rangeRow('Music', 0, 1, 0.05, s.music, (v) => `${Math.round(v * 100)}%`, (v) => { s.music = v; save(); }),
        toggleRow('Mute', s.muted, (v) => { s.muted = v; save(); })),
      section('Profile',
        h('div', { class: 'setrow' }, h('span', { class: 'label' }, 'Callsign'), inputBox(s.callsign, 12, (v) => { s.callsign = v.toUpperCase() || 'VIPER'; save(); })),
        h('div', { class: 'setrow' }, h('span', { class: 'label' }, 'Hull number'), inputBox(s.hullNumber, 3, (v) => { s.hullNumber = v.replace(/[^0-9A-Z]/gi, '').slice(0, 3) || '07'; save(); }))),
      section('Data',
        toggleRow('Sandbox (unlock everything)', s.sandbox, (v) => { s.sandbox = v; save(); }),
        h('div', { class: 'row', style: 'flex-wrap:wrap' },
          h('button', { class: 'back', on: { click: () => { const data = app.save.export(); io.value = data; navigator.clipboard?.writeText(data).then(() => app.toast('Save copied to clipboard'), () => app.toast('Save shown below: copy it manually')); } } }, 'EXPORT'),
          h('button', { class: 'back', on: { click: () => { try { app.save.import(io.value.trim()); app.toast('Save imported'); app.showMenu(); } catch (e) { app.toast((e as Error).message || 'Invalid save'); } } } }, 'IMPORT'),
          resetBtn),
        io)));
}

function inputBox(v: string, max: number, on: (v: string) => void) {
  const i = h('input', { type: 'text', value: v, maxlength: String(max), class: 'txt' }) as HTMLInputElement;
  i.addEventListener('change', () => on(i.value.trim()));
  return i;
}

// ===================================================================== career
export function careerScreen(app: App): HTMLElement {
  const d = app.save.data;
  const c = d.career;
  const lv = levelFor(d.xp);
  const ch = dailyChallenges(today());
  const kv = (k: string, v: string) => h('div', { class: 'kv' }, h('span', null, k), h('span', { class: 'num' }, v));
  return h('div', { class: 'screen solid' },
    topbar(app, 'CAREER', () => app.showMenu()),
    h('div', { class: 'settings scroll grow' },
      h('div', { class: 'panel col' },
        h('div', { class: 'label' }, `${d.settings.callsign} · Hull ${d.settings.hullNumber}`),
        h('b', { style: 'font-size:18px' }, lv.name),
        h('div', { class: 'bar' }, h('i', { style: `width:${(lv.into / lv.need) * 100}%` })),
        kv('Experience', `${lv.into} / ${lv.need}`),
        kv('Sorties / wins', `${c.sorties} / ${c.wins}`),
        kv('Ground kills', String(c.kills.ground)), kv('Aircraft downed', String(c.kills.air)), kv('Ships sunk', String(c.kills.naval)),
        kv('Deaths', String(c.deaths)), kv('Longest kill', `${(c.longestKill / 1000).toFixed(2)} km`), kv('BVR record', `${(c.bvrRecord / 1000).toFixed(1)} km`),
        kv('Missiles intercepted', String(c.intercepts)), kv('APS saves', String(c.apsSaves)), kv('Objectives captured', String(c.captures)),
        kv('Installations destroyed', String(c.structures)), kv('Call-in kills', String(c.supportKills)), kv('Storm victories', String(c.stormWins)),
        kv('Conquest sectors taken', String(c.sectorsTaken)), kv('Time in combat', fmtTime(c.playTime))),
      h('div', { class: 'panel col' },
        h('div', { class: 'label' }, `Medals · ${c.medals.length}/${MEDALS.length}`),
        h('div', { class: 'medals' }, MEDALS.map((m) => h('div', { class: `medal ${c.medals.includes(m.id) ? 'on' : ''}` }, h('b', null, m.name), h('small', null, m.desc))))),
      h('div', { class: 'panel col' },
        h('div', { class: 'label' }, 'Daily challenges'),
        ch.map((x) => kv(x.label, c.challengeDay === today() && c.challengesDone.includes(x.id) ? 'DONE' : `${Math.min(x.goal, c.challengeDay === today() ? c.challengeProgress[x.id] ?? 0 : 0)}/${x.goal} · ${x.reward} CR`))),
      h('div', { class: 'panel col' },
        h('div', { class: 'label' }, 'Vehicle mastery'),
        VEHICLES.filter((v) => (d.mastery[v.id] ?? 0) > 0).sort((a, b) => (d.mastery[b.id] ?? 0) - (d.mastery[a.id] ?? 0)).map((v) => kv(v.name, `${d.mastery[v.id]} XP`)),
        Object.keys(d.mastery).length ? null : h('small', { class: 'muted' }, 'Fight in a vehicle to build mastery.'))));
}

// ===================================================================== debrief
function conquestSub(app: App) {
  const st = loadConquest(app.save.data.conquest);
  if (!st) return 'Six-sector theatre · new campaign';
  if (st.done !== null) return st.done === 0 ? 'Theatre liberated' : 'Campaign lost';
  return `Turn ${st.turn} · ${held(st, 0)}/6 sectors${st.pending ? ' · UNDER ATTACK' : ''}`;
}

export function debriefScreen(app: App, r: BattleResult, a: Applied, cq?: ConquestOutcome): HTMLElement {
  const title = r.outcome === 'victory' ? 'VICTORY' : r.outcome === 'defeat' ? 'DEFEAT' : r.outcome === 'draw' ? 'STALEMATE' : 'WITHDRAWN';
  const color = r.outcome === 'victory' ? 'var(--green)' : r.outcome === 'defeat' ? 'var(--red)' : 'var(--amber)';
  const kv = (k: string, v: string) => h('div', { class: 'kv' }, h('span', null, k), h('span', { class: 'num' }, v));
  const replay = () => app.startBattle({ ...r.setup, seed: r.setup.seed + 1 });
  return h('div', { class: 'screen dim' },
    h('div', { class: 'topbar' }, h('b', { style: `font-size:30px;letter-spacing:6px;color:${color}` }, title),
      h('span', { class: 'chip' }, r.setup.mission ? r.setup.mission.name : r.setup.sector ? `CONQUEST · ${SECTOR_BY_ID[r.setup.sector].name} · ${r.setup.conquest?.kind === 'defend' ? 'DEFENCE' : 'ASSAULT'}` : `${MAP_BY_ID[r.setup.map].name} · ${r.setup.mode.toUpperCase()}`)),
    h('div', { class: 'row grow scroll', style: 'align-items:flex-start;gap:12px;margin-top:10px;flex-wrap:wrap' },
      h('div', { class: 'panel col', style: 'flex:0 1 300px' },
        h('div', { class: 'label' }, 'Combat record'),
        kv('Ground kills', String(r.kills.ground)), kv('Aircraft downed', String(r.kills.air)), kv('Ships sunk', String(r.kills.naval)),
        kv('Deaths', String(r.deaths)), kv('Longest kill', `${(r.longestKill / 1000).toFixed(2)} km`), kv('Intercepts / APS', `${r.intercepts} / ${r.apsSaves}`),
        kv('Captures', String(r.captures)), kv('Installations', String(r.structures)), kv('Call-in kills', String(r.supportKills)), kv('Hot-swaps', String(r.swaps)), kv('Battle time', fmtTime(r.time)),
        r.setup.mission ? h('div', { class: 'stars big' }, '★'.repeat(r.stars) + '☆'.repeat(3 - r.stars)) : null),
      h('div', { class: 'panel col', style: 'flex:0 1 280px' },
        h('div', { class: 'label' }, 'Rewards'),
        kv('Credits', `+${(r.credits + a.bonusCredits).toLocaleString()}`), kv('Experience', `+${r.xp.toLocaleString()}`),
        a.rankUp ? h('b', { style: 'color:var(--green)' }, `Promoted to ${a.rankUp}`) : null,
        a.challengesDone.map((c) => h('small', { style: 'color:var(--amber)' }, `Challenge complete: ${c.label} (+${c.reward} CR)`)),
        a.newMedals.map((m) => h('div', { class: 'medal on' }, h('b', null, `🎖 ${m.name}`), h('small', null, m.desc))),
        r.objectives ? [h('div', { class: 'label' }, 'Objectives'), r.objectives.map((o) => kv(o.label, o.done ? 'DONE' : o.optional ? 'missed' : 'FAILED'))] : null,
        cq ? [h('div', { class: 'label' }, 'Theatre'), cq.bonus ? kv('Sector bonus', `+${cq.bonus.toLocaleString()} CR`) : null, cq.lines.map((l) => h('small', { style: `color:${cq.won ? 'var(--green)' : 'var(--amber)'}` }, l))] : null)),
    h('div', { class: 'row', style: 'justify-content:flex-end;gap:8px;margin-top:8px' },
      cq || r.setup.mode === 'spectate' ? null : h('button', { class: 'back', on: { click: replay } }, 'REPLAY'),
      h('button', { class: 'big-cta', on: { click: () => (cq ? app.setScreen(conquestScreen(app, cq)) : app.showMenu()) } }, cq ? 'Theatre map' : 'Continue')));
}

