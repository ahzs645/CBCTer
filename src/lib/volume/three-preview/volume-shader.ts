/**
 * Ray-marched volume rendering in the scan's voxel frame.
 *
 * "Lit" looks composite front to back through an opacity curve, with light
 * from the greys' gradient and a short march toward the light for shadow, so
 * depth reads at a glance. "Densest" (maximum) and "X-ray" (mean) are
 * projections without light.
 */
export const MODE = { lit: 0, mip: 1, iso: 2, xray: 3 } as const;

/** Edge (voxels) of the blocks whose maxima let rays skip empty space. */
export const BLOCK = 8;

export const vertexShader = /* glsl */ `
out vec3 vPoint;
flat out vec3 vEye;
void main() {
  // Voxel frame: voxel centres sit at whole numbers.
  vPoint = position;
  vEye = (inverse(modelMatrix) * vec4(cameraPosition, 1.0)).xyz;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

export const fragmentShader = /* glsl */ `
precision highp float;
precision highp sampler3D;
in vec3 vPoint;
flat in vec3 vEye;
out vec4 outColor;

uniform sampler3D uData;
uniform sampler3D uBlocks;
uniform sampler3D uTeeth;      // tooth number per voxel (nearest)
uniform sampler3D uToothMask;  // 1 inside teeth (smooth)
uniform sampler2D uCurve;      // colour and opacity by grey
uniform sampler2D uPalette;    // colour by tooth number
uniform vec3 uSize;
uniform vec3 uBlockSize;       // voxels the block texture spans
uniform vec3 uScale;           // relative voxel edge per axis
uniform vec3 uMin;
uniform vec3 uMax;
uniform vec2 uWindow;
uniform float uIso;
uniform float uOpacity;
uniform float uStep;
uniform float uFloor;          // greys below this are fully clear
uniform float uTint;           // 1 = teeth in their own colours
uniform float uShadow;
uniform int uMode;

float grey(vec3 p) { return texture(uData, (p + 0.5) / uSize).r; }
float tooth(vec3 p) { return texture(uToothMask, (p + 0.5) / uSize).r; }

vec4 curve(float v) { return texture(uCurve, vec2(v, 0.5)); }

float solid(vec3 p) {
  float v = grey(p);
  if (uMode == ${MODE.iso}) return smoothstep(uIso - 0.02, uIso + 0.02, v);
  float a = curve(v).a;
  if (uTint > 0.5) a = max(a * 0.55, smoothstep(0.35, 0.65, tooth(p)));
  return a;
}

vec3 slope(vec3 p) {
  const float e = 1.25;
  vec3 g = vec3(
    grey(p + vec3(e, 0, 0)) - grey(p - vec3(e, 0, 0)),
    grey(p + vec3(0, e, 0)) - grey(p - vec3(0, e, 0)),
    grey(p + vec3(0, 0, e)) - grey(p - vec3(0, 0, e)));
  if (uTint > 0.5)
    g += 0.5 * vec3(
      tooth(p + vec3(e, 0, 0)) - tooth(p - vec3(e, 0, 0)),
      tooth(p + vec3(0, e, 0)) - tooth(p - vec3(0, e, 0)),
      tooth(p + vec3(0, 0, e)) - tooth(p - vec3(0, 0, e)));
  return g / uScale;
}

vec3 shade(vec3 base, vec3 p, vec3 look, vec3 light, float weight) {
  vec3 g = slope(p);
  float size = length(g);
  vec3 n = size > 1e-4 ? -g / size : -look;
  // Flat regions have no surface to light; fade to plain colour there.
  float surface = smoothstep(0.01, 0.06, size);
  float facing = dot(n, light);
  float diffuse = 0.5 + 0.5 * facing;
  diffuse *= diffuse;
  vec3 halfway = normalize(light - look);
  float gloss = pow(max(dot(n, halfway), 0.0), 28.0) * 0.22;
  float shadow = 1.0;
  // Shadows cost five more samples; skip them where they would not show.
  if (uShadow > 0.0 && weight > 0.02) {
    float blocked = 0.0;
    float reach = 1.8;
    for (int i = 0; i < 5; i++) {
      blocked += solid(p + (light * reach + n * 1.2) / uScale);
      reach *= 1.75;
    }
    shadow = exp(-uShadow * blocked);
  }
  float lit = mix(0.8, 0.32 + 0.85 * diffuse, surface);
  return base * lit * mix(0.45, 1.0, shadow) + gloss * surface * shadow;
}

float dither(vec2 p) {
  return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715))));
}

void main() {
  vec3 dir = normalize(vPoint - vEye);
  // Sharp corners of the direction would divide by zero below.
  dir += vec3(equal(dir, vec3(0.0))) * 1e-6;
  vec3 a = (uMin - vEye) / dir;
  vec3 b = (uMax - vEye) / dir;
  vec3 lo = min(a, b);
  vec3 hi = max(a, b);
  float near = max(max(lo.x, max(lo.y, lo.z)), 0.0);
  float far = min(hi.x, min(hi.y, hi.z));
  if (far <= near) discard;

  vec3 look = normalize(dir * uScale);
  vec3 side = normalize(cross(look, abs(look.z) < 0.95 ? vec3(0, 0, 1) : vec3(0, 1, 0)));
  vec3 up = cross(side, look);
  // Over the viewer's shoulder, so no side of the jaw is ever black.
  vec3 light = normalize(-look + 0.55 * up - 0.45 * side);

  float t = near + uStep * dither(gl_FragCoord.xy);
  vec4 sum = vec4(0.0);
  float best = 0.0;
  float total = 0.0;
  float count = 0.0;
  float last = 0.0;
  int most = int((far - near) / uStep) + 2;
  for (int i = 0; i < most && t < far; i++) {
    vec3 p = vEye + dir * t;
    if (uMode != ${MODE.xray}) {
      float top = texture(uBlocks, (p + 0.5) / uBlockSize).r;
      float need = uMode == ${MODE.mip} ? best : uMode == ${MODE.iso} ? uIso : uFloor;
      if (top <= need) { t += max(uStep, ${(BLOCK * 0.75).toFixed(1)}); last = 0.0; continue; }
    }
    float v = grey(p);
    if (uMode == ${MODE.mip}) {
      best = max(best, v);
    } else if (uMode == ${MODE.xray}) {
      total += v;
      count += 1.0;
    } else if (uMode == ${MODE.iso}) {
      if (v >= uIso) {
        float back = last < uIso ? uStep * (v - uIso) / max(v - last, 1e-4) : 0.0;
        vec3 q = p - dir * min(back, uStep);
        sum = vec4(shade(curve(grey(q - normalize(slope(q) + 1e-6) * -1.5)).rgb, q, look, light, 1.0), 1.0);
        break;
      }
      last = v;
    } else {
      vec4 c = curve(v);
      if (uTint > 0.5) {
        float inside = smoothstep(0.35, 0.65, tooth(p));
        c.a *= mix(0.55, 1.0, inside);
        if (inside > 0.0) {
          int id = int(texture(uTeeth, (p + 0.5) / uSize).r * 255.0 + 0.5);
          vec3 own = texelFetch(uPalette, ivec2(id, 0), 0).rgb;
          if (id > 0) c.rgb = mix(c.rgb, own, 0.75);
          c.a = max(c.a, inside * 0.95);
        }
      }
      if (c.a > 0.004) {
        // Opacity is defined per voxel edge, whatever the step.
        float opacity = 1.0 - pow(1.0 - min(c.a, 0.995), uStep);
        vec3 colour = shade(c.rgb, p, look, light, opacity * (1.0 - sum.a));
        sum.rgb += (1.0 - sum.a) * opacity * colour;
        sum.a += (1.0 - sum.a) * opacity;
        if (sum.a > 0.985) break;
      }
    }
    t += uStep;
  }
  if (uMode == ${MODE.mip} || uMode == ${MODE.xray}) {
    float v = uMode == ${MODE.mip} ? best : total / max(count, 1.0);
    float w = clamp((v - uWindow.x) / max(uWindow.y - uWindow.x, 1e-4), 0.0, 1.0);
    vec4 c = curve(w);
    sum = vec4(c.rgb * c.a, c.a);
  }
  if (sum.a < 0.004) discard;
  outColor = vec4(sum.rgb, sum.a) * uOpacity;
}`;
