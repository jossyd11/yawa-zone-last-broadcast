import * as THREE from 'three';
import { Pass, FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';

/**
 * True screen-space refraction for the water (high tier).
 *
 * The water, and anything that has to draw over it (spray, mist, rain), lives on `LATE_LAYER`.
 * On high the composer runs:
 *  1. `SceneWithoutLatePass`: the scene without that layer, into an MSAA target whose depth is
 *     resolved into a depth texture.
 *  2. `LateWaterPass`: one full-screen draw copies that colour and depth into the other buffer,
 *     then the late layer is drawn there. The water samples the clean copy (`tScene`) offset by
 *     its ripples and reads `tDepth` for how much water it looks through.
 * three.js discards a multisampled buffer's colour after resolving it, so the water cannot draw
 * straight on top of pass 1; the copy is the price (one draw call). On medium and low the camera
 * sees every layer and the composer is unchanged.
 */
export const LATE_LAYER = 1;

export type RefractionUniforms = {
  tScene: { value: THREE.Texture | null };
  tDepth: { value: THREE.Texture | null };
  uResolution: { value: THREE.Vector2 };
  uCamNear: { value: number };
  uCamFar: { value: number };
};

/** Shared by every refracting water material and filled by `LateWaterPass` each frame. */
export const refractShared: RefractionUniforms = {
  tScene: { value: null },
  tDepth: { value: null },
  uResolution: { value: new THREE.Vector2(1, 1) },
  uCamNear: { value: 0.5 },
  uCamFar: { value: 400 },
};

/** Puts an object and all its children on the late layer only. */
export function markLate(o: THREE.Object3D): void {
  o.traverse((c) => c.layers.set(LATE_LAYER));
}

/** The normal scene render, minus the late layer. */
export class SceneWithoutLatePass extends RenderPass {
  override render(renderer: THREE.WebGLRenderer, writeBuffer: THREE.WebGLRenderTarget, readBuffer: THREE.WebGLRenderTarget, deltaTime: number, maskActive: boolean): void {
    const cam = this.camera;
    const mask = cam.layers.mask;
    cam.layers.disable(LATE_LAYER);
    super.render(renderer, writeBuffer, readBuffer, deltaTime, maskActive);
    cam.layers.mask = mask;
  }
}

const CopyWithDepthShader = {
  uniforms: { tColor: { value: null as THREE.Texture | null }, tDepth: { value: null as THREE.Texture | null } },
  vertexShader: /* glsl */ `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D tColor, tDepth; varying vec2 vUv;
    void main(){ gl_FragColor = texture2D(tColor, vUv); gl_FragDepth = texture2D(tDepth, vUv).r; }`,
};

/** Copies colour and depth into the other buffer, then draws the late layer there (see above). */
export class LateWaterPass extends Pass {
  private readonly quad: FullScreenQuad;
  private readonly copy: THREE.ShaderMaterial;

  constructor(private readonly scene: THREE.Scene, private readonly camera: THREE.PerspectiveCamera) {
    super();
    this.needsSwap = true;
    this.copy = new THREE.ShaderMaterial({ ...CopyWithDepthShader, depthTest: true, depthFunc: THREE.AlwaysDepth, depthWrite: true });
    this.quad = new FullScreenQuad(this.copy);
  }

  override render(renderer: THREE.WebGLRenderer, writeBuffer: THREE.WebGLRenderTarget, readBuffer: THREE.WebGLRenderTarget): void {
    const depth = readBuffer.depthTexture;
    refractShared.tScene.value = readBuffer.texture;
    refractShared.tDepth.value = depth;
    refractShared.uResolution.value.set(readBuffer.width, readBuffer.height);
    refractShared.uCamNear.value = this.camera.near;
    refractShared.uCamFar.value = this.camera.far;

    this.copy.uniforms.tColor.value = readBuffer.texture;
    this.copy.uniforms.tDepth.value = depth;
    renderer.setRenderTarget(this.renderToScreen ? null : writeBuffer);
    this.quad.render(renderer);

    // the late layer on top: no clear, no second shadow pass, no second matrix update
    const autoClear = renderer.autoClear;
    const shadows = renderer.shadowMap.autoUpdate;
    const autoMatrix = this.scene.matrixWorldAutoUpdate;
    const bg = this.scene.background;
    const mask = this.camera.layers.mask;
    renderer.autoClear = false;
    renderer.shadowMap.autoUpdate = false;
    this.scene.matrixWorldAutoUpdate = false;
    this.scene.background = null;
    this.camera.layers.set(LATE_LAYER);
    renderer.render(this.scene, this.camera);
    this.camera.layers.mask = mask;
    this.scene.background = bg;
    this.scene.matrixWorldAutoUpdate = autoMatrix;
    renderer.shadowMap.autoUpdate = shadows;
    renderer.autoClear = autoClear;
  }

  override dispose(): void {
    this.copy.dispose();
    this.quad.dispose();
  }
}
