import { Rng } from './rng';
import { clamp, type Vec2 } from './math';
import { CRATES, RIFT_RADIUS, RIFT_SITES, START, freeSpotAround, heightAt, pointBlocked, pushOut, segmentBlocked, VAULT_POS, type RiftSite } from './map';
import { DRONE, ENEMIES, HOWLER, type EnemyType } from './enemies';
import { AMMO_CAP, FRAG, GUNS, SPIKE, type AmmoClass, type GunId } from './weapons';
import { activeCombo, hasFreq, lootMultiplier, type FrequencyId } from './frequencies';
import { carriedValue, emptyCarried, keepFraction, rollCrate, rollEnemyDrop, type Carried, type Drop, type DropKind } from './loot';
import { cue, type Cue } from './broadcast';
import type { Stats } from './upgrades';

/**
 * The raid simulation. Pure: no three.js, no DOM, no clock. The game feeds it `step(dt, input)`
 * and reads its state to draw and to show the HUD. Everything that matters to a run happens here,
 * so the tests can play whole raids.
 */

export const RAID_SECONDS = 360;
export const RIFT_OPEN_AT = 180;
export const VAULT_OPEN_AT = 240;
export const CHANNEL_SECONDS = 2.5;
export const PLAYER_RADIUS = 0.45;

export interface SimInput {
  moveX: number;
  moveZ: number;
  /** World-space point the player aims at. */
  aimX: number;
  aimZ: number;
  fire: boolean;
  firePressed: boolean;
  reload: boolean;
  /** 0-based weapon slot to switch to, or -1. */
  slot: number;
  sprint: boolean;
  interact: boolean;
  frag: boolean;
  spike: boolean;
}

export const NO_INPUT: SimInput = { moveX: 0, moveZ: 0, aimX: 0, aimZ: 0, fire: false, firePressed: false, reload: false, slot: -1, sprint: false, interact: false, frag: false, spike: false };

export interface SimConfig {
  seed: number;
  frequencies: FrequencyId[];
  stats: Stats;
  /** Guns carried besides the Rattler. */
  loadout: GunId[];
  maxEnemies: number;
}

export interface Player {
  x: number;
  z: number;
  vx: number;
  vz: number;
  aim: number;
  hp: number;
  maxHp: number;
  stamina: number;
  staminaDelay: number;
  slots: GunId[];
  slot: number;
  mags: Partial<Record<GunId, number>>;
  reserve: Record<AmmoClass, number>;
  reloadT: number;
  fireCd: number;
  frags: number;
  spikes: number;
  toolCd: number;
  healLeft: number;
  slowT: number;
  carried: Carried;
  channel: number;
  searchT: number;
  searchId: number;
  waterDepth: number;
  burning: number;
  hurtT: number;
}

export interface Enemy {
  id: number;
  type: EnemyType;
  x: number;
  z: number;
  hp: number;
  maxHp: number;
  cd: number;
  stun: number;
  burn: number;
  windup: number;
  howlT: number;
  orbit: 1 | -1;
  spawnT: number;
  heading: number;
  alive: boolean;
  /** Seconds since death, for the death animation. */
  deadT: number;
}

export interface Bullet {
  id: number;
  kind: 'bullet' | 'flare' | 'bolt';
  x: number;
  z: number;
  vx: number;
  vz: number;
  dmg: number;
  life: number;
  pierce: number;
  hit: number[];
}

export interface Grenade {
  id: number;
  x: number;
  z: number;
  vx: number;
  vz: number;
  move: number;
  fuse: number;
}

export interface Pickup {
  id: number;
  kind: DropKind;
  amount: number;
  x: number;
  z: number;
  life: number;
}

export interface Crate {
  id: number;
  x: number;
  z: number;
  tier: 1 | 2 | 3;
  vault: boolean;
  opened: boolean;
}

export interface Hazard {
  id: number;
  kind: 'ember' | 'fire' | 'strike' | 'vent' | 'howl';
  x: number;
  z: number;
  r: number;
  age: number;
  /** Telegraph time before it does anything. */
  warn: number;
  /** Total lifetime. */
  life: number;
}

export type Outcome = 'extracted' | 'dead' | 'timeout';
export type RiftState = 'hidden' | 'hint' | 'open' | 'closed';

export type SimEvent =
  | { t: 'cue'; cue: Cue }
  | { t: 'shot'; gun: GunId; x: number; z: number }
  | { t: 'enemyShot'; x: number; z: number }
  | { t: 'hit'; x: number; z: number; killed: boolean; type: EnemyType | null }
  | { t: 'hurt'; amount: number; from: string }
  | { t: 'pickup'; kind: DropKind; amount: number }
  | { t: 'explode'; kind: 'frag' | 'flare' | 'strike' | 'vent' | 'ember'; x: number; z: number; r: number }
  | { t: 'arc'; pts: Vec2[] }
  | { t: 'telegraph'; kind: Hazard['kind'] | 'drone'; x: number; z: number; r: number; time: number }
  | { t: 'howl'; x: number; z: number }
  | { t: 'reload'; done: boolean }
  | { t: 'dry' }
  | { t: 'search'; id: number }
  | { t: 'opened'; id: number }
  | { t: 'flooded' }
  | { t: 'channel'; progress: number }
  | { t: 'surge'; on: boolean }
  | { t: 'spike' }
  | { t: 'frag' }
  | { t: 'end'; outcome: Outcome };

export interface RaidSummary {
  outcome: Outcome;
  elapsed: number;
  kills: Record<EnemyType, number>;
  killPoints: number;
  carried: Carried;
  carriedValue: number;
  lootMult: number;
  haulMul: number;
  signalBonus: number;
  bankedSalvage: number;
  relicsBanked: number;
  extractionPoints: number;
  points: number;
  damageTaken: number;
  shots: number;
  hits: number;
  frequencies: FrequencyId[];
  combo: string | null;
  crates: number;
  cratesTotal: number;
}

const gunAmmoClasses = (guns: readonly GunId[]): AmmoClass[] => [...new Set(guns.filter((g) => !GUNS[g].infinite).map((g) => GUNS[g].ammo))];

export function floodLevel(elapsed: number): number {
  return -2.8 + 5.2 * Math.pow(clamp(elapsed / RAID_SECONDS, 0, 1), 0.85);
}

export class RaidSim {
  readonly cfg: SimConfig;
  readonly rng: Rng;
  readonly lootRng: Rng;
  t = 0;
  ended: Outcome | null = null;
  readonly player: Player;
  enemies: Enemy[] = [];
  bullets: Bullet[] = [];
  grenades: Grenade[] = [];
  pickups: Pickup[] = [];
  crates: Crate[] = [];
  hazards: Hazard[] = [];
  events: SimEvent[] = [];
  readonly site: RiftSite;
  surgeUntil = 0;
  summary: RaidSummary | null = null;
  readonly kills: Record<EnemyType, number> = { husk: 0, drone: 0, howler: 0 };
  killPoints = 0;
  damageTaken = 0;
  shots = 0;
  hits = 0;
  cratesOpened = 0;

  private nextId = 1;
  private budget = 0;
  private schedule: { at: number; id: string }[] = [];
  private sched = 0;
  private howlerAt: number[] = [100, 175, 250];
  private howlerWarned = new Set<number>();
  private howlerDone = new Set<number>();
  private vaultGuard = false;
  private nextStrike = 8;
  private nextVent = 30;
  private nextSurgeStrike = 0;
  private breakCueT = 0;
  private lastCue = '';

  constructor(cfg: SimConfig) {
    this.cfg = cfg;
    this.rng = new Rng(cfg.seed);
    this.lootRng = new Rng(cfg.seed ^ 0x5eed);
    this.site = RIFT_SITES[this.rng.uint32() % RIFT_SITES.length];
    const slots: GunId[] = (['rattler', ...cfg.loadout.filter((g) => g !== 'rattler')] as GunId[]).slice(0, 3);
    const reserve: Record<AmmoClass, number> = { light: 0, shell: 0, heavy: 0, cell: 0 };
    for (const c of gunAmmoClasses(slots)) reserve[c] = Math.floor(AMMO_CAP[c] * 0.5);
    const mags: Partial<Record<GunId, number>> = {};
    for (const g of slots) mags[g] = GUNS[g].mag;
    this.player = {
      x: START.x, z: START.z, vx: 0, vz: 0, aim: -Math.PI / 2, hp: cfg.stats.maxHp, maxHp: cfg.stats.maxHp,
      stamina: 100, staminaDelay: 0, slots, slot: 0, mags, reserve, reloadT: 0, fireCd: 0,
      frags: cfg.stats.startFrags, spikes: cfg.stats.startSpikes, toolCd: 0, healLeft: 0, slowT: 0,
      carried: emptyCarried(), channel: 0, searchT: 0, searchId: 0, waterDepth: 0, burning: 0, hurtT: 0,
    };
    for (const c of CRATES) this.crates.push({ id: this.nextId++, x: c.x, z: c.z, tier: c.tier, vault: !!c.vault, opened: false });
    this.buildSchedule();
  }

  // ---------- public read helpers ----------

  get remaining(): number {
    return Math.max(0, RAID_SECONDS - this.t);
  }

  get riftState(): RiftState {
    if (this.t >= RAID_SECONDS) return 'closed';
    if (this.t >= RIFT_OPEN_AT) return 'open';
    if (this.t >= RIFT_OPEN_AT - this.cfg.stats.hintLead) return 'hint';
    return 'hidden';
  }

  get vaultOpen(): boolean {
    return this.t >= VAULT_OPEN_AT;
  }

  get water(): number {
    return hasFreq(this.cfg.frequencies, 'flood') ? floodLevel(this.t) : -99;
  }

  get surging(): boolean {
    return this.t < this.surgeUntil;
  }

  get alive(): Enemy[] {
    return this.enemies.filter((e) => e.alive);
  }

  /** The value of what the player carries right now, before any multipliers. */
  get carriedValue(): number {
    return carriedValue(this.player.carried);
  }

  /** The crate the player could search right now, if any. */
  nearbyCrate(): Crate | null {
    const p = this.player;
    let best: Crate | null = null;
    let bd = 2.4;
    for (const c of this.crates) {
      if (c.opened || (c.vault && !this.vaultOpen)) continue;
      const d = Math.hypot(c.x - p.x, c.z - p.z);
      if (d < bd) { bd = d; best = c; }
    }
    return best;
  }

  crateFlooded(c: Crate): boolean {
    return this.water > heightAt(c.x, c.z) + 0.15;
  }

  get inRift(): boolean {
    return Math.hypot(this.player.x - this.site.x, this.player.z - this.site.z) < RIFT_RADIUS + 0.6;
  }

  drainEvents(): SimEvent[] {
    const e = this.events;
    this.events = [];
    return e;
  }

  // ---------- schedule ----------

  private buildSchedule(): void {
    const f = this.cfg.frequencies;
    const add = (at: number, id: string): void => { this.schedule.push({ at, id }); };
    add(0.2, 'intro');
    let k = 3.5;
    for (const id of f) { add(k, `freq_${id}`); k += 2.8; }
    add(Math.max(k, 9), 'scavenge');
    add(38, 'drones_warn');
    if (hasFreq(f, 'flood')) for (const at of [60, 150, 240]) add(at, 'flood_rise');
    if (hasFreq(f, 'fire')) for (let v = 30; v < RAID_SECONDS - 10; v += 45) add(v - 6, 'ember_warn');
    if (hasFreq(f, 'storm')) for (let s = 45; s < RAID_SECONDS - 20; s += 75) { add(s - 10, 'surge_warn'); add(s, 'surge_now'); }
    if (hasFreq(f, 'fire') && hasFreq(f, 'flood')) add(24, 'vents_warn');
    add(RIFT_OPEN_AT - this.cfg.stats.hintLead, `rift_hint_${this.site.id}`);
    add(RIFT_OPEN_AT, `rift_open_${this.site.id}`);
    add(VAULT_OPEN_AT, 'vault_open');
    add(300, 't_60');
    add(330, 't_30');
    add(350, 't_10');
    this.schedule.sort((a, b) => a.at - b.at);
  }

  private say(id: string): void {
    if (this.lastCue === id && id.startsWith('extract')) return;
    this.lastCue = id;
    this.events.push({ t: 'cue', cue: cue(id) });
  }

  // ---------- main step ----------

  step(dt: number, inp: SimInput): void {
    if (this.ended) {
      for (const e of this.enemies) if (!e.alive) e.deadT += dt;
      return;
    }
    dt = Math.min(dt, 0.05);
    this.t += dt;

    while (this.sched < this.schedule.length && this.schedule[this.sched].at <= this.t) this.say(this.schedule[this.sched++].id);

    this.updateFrequencyRules(dt);
    this.updatePlayer(dt, inp);
    this.updateDirector(dt);
    this.updateEnemies(dt);
    this.updateBullets(dt);
    this.updateGrenades(dt);
    this.updateHazards(dt);
    this.updatePickups(dt);
    this.cleanup(dt);

    if (this.ended) return;
    if (this.player.hp <= 0) this.finish('dead');
    else if (this.t >= RAID_SECONDS) this.finish('timeout');
  }

  // ---------- frequencies ----------

  private updateFrequencyRules(dt: number): void {
    const f = this.cfg.frequencies;
    const p = this.player;
    if (hasFreq(f, 'fire')) {
      for (let v = 30; v < RAID_SECONDS - 10; v += 45) {
        if (this.t - dt < v && this.t >= v) {
          for (let i = 0; i < 5; i++) {
            const s = freeSpotAround(p.x, p.z, 3, 15, this.rng, 1);
            if (s) this.addHazard('ember', s.x, s.z, 2.8, 1.8, 1.8);
          }
        }
      }
    }
    if (hasFreq(f, 'storm')) {
      for (let s = 45; s < RAID_SECONDS - 20; s += 75) {
        if (this.t - dt < s && this.t >= s) {
          this.surgeUntil = s + 12;
          this.events.push({ t: 'surge', on: true });
          for (const e of this.enemies) if (e.alive && e.type === 'drone') e.stun = DRONE.stunOnSurge;
        }
      }
      if (this.surgeUntil > 0 && this.t >= this.surgeUntil && this.t - dt < this.surgeUntil) this.events.push({ t: 'surge', on: false });
      if (this.surging) {
        this.nextSurgeStrike -= dt;
        if (this.nextSurgeStrike <= 0) {
          this.nextSurgeStrike = 0.7;
          this.strikeNear(3, 12, true);
        }
      } else {
        this.nextStrike -= dt;
        if (this.nextStrike <= 0) {
          this.nextStrike = this.rng.range(6, 9);
          this.strikeNear(6, 16, false);
        }
      }
    }
    if (hasFreq(f, 'fire') && hasFreq(f, 'flood')) {
      this.nextVent -= dt;
      if (this.nextVent <= 0) {
        this.nextVent = 18;
        for (let i = 0; i < 12; i++) {
          const s = freeSpotAround(p.x, p.z, 5, 16, this.rng, 1);
          if (s && this.water - heightAt(s.x, s.z) > 0.25) { this.addHazard('vent', s.x, s.z, 2.8, 1.2, 1.2); break; }
        }
      }
    }
  }

  private strikeNear(rMin: number, rMax: number, anyTarget: boolean): void {
    const p = this.player;
    let cx = p.x;
    let cz = p.z;
    if (anyTarget && this.rng.chance(0.4)) {
      const al = this.alive;
      if (al.length) { const e = this.rng.pick(al); cx = e.x; cz = e.z; rMin = 0; rMax = 4; }
    }
    const s = freeSpotAround(cx, cz, rMin, rMax, this.rng, 1);
    if (s) this.addHazard('strike', s.x, s.z, 3.2, 1.4, 1.4);
  }

  private addHazard(kind: Hazard['kind'], x: number, z: number, r: number, warn: number, life: number): void {
    if (kind === 'fire' && this.hazards.filter((h) => h.kind === 'fire').length >= 40) return;
    this.hazards.push({ id: this.nextId++, kind, x, z, r, age: 0, warn, life });
    if (warn > 0) this.events.push({ t: 'telegraph', kind, x, z, r, time: warn });
  }

  // ---------- player ----------

  private hurt(amount: number, from: string): void {
    const p = this.player;
    if (p.hp <= 0 || amount <= 0) return;
    p.hp -= amount;
    p.hurtT = 0.35;
    this.damageTaken += amount;
    this.events.push({ t: 'hurt', amount, from });
    if (p.channel > 0) {
      p.channel = 0;
      this.events.push({ t: 'channel', progress: 0 });
      if (this.t > this.breakCueT) { this.breakCueT = this.t + 6; this.say('extract_break'); }
    }
    if (p.searchT > 0) p.searchT = 0;
  }

  private updatePlayer(dt: number, inp: SimInput): void {
    const p = this.player;
    p.hurtT = Math.max(0, p.hurtT - dt);
    p.slowT = Math.max(0, p.slowT - dt);
    p.toolCd = Math.max(0, p.toolCd - dt);
    p.fireCd = Math.max(0, p.fireCd - dt);
    p.burning = Math.max(0, p.burning - dt);

    // water
    p.waterDepth = Math.max(0, this.water - heightAt(p.x, p.z));
    let speedMul = 1 - clamp(p.waterDepth * 0.2, 0, 0.55);
    if (p.slowT > 0) speedMul *= 1 - HOWLER.slow;
    if (p.waterDepth > 1.6) this.hurt(5 * dt, 'water');

    // movement
    const mlen = Math.hypot(inp.moveX, inp.moveZ);
    const mx = mlen > 1 ? inp.moveX / mlen : inp.moveX;
    const mz = mlen > 1 ? inp.moveZ / mlen : inp.moveZ;
    const moving = mlen > 0.05;
    const sprinting = inp.sprint && moving && p.stamina > 0 && p.channel === 0;
    const speed = (sprinting ? 9 : 6.2) * speedMul;
    if (sprinting) { p.stamina = Math.max(0, p.stamina - 25 * dt); p.staminaDelay = 0.6; }
    else { p.staminaDelay = Math.max(0, p.staminaDelay - dt); if (p.staminaDelay === 0) p.stamina = Math.min(100, p.stamina + 18 * dt); }
    const k = Math.min(1, 14 * dt);
    p.vx += (mx * speed - p.vx) * k;
    p.vz += (mz * speed - p.vz) * k;
    const r = pushOut(p.x + p.vx * dt, p.z + p.vz * dt, PLAYER_RADIUS);
    p.x = r.x;
    p.z = r.z;
    if (moving && p.searchT > 0) p.searchT = 0;

    // aim
    const dx = inp.aimX - p.x;
    const dz = inp.aimZ - p.z;
    if (Math.hypot(dx, dz) > 0.2) p.aim = Math.atan2(dz, dx);

    // burning from fire zones
    for (const h of this.hazards) {
      if (h.kind === 'fire' && Math.hypot(h.x - p.x, h.z - p.z) < h.r) { p.burning = 0.6; this.hurt(9 * dt, 'fire'); break; }
    }

    // heal over time
    if (p.healLeft > 0) {
      const h = Math.min(p.healLeft, (SPIKE.heal / SPIKE.duration) * dt);
      p.healLeft -= h;
      p.hp = Math.min(p.maxHp, p.hp + h);
    }

    this.updateWeapons(dt, inp);
    this.updateInteract(dt, inp);
    this.updateExtraction(dt);
  }

  private updateWeapons(dt: number, inp: SimInput): void {
    const p = this.player;
    if (inp.slot >= 0 && inp.slot < p.slots.length && inp.slot !== p.slot) {
      p.slot = inp.slot;
      p.reloadT = 0;
      p.fireCd = Math.max(p.fireCd, 0.25);
    }
    const g = GUNS[p.slots[p.slot]];

    if (p.reloadT > 0) {
      p.reloadT -= dt;
      if (p.reloadT <= 0) {
        p.reloadT = 0;
        const have = p.mags[g.id] ?? 0;
        const need = g.mag - have;
        if (g.infinite) p.mags[g.id] = g.mag;
        else {
          const take = Math.min(need, p.reserve[g.ammo]);
          p.mags[g.id] = have + take;
          p.reserve[g.ammo] -= take;
        }
        this.events.push({ t: 'reload', done: true });
      }
    } else {
      const have = p.mags[g.id] ?? 0;
      const canReload = have < g.mag && (g.infinite || p.reserve[g.ammo] > 0);
      if (inp.reload && canReload) this.startReload();
    }

    if (p.reloadT === 0 && p.fireCd === 0) {
      const wants = g.auto ? inp.fire : inp.firePressed;
      if (wants) {
        if ((p.mags[g.id] ?? 0) <= 0) {
          if (g.infinite || p.reserve[g.ammo] > 0) this.startReload();
          else if (inp.firePressed) this.events.push({ t: 'dry' });
        } else this.fireGun(g.id);
      }
    }

    if (p.toolCd === 0) {
      if (inp.frag && p.frags > 0) this.throwFrag(inp.aimX, inp.aimZ);
      else if (inp.spike && p.spikes > 0 && p.hp < p.maxHp) {
        p.spikes--;
        p.healLeft += SPIKE.heal;
        p.toolCd = SPIKE.cooldown;
        this.events.push({ t: 'spike' });
      }
    }
  }

  private startReload(): void {
    const p = this.player;
    const g = GUNS[p.slots[p.slot]];
    if (p.reloadT > 0) return;
    p.reloadT = g.reload * this.cfg.stats.reloadMul;
    this.events.push({ t: 'reload', done: false });
  }

  private fireGun(id: GunId): void {
    const p = this.player;
    const g = GUNS[id];
    p.mags[id] = (p.mags[id] ?? 0) - 1;
    p.fireCd = 1 / g.rate;
    this.shots++;
    this.events.push({ t: 'shot', gun: id, x: p.x, z: p.z });
    const ox = p.x + Math.cos(p.aim) * 0.7;
    const oz = p.z + Math.sin(p.aim) * 0.7;

    if (g.kind === 'arc') return this.fireArc(g.damage, g.range);

    for (let i = 0; i < g.pellets; i++) {
      const a = p.aim + ((this.rng.next() - 0.5) * g.spread * Math.PI) / 180;
      this.bullets.push({
        id: this.nextId++, kind: g.kind === 'flare' ? 'flare' : 'bullet', x: ox, z: oz,
        vx: Math.cos(a) * g.speed, vz: Math.sin(a) * g.speed, dmg: g.damage, life: g.range / g.speed, pierce: g.pierce, hit: [],
      });
    }
  }

  private fireArc(damage: number, range: number): void {
    const p = this.player;
    const dx = Math.cos(p.aim);
    const dz = Math.sin(p.aim);
    let best: Enemy | null = null;
    let bd = range;
    for (const e of this.enemies) {
      if (!e.alive) continue;
      const d = Math.hypot(e.x - p.x, e.z - p.z);
      if (d > bd || d < 0.01) continue;
      if (((e.x - p.x) * dx + (e.z - p.z) * dz) / d < 0.94) continue;
      if (segmentBlocked(p.x, p.z, e.x, e.z, 1.5)) continue;
      best = e;
      bd = d;
    }
    const pts: Vec2[] = [{ x: p.x + dx * 0.7, z: p.z + dz * 0.7 }];
    if (!best) {
      pts.push({ x: p.x + dx * range * 0.8, z: p.z + dz * range * 0.8 });
      this.events.push({ t: 'arc', pts });
      return;
    }
    const chain: Enemy[] = [best];
    let cur = best;
    for (let i = 0; i < 2; i++) {
      let next: Enemy | null = null;
      let nd = 5.5;
      for (const e of this.enemies) {
        if (!e.alive || chain.includes(e)) continue;
        const d = Math.hypot(e.x - cur.x, e.z - cur.z);
        if (d < nd && !segmentBlocked(cur.x, cur.z, e.x, e.z, 1.5)) { next = e; nd = d; }
      }
      if (!next) break;
      chain.push(next);
      cur = next;
    }
    this.hits++;
    for (const e of chain) {
      pts.push({ x: e.x, z: e.z });
      this.damageEnemy(e, damage, e.type === 'drone' ? 1.5 : 1);
    }
    this.events.push({ t: 'arc', pts });
  }

  private throwFrag(tx: number, tz: number): void {
    const p = this.player;
    p.frags--;
    p.toolCd = FRAG.cooldown;
    let dx = tx - p.x;
    let dz = tz - p.z;
    const d = Math.hypot(dx, dz) || 1;
    const reach = Math.min(d, FRAG.throwRange);
    dx /= d;
    dz /= d;
    const flight = Math.max(0.25, reach / 18);
    this.grenades.push({ id: this.nextId++, x: p.x, z: p.z, vx: (dx * reach) / flight, vz: (dz * reach) / flight, move: flight, fuse: FRAG.fuse });
    this.events.push({ t: 'frag' });
  }

  // ---------- interact and extract ----------

  private updateInteract(dt: number, inp: SimInput): void {
    const p = this.player;
    const c = this.nearbyCrate();
    if (p.searchT > 0) {
      const target = this.crates.find((x) => x.id === p.searchId);
      if (!target || target.opened || !c || c.id !== target.id) { p.searchT = 0; return; }
      p.searchT -= dt;
      if (p.searchT <= 0) { p.searchT = 0; this.openCrate(target); }
      return;
    }
    if (inp.interact && c) {
      if (this.crateFlooded(c)) { this.events.push({ t: 'flooded' }); return; }
      p.searchId = c.id;
      p.searchT = c.vault ? 2 : 0.6;
      this.events.push({ t: 'search', id: c.id });
    }
  }

  private openCrate(c: Crate): void {
    c.opened = true;
    this.cratesOpened++;
    this.events.push({ t: 'opened', id: c.id });
    this.spill(rollCrate(c.tier, this.lootRng), c.x, c.z, 1.6, Infinity);
    if (c.vault && !this.vaultGuard) this.spawnVaultGuard();
  }

  private spawnVaultGuard(): void {
    this.vaultGuard = true;
    const s = freeSpotAround(VAULT_POS.x, VAULT_POS.z, 12, 20, this.rng, 2);
    if (s) this.spawnEnemy('howler', s.x, s.z);
  }

  private spill(drops: Drop[], x: number, z: number, spread: number, life: number): void {
    for (const d of drops) {
      for (let i = 0; i < (d.kind === 'scrap' ? 1 : d.amount); i++) {
        const a = this.rng.range(0, Math.PI * 2);
        const rr = this.rng.range(0.5, spread);
        const px = x + Math.cos(a) * rr;
        const pz = z + Math.sin(a) * rr;
        const r = pushOut(px, pz, 0.3);
        this.pickups.push({ id: this.nextId++, kind: d.kind, amount: d.kind === 'scrap' ? d.amount : 1, x: r.x, z: r.z, life });
      }
    }
    if (this.pickups.length > 160) this.pickups.splice(0, this.pickups.length - 160);
  }

  private updateExtraction(dt: number): void {
    const p = this.player;
    if (this.riftState !== 'open') return;
    if (this.inRift && p.hp > 0) {
      const before = p.channel;
      p.channel += dt;
      if (Math.floor(before * 10) !== Math.floor(p.channel * 10)) this.events.push({ t: 'channel', progress: p.channel / CHANNEL_SECONDS });
      if (p.channel >= CHANNEL_SECONDS) this.finish('extracted');
    } else if (p.channel > 0) {
      p.channel = Math.max(0, p.channel - dt * 2);
      this.events.push({ t: 'channel', progress: p.channel / CHANNEL_SECONDS });
    }
  }

  // ---------- director and enemies ----------

  private spawnEnemy(type: EnemyType, x: number, z: number): Enemy {
    const d = ENEMIES[type];
    const e: Enemy = {
      id: this.nextId++, type, x, z, hp: d.hp, maxHp: d.hp, cd: this.rng.range(0.5, d.attackEvery), stun: 0, burn: 0,
      windup: 0, howlT: HOWLER.howlEvery * 0.6, orbit: this.rng.chance(0.5) ? 1 : -1, spawnT: 0.6, heading: 0, alive: true, deadT: 0,
    };
    this.enemies.push(e);
    return e;
  }

  private updateDirector(dt: number): void {
    const p = this.player;
    if (this.t < 6) return;
    const progress = this.t / RAID_SECONDS;
    const late = this.t >= RIFT_OPEN_AT ? 1.1 : 1;
    this.budget += (0.28 + 0.7 * progress) * late * dt;
    const alive = this.alive.length;

    // scheduled howlers, with a warning cue first
    for (const at of this.howlerAt) {
      if (!this.howlerWarned.has(at) && this.t >= at - HOWLER.warnLead) { this.howlerWarned.add(at); this.say('howler_warn'); }
      if (!this.howlerDone.has(at) && this.t >= at) {
        this.howlerDone.add(at);
        const s = freeSpotAround(p.x, p.z, 26, 38, this.rng, 2);
        if (s) this.spawnEnemy('howler', s.x, s.z);
      }
    }

    if (alive >= this.cfg.maxEnemies) return;
    const droneW = this.t > 45 ? 0.15 + 0.2 * progress : 0;
    for (let guard = 0; guard < 4 && this.budget >= 1 && this.alive.length < this.cfg.maxEnemies; guard++) {
      const type: EnemyType = this.rng.chance(droneW) ? 'drone' : 'husk';
      const s = freeSpotAround(p.x, p.z, 28, 46, this.rng, 2);
      if (!s) break;
      const pack = type === 'husk' ? 1 + Math.floor(this.rng.next() * 2) : 1;
      for (let i = 0; i < pack; i++) {
        this.budget -= ENEMIES[type].cost;
        this.spawnEnemy(type, s.x + this.rng.range(-2, 2), s.z + this.rng.range(-2, 2));
      }
    }
    this.budget = Math.min(this.budget, 12);
  }

  /** Steers around buildings by trying a few headings either side of the wanted one. */
  private steer(x: number, z: number, want: number): number {
    for (const off of [0, 0.7, -0.7, 1.4, -1.4, 2.1, -2.1]) {
      const a = want + off;
      if (!pointBlocked(x + Math.cos(a) * 1.8, z + Math.sin(a) * 1.8, 0.5)) return a;
    }
    return want;
  }

  private updateEnemies(dt: number): void {
    const p = this.player;
    const flooded = hasFreq(this.cfg.frequencies, 'flood');
    for (const e of this.enemies) {
      if (!e.alive) continue;
      const def = ENEMIES[e.type];
      e.spawnT = Math.max(0, e.spawnT - dt);
      e.cd = Math.max(0, e.cd - dt);
      e.stun = Math.max(0, e.stun - dt);

      // burning, water and fire zones
      if (e.burn > 0) {
        e.burn -= dt;
        this.damageEnemy(e, (e.type === 'husk' ? 8 : 5) * dt, 1, true);
        if (!e.alive) continue;
      }
      let slow = 1;
      if (!def.flying) {
        const depth = flooded ? this.water - heightAt(e.x, e.z) : 0;
        if (depth > 0.3) slow = 0.6;
        if (depth > 1.5) { this.damageEnemy(e, 3 * dt, 1, true); if (!e.alive) continue; }
        for (const h of this.hazards) if (h.kind === 'fire' && Math.hypot(h.x - e.x, h.z - e.z) < h.r) { e.burn = 3; break; }
      }
      if (e.spawnT > 0 || e.stun > 0) continue;

      const dx = p.x - e.x;
      const dz = p.z - e.z;
      const d = Math.hypot(dx, dz) || 1;
      const toward = Math.atan2(dz, dx);

      if (e.type === 'drone') {
        const pref = (DRONE.hoverMin + DRONE.hoverMax) / 2;
        let wx = 0;
        let wz = 0;
        if (d > DRONE.hoverMax) { wx = dx / d; wz = dz / d; }
        else if (d < DRONE.hoverMin) { wx = -dx / d; wz = -dz / d; }
        else { wx = (-dz / d) * e.orbit + (dx / d) * (d - pref) * 0.2; wz = (dx / d) * e.orbit + (dz / d) * (d - pref) * 0.2; }
        e.x += wx * def.speed * dt;
        e.z += wz * def.speed * dt;
        e.heading = toward;
        if (e.windup > 0) {
          e.windup -= dt;
          if (e.windup <= 0) this.fireBolt(e, p.x, p.z);
        } else if (e.cd === 0 && d < 24) {
          e.windup = DRONE.telegraph;
          e.cd = def.attackEvery + this.rng.range(0, 0.8);
          this.events.push({ t: 'telegraph', kind: 'drone', x: e.x, z: e.z, r: 0.6, time: DRONE.telegraph });
        }
        continue;
      }

      // ground enemies
      const reach = def.radius + PLAYER_RADIUS + 0.35;
      if (e.type === 'howler') {
        e.howlT -= dt;
        if (e.windup > 0) {
          e.windup -= dt;
          if (e.windup <= 0) this.howl(e);
          continue;
        }
        if (e.howlT <= 0) {
          e.howlT = HOWLER.howlEvery;
          e.windup = HOWLER.windup;
          this.events.push({ t: 'telegraph', kind: 'howl', x: e.x, z: e.z, r: HOWLER.radius, time: HOWLER.windup });
          continue;
        }
      }
      if (d > reach) {
        const a = this.steer(e.x, e.z, toward);
        const sp = def.speed * slow;
        const r = pushOut(e.x + Math.cos(a) * sp * dt, e.z + Math.sin(a) * sp * dt, def.radius);
        e.x = r.x;
        e.z = r.z;
        e.heading = a;
      } else if (e.cd === 0) {
        e.cd = def.attackEvery;
        this.hurt(def.damage, e.type);
      }
    }

    // keep ground enemies from stacking on each other
    const live = this.enemies.filter((e) => e.alive && !ENEMIES[e.type].flying);
    for (let i = 0; i < live.length; i++) {
      for (let j = i + 1; j < live.length; j++) {
        const a = live[i];
        const b = live[j];
        const min = ENEMIES[a.type].radius + ENEMIES[b.type].radius;
        const dx = b.x - a.x;
        const dz = b.z - a.z;
        const d = Math.hypot(dx, dz);
        if (d > 0 && d < min) {
          const push = (min - d) * 0.5;
          a.x -= (dx / d) * push;
          a.z -= (dz / d) * push;
          b.x += (dx / d) * push;
          b.z += (dz / d) * push;
        }
      }
    }
  }

  private fireBolt(e: Enemy, tx: number, tz: number): void {
    const dx = tx - e.x;
    const dz = tz - e.z;
    const d = Math.hypot(dx, dz) || 1;
    this.bullets.push({ id: this.nextId++, kind: 'bolt', x: e.x, z: e.z, vx: (dx / d) * DRONE.boltSpeed, vz: (dz / d) * DRONE.boltSpeed, dmg: ENEMIES.drone.damage, life: 1.8, pierce: 0, hit: [] });
    this.events.push({ t: 'enemyShot', x: e.x, z: e.z });
  }

  private howl(e: Enemy): void {
    const p = this.player;
    this.events.push({ t: 'howl', x: e.x, z: e.z });
    if (Math.hypot(p.x - e.x, p.z - e.z) < HOWLER.radius) p.slowT = HOWLER.slowFor;
    for (let i = 0; i < HOWLER.summon; i++) {
      if (this.alive.length >= this.cfg.maxEnemies + 4) break;
      const s = freeSpotAround(e.x, e.z, 2.5, 5, this.rng, 1);
      if (s) this.spawnEnemy('husk', s.x, s.z);
    }
  }

  private damageEnemy(e: Enemy, amount: number, mul = 1, quiet = false): void {
    if (!e.alive) return;
    e.hp -= amount * mul;
    const killed = e.hp <= 0;
    if (!quiet || killed) this.events.push({ t: 'hit', x: e.x, z: e.z, killed, type: killed ? e.type : null });
    if (!killed) return;
    e.alive = false;
    e.deadT = 0;
    this.kills[e.type]++;
    this.killPoints += ENEMIES[e.type].points;
    this.spill(rollEnemyDrop(e.type, this.lootRng), e.x, e.z, 1.2, 45);
  }

  // ---------- bullets, grenades, hazards ----------

  private updateBullets(dt: number): void {
    const p = this.player;
    const keep: Bullet[] = [];
    for (const b of this.bullets) {
      const speed = Math.hypot(b.vx, b.vz);
      const steps = Math.max(1, Math.ceil((speed * dt) / 0.6));
      const h = dt / steps;
      let dead = false;
      for (let s = 0; s < steps && !dead; s++) {
        b.x += b.vx * h;
        b.z += b.vz * h;
        b.life -= h;
        if (b.life <= 0) { dead = true; if (b.kind === 'flare') this.flareBurst(b.x, b.z); break; }
        if (pointBlocked(b.x, b.z, 1.5)) { dead = true; if (b.kind === 'flare') this.flareBurst(b.x, b.z); break; }
        if (b.kind === 'bolt') {
          if (Math.hypot(b.x - p.x, b.z - p.z) < PLAYER_RADIUS + 0.2) { this.hurt(b.dmg, 'drone'); dead = true; }
          continue;
        }
        for (const e of this.enemies) {
          if (!e.alive || b.hit.includes(e.id)) continue;
          if (Math.hypot(b.x - e.x, b.z - e.z) < ENEMIES[e.type].radius + 0.15) {
            if (b.kind === 'flare') { this.flareBurst(b.x, b.z); dead = true; break; }
            b.hit.push(e.id);
            this.hits++;
            this.damageEnemy(e, b.dmg);
            if (b.hit.length > b.pierce) { dead = true; break; }
          }
        }
      }
      if (!dead) keep.push(b);
    }
    this.bullets = keep;
  }

  private flareBurst(x: number, z: number): void {
    this.events.push({ t: 'explode', kind: 'flare', x, z, r: 2.6 });
    for (const e of this.enemies) {
      if (!e.alive) continue;
      if (Math.hypot(e.x - x, e.z - z) < 2.6 + ENEMIES[e.type].radius) { this.damageEnemy(e, GUNS.flare.damage); e.burn = 4; }
    }
    if (this.water - heightAt(x, z) < 0.2) this.addHazard('fire', x, z, 2.4, 0, 6);
  }

  private updateGrenades(dt: number): void {
    const keep: Grenade[] = [];
    for (const g of this.grenades) {
      if (g.move > 0) {
        const m = Math.min(g.move, dt);
        const r = pushOut(g.x + g.vx * m, g.z + g.vz * m, 0.2);
        g.x = r.x;
        g.z = r.z;
        g.move -= m;
      }
      g.fuse -= dt;
      if (g.fuse > 0) { keep.push(g); continue; }
      this.events.push({ t: 'explode', kind: 'frag', x: g.x, z: g.z, r: FRAG.radius });
      for (const e of this.enemies) {
        if (!e.alive) continue;
        const d = Math.hypot(e.x - g.x, e.z - g.z);
        if (d < FRAG.radius + ENEMIES[e.type].radius) {
          this.damageEnemy(e, FRAG.damage * (1 - 0.5 * clamp(d / FRAG.radius, 0, 1)));
          if (hasFreq(this.cfg.frequencies, 'fire') && e.alive) e.burn = 3;
        }
      }
      const pd = Math.hypot(this.player.x - g.x, this.player.z - g.z);
      if (pd < FRAG.radius) this.hurt(FRAG.damage * 0.4 * (1 - pd / FRAG.radius), 'frag');
      if (hasFreq(this.cfg.frequencies, 'fire') && this.water - heightAt(g.x, g.z) < 0.2) this.addHazard('fire', g.x, g.z, 2.4, 0, 5);
    }
    this.grenades = keep;
  }

  private updateHazards(dt: number): void {
    const keep: Hazard[] = [];
    const f = this.cfg.frequencies;
    for (const h of this.hazards) {
      h.age += dt;
      if (h.kind === 'fire') {
        // flooded ground puts fires out
        if (this.water - heightAt(h.x, h.z) > 0.25) continue;
        for (const e of this.enemies) if (e.alive && !ENEMIES[e.type].flying && Math.hypot(e.x - h.x, e.z - h.z) < h.r) this.damageEnemy(e, 12 * dt, 1, true);
        if (h.age < h.life) keep.push(h);
        continue;
      }
      if (h.age < h.warn) { keep.push(h); continue; }
      if (h.kind === 'ember') {
        this.events.push({ t: 'explode', kind: 'ember', x: h.x, z: h.z, r: h.r });
        if (this.water - heightAt(h.x, h.z) < 0.25) this.addHazard('fire', h.x, h.z, h.r, 0, 10);
      } else if (h.kind === 'strike') {
        this.events.push({ t: 'explode', kind: 'strike', x: h.x, z: h.z, r: h.r });
        const p = this.player;
        if (Math.hypot(p.x - h.x, p.z - h.z) < h.r) this.hurt(40, 'lightning');
        for (const e of this.enemies) if (e.alive && Math.hypot(e.x - h.x, e.z - h.z) < h.r + ENEMIES[e.type].radius) this.damageEnemy(e, 35);
        if (hasFreq(f, 'fire') && this.water - heightAt(h.x, h.z) < 0.25) this.addHazard('fire', h.x, h.z, 2.6, 0, 7);
        if (hasFreq(f, 'flood')) {
          // lightning arcs through water to anyone wading nearby
          if (Math.hypot(p.x - h.x, p.z - h.z) < 8 && p.waterDepth > 0.3) this.hurt(18, 'conductive');
          for (const e of this.enemies) {
            if (e.alive && !ENEMIES[e.type].flying && Math.hypot(e.x - h.x, e.z - h.z) < 8 && this.water - heightAt(e.x, e.z) > 0.3) this.damageEnemy(e, 18);
          }
        }
      } else if (h.kind === 'vent') {
        this.events.push({ t: 'explode', kind: 'vent', x: h.x, z: h.z, r: h.r });
        const p = this.player;
        if (Math.hypot(p.x - h.x, p.z - h.z) < h.r) this.hurt(22, 'steam');
        for (const e of this.enemies) if (e.alive && !ENEMIES[e.type].flying && Math.hypot(e.x - h.x, e.z - h.z) < h.r) this.damageEnemy(e, 22);
      }
    }
    this.hazards = keep;
  }

  private updatePickups(dt: number): void {
    const p = this.player;
    const keep: Pickup[] = [];
    for (const k of this.pickups) {
      k.life -= dt;
      if (k.life <= 0) continue;
      const d = Math.hypot(p.x - k.x, p.z - k.z);
      if (d < 3.2 && p.hp > 0) {
        const pull = Math.min(d, 9 * dt);
        k.x += ((p.x - k.x) / (d || 1)) * pull;
        k.z += ((p.z - k.z) / (d || 1)) * pull;
      }
      if (d < 1) { if (this.collect(k)) continue; }
      keep.push(k);
    }
    this.pickups = keep;
  }

  private collect(k: Pickup): boolean {
    const p = this.player;
    switch (k.kind) {
      case 'scrap': p.carried.scrap += k.amount; break;
      case 'core': p.carried.core += k.amount; break;
      case 'relic': p.carried.relic += k.amount; break;
      case 'frag': if (p.frags >= 6) return false; p.frags++; break;
      case 'spike': if (p.spikes >= 4) return false; p.spikes++; break;
      case 'health': p.hp = Math.min(p.maxHp, p.hp + 20); break;
      case 'ammo': {
        const classes = gunAmmoClasses(p.slots);
        if (!classes.length) { p.carried.scrap += 2; break; }
        // top up whichever class is lowest relative to its cap
        classes.sort((a, b) => p.reserve[a] / AMMO_CAP[a] - p.reserve[b] / AMMO_CAP[b]);
        const c = classes[0];
        if (p.reserve[c] >= AMMO_CAP[c]) return false;
        p.reserve[c] = Math.min(AMMO_CAP[c], p.reserve[c] + Math.ceil(AMMO_CAP[c] * 0.25));
        break;
      }
    }
    this.events.push({ t: 'pickup', kind: k.kind, amount: k.amount });
    return true;
  }

  private cleanup(dt: number): void {
    this.enemies = this.enemies.filter((e) => e.alive || e.deadT < 1.5);
    for (const e of this.enemies) if (!e.alive) e.deadT += dt;
  }

  // ---------- end of raid ----------

  private finish(outcome: Outcome): void {
    if (this.ended) return;
    this.ended = outcome;
    const p = this.player;
    const f = this.cfg.frequencies;
    const lootMult = lootMultiplier(f);
    const haulMul = this.cfg.stats.haulMul;
    let kept: Carried = emptyCarried();
    let signalBonus = 1;
    if (outcome === 'extracted') {
      kept = { ...p.carried };
      signalBonus = 1 + 0.5 * clamp((this.t - RIFT_OPEN_AT) / (RAID_SECONDS - RIFT_OPEN_AT), 0, 1);
    } else if (outcome === 'dead') {
      kept = keepFraction(p.carried, this.cfg.stats.keepOnDeath);
    }
    const bankedSalvage = Math.round(carriedValue(kept) * lootMult * haulMul * signalBonus);
    const extractionPoints = outcome === 'extracted' ? 300 + Math.round(this.remaining * 3) : 0;
    const points = Math.round(this.killPoints + bankedSalvage * 2 + extractionPoints);
    this.summary = {
      outcome, elapsed: this.t, kills: { ...this.kills }, killPoints: this.killPoints,
      carried: { ...p.carried }, carriedValue: carriedValue(p.carried), lootMult, haulMul, signalBonus,
      bankedSalvage, relicsBanked: kept.relic, extractionPoints, points, damageTaken: Math.round(this.damageTaken),
      shots: this.shots, hits: this.hits, frequencies: [...f], combo: activeCombo(f)?.name ?? null,
      crates: this.cratesOpened, cratesTotal: this.crates.length,
    };
    this.say(outcome === 'extracted' ? 'end_extracted' : outcome === 'dead' ? 'end_dead' : 'end_timeout');
    this.events.push({ t: 'end', outcome });
  }
}
