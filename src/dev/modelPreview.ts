// Dev-only page: renders every vehicle model in a grid for visual inspection (not part of the build).
import * as THREE from 'three';
import { VEHICLES } from '../data/vehicles';
import { getModel } from '../render/models';

const r = new THREE.WebGLRenderer({ antialias: true });
r.setSize(innerWidth, innerHeight);
r.toneMapping = THREE.ACESFilmicToneMapping;
document.body.appendChild(r.domElement);
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x8fa6b8);
scene.add(new THREE.HemisphereLight(0xdde8ff, 0x4a4030, 1.2));
const sun = new THREE.DirectionalLight(0xfff2dd, 2.4);
sun.position.set(30, 50, 20);
scene.add(sun);
const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7, metalness: 0.2 });
const q = new URLSearchParams(location.search);
const branch = q.get('b') ?? 'ground';
const list = VEHICLES.filter((v) => v.branch === branch);
const cols = 3;
const spacing = branch === 'naval' ? 190 : branch === 'air' ? 26 : 13;
list.forEach((v, i) => {
  const m = getModel(v, Number(q.get('camo') ?? 0));
  const mesh = new THREE.Mesh(m.merged, mat);
  mesh.position.set((i % cols - 1) * spacing, 0, -Math.floor(i / cols) * spacing * 0.8);
  mesh.rotation.y = Number(q.get('yaw') ?? 2.4);
  scene.add(mesh);
  (window as any).parts = { ...(window as any).parts, [v.id]: m.partCount };
});
const cam = new THREE.PerspectiveCamera(35, innerWidth / innerHeight, 0.5, 5000);
const d = spacing * 2.6;
cam.position.set(d * 0.2, d * 0.55, d);
cam.lookAt(0, 0, -spacing * 0.5);
r.render(scene, cam);
(window as any).ready = true;
