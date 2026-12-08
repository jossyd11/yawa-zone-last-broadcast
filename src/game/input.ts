const STICK_DEADZONE = 0.15;
const AIM_THRESHOLD = 0.28;

const coarse = (): boolean => window.matchMedia?.('(pointer: coarse)').matches ?? false;

/**
 * Keyboard + mouse, plus virtual twin sticks fed by `TouchControls`.
 * Touch mode turns on for coarse-pointer devices, on the first touch, or with `?touch`
 * (handy for testing on a desktop). It turns off again when a real mouse is used on a
 * device whose primary pointer is not coarse (touch laptops).
 */
export class Input {
  private keys = new Set<string>();
  private pressed = new Set<string>();
  mouseX = 0;
  mouseY = 0;
  mouseDown = false;
  /** Right mouse button held (desktop scope). */
  rightDown = false;
  private mousePressed = false;
  private wheel = 0;
  /** Middle button held: turns the camera. */
  private middleDown = false;
  /** Set by the game each frame: a right-drag turns the camera unless the scope needs the button. */
  rightTurnsCamera = true;
  private dragX = 0;
  /** Horizontal drag (pixels) that should turn the camera, since the last `consumeOrbit`. */
  private orbitPx = 0;
  touchMode = false;
  private forcedTouch = new URLSearchParams(location.search).has('touch');
  private readonly touchMove = { x: 0, y: 0 };
  private readonly touchAim = { x: 0, y: 0, active: false };

  constructor() {
    this.setTouchMode(this.forcedTouch || coarse());

    window.addEventListener('keydown', (e) => {
      if (e.repeat) return;
      // keep the browser from scrolling or tabbing away mid-run, but let menus be used from the
      // keyboard: Tab moves focus and Space presses a focused button or types into a field
      const t = e.target;
      const ui = t instanceof HTMLButtonElement || t instanceof HTMLInputElement || t instanceof HTMLTextAreaElement || t instanceof HTMLSelectElement || t instanceof HTMLAnchorElement;
      // (menus and the end screen are off the 'playing' body class: there everything works as normal)
      if (!ui && document.body.classList.contains('playing') && ['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Tab'].includes(e.code)) e.preventDefault();
      this.keys.add(e.code);
      this.pressed.add(e.code);
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => this.reset());
    window.addEventListener('pointermove', (e) => {
      if (e.pointerType === 'touch') return;
      this.mouseX = e.clientX;
      this.mouseY = e.clientY;
      // a release we never saw (devtools, a native menu, another window): trust the live buttons
      if (this.middleDown && !(e.buttons & 4)) this.middleDown = false;
      if (this.rightDown && !(e.buttons & 2)) this.rightDown = false;
      if (this.mouseDown && !(e.buttons & 1)) this.mouseDown = false;
      if (this.middleDown || (this.rightDown && this.rightTurnsCamera)) this.orbitPx += e.clientX - this.dragX;
      this.dragX = e.clientX;
    });
    window.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'touch') {
        this.setTouchMode(true);
        return;
      }
      if (e.pointerType === 'mouse' && !this.forcedTouch && !coarse()) this.setTouchMode(false);
      this.mouseX = e.clientX;
      this.mouseY = e.clientY;
      if (e.button === 0 && !(e.target instanceof HTMLButtonElement) && !this.touchMode) {
        this.mouseDown = true;
        this.mousePressed = true;
      }
      if (e.button === 2 && !this.touchMode) this.rightDown = true;
      if (e.button === 1 && !this.touchMode) {
        // middle drag turns the camera; stop the browser's autoscroll
        e.preventDefault();
        this.middleDown = true;
      }
      this.dragX = e.clientX;
    });
    window.addEventListener('pointerup', (e) => {
      if (e.button === 0 && e.pointerType !== 'touch') this.mouseDown = false;
      if (e.button === 2) this.rightDown = false;
      if (e.button === 1) this.middleDown = false;
    });
    window.addEventListener('pointercancel', (e) => {
      if (e.pointerType === 'touch') return;
      this.mouseDown = this.rightDown = this.middleDown = false;
    });
    window.addEventListener('contextmenu', (e) => e.preventDefault());
    window.addEventListener('wheel', (e) => { this.wheel += e.deltaY; }, { passive: true });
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

  /** Touch: the CAM button is dragged sideways. */
  addOrbit(px: number): void {
    if (Number.isFinite(px)) this.orbitPx += px;
  }

  private setTouchMode(on: boolean): void {
    if (on === this.touchMode) return;
    this.touchMode = on;
    document.body.classList.toggle('touch', on);
    window.dispatchEvent(new CustomEvent('og:touchmode', { detail: on }));
  }

  /** Same as `new Input()` state at boot, called once the DOM is ready. */
  syncBodyClass(): void {
    document.body.classList.toggle('touch', this.touchMode);
  }

  reset(): void {
    this.keys.clear();
    this.pressed.clear();
    this.mouseDown = false;
    this.rightDown = false;
    this.middleDown = false;
    this.orbitPx = 0;
    this.mousePressed = false;
    this.touchMove.x = this.touchMove.y = 0;
    this.touchAim.x = this.touchAim.y = 0;
    this.touchAim.active = false;
  }

  /** Called by touch buttons on press: behaves like a key press for exactly one frame, and
   *  also marks the key held so `isHeld` works for press-and-hold actions (e.g. unbinding a
   *  Rift Cage), which a one-shot `pressed` flag alone can't drive. Paired with `virtualRelease`. */
  virtualPress(code: string): void {
    this.pressed.add(code);
    this.keys.add(code);
  }

  /** Called by touch buttons on release/cancel: clears the held state set by `virtualPress`. */
  virtualRelease(code: string): void {
    this.keys.delete(code);
  }

  /** Called by the virtual sticks. Values are in screen space, each axis -1..1, y down. */
  setStick(kind: 'move' | 'aim', x: number, y: number, active: boolean): void {
    if (kind === 'move') {
      this.touchMove.x = active ? x : 0;
      this.touchMove.y = active ? y : 0;
      return;
    }
    const mag = Math.hypot(x, y);
    const on = active && mag > AIM_THRESHOLD;
    if (on && !this.touchAim.active) this.mousePressed = true;
    this.touchAim.x = on ? x : 0;
    this.touchAim.y = on ? y : 0;
    this.touchAim.active = on;
  }

  /** True while a key is held down. */
  isHeld(code: string): boolean {
    return this.keys.has(code);
  }

  /** True once per key press. */
  consume(code: string): boolean {
    return this.pressed.delete(code);
  }

  /** True once per mouse press or per start of an aim-stick drag. */
  consumeClick(): boolean {
    const v = this.mousePressed;
    this.mousePressed = false;
    return v;
  }

  endFrame(): void {
    this.pressed.clear();
    this.mousePressed = false;
  }

  /** Right mouse held: the sniper's scope. On touch the scope follows the aim stick instead. */
  get scoping(): boolean {
    return this.rightDown || this.touchAim.active;
  }

  get firing(): boolean {
    return this.mouseDown || this.touchAim.active;
  }

  /** Aim stick direction in world axes (x right, z down the screen), or null when idle. */
  aimStick(): { x: number; z: number } | null {
    return this.touchAim.active ? { x: this.touchAim.x, z: this.touchAim.y } : null;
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
    const m = Math.hypot(this.touchMove.x, this.touchMove.y);
    if (m < STICK_DEADZONE) return { x: 0, z: 0 };
    const scale = Math.min(1, (m - STICK_DEADZONE) / (0.75 - STICK_DEADZONE));
    return { x: (this.touchMove.x / m) * scale, z: (this.touchMove.y / m) * scale };
  }
}
