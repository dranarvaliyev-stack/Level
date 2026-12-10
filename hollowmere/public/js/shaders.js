// Custom shader materials: night sky, fire, light shafts, rain, dust, glass streaks.

import * as THREE from 'three';

const NOISE = /* glsl */ `
  float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
  float noise(vec2 p) {
    vec2 i = floor(p); vec2 f = fract(p);
    float a = hash(i), b = hash(i + vec2(1.0, 0.0)), c = hash(i + vec2(0.0, 1.0)), d = hash(i + vec2(1.0, 1.0));
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(a, b, u.x) + (c - a) * u.y * (1.0 - u.x) + (d - b) * u.x * u.y;
  }
  float fbm(vec2 p) { float s = 0.0, a = 0.5; for (int i = 0; i < 5; i++) { s += a * noise(p); p *= 2.03; a *= 0.5; } return s; }
`;

export function skyMaterial() {
  return new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      uTime: { value: 0 },
      uFlash: { value: 0 },
      uMoonDir: { value: new THREE.Vector3(-0.5, 0.45, 0.75).normalize() },
      uDawn: { value: 0 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        gl_Position = p.xyww;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime; uniform float uFlash; uniform vec3 uMoonDir; uniform float uDawn;
      varying vec3 vDir;
      ${NOISE}
      void main() {
        vec3 d = normalize(vDir);
        float h = clamp(d.y, -0.2, 1.0);
        vec3 zenith = mix(vec3(0.004, 0.008, 0.02), vec3(0.05, 0.08, 0.16), uDawn);
        vec3 horizon = mix(vec3(0.035, 0.05, 0.08), vec3(0.55, 0.35, 0.3), uDawn);
        vec3 col = mix(horizon, zenith, pow(max(h, 0.0), 0.55));
        // Moon and halo
        float m = max(dot(d, uMoonDir), 0.0);
        col += vec3(0.75, 0.82, 1.0) * smoothstep(0.9993, 0.9996, m) * 2.5;
        col += vec3(0.25, 0.32, 0.45) * pow(m, 60.0) * 0.6 + vec3(0.1, 0.13, 0.2) * pow(m, 8.0) * 0.25;
        // Clouds: two drifting layers projected on a dome
        vec2 uv = d.xz / (d.y + 0.25) * 1.6;
        float c1 = fbm(uv * 1.2 + vec2(uTime * 0.012, uTime * 0.004));
        float c2 = fbm(uv * 2.7 - vec2(uTime * 0.02, 0.0));
        float cloud = smoothstep(0.38, 0.8, c1 * 0.7 + c2 * 0.4);
        float lit = pow(m, 6.0) * 0.6 + 0.12;
        vec3 cloudCol = vec3(0.05, 0.06, 0.085) * (0.6 + lit) + uFlash * vec3(0.75, 0.8, 1.0) * (0.5 + c2);
        col = mix(col, cloudCol, cloud * smoothstep(-0.05, 0.15, d.y));
        col += uFlash * vec3(0.18, 0.2, 0.28) * (1.0 - cloud * 0.4);
        // Stars between clouds
        // Stars between clouds: round points of a fixed angular size, on a grid of directions.
        vec3 q = d * 220.0;
        vec3 cell = floor(q);
        float sh = hash(cell.xy + cell.z * 17.31);
        float dotS = smoothstep(0.16, 0.0, length(fract(q) - 0.5));
        float tw = 0.65 + 0.35 * sin(uTime * (1.5 + sh * 4.0) + sh * 60.0);
        float star = step(0.993, sh) * dotS * tw * (1.0 - cloud) * smoothstep(0.12, 0.45, d.y) * (1.0 - uDawn);
        col += vec3(0.8, 0.85, 1.0) * star * 0.32;
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
}

export function fireMaterial() {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    forceSinglePass: true,
    uniforms: { uTime: { value: 0 }, uIntensity: { value: 1 } },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime; uniform float uIntensity;
      varying vec2 vUv;
      ${NOISE}
      void main() {
        vec2 uv = vUv;
        float n = fbm(vec2(uv.x * 4.0, uv.y * 3.0 - uTime * 2.2));
        float n2 = fbm(vec2(uv.x * 7.0 + 3.0, uv.y * 5.0 - uTime * 3.1));
        float width = (1.0 - uv.y) * 0.55 + 0.05;
        float dx = abs(uv.x - 0.5 + (n - 0.5) * 0.25 * uv.y);
        float shape = smoothstep(width, width * 0.2, dx) * smoothstep(1.0, 0.25, uv.y + n2 * 0.35);
        shape *= smoothstep(0.0, 0.08, uv.y);
        float hot = clamp(shape * 1.6 - uv.y * 0.6, 0.0, 1.0);
        vec3 col = mix(vec3(0.9, 0.18, 0.02), vec3(1.0, 0.55, 0.12), hot);
        col = mix(col, vec3(1.0, 0.9, 0.6), pow(hot, 3.0));
        gl_FragColor = vec4(col * shape * 2.2 * uIntensity, shape);
      }
    `,
  });
}

/** A soft beam of light: alpha fades along the beam (v) and towards its edges (u). */
export function shaftMaterial(color = new THREE.Color(0.55, 0.65, 0.9), strength = 0.12) {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    forceSinglePass: true,
    uniforms: { uTime: { value: 0 }, uColor: { value: color }, uStrength: { value: strength }, uFlash: { value: 0 } },
    vertexShader: /* glsl */ `
      varying vec2 vUv; varying vec3 vWorld;
      void main() { vUv = uv; vec4 w = modelMatrix * vec4(position, 1.0); vWorld = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime; uniform vec3 uColor; uniform float uStrength; uniform float uFlash;
      varying vec2 vUv; varying vec3 vWorld;
      ${NOISE}
      void main() {
        float along = pow(1.0 - vUv.y, 1.6);
        float edge = sin(vUv.x * 3.14159);
        float dust = 0.65 + 0.7 * fbm(vWorld.xz * 1.5 + vec2(0.0, vWorld.y) + uTime * 0.05);
        // Fade faces seen edge-on, so the beam reads as soft volume rather than a lit slab.
        vec3 n = normalize(cross(dFdx(vWorld), dFdy(vWorld)));
        float facing = abs(dot(n, normalize(cameraPosition - vWorld)));
        float a = along * edge * dust * smoothstep(0.05, 0.6, facing) * (uStrength + uFlash * 0.5);
        gl_FragColor = vec4(uColor * a, a);
      }
    `,
  });
}

/** Rain streaks: a static set of line segments animated entirely on the GPU. */
export function rainMaterial() {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: { uTime: { value: 0 }, uFlash: { value: 0 }, uHeight: { value: 24 }, uAlpha: { value: 1 } },
    vertexShader: /* glsl */ `
      attribute float aEnd; attribute float aSpeed;
      uniform float uTime; uniform float uHeight;
      varying float vEnd; varying float vFade;
      void main() {
        vec3 p = position;
        // A drop's streak is as long as the distance it falls during a long exposure, slanted by the wind.
        // Streaks stop at the ground, so none fall through into the cellar below the garden.
        float len = aSpeed * 0.055;
        p.y = mod(p.y - uTime * aSpeed, uHeight) + len - aEnd * len;
        p.x += aEnd * len * 0.14;
        vEnd = aEnd;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        // Far streaks shrink below a pixel and read as dots, so they fade out with distance.
        vFade = smoothstep(34.0, 6.0, -mv.z) * smoothstep(0.4, 1.6, -mv.z);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uFlash; uniform float uAlpha; varying float vEnd; varying float vFade;
      void main() {
        float body = smoothstep(0.0, 0.25, vEnd) * (1.0 - vEnd);
        float a = body * vFade * (0.22 + uFlash * 0.7) * uAlpha;
        gl_FragColor = vec4(vec3(0.62, 0.7, 0.82) * a, a);
      }
    `,
  });
}

export function dustMaterial(size = 0.02) {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: { uTime: { value: 0 }, uSize: { value: size * 600 }, uColor: { value: new THREE.Color(1.0, 0.86, 0.65) }, uAlpha: { value: 0.35 } },
    vertexShader: /* glsl */ `
      attribute float aSeed;
      uniform float uTime; uniform float uSize;
      varying float vA;
      void main() {
        vec3 p = position;
        p.x += sin(uTime * 0.13 + aSeed * 17.0) * 0.4;
        p.y += sin(uTime * 0.09 + aSeed * 31.0) * 0.3;
        p.z += cos(uTime * 0.11 + aSeed * 7.0) * 0.4;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_PointSize = uSize / -mv.z;
        vA = 0.5 + 0.5 * sin(uTime * 0.7 + aSeed * 50.0);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor; uniform float uAlpha; varying float vA;
      void main() {
        float d = length(gl_PointCoord - 0.5);
        float a = smoothstep(0.5, 0.0, d) * uAlpha * vA;
        gl_FragColor = vec4(uColor * a, a);
      }
    `,
  });
}

export function emberMaterial() {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: { uTime: { value: 0 }, uScale: { value: 1 } },
    vertexShader: /* glsl */ `
      attribute float aSeed;
      uniform float uTime; uniform float uScale;
      varying float vLife;
      void main() {
        float life = fract(uTime * (0.25 + aSeed * 0.2) + aSeed * 13.0);
        vec3 p = position;
        p.y += life * 1.4 * uScale;
        p.x += sin(life * 9.0 + aSeed * 40.0) * 0.12 * life;
        p.z += cos(life * 7.0 + aSeed * 20.0) * 0.08 * life;
        vLife = life;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_PointSize = (14.0 * (1.0 - life)) / -mv.z * 10.0;
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      varying float vLife;
      void main() {
        float d = length(gl_PointCoord - 0.5);
        float a = smoothstep(0.5, 0.1, d) * (1.0 - vLife);
        gl_FragColor = vec4(vec3(1.0, 0.5, 0.15) * a * 2.0, a);
      }
    `,
  });
}

/** Energy shader for the Resonator's glass sphere. */
export function resonatorMaterial() {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    // Additive and depth-free, so one pass looks the same as three's back-then-front pair,
    // which swaps shader variants every frame.
    forceSinglePass: true,
    uniforms: { uTime: { value: 0 }, uPower: { value: 0 } },
    vertexShader: /* glsl */ `
      varying vec3 vN; varying vec3 vP; varying vec3 vView;
      void main() {
        vN = normalize(normalMatrix * normal);
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vView = normalize(-mv.xyz);
        vP = position;
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime; uniform float uPower;
      varying vec3 vN; varying vec3 vP; varying vec3 vView;
      ${NOISE}
      void main() {
        float fres = pow(1.0 - abs(dot(vN, vView)), 2.5);
        float swirl = fbm(vec2(atan(vP.z, vP.x) * 2.0 + uTime * 0.6, vP.y * 4.0 - uTime * 0.8));
        float bands = smoothstep(0.55, 0.75, swirl);
        vec3 col = mix(vec3(0.2, 0.5, 1.0), vec3(1.0, 0.75, 0.4), swirl);
        float a = (fres * 0.6 + bands * 0.8) * uPower + fres * 0.08;
        gl_FragColor = vec4(col * a * 1.8, a);
      }
    `,
  });
}
