// M11: the level edge is an alien energy barrier – a translucent, slowly crawling wall around the playable square.
// Render only (the grid border already blocks movement).
import { AdditiveBlending, BufferGeometry, DoubleSide, Float32BufferAttribute, Mesh, ShaderMaterial } from "three";
import { PALETTE } from "./palette";

export function makeBarrier(sizeM: number, heightM = 16): { mesh: Mesh; update(t: number): void; dispose(): void } {
  const h = sizeM / 2 - 0.5;
  const corners = [[-h, -h], [h, -h], [h, h], [-h, h], [-h, -h]] as const;
  const pos: number[] = [], uv: number[] = [];
  let u = 0;
  for (let i = 0; i < 4; i++) {
    const [ax, az] = corners[i]!, [bx, bz] = corners[i + 1]!;
    const len = Math.hypot(bx - ax, bz - az);
    const q = [[ax, -2, az, u], [bx, -2, bz, u + len], [bx, heightM, bz, u + len], [ax, heightM, az, u]] as const;
    for (const k of [0, 1, 2, 0, 2, 3]) { const p = q[k]!; pos.push(p[0], p[1], p[2]); uv.push(p[3], (p[1] + 2) / (heightM + 2)); }
    u += len;
  }
  const geo = new BufferGeometry();
  geo.setAttribute("position", new Float32BufferAttribute(pos, 3));
  geo.setAttribute("uv", new Float32BufferAttribute(uv, 2));
  const hex = (c: number) => `vec3(${((c >> 16) & 255) / 255}, ${((c >> 8) & 255) / 255}, ${(c & 255) / 255})`;
  const mat = new ShaderMaterial({
    transparent: true, depthWrite: false, side: DoubleSide, blending: AdditiveBlending,
    uniforms: { uTime: { value: 0 } },
    vertexShader: `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `uniform float uTime; varying vec2 vUv;
      void main() {
        float y = vUv.y;
        float hex = abs(fract(vUv.x / 3.0 + floor(y * 8.0) * 0.5) - 0.5);
        float cell = smoothstep(0.42, 0.5, hex) * 0.6;
        float band = 0.5 + 0.5 * sin(vUv.x * 0.08 - uTime * 1.3 + y * 6.0);
        float scan = smoothstep(0.96, 1.0, fract(y * 2.0 - uTime * 0.25));
        float fadeTop = 1.0 - smoothstep(0.55, 1.0, y);
        vec3 col = mix(${hex(PALETTE.alienPurple)}, ${hex(PALETTE.acid)}, band * 0.5 + scan);
        float a = (0.10 + cell * 0.35 + scan * 0.5 + 0.12 * band) * fadeTop;
        gl_FragColor = vec4(col * a, a);
      }`,
  });
  const mesh = new Mesh(geo, mat);
  mesh.name = "barrier";
  mesh.renderOrder = 5;
  return { mesh, update: (t) => { mat.uniforms.uTime!.value = t; }, dispose: () => { geo.dispose(); mat.dispose(); } };
}
