// Visor 3D interactivo con los modelos REALES del juego (exportados de Family Kart Racing 2.1).
// Se carga solo cuando hace falta (import dinámico) y se pausa fuera de pantalla.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';

export function montarKart3D(caja, { base, pilotos, inicial = 0, alCargar }) {
  const canvas = document.createElement('canvas');
  canvas.className = 'k3d-lienzo';
  canvas.setAttribute('aria-hidden', 'true');
  caja.prepend(canvas);

  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'low-power' });
  } catch { canvas.remove(); return null; } // sin WebGL: se queda la imagen fija
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.15;

  const escena = new THREE.Scene();
  const cam = new THREE.PerspectiveCamera(32, 1, 0.1, 50);
  cam.position.set(0, 1.55, 5.6);
  cam.lookAt(0, 0.5, 0);

  escena.add(new THREE.HemisphereLight(0xfff2dd, 0x1b2766, 1.6));
  const sol = new THREE.DirectionalLight(0xffffff, 2.4); sol.position.set(3, 5, 4); escena.add(sol);
  const contra = new THREE.DirectionalLight(0xff8a1f, 2.2); contra.position.set(-4, 2, -3); escena.add(contra);
  const azul = new THREE.DirectionalLight(0x6fd0ff, 1.1); azul.position.set(4, 1, -4); escena.add(azul);

  // plataforma tipo "garaje" con aro luminoso
  const plataforma = new THREE.Group();
  const disco = new THREE.Mesh(new THREE.CylinderGeometry(1.75, 1.9, 0.16, 64), new THREE.MeshStandardMaterial({ color: 0x141d52, roughness: 0.55, metalness: 0.3 }));
  disco.position.y = -0.08;
  const aro = new THREE.Mesh(new THREE.TorusGeometry(1.82, 0.035, 12, 96), new THREE.MeshBasicMaterial({ color: 0xffd400 }));
  aro.rotation.x = Math.PI / 2; aro.position.y = 0.005;
  const aro2 = new THREE.Mesh(new THREE.TorusGeometry(1.55, 0.02, 8, 96), new THREE.MeshBasicMaterial({ color: 0xff6a00 }));
  aro2.rotation.x = Math.PI / 2; aro2.position.y = 0.006;
  // franjas de meta en el disco
  const c = document.createElement('canvas'); c.width = 256; c.height = 32;
  const g = c.getContext('2d');
  for (let i = 0; i < 16; i++) for (let j = 0; j < 2; j++) { g.fillStyle = (i + j) % 2 ? '#ffffff' : '#05060d'; g.fillRect(i * 16, j * 16, 16, 16); }
  const meta = new THREE.Mesh(new THREE.PlaneGeometry(3.1, 0.38), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true, opacity: 0.55 }));
  meta.rotation.x = -Math.PI / 2; meta.position.set(0, 0.004, 1.05);
  plataforma.add(disco, aro, aro2, meta);
  escena.add(plataforma);

  // cajas de objeto flotando (como las del juego)
  const cajas = [];
  const matCaja = [new THREE.MeshStandardMaterial({ color: 0x8a3df0, roughness: 0.35 }), new THREE.MeshStandardMaterial({ color: 0xffd400, roughness: 0.35 })];
  for (let i = 0; i < 4; i++) {
    const b = new THREE.Group();
    const cuerpo = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.34, 0.34), matCaja[0]);
    const cinta1 = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.36, 0.08), matCaja[1]);
    const cinta2 = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.36, 0.36), matCaja[1]);
    b.add(cuerpo, cinta1, cinta2);
    const a = (i / 4) * Math.PI * 2 + 0.6;
    b.userData = { a, r: 2.5 + (i % 2) * 0.3, y: 1.1 + (i % 2) * 0.6, f: 0.6 + i * 0.13 };
    escena.add(b); cajas.push(b);
  }

  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const cache = new Map();
  const soporte = new THREE.Group(); escena.add(soporte);
  let actual = null, girando = 0.45, rotY = -0.6, arrastre = null, velocidad = 0, t = 0;

  function cargar(i) {
    const p = pilotos[i];
    if (!cache.has(p.id)) {
      cache.set(p.id, loader.loadAsync(`${base}media/3d/${p.id}.glb`).then((gltf) => {
        const m = gltf.scene;
        const caja3 = new THREE.Box3().setFromObject(m);
        const tam = caja3.getSize(new THREE.Vector3());
        const esc = 2.5 / Math.max(tam.x, tam.z);
        m.scale.setScalar(esc);
        const c2 = new THREE.Box3().setFromObject(m).getCenter(new THREE.Vector3());
        m.position.set(-c2.x, -new THREE.Box3().setFromObject(m).min.y, -c2.z);
        const g2 = new THREE.Group(); g2.add(m); return g2;
      }));
    }
    return cache.get(p.id);
  }

  async function elegir(i) {
    const token = Symbol(); elegir.ultimo = token;
    caja.classList.add('k3d-cargando');
    try {
      const modelo = await cargar(i);
      if (elegir.ultimo !== token) return;
      if (actual) soporte.remove(actual);
      actual = modelo; soporte.add(modelo);
      modelo.scale.setScalar(0.01); modelo.userData.entra = 0;
      caja.classList.add('k3d-listo');
      alCargar?.(i);
    } catch (e) { console.warn('3D', e); }
    finally { caja.classList.remove('k3d-cargando'); }
    // precarga el siguiente
    cargar((i + 1) % pilotos.length).catch(() => {});
  }

  function medir() {
    const w = caja.clientWidth, h = caja.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    cam.aspect = w / h;
    cam.position.z = w / h < 0.9 ? 7.4 : 6.3; cam.lookAt(0, 0.5, 0);
    cam.updateProjectionMatrix();
  }
  const ro = new ResizeObserver(medir); ro.observe(caja); medir();

  // arrastrar para girar
  canvas.style.touchAction = 'pan-y';
  canvas.addEventListener('pointerdown', (e) => { arrastre = { x: e.clientX, r: rotY }; velocidad = 0; canvas.setPointerCapture(e.pointerId); caja.classList.add('k3d-tocado'); });
  canvas.addEventListener('pointermove', (e) => { if (!arrastre) return; const nr = arrastre.r + (e.clientX - arrastre.x) * 0.012; velocidad = nr - rotY; rotY = nr; });
  const soltar = () => { arrastre = null; };
  canvas.addEventListener('pointerup', soltar); canvas.addEventListener('pointercancel', soltar);

  const reducido = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let visible = true, raf = 0, previo = performance.now();
  function cuadro(ahora) {
    raf = 0;
    const dt = Math.min(0.05, (ahora - previo) / 1000); previo = ahora; t += dt;
    if (!arrastre) { velocidad *= 0.94; rotY += velocidad + (reducido ? 0 : girando * dt); }
    soporte.rotation.y = rotY;
    plataforma.rotation.y = rotY * 0.25;
    if (actual) {
      const u = actual.userData; u.entra = Math.min(1, u.entra + dt * 2.2);
      const k = 1 - Math.pow(1 - u.entra, 3); actual.scale.setScalar(0.01 + 0.99 * k * (1 + Math.sin(u.entra * Math.PI) * 0.08));
      actual.position.y = reducido ? 0 : Math.sin(t * 2.2) * 0.025;
    }
    for (const b of cajas) {
      const u = b.userData, a = u.a + t * 0.35;
      b.position.set(Math.cos(a) * u.r, u.y + Math.sin(t * u.f * 2) * 0.12, Math.sin(a) * u.r * 0.45 - 1.1);
      b.rotation.set(t * u.f, t * u.f * 1.3, 0);
    }
    renderer.render(escena, cam);
    if (visible && !document.hidden) raf = requestAnimationFrame(cuadro);
  }
  const arrancar = () => { if (!raf && visible && !document.hidden) { previo = performance.now(); raf = requestAnimationFrame(cuadro); } };
  new IntersectionObserver(([e]) => { visible = e.isIntersecting; arrancar(); }).observe(caja);
  document.addEventListener('visibilitychange', arrancar);

  elegir(inicial).then(arrancar);
  return { elegir };
}
