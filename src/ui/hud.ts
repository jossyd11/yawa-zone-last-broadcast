import { BOXES, VAULT_POS, heightAt } from '../core/map';
import { WORLD_HALF } from '../core/worldConsts';
import { GUNS, TOOLS } from '../core/weapons';
import { SALVAGE_NAME } from '../core/loot';
import { hasFreq, lootMultiplier } from '../core/frequencies';
import { CHANNEL_SECONDS, RAID_SECONDS, RIFT_OPEN_AT, VAULT_OPEN_AT, type RaidSim } from '../core/sim';
import type { Cue } from '../core/broadcast';

const mmss = (s: number): string => {
  const t = Math.max(0, Math.ceil(s));
  return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
};

const MAP_PX = 160;
const GRID = 80;

const KIND_LABEL: Record<string, string> = { info: 'INFO', intel: 'INTEL', warn: 'WARNING', extract: 'EXTRACT', end: 'END' };

/** All in-raid DOM: timer, health, weapons, loot, prompts, compass, minimap and the caption stack. */
export class Hud {
  private readonly root: HTMLElement;
  private readonly el: Record<string, HTMLElement> = {};
  private readonly base: HTMLCanvasElement;
  private readonly mini: HTMLCanvasElement;
  private readonly heights = new Float32Array(GRID * GRID);
  private lastMini = 0;
  private reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
  private cache = new Map<string, string>();

  constructor(root: HTMLElement, private readonly captions: HTMLElement, private readonly flash: HTMLElement, private readonly vignette: HTMLElement) {
    this.root = root;
    root.innerHTML = `
      <div class="timer"><div class="t-main"><span id="h-time">6:00</span><span class="t-label">BROADCAST</span></div>
        <div class="t-bar"><div id="h-bar"></div><i class="mark" style="left:${(RIFT_OPEN_AT / RAID_SECONDS) * 100}%" title="Rift opens"></i><i class="mark v" style="left:${(VAULT_OPEN_AT / RAID_SECONDS) * 100}%" title="Vault opens"></i></div>
        <div id="h-rift" class="t-rift"></div></div>
      <div class="vitals"><div class="bar hp"><div id="h-hp"></div><span id="h-hptxt"></span></div><div class="bar st"><div id="h-st"></div></div>
        <div id="h-status" class="status"></div></div>
      <div class="gear"><div id="h-slots"></div><div id="h-tools" class="tools"></div><div id="h-reload" class="reload"><div></div></div></div>
      <div class="carry"><div class="carry-title">CARRIED</div><div id="h-carry"></div><div id="h-bank" class="bank"></div></div>
      <div class="compass"><div id="h-arrow-r" class="arrow r" hidden><b></b><span></span></div><div id="h-arrow-v" class="arrow v" hidden><b></b><span></span></div></div>
      <div id="h-prompt" class="prompt"></div>
      <div id="h-banner" class="banner"></div>
      <canvas id="h-mini" width="${MAP_PX}" height="${MAP_PX}"></canvas>`;
    for (const id of ['h-time', 'h-bar', 'h-rift', 'h-hp', 'h-hptxt', 'h-st', 'h-status', 'h-slots', 'h-tools', 'h-reload', 'h-carry', 'h-bank', 'h-arrow-r', 'h-arrow-v', 'h-prompt', 'h-banner']) {
      this.el[id] = root.querySelector(`#${id}`) as HTMLElement;
    }
    this.mini = root.querySelector('#h-mini') as HTMLCanvasElement;
    this.base = document.createElement('canvas');
    this.base.width = this.base.height = MAP_PX;
    this.buildBase();
  }

  private set(id: string, html: string): void {
    if (this.cache.get(id) === html) return;
    this.cache.set(id, html);
    this.el[id].innerHTML = html;
  }

  private text(id: string, txt: string): void {
    if (this.cache.get(id) === txt) return;
    this.cache.set(id, txt);
    this.el[id].textContent = txt;
  }

  private buildBase(): void {
    const g = this.base.getContext('2d')!;
    const cell = MAP_PX / GRID;
    for (let j = 0; j < GRID; j++) {
      for (let i = 0; i < GRID; i++) {
        const x = ((i + 0.5) / GRID) * WORLD_HALF * 2 - WORLD_HALF;
        const z = ((j + 0.5) / GRID) * WORLD_HALF * 2 - WORLD_HALF;
        const h = heightAt(x, z);
        this.heights[j * GRID + i] = h;
        const v = Math.round(30 + (h + 3) * 7);
        g.fillStyle = `rgb(${v},${v + 6},${v + 4})`;
        g.fillRect(i * cell, j * cell, cell + 0.5, cell + 0.5);
      }
    }
    g.fillStyle = '#556';
    for (const b of BOXES) {
      const { px, pz } = this.toMap(b.x, b.z);
      g.fillStyle = b.kind === 'tower' ? '#8a93a8' : b.kind === 'cover' ? '#3c4048' : '#4a5160';
      g.fillRect(px - (b.hw / (WORLD_HALF * 2)) * MAP_PX, pz - (b.hd / (WORLD_HALF * 2)) * MAP_PX, (b.hw / WORLD_HALF) * MAP_PX, (b.hd / WORLD_HALF) * MAP_PX);
    }
  }

  private toMap(x: number, z: number): { px: number; pz: number } {
    return { px: ((x + WORLD_HALF) / (WORLD_HALF * 2)) * MAP_PX, pz: ((z + WORLD_HALF) / (WORLD_HALF * 2)) * MAP_PX };
  }

  show(on: boolean): void {
    this.root.hidden = !on;
    if (!on) this.captions.innerHTML = '';
  }

  /** Shows a broadcast cue as a caption and a coloured screen pulse. Works with the sound off. */
  cue(c: Cue): void {
    const d = document.createElement('div');
    d.className = `cap ${c.kind}`;
    d.innerHTML = `<b>${KIND_LABEL[c.kind] ?? 'INFO'}</b><span></span>`;
    (d.lastElementChild as HTMLElement).textContent = c.text;
    this.captions.appendChild(d);
    while (this.captions.children.length > 3) this.captions.firstElementChild?.remove();
    setTimeout(() => d.classList.add('out'), 5200);
    setTimeout(() => d.remove(), 5800);
    if (c.kind === 'warn' || c.kind === 'extract' || c.kind === 'intel') {
      this.flash.className = `flash ${c.kind}${this.reducedMotion ? ' calm' : ''}`;
      void this.flash.offsetWidth;
      this.flash.classList.add('go');
    }
  }

  update(sim: RaidSim, now: number): void {
    const p = sim.player;
    this.text('h-time', mmss(sim.remaining));
    this.el['h-time'].classList.toggle('low', sim.remaining < 30);
    (this.el['h-bar'] as HTMLElement).style.width = `${(sim.remaining / RAID_SECONDS) * 100}%`;

    const state = sim.riftState;
    const dr = Math.hypot(sim.site.x - p.x, sim.site.z - p.z);
    if (state === 'hidden') this.set('h-rift', `RIFT FORMS IN <b>${mmss(RIFT_OPEN_AT - sim.t)}</b>`);
    else if (state === 'hint') this.set('h-rift', `RIFT FORMING · ${sim.site.name.toUpperCase()} · OPENS ${mmss(RIFT_OPEN_AT - sim.t)}`);
    else if (state === 'open') this.set('h-rift', `<span class="open">RIFT OPEN</span> · ${sim.site.name.toUpperCase()} · ${Math.round(dr)} M${sim.remaining < 30 ? ' · CLOSING' : ''}`);
    else this.set('h-rift', 'RIFT CLOSED');

    (this.el['h-hp'] as HTMLElement).style.width = `${Math.max(0, (p.hp / p.maxHp) * 100)}%`;
    this.text('h-hptxt', `${Math.ceil(Math.max(0, p.hp))}`);
    (this.el['h-st'] as HTMLElement).style.width = `${p.stamina}%`;
    const st: string[] = [];
    if (p.burning > 0) st.push('<span class="s fire">BURNING</span>');
    if (p.waterDepth > 0.3) st.push(`<span class="s water">WADING ${p.waterDepth.toFixed(1)} M</span>`);
    if (p.slowT > 0) st.push('<span class="s slow">HOWLED · SLOWED</span>');
    if (p.healLeft > 0) st.push('<span class="s heal">HEALING</span>');
    this.set('h-status', st.join(''));
    this.vignette.style.setProperty('--hurt', String(Math.min(1, p.hurtT * 2.4 + (p.hp / p.maxHp < 0.3 ? 0.25 + 0.15 * Math.sin(now * 6) : 0))));

    // weapons
    const slots = p.slots.map((id, i) => {
      const g = GUNS[id];
      const mag = p.mags[id] ?? 0;
      const reserve = g.infinite ? '--' : String(p.reserve[g.ammo]);
      return `<div class="slot${i === p.slot ? ' on' : ''}"><kbd>${i + 1}</kbd><span class="gn">${g.name}</span><span class="am${mag === 0 ? ' empty' : ''}">${mag}<small>/${reserve}</small></span></div>`;
    }).join('');
    this.set('h-slots', slots);
    this.set('h-tools', `<span class="tool${p.frags === 0 ? ' none' : ''}"><kbd>${TOOLS.frag.key}</kbd>${TOOLS.frag.name} <b>${p.frags}</b></span><span class="tool${p.spikes === 0 ? ' none' : ''}"><kbd>${TOOLS.spike.key}</kbd>${TOOLS.spike.name} <b>${p.spikes}</b></span>`);
    const g = GUNS[p.slots[p.slot]];
    const rel = this.el['h-reload'];
    rel.classList.toggle('on', p.reloadT > 0);
    if (p.reloadT > 0) (rel.firstElementChild as HTMLElement).style.width = `${(1 - p.reloadT / (g.reload * sim.cfg.stats.reloadMul)) * 100}%`;

    // loot
    const c = p.carried;
    this.set('h-carry', `<div><i class="d scrap"></i>${SALVAGE_NAME.scrap}<b>${c.scrap}</b></div><div><i class="d core"></i>${SALVAGE_NAME.core}<b>${c.core}</b></div><div><i class="d relic"></i>${SALVAGE_NAME.relic}<b>${c.relic}</b></div>`);
    const mult = lootMultiplier(sim.cfg.frequencies) * sim.cfg.stats.haulMul;
    const signal = 1 + 0.5 * Math.max(0, Math.min(1, (sim.t - RIFT_OPEN_AT) / (RAID_SECONDS - RIFT_OPEN_AT)));
    const now$ = Math.round(sim.carriedValue * mult * signal);
    this.set('h-bank', `EXTRACT NOW <b>${now$}</b><small>×${mult.toFixed(2)} loot${state === 'open' ? ` ×${signal.toFixed(2)} signal` : ''}</small>`);

    // prompt
    let prompt = '';
    const crate = sim.nearbyCrate();
    if (p.channel > 0) prompt = `<div class="ring"><i style="width:${Math.min(100, (p.channel / CHANNEL_SECONDS) * 100)}%"></i></div>EXTRACTING… DON'T GET HIT`;
    else if (state === 'open' && sim.inRift) prompt = 'HOLD STILL IN THE LIGHT';
    else if (p.searchT > 0) prompt = 'SEARCHING…';
    else if (crate) prompt = sim.crateFlooded(crate) ? '<span class="bad">FLOODED. CAN\'T SEARCH.</span>' : `<kbd>E</kbd> ${crate.vault ? 'OPEN THE VAULT' : crate.tier === 2 ? 'SEARCH STASH' : 'SEARCH CRATE'}`;
    this.set('h-prompt', prompt);

    // banners
    const banner: string[] = [];
    if (sim.surging) banner.push('<span class="b storm">SURGE · DRONES DOWN</span>');
    if (hasFreq(sim.cfg.frequencies, 'flood')) banner.push(`<span class="b water">WATER ${sim.water >= 0 ? '+' : ''}${sim.water.toFixed(1)} M</span>`);
    this.set('h-banner', banner.join(''));

    this.compass(sim, p, dr);
    if (now - this.lastMini > 0.12) { this.lastMini = now; this.drawMini(sim); }
  }

  private compass(sim: RaidSim, p: { x: number; z: number }, dr: number): void {
    const state = sim.riftState;
    const arrow = (id: string, show: boolean, tx: number, tz: number, dist: number): void => {
      const a = this.el[id];
      a.hidden = !show;
      if (!show) return;
      const ang = Math.atan2(tz - p.z, tx - p.x);
      (a.firstElementChild as HTMLElement).style.transform = `rotate(${ang}rad)`;
      (a.lastElementChild as HTMLElement).textContent = `${Math.round(dist)} m`;
    };
    arrow('h-arrow-r', state === 'hint' || state === 'open', sim.site.x, sim.site.z, dr);
    const v = sim.crates.find((c) => c.vault);
    arrow('h-arrow-v', sim.vaultOpen && !!v && !v.opened, VAULT_POS.x, VAULT_POS.z, Math.hypot(VAULT_POS.x - p.x, VAULT_POS.z - p.z));
  }

  private drawMini(sim: RaidSim): void {
    const g = this.mini.getContext('2d')!;
    g.clearRect(0, 0, MAP_PX, MAP_PX);
    g.drawImage(this.base, 0, 0);
    const cell = MAP_PX / GRID;
    if (sim.water > -50) {
      g.fillStyle = 'rgba(40,150,190,0.55)';
      for (let j = 0; j < GRID; j++) for (let i = 0; i < GRID; i++) if (this.heights[j * GRID + i] < sim.water) g.fillRect(i * cell, j * cell, cell + 0.5, cell + 0.5);
    }
    const dot = (x: number, z: number, r: number, color: string): void => {
      const { px, pz } = this.toMap(x, z);
      g.fillStyle = color;
      g.beginPath();
      g.arc(px, pz, r, 0, Math.PI * 2);
      g.fill();
    };
    for (const c of sim.crates) if (!c.opened && !(c.vault && !sim.vaultOpen)) dot(c.x, c.z, c.vault ? 3 : 1.5, c.vault ? '#ffd25a' : c.tier === 2 ? '#3be3c0' : '#b98a55');
    for (const h of sim.hazards) if (h.kind === 'fire') dot(h.x, h.z, 2.5, 'rgba(255,110,40,0.8)');
    for (const e of sim.enemies) if (e.alive) dot(e.x, e.z, e.type === 'howler' ? 3 : 1.6, '#ff4040');
    const st = sim.riftState;
    if (st === 'hint' || st === 'open') {
      const { px, pz } = this.toMap(sim.site.x, sim.site.z);
      g.strokeStyle = st === 'open' ? '#ff6a3d' : '#4fa3c9';
      g.lineWidth = 2;
      g.beginPath();
      g.arc(px, pz, 6, 0, Math.PI * 2);
      g.stroke();
    }
    const { px, pz } = this.toMap(sim.player.x, sim.player.z);
    g.save();
    g.translate(px, pz);
    g.rotate(sim.player.aim);
    g.fillStyle = '#9ffff0';
    g.beginPath();
    g.moveTo(5, 0);
    g.lineTo(-3.5, 3.2);
    g.lineTo(-3.5, -3.2);
    g.closePath();
    g.fill();
    g.restore();
    g.strokeStyle = 'rgba(159,255,240,0.5)';
    g.strokeRect(0.5, 0.5, MAP_PX - 1, MAP_PX - 1);
  }
}
