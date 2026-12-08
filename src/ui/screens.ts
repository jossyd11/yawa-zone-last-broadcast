import { COMBOS, FREQUENCIES, FREQUENCY_IDS, activeCombo, lootMultiplier, type FrequencyId } from '../core/frequencies';
import { ENEMIES, ENEMY_TYPES } from '../core/enemies';
import type { Meta } from '../core/meta';
import type { RaidSummary } from '../core/sim';
import { UPGRADES, levelOf, nextCost, statsFor, type UpgradeId } from '../core/upgrades';
import { GUNS, TOOLS, type GunId } from '../core/weapons';
import { SALVAGE_NAME } from '../core/loot';

export interface HubHandlers {
  start(): void;
  buy(id: UpgradeId): void;
  toggleFreq(id: FrequencyId): void;
  setSlot(slot: 0 | 1, gun: GunId | null): void;
  about(): void;
  reset(): void;
}

export interface PauseState {
  quality: string;
  muted: boolean;
}

export interface PauseHandlers {
  resume(): void;
  quality(): void;
  mute(): void;
  abandon(): void;
}

export interface SummaryHandlers {
  again(): void;
  hub(): void;
}

const mmss = (s: number): string => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const esc = (s: string): string => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c] as string);

/** Hub, run summary, pause and about screens. Plain DOM, one click listener per screen. */
export class Screens {
  private resetArmed = false;

  constructor(private readonly root: HTMLElement) {}

  get visible(): boolean {
    return !this.root.hidden;
  }

  clear(): void {
    this.root.hidden = true;
    this.root.innerHTML = '';
  }

  private mount(html: string, cls: string, on: (act: string, el: HTMLElement) => void): void {
    this.root.hidden = false;
    this.root.className = cls;
    this.root.innerHTML = html;
    const handler = (e: Event): void => {
      const t = (e.target as HTMLElement).closest('[data-act]') as HTMLElement | null;
      if (t && !(t as HTMLButtonElement).disabled) on(t.dataset.act ?? '', t);
    };
    this.root.onclick = handler;
    const first = this.root.querySelector<HTMLElement>('[data-focus]');
    first?.focus({ preventScroll: true });
    this.root.scrollTop = 0;
  }

  hub(meta: Meta, h: HubHandlers): void {
    const stats = statsFor(meta.upgrades);
    const mult = lootMultiplier(meta.frequencies);
    const combo = activeCombo(meta.frequencies);

    const freqs = FREQUENCY_IDS.map((id) => {
      const f = FREQUENCIES[id];
      const on = meta.frequencies.includes(id);
      return `<button class="card freq ${id}${on ? ' on' : ''}" data-act="freq" data-id="${id}" aria-pressed="${on}">
        <h3>${f.name}</h3><p class="tag">${f.tagline}</p><ul>${f.rules.map((r) => `<li>${esc(r)}</li>`).join('')}</ul><em>+${Math.round(f.lootBonus * 100)}% loot</em></button>`;
    }).join('');
    const comboTxt = combo
      ? `<div class="combo on"><b>${combo.name}</b> ${esc(combo.rule)}</div>`
      : stats.frequencySlots === 2
        ? `<div class="combo">Pick two to make a combo: ${COMBOS.map((c) => `<b>${c.name}</b>`).join(', ')}.</div>`
        : `<div class="combo">One frequency per raid. The Second Tuner upgrade unlocks combos.</div>`;

    const owned = stats.guns.filter((g) => g !== 'rattler');
    const gunBtn = (slot: 0 | 1, g: GunId | null, label: string): string => {
      const picked = meta.loadout[slot] === g;
      return `<button class="chip${picked ? ' on' : ''}" data-act="slot" data-slot="${slot}" data-gun="${g ?? ''}">${label}</button>`;
    };
    const slotRow = (slot: 0 | 1): string => `<div class="slotrow"><span>Slot ${slot + 2}</span>${gunBtn(slot, null, 'Empty')}${owned.map((g) => gunBtn(slot, g, GUNS[g].name)).join('')}</div>`;
    const gunInfo = ['rattler' as GunId, ...owned].map((g) => {
      const d = GUNS[g];
      return `<li><b>${d.name}</b> ${d.damage}${d.pellets > 1 ? `×${d.pellets}` : ''} dmg · ${d.rate}/s · mag ${d.mag}${d.infinite ? ' · unlimited ammo' : ''}<br><small>${esc(d.blurb)}</small></li>`;
    }).join('');

    const groups: Record<string, string> = { body: 'Body', kit: 'Kit', broadcast: 'Broadcast', arsenal: 'Arsenal' };
    const upgrades = Object.entries(groups).map(([gk, gname]) => {
      const items = UPGRADES.filter((u) => u.group === gk).map((u) => {
        const lv = levelOf(meta.upgrades, u.id);
        const cost = nextCost(meta.upgrades, u.id);
        const can = cost !== null && meta.salvage >= cost;
        const pips = u.costs.map((_, i) => `<i class="${i < lv ? 'f' : ''}"></i>`).join('');
        return `<div class="up"><div><b>${u.name}</b> <span class="pips">${pips}</span><br><small>${esc(u.blurb)}</small></div>
          <button class="buy" data-act="buy" data-id="${u.id}" ${can ? '' : 'disabled'}>${cost === null ? 'MAX' : `${cost}`}</button></div>`;
      }).join('');
      return `<h4>${gname}</h4>${items}`;
    }).join('');

    this.mount(`
      <div class="hub">
        <header><div><h1>YAWA ZONE</h1><p>LAST BROADCAST</p></div>
          <div class="wallet"><span><b>${meta.salvage}</b> salvage</span><span>Best <b>${meta.best}</b></span><span>Raids <b>${meta.raids}</b></span><span>Extracted <b>${meta.extractions}</b></span></div></header>
        <div class="cols">
          <section><h2>1. Tune the frequency</h2><div class="freqs">${freqs}</div>${comboTxt}<div class="mult">Loot ×${mult.toFixed(2)}</div></section>
          <section><h2>2. Loadout</h2>
            <div class="slotrow"><span>Slot 1</span><button class="chip on" disabled>Rattler</button></div>${slotRow(0)}${slotRow(1)}
            <ul class="guns">${gunInfo}</ul>
            <p class="toolnote"><b>${TOOLS.frag.name}</b> (G) and <b>${TOOLS.spike.name}</b> (H) come with you: ${stats.startFrags} and ${stats.startSpikes}.</p>
            <h2>The raid</h2>
            <ul class="how"><li>Six minutes on the broadcast. The rift opens at 3:00 and closes at 0:00.</li><li>Search crates (E). Carried loot is lost if the rift closes on you.</li><li>Stay for the vault at 2:00 and the signal bonus. Leave early and you keep what you have.</li></ul>
            <h3>Hostiles</h3><ul class="foes">${ENEMY_TYPES.map((t) => `<li><b>${ENEMIES[t].name}</b> ${ENEMIES[t].hp} hp</li>`).join('')}</ul>
          </section>
          <section><h2>3. Spend salvage</h2>${upgrades}</section>
        </div>
        <footer><button class="go" data-act="start" data-focus>START RAID</button>
          <div class="ctl">WASD move · Shift sprint · Mouse aim and fire · R reload · 1-3 weapons · E search · G frag · H med-spike · Esc pause</div>
          <div class="links"><button class="link" data-act="about">About and credits</button><button class="link" data-act="reset">${this.resetArmed ? 'Click again to erase progress' : 'Reset progress'}</button></div></footer>
      </div>`, 'screen hubscreen', (act, el) => {
      if (act === 'start') h.start();
      else if (act === 'freq') h.toggleFreq(el.dataset.id as FrequencyId);
      else if (act === 'buy') h.buy(el.dataset.id as UpgradeId);
      else if (act === 'slot') h.setSlot(Number(el.dataset.slot) as 0 | 1, (el.dataset.gun || null) as GunId | null);
      else if (act === 'about') h.about();
      else if (act === 'reset') {
        if (this.resetArmed) { this.resetArmed = false; h.reset(); } else { this.resetArmed = true; this.hub(meta, h); }
      }
    });
  }

  summary(s: RaidSummary, bestBefore: number, scoreMsg: string, h: SummaryHandlers): void {
    const title = s.outcome === 'extracted' ? 'EXTRACTED' : s.outcome === 'dead' ? 'SIGNAL LOST' : 'BROADCAST OVER';
    const sub = s.outcome === 'extracted' ? 'You made it through the rift.' : s.outcome === 'dead' ? 'You went down in the district.' : 'The rift closed before you reached it.';
    const lost = s.outcome === 'extracted' ? 0 : Math.round(s.carriedValue * s.lootMult * s.haulMul) - s.bankedSalvage;
    const row = (k: string, v: string, cls = ''): string => `<tr class="${cls}"><td>${k}</td><td>${v}</td></tr>`;
    const kills = ENEMY_TYPES.map((t) => `${s.kills[t]} ${ENEMIES[t].name}`).join(' · ');
    const acc = s.shots ? `${Math.round((s.hits / s.shots) * 100)}%` : '-';
    this.mount(`
      <div class="summary ${s.outcome}">
        <h1>${title}</h1><p class="sub">${sub}</p>
        <table>
          ${row('Time on the broadcast', mmss(s.elapsed))}
          ${row('Hostiles down', kills)}
          ${row('Crates searched', `${s.crates} / ${s.cratesTotal}`)}
          ${row('Accuracy', acc)}
          ${row('Carried', `${s.carried.scrap} ${SALVAGE_NAME.scrap}, ${s.carried.core} ${SALVAGE_NAME.core}, ${s.carried.relic} ${SALVAGE_NAME.relic} (${s.carriedValue})`)}
          ${row('Frequency', `${s.frequencies.map((f) => FREQUENCIES[f].name).join(' + ')}${s.combo ? ` · ${s.combo}` : ''} (loot ×${s.lootMult.toFixed(2)})`)}
          ${s.haulMul > 1 ? row('Haul bonus', `×${s.haulMul.toFixed(2)}`) : ''}
          ${s.outcome === 'extracted' ? row('Signal bonus', `×${s.signalBonus.toFixed(2)} for staying`) : ''}
          ${row('Salvage banked', `<b>${s.bankedSalvage}</b>${lost > 0 ? ` <span class="lost">(lost ${lost})</span>` : ''}`, 'big')}
          ${s.outcome === 'extracted' ? row('Extraction points', String(s.extractionPoints)) : ''}
          ${row('Points', `<b>${s.points}</b>${s.points > bestBefore ? ' <span class="new">NEW BEST</span>' : ''}`, 'big')}
        </table>
        <p class="msg">${esc(scoreMsg)}</p>
        <div class="btns"><button class="go" data-act="again" data-focus>RAID AGAIN</button><button class="alt" data-act="hub">BACK TO THE HUB</button></div>
      </div>`, 'screen summaryscreen', (act) => { if (act === 'again') h.again(); else if (act === 'hub') h.hub(); });
  }

  pause(st: PauseState, h: PauseHandlers): void {
    this.mount(`
      <div class="pause"><h1>PAUSED</h1>
        <button class="go" data-act="resume" data-focus>RESUME</button>
        <button class="alt" data-act="quality">GRAPHICS: ${st.quality.toUpperCase()}</button>
        <button class="alt" data-act="mute">SOUND: ${st.muted ? 'OFF' : 'ON'}</button>
        <button class="alt danger" data-act="abandon">ABANDON RAID</button>
        <p class="ctl">Esc to resume</p></div>`, 'screen pausescreen', (act) => {
      if (act === 'resume') h.resume();
      else if (act === 'quality') h.quality();
      else if (act === 'mute') h.mute();
      else if (act === 'abandon') h.abandon();
    });
  }

  about(back: () => void): void {
    this.mount(`
      <div class="about"><h1>ABOUT</h1>
        <p><b>Yawa Zone: Last Broadcast</b> was made by Joseph "Jossydee" Idowu for OpenGame Game Jam #1. Development started on 8 December 2026, after the jam opened.</p>
        <p>Built with Kiro, Claude, Meshy and ElevenLabs. three.js renders it and the OpenGame SDK connects it to the platform.</p>
        <p>Some general-purpose engine code (terrain maths, fire, camera, foliage, input) comes from an earlier project of mine. Everything in the game itself, its map, enemies, weapons and rules, was made during the jam.</p>
        <p>Full asset credits and licences are in CREDITS.md in the source repository.</p>
        <button class="go" data-act="back" data-focus>BACK</button></div>`, 'screen aboutscreen', () => back());
  }
}
