import { WATER_GLSL } from './waterShared';

/**
 * Shaders for `WaterParticles`. Kinds come in `iVel.w`: 0 droplet, 1 foam fleck, 2 landing ring,
 * 3 mist. `iPos` is position and size, `iDat` is age (0..1), seed and strength.
 */
export const PARTICLE_VERT = /* glsl */ `
        attribute vec4 iPos, iVel, iDat;
        varying vec2 vC; varying float vKind, vAge, vSeed, vStr; varying vec3 vW;
        void main(){
          float kind = iVel.w; float size = iPos.w;
          vC = position.xy; vKind = kind; vAge = iDat.x; vSeed = iDat.y; vStr = iDat.z;
          vec3 wp = iPos.xyz;
          if (kind > 0.5 && kind < 2.5) {
            // foam and rings lie flat on the water, turned by their seed
            float a = iDat.y * 6.2831;
            vec2 c = mat2(cos(a), -sin(a), sin(a), cos(a)) * position.xy * size;
            wp += vec3(c.x, 0.0, c.y);
            vW = wp;
            gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
            return;
          }
          // camera right and up in world space, so billboards are built in the world
          vec3 cr = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
          vec3 cu = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
          vec2 off;
          if (kind < 0.5) {
            // droplets stretch along their motion on screen
            vec2 vv = vec2(dot(iVel.xyz, cr), dot(iVel.xyz, cu));
            float l = length(vv);
            vec2 ax = l > 1e-4 ? vv / l : vec2(0.0, 1.0);
            vec2 px = vec2(ax.y, -ax.x);
            float len = size + l * 0.05;
            off = ax * position.y * len + px * position.x * size;
          } else {
            off = position.xy * size;
          }
          wp += cr * off.x + cu * off.y;
          vW = wp;
          gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
        }`;

export const PARTICLE_FRAG = /* glsl */ `
        uniform vec3 uLip; uniform vec2 uDir; uniform float uPoolY;
        varying vec2 vC; varying float vKind, vAge, vSeed, vStr; varying vec3 vW;
        ${WATER_GLSL}
        void main(){
          vec3 up = vec3(0.0, 1.0, 0.0);
          vec3 v = normalize(cameraPosition - vW);
          float r = length(vC) * 2.0;
          vec3 col; float a;
          if (vKind < 0.5) {
            // droplet: a soft capsule, bright where it catches the sun
            a = (1.0 - smoothstep(0.35, 1.0, r)) * vStr * (1.0 - vAge * vAge);
            float sun = pow(max(dot(-v, uSunDir), 0.0), 6.0);
            col = vec3(0.92, 0.97, 1.0) * waterLight(v) * 1.7 + uSunCol * sun * 1.1 * (1.0 - uNight);
          } else if (vKind < 1.5) {
            // foam fleck: a noisy patch that thins out and dissolves
            float n = wn(vC * 5.0 + vSeed * 31.0) * 0.6 + wn(vC * 13.0 - vSeed * 17.0) * 0.4;
            float body = 1.0 - smoothstep(0.45, 1.0, r + (n - 0.5) * 0.5);
            a = body * smoothstep(vAge * 0.85, vAge * 0.85 + 0.22, n) * vStr;
            col = vec3(0.92, 0.96, 0.98) * waterLight(up) * 1.55;
          } else if (vKind < 2.5) {
            // landing ring: a thin bright circle that widens and fades
            float ring = exp(-pow((r - 0.82) / 0.07, 2.0));
            a = ring * (1.0 - vAge) * vStr;
            col = mix(waterSky(reflect(-v, up)) * 1.2, vec3(0.92, 0.96, 0.98) * waterLight(up) * 1.5, 0.6);
          } else {
            // mist: soft, lumpy, lit from the sun side, never additive
            float n = wn(vC * 2.6 + vSeed * 19.0 + vAge * 0.8);
            float blob = 1.0 - smoothstep(0.15, 1.0, r + (n - 0.5) * 0.45);
            a = blob * blob * vStr * sin(3.14159 * clamp(vAge, 0.0, 1.0));
            // fades where it meets the pool surface and the cliff face, and below the cliff top
            float along = dot(vW.xz - uLip.xz, uDir);
            a *= smoothstep(0.0, 0.9, vW.y - uPoolY) * smoothstep(0.2, 1.6, along) * (1.0 - smoothstep(uLip.y - 3.5, uLip.y - 0.8, vW.y));
            float fwd = pow(max(dot(-v, uSunDir), 0.0), 3.0);
            // water mist is pale and cool: take the light's brightness, mostly not its colour
            vec3 lit = uHemiSky * 0.8 + uSunCol * (0.35 + fwd * 0.6);
            float lum = dot(lit, vec3(0.3, 0.59, 0.11));
            col = mix(vec3(lum), lit, 0.3) * vec3(0.93, 0.97, 1.03) * 1.05 * mix(1.0, 0.25, uNight);
          }
          // anything right in front of the lens fades, or a droplet becomes a big bright smear
          a *= smoothstep(1.2, 4.0, length(cameraPosition - vW));
          if (a < 0.003) discard;
          col = waterFog(col, vW);
          gl_FragColor = vec4(col * a, a);
        }`;
