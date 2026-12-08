import * as THREE from 'three';
import { CellState, FIRE, type FireField } from '../../core/fire';

interface Range { start: number; count: number }

/**
 * The fire simulation as a GPU texture, sampled by the grass, the ground and the terrain.
 *
 *   R heat (flames and embers), G char, B flames (heat of cells that are burning right now),
 *   A ash age (0 fresh char → 1 old ash).
 *
 * One RGBA8 texel per simulation cell (512² = 1 MiB). Only the rows that hold active or
 * just-cleared cells are uploaded, and only when the simulation has ticked; nothing is uploaded
 * while no fire is active. Range objects are pooled, so syncing allocates nothing.
 */
export class BurnMap {
  readonly texture: THREE.DataTexture;
  private readonly data: Uint8Array;
  private readonly size: number;
  private seen = -1;
  private readonly rowMin: Int32Array;
  private readonly rowMax: Int32Array;
  private readonly rows: Int32Array;
  private rowCount = 0;
  private readonly ranges: Range[];

  constructor(size: number = FIRE.size) {
    this.size = size;
    this.data = new Uint8Array(size * size * 4);
    this.texture = new THREE.DataTexture(this.data, size, size, THREE.RGBAFormat, THREE.UnsignedByteType);
    this.texture.magFilter = THREE.LinearFilter;
    this.texture.minFilter = THREE.LinearFilter;
    this.texture.wrapS = THREE.ClampToEdgeWrapping;
    this.texture.wrapT = THREE.ClampToEdgeWrapping;
    this.texture.generateMipmaps = false;
    this.texture.needsUpdate = true; // one full upload of the empty map
    this.rowMin = new Int32Array(size).fill(size);
    this.rowMax = new Int32Array(size).fill(-1);
    this.rows = new Int32Array(size);
    this.ranges = Array.from({ length: size }, () => ({ start: 0, count: 0 }));
  }

  /** Copy whatever changed in the simulation into the texture. Cheap when nothing changed. */
  sync(f: FireField): void {
    if (f.version === this.seen && f.clearedCount === 0 && !f.clearedOverflow) return;
    this.seen = f.version;
    if (f.clearedOverflow) {
      this.data.fill(0);
      for (let a = 0; a < f.activeCount; a++) this.write(f, f.active[a]);
      f.ackCleared();
      this.texture.updateRanges.length = 0;
      this.texture.needsUpdate = true;
      return;
    }
    for (let a = 0; a < f.activeCount; a++) this.touch(f.active[a], this.write(f, f.active[a]));
    for (let c = 0; c < f.clearedCount; c++) {
      const k = f.cleared[c];
      const o = k * 4;
      this.data[o] = this.data[o + 1] = this.data[o + 2] = this.data[o + 3] = 0;
      this.touch(k, true);
    }
    f.ackCleared();
    if (this.rowCount === 0) return;
    const ur = this.texture.updateRanges as Range[];
    ur.length = 0;
    for (let r = 0; r < this.rowCount; r++) {
      const j = this.rows[r];
      const range = this.ranges[r];
      // ranges are in array elements (4 per texel)
      range.start = (j * this.size + this.rowMin[j]) * 4;
      range.count = (this.rowMax[j] - this.rowMin[j] + 1) * 4;
      ur.push(range);
      this.rowMin[j] = this.size;
      this.rowMax[j] = -1;
    }
    this.rowCount = 0;
    this.texture.needsUpdate = true;
  }

  dispose(): void {
    this.texture.dispose();
  }

  /** Writes one cell; returns whether its texel changed. */
  private write(f: FireField, k: number): boolean {
    const o = k * 4;
    const s = f.state[k];
    const heat = (f.heat[k] * 255 + 0.5) | 0;
    const char = (f.char[k] * 255 + 0.5) | 0;
    const flame = s === CellState.Burning ? heat : 0;
    const ash = s === CellState.Charred ? ((Math.min(1, f.timer[k] / FIRE.charHold) * 255 + 0.5) | 0) : s === CellState.Regrowing ? 255 : 0;
    const d = this.data;
    if (d[o] === heat && d[o + 1] === char && d[o + 2] === flame && d[o + 3] === ash) return false;
    d[o] = heat;
    d[o + 1] = char;
    d[o + 2] = flame;
    d[o + 3] = ash;
    return true;
  }

  private touch(k: number, changed: boolean): void {
    if (!changed) return;
    const i = k % this.size;
    const j = (k - i) / this.size;
    if (this.rowMax[j] < 0) this.rows[this.rowCount++] = j;
    if (i < this.rowMin[j]) this.rowMin[j] = i;
    if (i > this.rowMax[j]) this.rowMax[j] = i;
  }
}
