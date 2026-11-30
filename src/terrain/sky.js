// Golden-hour sky, sun/hemisphere lights, fog and a PMREM environment generated from the sky itself.
import * as THREE from '../../vendor/three/three.module.js';
import { Sky } from '../../vendor/three/addons/Sky.js';

export const SUN = { elevation: 14, azimuth: 215 };

export function setupSky(scene, renderer) {
  const sky = new Sky();
  sky.scale.setScalar(20000);
  const u = sky.material.uniforms;
  u.turbidity.value = 6;
  u.rayleigh.value = 1.6;
  u.mieCoefficient.value = 0.012;
  u.mieDirectionalG.value = 0.9;
  const sun = new THREE.Vector3();
  const phi = THREE.MathUtils.degToRad(90 - SUN.elevation);
  const theta = THREE.MathUtils.degToRad(SUN.azimuth);
  sun.setFromSphericalCoords(1, phi, theta);
  u.sunPosition.value.copy(sun);
  scene.add(sky);

  scene.fog = new THREE.FogExp2(0xf3c9a0, 0.00055);

  // Warm horizon haze: a big open cylinder fading from fog colour to transparent, so the sea melts into the sky.
  const hazeGeo = new THREE.CylinderGeometry(16000, 16000, 6000, 48, 1, true);
  const hazeMat = new THREE.ShaderMaterial({
    side: THREE.BackSide, transparent: true, depthWrite: false, fog: false, toneMapped: false,
    uniforms: { c: { value: new THREE.Color(0xf3c9a0) } },
    vertexShader: 'varying float vY; void main(){ vY = position.y; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: [
      'uniform vec3 c; varying float vY;',
      'void main(){',
      '  float a = 1.0 - smoothstep(300.0, 3000.0, vY); a = a * a * 0.92;',
      '  gl_FragColor = vec4(c, a);',
      '  #include <colorspace_fragment>',
      '}',
    ].join('\n'),
  });
  const haze = new THREE.Mesh(hazeGeo, hazeMat);
  haze.renderOrder = -1; haze.frustumCulled = false;
  scene.add(haze);

  const dir = new THREE.DirectionalLight(0xffe2b8, 3.1);
  dir.position.copy(sun).multiplyScalar(1500);
  scene.add(dir);
  const hemi = new THREE.HemisphereLight(0xffd9b0, 0x6b7f5a, 0.85);
  scene.add(hemi);

  const rt = makeEnv(scene, renderer, u);
  return { sky, haze, sunDir: sun, dir, hemi, envTarget: rt };
}

/** Environment map rendered from the sky (one-time cost; re-run after a WebGL context restore). */
export function makeEnv(scene, renderer, u) {
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envScene = new THREE.Scene();
  const envSky = new Sky();
  envSky.scale.setScalar(20000);
  Object.keys(u).forEach((k) => { envSky.material.uniforms[k].value = u[k].value instanceof THREE.Vector3 ? u[k].value.clone() : u[k].value; });
  envScene.add(envSky);
  const rt = pmrem.fromScene(envScene, 0.02);
  scene.environment = rt.texture;
  envSky.geometry.dispose(); envSky.material.dispose();
  pmrem.dispose();
  return rt;
}
