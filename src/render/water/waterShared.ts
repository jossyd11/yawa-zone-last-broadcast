import * as THREE from 'three';

/** Light, sky and fog the water shaders read; `Stage` fills it every frame. */
export interface WaterLook {
  night: number;
  sunDir: THREE.Vector3;
  sunCol: THREE.Color;
  hemiSky: THREE.Color;
  hemiGround: THREE.Color;
  skyH: THREE.Color;
  skyZ: THREE.Color;
  fogColor: THREE.Color;
  fogDensity: number;
  /** Wind on the ground: unit direction (xz) and speed (m/s). */
  windX: number;
  windZ: number;
  windSpeed: number;
  rain: number;
  snow: number;
  /** Where the player is (xz): spray and mist are skipped when far from the falls. */
  focusX: number;
  focusZ: number;
}

export function createWaterLook(): WaterLook {
  return {
    night: 0,
    sunDir: new THREE.Vector3(-0.3, 0.6, 0.4).normalize(),
    sunCol: new THREE.Color(1, 0.8, 0.6),
    hemiSky: new THREE.Color(1, 0.75, 0.5),
    hemiGround: new THREE.Color(0.1, 0.08, 0.08),
    skyH: new THREE.Color(1, 0.75, 0.5),
    skyZ: new THREE.Color(0.4, 0.5, 0.8),
    fogColor: new THREE.Color(0.36, 0.24, 0.14),
    fogDensity: 0.011,
    windX: 0.91,
    windZ: 0.41,
    windSpeed: 0.8,
    rain: 0,
    snow: 0,
    focusX: 0,
    focusZ: 0,
  };
}

export type WaterUniforms = {
  uTime: { value: number };
  uNight: { value: number };
  uSunDir: { value: THREE.Vector3 };
  uSunCol: { value: THREE.Color };
  uHemiSky: { value: THREE.Color };
  uHemiGround: { value: THREE.Color };
  uSkyH: { value: THREE.Color };
  uSkyZ: { value: THREE.Color };
  uFogColor: { value: THREE.Color };
  uFogDensity: { value: number };
};

export function createWaterUniforms(): WaterUniforms {
  return {
    uTime: { value: 0 },
    uNight: { value: 0 },
    uSunDir: { value: new THREE.Vector3(0, 1, 0) },
    uSunCol: { value: new THREE.Color() },
    uHemiSky: { value: new THREE.Color() },
    uHemiGround: { value: new THREE.Color() },
    uSkyH: { value: new THREE.Color() },
    uSkyZ: { value: new THREE.Color() },
    uFogColor: { value: new THREE.Color() },
    uFogDensity: { value: 0.011 },
  };
}

export function applyWaterLook(u: WaterUniforms, time: number, look: WaterLook): void {
  u.uTime.value = time;
  u.uNight.value = look.night;
  u.uSunDir.value.copy(look.sunDir);
  u.uSunCol.value.copy(look.sunCol);
  u.uHemiSky.value.copy(look.hemiSky);
  u.uHemiGround.value.copy(look.hemiGround);
  u.uSkyH.value.copy(look.skyH);
  u.uSkyZ.value.copy(look.skyZ);
  u.uFogColor.value.copy(look.fogColor);
  u.uFogDensity.value = look.fogDensity;
}

/** Noise, sky reflection, light and fog shared by every water shader. */
export const WATER_GLSL = /* glsl */ `
  uniform float uTime, uNight, uFogDensity;
  uniform vec3 uSunDir, uSunCol, uHemiSky, uHemiGround, uSkyH, uSkyZ, uFogColor;
  // sin-free hash (Dave Hoskins): a sin() hash goes blocky at world coordinates ~100 m out
  float wh(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
  float wn(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);
    return mix(mix(wh(i),wh(i+vec2(1,0)),f.x), mix(wh(i+vec2(0,1)),wh(i+vec2(1,1)),f.x), f.y); }
  // the sky seen along r: horizon to zenith, with the sun, darkened at night
  vec3 waterSky(vec3 r){
    float h = clamp(r.y, 0.0, 1.0);
    vec3 s = mix(uSkyH, uSkyZ, pow(h, 0.55));
    s += uSunCol * pow(max(dot(r, uSunDir), 0.0), 48.0) * 1.2;
    return mix(s, vec3(0.04, 0.06, 0.13), uNight * 0.78);
  }
  // diffuse light on a surface with normal n (wrapped, so thin water never goes black)
  vec3 waterLight(vec3 n){
    float wrap = clamp(dot(n, uSunDir) * 0.5 + 0.5, 0.0, 1.0);
    vec3 hemi = mix(uHemiGround, uHemiSky, n.y * 0.5 + 0.5);
    return (hemi * 0.75 + uSunCol * wrap * 0.7) * mix(1.0, 0.28, uNight);
  }
  // same curve as THREE.FogExp2
  vec3 waterFog(vec3 col, vec3 wpos){
    float d = length(wpos - cameraPosition) * uFogDensity;
    return mix(col, uFogColor, 1.0 - exp(-d * d));
  }
`;
