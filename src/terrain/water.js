// Water plane: MeshPhysicalMaterial with a procedurally generated, scrolling normal map.
import * as THREE from '../../vendor/three/three.module.js';
import { createNoise } from './noise.js';
import { TERRAIN } from './heightfield.js';

function makeNormalMap(size = 256) {
  const noise = createNoise(4242);
  const hgt = new Float32Array(size * size);
  const period = 8; // tileable: sample noise on a torus
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const u = (x / size) * Math.PI * 2, v = (y / size) * Math.PI * 2;
    const R = period / (Math.PI * 2);
    const a = noise.noise2(Math.cos(u) * R, Math.sin(u) * R + Math.cos(v) * R);
    const b = noise.noise2(Math.sin(u) * R * 2 + 3, Math.sin(v) * R * 2 + Math.cos(u) * R);
    hgt[y * size + x] = a * 0.7 + b * 0.3;
  }
  const cv = document.createElement('canvas');
  cv.width = cv.height = size;
  const g = cv.getContext('2d'), img = g.createImageData(size, size);
  const at = (x, y) => hgt[((y + size) % size) * size + ((x + size) % size)];
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const dx = (at(x + 1, y) - at(x - 1, y)) * 3.2, dy = (at(x, y + 1) - at(x, y - 1)) * 3.2;
    const l = Math.hypot(dx, dy, 1);
    const i = (y * size + x) * 4;
    img.data[i] = ((-dx / l) * 0.5 + 0.5) * 255; img.data[i + 1] = ((-dy / l) * 0.5 + 0.5) * 255; img.data[i + 2] = (1 / l * 0.5 + 0.5) * 255; img.data[i + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(cv);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.NoColorSpace;
  t.repeat.set(400, 400);
  t.anisotropy = 4;
  return t;
}

export class Water {
  constructor() {
    this.normalMap = makeNormalMap();
    this.material = new THREE.MeshPhysicalMaterial({
      color: 0x1fa6a0, roughness: 0.07, metalness: 0.0, transparent: true, opacity: 0.93,
      normalMap: this.normalMap, normalScale: new THREE.Vector2(0.55, 0.55), envMapIntensity: 1.25,
      clearcoat: 0.6, clearcoatRoughness: 0.12, specularIntensity: 1,
    });
    const geo = new THREE.PlaneGeometry(40000, 40000, 1, 1);
    geo.rotateX(-Math.PI / 2);
    this.mesh = new THREE.Mesh(geo, this.material);
    this.mesh.position.y = TERRAIN.water;
    this.mesh.name = 'water';
    this.mesh.renderOrder = 1;
    // sea floor beyond the terrain square so the terrain edge never shows through the water
    const fgeo = new THREE.PlaneGeometry(40000, 40000, 1, 1);
    fgeo.rotateX(-Math.PI / 2);
    this.floorMat = new THREE.MeshStandardMaterial({ color: 0x1f8f91, roughness: 1, metalness: 0, envMapIntensity: 0.2 });
    this.floor = new THREE.Mesh(fgeo, this.floorMat);
    this.floor.position.y = -10.6;
    this.floor.name = 'seafloor';
    this.group = new THREE.Group();
    this.group.add(this.mesh, this.floor);
  }
  update(timeSec, reduced) {
    const s = reduced ? 0 : 1;
    this.normalMap.offset.set((timeSec * 0.004 * s) % 1, (timeSec * 0.0025 * s) % 1);
  }
  dispose() { this.mesh.geometry.dispose(); this.material.dispose(); this.normalMap.dispose(); this.floor.geometry.dispose(); this.floorMat.dispose(); }
}
