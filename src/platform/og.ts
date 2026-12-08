import { og } from '@opengamehq/sdk';

/**
 * The only module that touches the OpenGame SDK. Every call is safe when the SDK has no host
 * (a plain browser, a dead network, an old preview): the game keeps running and scores are kept
 * locally. `init()` is never awaited before the first frame is drawn.
 */

/** The SDK handshake allows 4 s on a hosted origin; give up a little later than that. */
const INIT_TIMEOUT_MS = 4500;

type Listener = (on: boolean) => void;

export interface ScoreResult {
  saved: boolean;
  message: string;
}

class Platform {
  private available = false;
  private settled: Promise<void> = Promise.resolve();
  private readySent = false;
  private paused = false;
  private muted = false;
  private pauseListeners: Listener[] = [];
  private muteListeners: Listener[] = [];

  /** Starts the handshake in the background. Resolves when it succeeds, fails or times out. */
  init(): Promise<void> {
    this.settled = (async () => {
      try {
        await Promise.race([
          og.init(),
          new Promise<never>((_, rej) => setTimeout(() => rej(new Error('og.init timed out')), INIT_TIMEOUT_MS)),
        ]);
        this.available = true;
        og.onPause((p) => {
          this.paused = p;
          for (const l of this.pauseListeners) l(p);
        });
        og.audio.onHostMute((m) => {
          this.muted = m;
          for (const l of this.muteListeners) l(m);
        });
      } catch (e) {
        this.available = false;
        console.info('[og] SDK not available, running standalone:', (e as Error).message);
      }
    })();
    return this.settled;
  }

  /** True when the page host asked the game to pause. */
  get hostPaused(): boolean {
    return this.paused;
  }

  get hostMuted(): boolean {
    return this.muted;
  }

  onPause(l: Listener): void {
    this.pauseListeners.push(l);
    if (this.paused) l(true);
  }

  onMute(l: Listener): void {
    this.muteListeners.push(l);
    if (this.muted) l(true);
  }

  /** Call after the first frame the player can control is on screen. Sent once. */
  async ready(): Promise<void> {
    if (this.readySent) return;
    this.readySent = true;
    await this.settled;
    if (this.available) og.ready();
  }

  /** Submits the raid score to the `points` leaderboard. Never throws. */
  async submitScore(points: number): Promise<ScoreResult> {
    await this.settled;
    if (!this.available) return { saved: false, message: 'Score kept on this device only.' };
    try {
      const r = await og.leaderboard('points').submit(Math.max(0, Math.round(points)));
      if (r.ok) return { saved: true, message: 'Score sent to the leaderboard.' };
      return { saved: false, message: 'Leaderboard unavailable here. Your best is kept on this device.' };
    } catch {
      return { saved: false, message: 'Score not saved. Keep playing.' };
    }
  }

  /** Allowed event keys only: level, mode, difficulty, score, duration_ms, result, step. */
  track(name: string, props: Record<string, string | number>): void {
    if (!this.available) return;
    try {
      og.track(name, props);
    } catch {
      /* analytics must never break play */
    }
  }
}

export const platform = new Platform();
