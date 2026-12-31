import { useEffect, useRef, useState } from "react";

const rings = 5;

// Moves, sizes and lights every point on the graphics card, so the page itself
// stays free. Around the pointer the dots rise and light up, and each ring is a
// wave running over the surface from where the pointer passed.
const vertex = `
attribute vec3 p;
uniform float time, size, heat;
uniform vec2 turn;
uniform vec3 at;
uniform vec4 ring[${rings}];
varying vec4 tint;
void main() {
  float swell = .035 * sin(p.x * 5. + p.y * 3. + time) + .028 * sin(p.y * 9. + p.z * 4. - time * .8) + .02 * sin(p.z * 11. + p.x * 3. + time * .6);
  float cx = cos(turn.x), sx = sin(turn.x), cy = cos(turn.y), sy = sin(turn.y);
  vec3 q = vec3(p.x * cx + p.z * sx, p.y, p.z * cx - p.x * sx);
  q = vec3(q.x, q.y * cy - q.z * sy, q.y * sy + q.z * cy);
  float light = 0., rise = 0.;
  float near = heat * exp(-7. * (1. - dot(q, at)));
  light += near * .9;
  rise += near * .085;
  for (int i = 0; i < ${rings}; i++) {
    float gap = (acos(clamp(dot(q, ring[i].xyz), -1., 1.)) - ring[i].w * 1.5) * 6.;
    float wave = exp(-gap * gap) * max(0., 1. - ring[i].w / 1.7);
    light += wave * .55;
    rise += wave * .035;
  }
  q *= 1. + swell + rise;
  float scale = 1. + q.z * .22, edge = max(0., 1. - abs(q.z)), crest = max(0., swell * 13.);
  bool back = q.z < 0.;
  float glow = back ? light * .3 : light;
  float alpha = (back ? .1 + .12 * edge : .28 + .55 * crest + .25 * edge) + glow * .7;
  tint = vec4(mix(vec3(.525, .408, 1.), vec3(.886, .855, 1.), max(step(.45, crest), min(1., glow))), min(1., alpha));
  gl_Position = vec4(q.x * .758 * scale, -q.y * .758 * scale, 0., 1.);
  gl_PointSize = max(1.6, (back ? 2. : 2.5 + crest * 3. + glow * 2.2) * scale * size / 1056.) + 1.;
}`;
const fragment = `
precision mediump float;
varying vec4 tint;
void main() {
  float a = tint.a * (1. - smoothstep(.36, .5, length(gl_PointCoord - .5)));
  gl_FragColor = vec4(tint.rgb * a, a);
}`;

function sphere(count: number) {
  const points = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    const y = 1 - (2 * (i + 0.5)) / count;
    const around = Math.sqrt(1 - y * y);
    points.set([Math.cos(i * 2.399963) * around, y, Math.sin(i * 2.399963) * around], i * 3);
  }
  return points;
}

function run(canvas: HTMLCanvasElement) {
  const gl = canvas.getContext("webgl", { antialias: false, powerPreference: "low-power" });
  const program = gl?.createProgram();
  if (!gl || !program) return;
  for (const [type, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]] as const) {
    const shader = gl.createShader(type);
    if (!shader) return;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return;
  gl.useProgram(program);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  const place = gl.getAttribLocation(program, "p");
  gl.enableVertexAttribArray(place);
  gl.vertexAttribPointer(place, 3, gl.FLOAT, false, 0, 0);
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.ONE, gl.ONE);
  const [timeAt, sizeAt, heatAt, turnAt, atAt, ringAt] = ["time", "size", "heat", "turn", "at", "ring"].map((name) => gl.getUniformLocation(program, name));

  const calm = matchMedia("(prefers-reduced-motion: reduce)");
  const lean = 0.45;
  const waves = new Float32Array(rings * 4).fill(9);
  let quality = 1;
  let count = 0;
  let frame = 0;
  let last = 0;
  let slow = 0;
  let time = 0;
  let awake = 0;
  let pace = 0.62;
  let yaw = 0;
  let pitch = lean;
  let yawSpeed = 0;
  let pitchSpeed = 0;
  let heat = 0;
  let over = false;
  let lively = false;
  let target = [0, 0];
  let spot = [0, 0];
  let dropped = [9, 9];
  let nextWave = 0;

  // The point on the front of the sphere under a place on the screen.
  const surface = ([x, y]: number[]) => {
    const far = Math.max(1, Math.hypot(x, y));
    return [x / far, y / far, Math.sqrt(Math.max(0, 1 - (x * x + y * y) / (far * far)))];
  };
  const paint = () => {
    const [x, y, z] = surface(spot);
    gl.uniform1f(timeAt, time);
    gl.uniform1f(heatAt, heat);
    gl.uniform2f(turnAt, yaw, pitch);
    gl.uniform3f(atAt, x, y, z);
    gl.uniform4fv(ringAt, waves);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.drawArrays(gl.POINTS, 0, count);
  };
  const fill = () => {
    count = Math.round((canvas.clientWidth > 560 ? 9000 : 3200) * quality);
    gl.bufferData(gl.ARRAY_BUFFER, sphere(count), gl.STATIC_DRAW);
  };
  const tick = (now: number) => {
    frame = requestAnimationFrame(tick);
    const gap = now - last;
    // On its own the sphere moves slowly, so half the frames look the same.
    if (!lively && gap < 30) return;
    const step = Math.min(gap, 50) / 1000;
    last = now;
    // A device that cannot keep up gets fewer dots rather than a hot fan.
    slow = gap > (lively ? 24 : 45) && gap < 200 ? slow + 1 : Math.max(0, slow - 0.5);
    if (slow > 25 && quality > 0.3) {
      quality *= 0.6;
      slow = 0;
      fill();
    }
    const ease = (speed: number) => 1 - Math.exp(-step * speed);
    pace += ((now < awake ? 1 : 0.62) - pace) * ease(2.2);
    heat += ((over ? 1 : 0) - heat) * ease(over ? 9 : 3.5);
    spot = spot.map((value, i) => value + (target[i] - value) * ease(14));
    yaw += (yawSpeed + 0.11) * step;
    pitch += pitchSpeed * step + (lean - pitch) * ease(0.9);
    yawSpeed *= Math.exp(-step * 1.7);
    pitchSpeed *= Math.exp(-step * 2.6);
    time += step * 0.9 * pace;
    let waving = false;
    for (let i = 3; i < waves.length; i += 4) {
      waves[i] += step;
      waving ||= waves[i] < 1.7;
    }
    paint();
    lively = waving || now < awake || Math.abs((over ? 1 : 0) - heat) > 0.02 || Math.abs(yawSpeed) > 0.05;
  };
  const wake = () => {
    if (frame || calm.matches) return;
    last = performance.now();
    frame = requestAnimationFrame(tick);
  };
  const move = (event: PointerEvent) => {
    if (calm.matches) return;
    const box = canvas.getBoundingClientRect();
    const reach = box.width * 0.39;
    const next = [(event.clientX - box.left - box.width / 2) / reach, (event.clientY - box.top - box.height / 2) / reach];
    const inside = Math.hypot(next[0], next[1]) < 1.08;
    if (!inside) {
      over = false;
      return;
    }
    if (!over) spot = next;
    else {
      const limit = (value: number) => Math.max(-1.6, Math.min(1.6, value));
      yawSpeed = limit(yawSpeed + (next[0] - target[0]) * 0.9);
      pitchSpeed = limit(pitchSpeed - (next[1] - target[1]) * 0.7);
    }
    target = next;
    over = true;
    lively = true;
    const now = performance.now();
    awake = now + 900;
    if (Math.hypot(next[0] - dropped[0], next[1] - dropped[1]) > 0.45) {
      waves.set([...surface(next), 0], nextWave * 4);
      nextWave = (nextWave + 1) % rings;
      dropped = next;
    }
  };
  const leave = () => {
    over = false;
    dropped = [9, 9];
  };
  const lift = (event: PointerEvent) => event.pointerType !== "mouse" && leave();
  const still = () => {
    cancelAnimationFrame(frame);
    frame = 0;
    if (calm.matches) paint();
    else wake();
  };
  const resize = new ResizeObserver(() => {
    const size = Math.round(canvas.clientWidth * Math.min(devicePixelRatio || 1, canvas.clientWidth > 560 ? 1.5 : 2));
    canvas.width = canvas.height = size;
    gl.viewport(0, 0, size, size);
    gl.uniform1f(sizeAt, size);
    fill();
    paint();
  });
  resize.observe(canvas);
  calm.addEventListener("change", still);
  addEventListener("pointermove", move, { passive: true });
  addEventListener("pointerup", lift);
  addEventListener("pointercancel", lift);
  document.documentElement.addEventListener("pointerleave", leave);
  wake();
  return () => {
    cancelAnimationFrame(frame);
    resize.disconnect();
    calm.removeEventListener("change", still);
    removeEventListener("pointermove", move);
    removeEventListener("pointerup", lift);
    removeEventListener("pointercancel", lift);
    document.documentElement.removeEventListener("pointerleave", leave);
  };
}

// The assistant's voice as a slowly moving sphere of dots that answers the
// pointer. The browser pauses it in a hidden tab. Decorative only, and still for people who turned motion off on their device.
export function DotSphere() {
  const ref = useRef<HTMLCanvasElement>(null);
  const [round, setRound] = useState(0);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const lost = (event: Event) => event.preventDefault();
    const restored = () => setRound((value) => value + 1);
    canvas.addEventListener("webglcontextlost", lost);
    canvas.addEventListener("webglcontextrestored", restored);
    const stop = run(canvas);
    return () => {
      stop?.();
      canvas.removeEventListener("webglcontextlost", lost);
      canvas.removeEventListener("webglcontextrestored", restored);
    };
  }, [round]);
  return <canvas ref={ref} aria-hidden="true" />;
}
