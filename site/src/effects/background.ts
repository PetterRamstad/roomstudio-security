// Full-page "radar terrain" behind the dashboard, ported from the sea chart in Petter's
// portfolio (assets/js/sea.js): a contour-lined height field drawn by one shader, lines that
// light up under the pointer with a fading trail, a sonar ring on click, a slow radar sweep
// and a camera that glides as the page scrolls. It respects reduced motion, pauses while the
// tab is hidden, caps the pixel ratio at 1.5, and leaves a CSS gradient when WebGL is missing.
// It runs at about 30 frames per second, and a device too slow to animate it smoothly gets one
// still frame instead (see "Adaptive quality" below). The page can pause and resume the loop
// through the returned handle, for the footer's pause button (WCAG 2.2.2).
import {
  Color,
  Mesh,
  PerspectiveCamera,
  Plane,
  PlaneGeometry,
  Ray,
  Scene,
  ShaderMaterial,
  Vector2,
  Vector3,
  WebGLRenderer,
} from 'three';
import { onVisibilityChange, prefersReducedMotion } from './motion';

/** The part of a three.js renderer this module uses, so tests can pass a stub. */
export interface RendererLike {
  setPixelRatio(ratio: number): void;
  setSize(width: number, height: number, updateStyle?: boolean): void;
  render(scene: Scene, camera: PerspectiveCamera): void;
  dispose(): void;
}

export interface BackgroundOptions {
  /** Builds the renderer; return null when WebGL is unavailable. Defaults to a WebGL2 renderer. */
  createRenderer?: (canvas: HTMLCanvasElement) => RendererLike | null;
  /** Called once if adaptive quality falls back to a still frame, so the page can hide its pause button. */
  onStill?: () => void;
}

export interface BackgroundHandle {
  /** True while the background animates: false with reduced motion, without WebGL, or once still. */
  readonly animated: boolean;
  /** Pauses or resumes the animation loop. Does nothing when nothing animates. */
  setPaused(paused: boolean): void;
  stop(): void;
}

const MAX_PIXEL_RATIO = 1.5;
const W = 34; // terrain width in world units
const D = 24; // terrain depth in world units
const HEIGHT = 1.15;
const TRAIL = 8;
const SWEEP_SPEED = 0.42; // radians per second, about 15 s per turn
const SONAR_LIFE = 3.2; // seconds

// Adaptive quality. The loop draws at most about 30 frames per second. Once the page has
// settled (window load, then one idle callback), it times up to MAX_WINDOWS windows of
// WINDOW_DRAWS drawn frames. A window is bad when either median is over budget:
// - the main-thread cost of the tick and render call, over FRAME_BUDGET_MS;
// - the raw gap between consecutive animation-frame callbacks, drawn or skipped, over
//   GAP_BUDGET_MS. A healthy display delivers callbacks every refresh (4 to 17 ms) whatever
//   the 30 fps cap does. With software WebGL the GPU process does the drawing, so the tick
//   stays cheap but callbacks arrive late: about 47 to 66 ms apart with SwiftShader at
//   1440 by 900, against a median of 26 ms at 412 by 823, where it keeps up.
// Two bad windows in a row mean the device cannot animate the shader smoothly, so the loop
// stops after one still frame and drops its pointer and click listeners, as with reduced
// motion. A single bad window (a busy moment) changes nothing. After MAX_WINDOWS the loop
// stops measuring, so later busy moments never stop the animation.
const FRAME_INTERVAL_MS = 1000 / 30;
const FRAME_SLACK_MS = 4; // rAF timing jitters; this keeps a 60 Hz display at every other frame
const WINDOW_DRAWS = 16;
const MAX_WINDOWS = 4;
const BAD_WINDOWS_TO_STOP = 2;
const FRAME_BUDGET_MS = 28;
const GAP_BUDGET_MS = 40;
const IDLE_TIMEOUT_MS = 2000; // the idle callback runs by then even on a busy page
const NO_IDLE_CALLBACK_DELAY_MS = 1000; // where requestIdleCallback is missing (Safari)

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

// Clicks on these never send a sonar ring: controls keep their own behaviour.
// `main` has tabindex="-1" only so the router can focus it, so only non-negative tabindex counts.
const INTERACTIVE =
  'a, button, input, select, textarea, summary, label, [contenteditable], [role=button], [tabindex]:not([tabindex^="-"]), .panel, .glass';

/** True when a click landed on empty background rather than on a control or a panel. */
export function isBackgroundClick(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest(INTERACTIVE) === null;
}

function createWebGLRenderer(canvas: HTMLCanvasElement): RendererLike | null {
  // three.js needs WebGL2; asking first avoids a thrown error and a console warning.
  const context = canvas.getContext('webgl2', {
    alpha: false,
    antialias: false,
    depth: true,
    stencil: false,
    powerPreference: 'low-power',
  });
  if (!context) return null;
  try {
    return new WebGLRenderer({ canvas, context, antialias: false, alpha: false, powerPreference: 'low-power' });
  } catch {
    return null;
  }
}

// Colours come from the design tokens so the scene always matches the CSS.
const TOKEN_FALLBACKS = {
  '--bg-0': '#0b0820',
  '--bg-1': '#141033',
  '--magenta': '#ff3ea5',
  '--violet': '#8b5cf6',
  '--pink': '#f472b6',
  '--cyan': '#22d3ee',
} as const;

function tokenColor(name: keyof typeof TOKEN_FALLBACKS): Color {
  const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return new Color(/^#[0-9a-f]{6}$/i.test(value) ? value : TOKEN_FALLBACKS[name]);
}

// Seeded value noise, as in the portfolio, so the terrain is the same on every visit.
function makeNoise(seed: number) {
  let s = seed;
  const rand = () => (s = (s * 16807) % 2147483647) / 2147483647;
  const size = 64;
  const grid = new Float32Array(size * size);
  for (let i = 0; i < grid.length; i++) grid[i] = rand();
  const smooth = (t: number) => t * t * (3 - 2 * t);
  const g = (a: number, b: number) => grid[(b & 63) * size + (a & 63)] ?? 0;
  return (x: number, y: number) => {
    const xi = Math.floor(x);
    const yi = Math.floor(y);
    const xf = smooth(x - xi);
    const yf = smooth(y - yi);
    const top = g(xi, yi) * (1 - xf) + g(xi + 1, yi) * xf;
    const bottom = g(xi, yi + 1) * (1 - xf) + g(xi + 1, yi + 1) * xf;
    return top * (1 - yf) + bottom * yf;
  };
}

const noise = makeNoise(7);
function heightAt(x: number, z: number): number {
  const u = x / W + 0.5;
  const v = z / D + 0.5;
  const h = noise(u * 5, v * 3.4) + noise(u * 10 + 11, v * 6.8 + 5) * 0.45 + noise(u * 20 + 3, v * 13.6 + 17) * 0.16;
  return h * HEIGHT;
}

const vertexShader = /* glsl */ `
  varying float vH;
  varying vec3 vN;
  varying vec3 vW;
  varying float vDepth;
  void main() {
    vH = position.y;
    vN = normal;
    vec4 w = modelMatrix * vec4(position, 1.0);
    vW = w.xyz;
    vec4 mv = viewMatrix * w;
    vDepth = -mv.z;
    gl_Position = projectionMatrix * mv;
  }
`;

const fragmentShader = /* glsl */ `
  varying float vH;
  varying vec3 vN;
  varying vec3 vW;
  varying float vDepth;
  uniform float uTime;
  uniform vec3 uDeep;
  uniform vec3 uHigh;
  uniform vec3 uFog;
  uniform vec3 uMagenta;
  uniform vec3 uViolet;
  uniform vec3 uPink;
  uniform vec3 uCyan;
  uniform vec3 uPointer;           // x, z, strength (0 when the pointer is away)
  uniform vec3 uTrail[${TRAIL}];   // x, z, time dropped
  uniform vec3 uSonar;             // x, z, time sent
  uniform vec2 uSweepCenter;
  uniform float uSweepAngle;

  const float TAU = 6.28318530718;

  // Anti-aliased contour band: 1 on the line, 0 between lines.
  float band(float x, float k) {
    float b = x * k;
    float f = abs(fract(b) - 0.5);
    float w = fwidth(b);
    return smoothstep(0.5 - w * 1.4, 0.5, f);
  }

  void main() {
    vec3 n = normalize(vN);
    float light = 0.5 + 0.4 * max(dot(n, normalize(vec3(-0.35, 1.0, 0.45))), 0.0);
    vec3 col = mix(uDeep, uHigh, smoothstep(0.15, 1.5, vH)) * light;

    float minor = band(vH, 7.0);
    float major = band(vH, 1.75);
    vec3 lineC = mix(uViolet, uMagenta, smoothstep(0.35, 1.45, vH));

    // Pointer glow and the fading trail it leaves behind.
    float near = (1.0 - smoothstep(0.0, 2.6, distance(vW.xz, uPointer.xy))) * uPointer.z;
    float wake = 0.0;
    for (int i = 0; i < ${TRAIL}; i++) {
      float a = uTime - uTrail[i].z;
      if (a > 0.0 && a < 2.4) {
        wake = max(wake, (1.0 - smoothstep(0.0, 0.4 + a * 0.5, distance(vW.xz, uTrail[i].xy))) * (1.0 - a / 2.4));
      }
    }
    float lit = max(near, wake * 0.85);

    // Radar: faint range rings and a sweep whose glow fades behind its leading edge.
    vec2 toC = vW.xz - uSweepCenter;
    float r = length(toC);
    float reach = 1.0 - smoothstep(5.0, 16.0, r);
    float rings = band(r, 0.5) * reach;
    float behind = mod(uSweepAngle - atan(toC.y, toC.x), TAU);
    float arc = behind * r; // distance behind the edge in world units, so its width stays constant
    float edge = 1.0 - smoothstep(0.0, max(0.06, fwidth(arc) * 1.5), arc);
    float tail = exp(-behind * 1.3);
    float sweep = (tail * 0.7 + edge) * reach;

    col += uViolet * rings * 0.06;
    col += mix(uViolet, uMagenta, tail) * tail * reach * 0.012;
    col = mix(col, lineC * (0.16 + lit * 0.8 + sweep * 0.9), minor * 0.55);
    col = mix(col, mix(lineC, uPink, 0.3) * (0.3 + lit * 0.75 + sweep * 1.0), major * 0.75);
    col += uMagenta * edge * reach * 0.2;

    // Sonar ring with a fainter echo, in cyan.
    float age = uTime - uSonar.z;
    if (age > 0.0 && age < ${SONAR_LIFE.toFixed(1)}) {
      float d = distance(vW.xz, uSonar.xy);
      float rad = age * 3.4;
      float fade = 1.0 - age / ${SONAR_LIFE.toFixed(1)};
      float ring = (1.0 - smoothstep(0.0, 0.07, abs(d - rad))) + 0.45 * (1.0 - smoothstep(0.0, 0.05, abs(d - rad * 0.72)));
      col += uCyan * ring * fade * 0.5;
      col += uCyan * (1.0 - smoothstep(0.0, rad + 0.01, d)) * fade * 0.12 * max(minor, major);
    }

    float fog = smoothstep(13.0, 30.0, vDepth);
    gl_FragColor = vec4(mix(col, uFog, fog), 1.0);
    #include <colorspace_fragment>
  }
`;

// Camera stops at the top and the bottom of the page; scroll progress blends between them.
const STOPS = [
  { target: new Vector3(1.5, 0, -0.5), offset: new Vector3(-1.2, 10.5, 7.5) },
  { target: new Vector3(-3.5, 0, 2.5), offset: new Vector3(-5.5, 7.0, 6.5) },
] as const;
const SWEEP_CENTER = new Vector2(4.5, -1.0);

const smoothstep = (x: number) => x * x * (3 - 2 * x);

function scrollProgress(): number {
  const max = document.documentElement.scrollHeight - window.innerHeight;
  return max > 0 ? Math.min(1, Math.max(0, window.scrollY / max)) : 0;
}

const NOOP: BackgroundHandle = { animated: false, setPaused() {}, stop() {} };

export function startBackground(canvas: HTMLCanvasElement, opts: BackgroundOptions = {}): BackgroundHandle {
  const renderer = (opts.createRenderer ?? createWebGLRenderer)(canvas);
  if (!renderer) {
    document.documentElement.classList.add('no-webgl');
    return NOOP;
  }
  const reduced = prefersReducedMotion();
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, MAX_PIXEL_RATIO));

  const bg = tokenColor('--bg-0');
  const scene = new Scene();
  scene.background = bg;
  const camera = new PerspectiveCamera(42, 1, 0.1, 60);

  const geometry = new PlaneGeometry(W, D, 220, 156);
  geometry.rotateX(-Math.PI / 2);
  const pos = geometry.attributes.position!;
  for (let i = 0; i < pos.count; i++) pos.setY(i, heightAt(pos.getX(i), pos.getZ(i)));
  geometry.computeVertexNormals();

  const uniforms = {
    uTime: { value: 0 },
    uDeep: { value: bg.clone() },
    uHigh: { value: tokenColor('--bg-1').lerp(tokenColor('--violet'), 0.03) },
    uFog: { value: bg.clone() },
    uMagenta: { value: tokenColor('--magenta') },
    uViolet: { value: tokenColor('--violet') },
    uPink: { value: tokenColor('--pink') },
    uCyan: { value: tokenColor('--cyan') },
    uPointer: { value: new Vector3(0, 0, 0) },
    uTrail: { value: Array.from({ length: TRAIL }, () => new Vector3(0, 0, -99)) },
    uSonar: { value: new Vector3(0, 0, -99) },
    uSweepCenter: { value: SWEEP_CENTER.clone() },
    uSweepAngle: { value: 2.4 },
  };
  const material = new ShaderMaterial({ uniforms, vertexShader, fragmentShader });
  const terrain = new Mesh(geometry, material);
  scene.add(terrain);

  // ---- camera ----
  const camTarget = new Vector3();
  const camOffset = new Vector3();
  const wantTarget = new Vector3();
  const wantOffset = new Vector3();
  const tmp = new Vector3();
  const up = new Vector3(0, 1, 0);
  const aimCamera = (progress: number) => {
    const f = smoothstep(progress);
    wantTarget.copy(STOPS[0].target).lerp(STOPS[1].target, f);
    wantOffset.copy(STOPS[0].offset).lerp(STOPS[1].offset, f);
  };
  const placeCamera = (drift: number) => {
    tmp.copy(camOffset).applyAxisAngle(up, drift);
    camera.position.copy(camTarget).add(tmp);
    camera.lookAt(camTarget);
  };
  aimCamera(reduced ? 0 : scrollProgress());
  camTarget.copy(wantTarget);
  camOffset.copy(wantOffset);

  const resize = () => {
    const w = window.innerWidth || 1;
    const h = window.innerHeight || 1;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    // Portrait screens need a wider lens to keep the terrain filling the view.
    camera.fov = camera.aspect < 0.8 ? 64 : 42;
    camera.updateProjectionMatrix();
  };
  resize();

  // ---- pointer: project the cursor onto the terrain ----
  const ndc = new Vector2();
  const ray = new Ray();
  const plane = new Plane(up.clone(), 0);
  const hit = new Vector3();
  const toTerrain = (clientX: number, clientY: number): Vector3 | null => {
    ndc.set((clientX / (window.innerWidth || 1)) * 2 - 1, -(clientY / (window.innerHeight || 1)) * 2 + 1);
    ray.origin.setFromMatrixPosition(camera.matrixWorld);
    ray.direction.set(ndc.x, ndc.y, 0.5).unproject(camera).sub(ray.origin).normalize();
    // Intersect a flat plane, then refine twice at the terrain height found there.
    let y = HEIGHT * 0.7;
    for (let i = 0; i < 3; i++) {
      plane.constant = -y;
      if (!ray.intersectPlane(plane, hit)) return null;
      y = heightAt(hit.x, hit.z);
    }
    return hit;
  };

  let pointer: { x: number; y: number } | null = null;
  let trailIndex = 0;
  let time = reduced ? 6 : 0;
  const cleanups: (() => void)[] = [];
  const listen = <K extends keyof WindowEventMap>(type: K, fn: (e: WindowEventMap[K]) => void) => {
    window.addEventListener(type, fn, { passive: true });
    cleanups.push(() => window.removeEventListener(type, fn));
  };

  const draw = () => {
    camera.updateMatrixWorld();
    renderer.render(scene, camera);
    canvas.classList.add('is-live');
  };

  if (reduced) {
    // One still frame; redraw only when the window size changes.
    uniforms.uTime.value = time;
    placeCamera(0);
    draw();
    listen('resize', () => {
      resize();
      draw();
    });
    return {
      animated: false,
      setPaused() {},
      stop() {
        cleanups.forEach((fn) => fn());
        geometry.dispose();
        material.dispose();
        renderer.dispose();
      },
    };
  }

  let still = false; // true once adaptive quality has fallen back to a still frame
  listen('resize', () => {
    resize();
    if (still) draw();
  });

  // Listeners that only matter while animating; going still removes them.
  const live: (() => void)[] = [];
  const listenLive = <K extends keyof WindowEventMap>(type: K, fn: (e: WindowEventMap[K]) => void) => {
    window.addEventListener(type, fn, { passive: true });
    live.push(() => window.removeEventListener(type, fn));
  };
  listenLive('pointermove', (e) => {
    if (e.pointerType === 'touch') return;
    pointer = { x: e.clientX, y: e.clientY };
  });
  const leave = () => {
    pointer = null;
  };
  document.documentElement.addEventListener('pointerleave', leave);
  live.push(() => document.documentElement.removeEventListener('pointerleave', leave));
  listenLive('click', (e) => {
    // While paused a sonar ring would wait, frozen, and play on resume, so ignore the click.
    if (userPaused || e.button !== 0 || !isBackgroundClick(e.target)) return;
    if (window.getSelection()?.isCollapsed === false) return;
    const p = toTerrain(e.clientX, e.clientY);
    if (p) uniforms.uSonar.value.set(p.x, p.z, time);
  });

  let frame = 0;
  let last = performance.now();
  let lastDraw = -Infinity;
  let lastCallback = last;
  let stopped = false;
  let userPaused = false; // the footer's pause button

  // ---- adaptive quality: sample only once the page has settled ----
  let settled = false;
  let windows = 0;
  let badInARow = 0;
  const costs: number[] = [];
  const gaps: number[] = [];
  const sampling = () => settled && windows < MAX_WINDOWS;
  let idleId = 0;
  let idleTimer = 0;
  const markSettled = () => {
    settled = true;
  };
  const afterLoad = () => {
    if (typeof window.requestIdleCallback === 'function') {
      idleId = window.requestIdleCallback(markSettled, { timeout: IDLE_TIMEOUT_MS });
    } else {
      idleTimer = window.setTimeout(markSettled, NO_IDLE_CALLBACK_DELAY_MS);
    }
  };
  if (document.readyState === 'complete') afterLoad();
  else window.addEventListener('load', afterLoad, { once: true });
  live.push(() => {
    window.removeEventListener('load', afterLoad);
    if (idleId) window.cancelIdleCallback(idleId);
    if (idleTimer) window.clearTimeout(idleTimer);
  });

  /** Closes a full window; true when this is the second bad window in a row. */
  const closeWindow = (): boolean => {
    const bad = median(costs) > FRAME_BUDGET_MS || median(gaps) > GAP_BUDGET_MS;
    badInARow = bad ? badInARow + 1 : 0;
    windows++;
    costs.length = 0;
    gaps.length = 0;
    return badInARow >= BAD_WINDOWS_TO_STOP;
  };

  const goStill = () => {
    still = true;
    stopped = true;
    opts.onStill?.();
    pause();
    live.forEach((fn) => fn());
    live.length = 0;
    // Freeze without the pointer glow, trail or sonar, which would otherwise hang in the frame.
    // bg-static has no style of its own: it is an observable marker for tests and debugging.
    uniforms.uPointer.value.z = 0;
    uniforms.uTrail.value.forEach((t) => (t.z = -99));
    uniforms.uSonar.value.z = -99;
    draw();
    canvas.classList.add('bg-static');
  };

  const tick = () => {
    frame = 0;
    // setPaused and stop cancel the pending frame, but a callback the browser has already
    // picked for this frame may still run: it must neither draw nor schedule another.
    if (userPaused || stopped) return;
    const now = performance.now();
    if (sampling()) gaps.push(now - lastCallback);
    lastCallback = now;
    if (now - lastDraw < FRAME_INTERVAL_MS - FRAME_SLACK_MS) return schedule();
    lastDraw = now;
    const dt = Math.min(0.1, Math.max(0, (now - last) / 1000));
    last = now;
    time += dt;
    uniforms.uTime.value = time;
    uniforms.uSweepAngle.value = 2.4 + time * SWEEP_SPEED;

    // Glide towards the scroll position with a little inertia, plus a very slow drift.
    aimCamera(scrollProgress());
    const k = 1 - Math.exp(-dt * 3.5);
    camTarget.lerp(wantTarget, k);
    camOffset.lerp(wantOffset, k);
    placeCamera(Math.sin(time * 0.05) * 0.08);
    camera.updateMatrixWorld();

    const pointerUniform = uniforms.uPointer.value;
    const p = pointer && toTerrain(pointer.x, pointer.y);
    if (p) {
      pointerUniform.set(p.x, p.z, Math.min(1, pointerUniform.z + dt * 4));
      const trail = uniforms.uTrail.value;
      const prev = trail[trailIndex]!;
      if (Math.hypot(p.x - prev.x, p.z - prev.y) > 0.35) {
        trailIndex = (trailIndex + 1) % TRAIL;
        trail[trailIndex]!.set(p.x, p.z, time);
      }
    } else {
      pointerUniform.z = Math.max(0, pointerUniform.z - dt * 2);
    }

    draw();
    if (sampling()) {
      costs.push(performance.now() - now);
      if (costs.length === WINDOW_DRAWS && closeWindow()) return goStill();
    }
    schedule();
  };
  const schedule = () => {
    if (!frame && !stopped && !userPaused && !document.hidden) frame = requestAnimationFrame(tick);
  };
  const pause = () => {
    if (frame) cancelAnimationFrame(frame);
    frame = 0;
  };

  /** Restarts the clock after a break, so the gap is neither animated nor judged. */
  const resume = () => {
    last = performance.now();
    lastCallback = last;
    lastDraw = -Infinity;
    // A window cut by a hidden tab or a pause is dropped, not judged.
    costs.length = 0;
    gaps.length = 0;
    schedule();
  };

  live.push(
    onVisibilityChange((visible) => {
      if (!visible) return pause();
      resume();
    }),
  );
  schedule();

  return {
    get animated() {
      return !still && !stopped;
    },
    setPaused(paused: boolean) {
      if (paused === userPaused) return;
      userPaused = paused;
      if (paused) pause();
      else resume();
    },
    stop() {
      stopped = true;
      pause();
      live.forEach((fn) => fn());
      cleanups.forEach((fn) => fn());
      geometry.dispose();
      material.dispose();
      renderer.dispose();
    },
  };
}
