import { useEffect, useRef } from "react";

// Moves, sizes and lights every point on the graphics card, so the page itself
// stays free while the sphere moves.
const vertex = `
attribute vec3 p;
uniform float time, size;
varying vec4 tint;
void main() {
  float swell = .035 * sin(p.x * 5. + p.y * 3. + time) + .028 * sin(p.y * 9. + p.z * 4. - time * .8) + .02 * sin(p.z * 11. + p.x * 3. + time * .6);
  vec3 q = vec3(p.x, p.y * .9004 - p.z * .4350, p.y * .4350 + p.z * .9004) * (1. + swell);
  float scale = 1. + q.z * .22, edge = max(0., 1. - abs(q.z)), crest = max(0., swell * 13.);
  bool back = q.z < 0.;
  float alpha = back ? .1 + .12 * edge : .28 + .55 * crest + .25 * edge;
  tint = vec4(crest > .45 ? vec3(.886, .855, 1.) : vec3(.525, .408, 1.), min(1., alpha));
  gl_Position = vec4(q.x * .91 * scale, -q.y * .91 * scale, 0., 1.);
  gl_PointSize = max(1.6, (back ? 2. : 2.5 + crest * 3.) * scale * size / 880.) + 1.;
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
    const ring = Math.sqrt(1 - y * y);
    points.set([Math.cos(i * 2.399963) * ring, y, Math.sin(i * 2.399963) * ring], i * 3);
  }
  return points;
}

// The assistant's voice as a slowly moving sphere of dots. Decorative only, and
// still for people who turned motion off on their device.
export function DotSphere() {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    const gl = canvas?.getContext("webgl", { antialias: false });
    if (!canvas || !gl) return;
    const program = gl.createProgram()!;
    for (const [type, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]] as const) {
      const shader = gl.createShader(type)!;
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
    const timeAt = gl.getUniformLocation(program, "time");
    const sizeAt = gl.getUniformLocation(program, "size");

    const calm = matchMedia("(prefers-reduced-motion: reduce)");
    let count = 0;
    let frame = 0;
    let last = 0;
    let time = 0;
    const paint = () => {
      gl.uniform1f(timeAt, time);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.drawArrays(gl.POINTS, 0, count);
    };
    const tick = (now: number) => {
      frame = requestAnimationFrame(tick);
      time += Math.min(now - last, 100) * 0.00055;
      last = now;
      paint();
    };
    const start = () => {
      cancelAnimationFrame(frame);
      if (calm.matches) paint();
      else frame = requestAnimationFrame(tick);
    };
    const resize = new ResizeObserver(() => {
      const size = Math.round(canvas.clientWidth * Math.min(devicePixelRatio || 1, 2));
      canvas.width = canvas.height = size;
      gl.viewport(0, 0, size, size);
      gl.uniform1f(sizeAt, size);
      count = canvas.clientWidth > 500 ? 9000 : 3200;
      gl.bufferData(gl.ARRAY_BUFFER, sphere(count), gl.STATIC_DRAW);
      paint();
    });
    resize.observe(canvas);
    calm.addEventListener("change", start);
    start();
    return () => {
      cancelAnimationFrame(frame);
      resize.disconnect();
      calm.removeEventListener("change", start);
    };
  }, []);
  return <canvas ref={ref} aria-hidden="true" />;
}
