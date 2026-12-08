const PAD_DEADZONE = 0.18;
const PAD_FIRE_THRESHOLD = 0.35;

/**
 * Keyboard and mouse, plus an optional gamepad polled once a frame. Desktop only: there is no
 * touch path. Call `poll()` at the start of each frame and `endFrame()` at the end.
 *
 * Gamepad (standard mapping): left stick moves, right stick aims, RT fires, LT scopes,
 * A = Space, X = KeyR (reload), Y = KeyE (interact), B = KeyQ (tool), LB/RB = KeyZ/KeyX,
 * Start = Escape.
 */
export class Input {
  private keys = new Set<string>();
  private pressed = new Set<string>();
  mouseX = 0;
  mouseY = 0;
  mouseDown = false;
  /** Right mouse button held (scope). */
  rightDown = false;
  private mousePressed = false;
  private wheel = 0;
  private middleDown = false;
  /** Set by the game each frame: a right-drag turns the camera unless the scope needs the button. */
  rightTurnsCamera = true;
  private dragX = 0;
  private orbitPx = 0;
  /** True once any gamepad input has been seen this session. */
  padActive = false;
  private padMove = { x: 0, y: 0 };
  private padAim = { x: 0, y: 0, active: false };
  private padFire = false;
  private padScope = false;
  private padButtons: boolean[] = [];

  constructor() {
    window.addEventListener('keydown', (e) => {
      if (e.repeat) return;
      const t = e.target;
      const ui = t instanceof HTMLButtonElement || t instanceof HTMLInputElement || t instanceof HTMLTextAreaElement || t instanceof HTMLSelectElement || t instanceof HTMLAnchorElement;
      // keep the browser from scrolling or tabbing away mid-raid; menus stay keyboard-usable
      if (!ui && document.body.classList.contains('playing') && ['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Tab'].includes(e.code)) e.preventDefault();
      this.keys.add(e.code);
      this.pressed.add(e.code);
      this.padActive = false;
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => this.reset());
    window.addEventListener('pointermove', (e) => {
      this.mouseX = e.clientX;
      this.mouseY = e.clientY;
      // a release we never saw (devtools, another window): trust the live buttons
      if (this.middleDown && !(e.buttons & 4)) this.middleDown = false;
      if (this.rightDown && !(e.buttons & 2)) this.rightDown = false;
      if (this.mouseDown && !(e.buttons & 1)) this.mouseDown = false;
      if (this.middleDown || (this.rightDown && this.rightTurnsCamera)) this.orbitPx += e.clientX - this.dragX;
      this.dragX = e.clientX;
      this.padActive = false;
    });
    window.addEventListener('pointerdown', (e) => {
      this.mouseX = e.clientX;
      this.mouseY = e.clientY;
      if (e.button === 0 && !(e.target instanceof HTMLButtonElement)) {
        this.mouseDown = true;
        this.mousePressed = true;
      }
      if (e.button === 2) this.rightDown = true;
      if (e.button === 1) {
        // middle drag turns the camera; stop the browser's autoscroll
        e.preventDefault();
        this.middleDown = true;
      }
      this.dragX = e.clientX;
    });
    window.addEventListener('pointerup', (e) => {
      if (e.button === 0) this.mouseDown = false;
      if (e.button === 2) this.rightDown = false;
      if (e.button === 1) this.middleDown = false;
    });
    window.addEventListener('pointercancel', () => {
      this.mouseDown = this.rightDown = this.middleDown = false;
    });
    window.addEventListener('contextmenu', (e) => e.preventDefault());
    window.addEventListener('wheel', (e) => { this.wheel += e.deltaY; }, { passive: true });
  }

  /** Reads the first connected gamepad. Safe to call when none exists. */
  poll(): void {
    const pads = typeof navigator.getGamepads === 'function' ? navigator.getGamepads() : [];
    const pad = pads.find((p): p is Gamepad => !!p && p.connected);
    if (!pad) {
      this.padMove.x = this.padMove.y = 0;
      this.padAim.active = false;
      this.padFire = this.padScope = false;
      return;
    }
    const dz = (v: number): number => (Math.abs(v) < PAD_DEADZONE ? 0 : v);
    const mx = dz(pad.axes[0] ?? 0);
    const my = dz(pad.axes[1] ?? 0);
    const ax = dz(pad.axes[2] ?? 0);
    const ay = dz(pad.axes[3] ?? 0);
    const btn = (i: number): boolean => !!pad.buttons[i]?.pressed;
    const rt = pad.buttons[7]?.value ?? 0;
    const lt = pad.buttons[6]?.value ?? 0;
    this.padMove.x = mx;
    this.padMove.y = my;
    this.padAim.x = ax;
    this.padAim.y = ay;
    this.padAim.active = Math.hypot(ax, ay) > 0.25;
    const fire = rt > PAD_FIRE_THRESHOLD;
    if (fire && !this.padFire) this.mousePressed = true;
    this.padFire = fire;
    this.padScope = lt > PAD_FIRE_THRESHOLD;
    const map: [number, string][] = [[0, 'Space'], [2, 'KeyR'], [3, 'KeyE'], [1, 'KeyQ'], [4, 'KeyZ'], [5, 'KeyX'], [9, 'Escape']];
    let any = Math.hypot(mx, my) > 0 || this.padAim.active || fire || this.padScope;
    for (const [i, code] of map) {
      const now = btn(i);
      if (now && !this.padButtons[i]) this.pressed.add(code);
      this.padButtons[i] = now;
      if (now) any = true;
    }
    if (any) this.padActive = true;
  }

  /** Wheel movement since the last call (positive scrolls down). Reading it clears it. */
  consumeWheel(): number {
    const w = this.wheel;
    this.wheel = 0;
    return w;
  }

  /** Camera-turning drag since the last call, in pixels (positive = dragged right). Clears it. */
  consumeOrbit(): number {
    const v = this.orbitPx;
    this.orbitPx = 0;
    return v;
  }

  reset(): void {
    this.keys.clear();
    this.pressed.clear();
    this.mouseDown = false;
    this.rightDown = false;
    this.middleDown = false;
    this.orbitPx = 0;
    this.mousePressed = false;
    this.padFire = this.padScope = false;
  }

  /** True while a key is held down. */
  isHeld(code: string): boolean {
    return this.keys.has(code);
  }

  /** True once per key press. */
  consume(code: string): boolean {
    return this.pressed.delete(code);
  }

  /** True once per mouse press or trigger pull. */
  consumeClick(): boolean {
    const v = this.mousePressed;
    this.mousePressed = false;
    return v;
  }

  endFrame(): void {
    this.pressed.clear();
    this.mousePressed = false;
  }

  /** Right mouse or left trigger held: the scope. */
  get scoping(): boolean {
    return this.rightDown || this.padScope;
  }

  get firing(): boolean {
    return this.mouseDown || this.padFire;
  }

  /** Right-stick direction in world axes (x right, z down the screen), or null when idle. */
  aimStick(): { x: number; z: number } | null {
    return this.padAim.active ? { x: this.padAim.x, z: this.padAim.y } : null;
  }

  /** Movement in world axes. Keyboard is digital; the stick is analog (0..1). */
  move(): { x: number; z: number } {
    let x = 0;
    let z = 0;
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) z -= 1;
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) z += 1;
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) x -= 1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) x += 1;
    const len = Math.hypot(x, z);
    if (len > 0) return { x: x / len, z: z / len };
    const m = Math.hypot(this.padMove.x, this.padMove.y);
    if (m < PAD_DEADZONE) return { x: 0, z: 0 };
    const scale = Math.min(1, m);
    return { x: (this.padMove.x / m) * scale, z: (this.padMove.y / m) * scale };
  }
}
