import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DessertCameraState } from '../dessertOptics';
import { LENS_SPECS } from '../types';

export interface DessertThreeHandle {
  captureSnapshot: (overrideCam?: DessertCameraState) => string | null;
}

interface DessertThreeSceneProps {
  cam: DessertCameraState;
  className?: string;
}

/** Procedural warm Seongsu oak wood table texture with subtle afternoon sunbeam (sRGB) */
function createWoodTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d')!;

  const baseGrad = ctx.createLinearGradient(0, 0, 512, 512);
  baseGrad.addColorStop(0, '#9c734c');
  baseGrad.addColorStop(0.5, '#865e3b');
  baseGrad.addColorStop(1, '#714d2e');
  ctx.fillStyle = baseGrad;
  ctx.fillRect(0, 0, 512, 512);

  for (let i = 0; i < 180; i++) {
    const y = (i / 180) * 512;
    const tone = i % 2 === 0 ? 'rgba(58, 34, 15, 0.13)' : 'rgba(205, 162, 118, 0.11)';
    ctx.strokeStyle = tone;
    ctx.lineWidth = 0.9 + (i % 3) * 0.7;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.bezierCurveTo(170, y + Math.sin(i * 0.35) * 6, 340, y - Math.cos(i * 0.25) * 6, 512, y);
    ctx.stroke();
  }

  ctx.strokeStyle = 'rgba(42, 24, 10, 0.28)';
  ctx.lineWidth = 1.6;
  for (const py of [128, 256, 384]) {
    ctx.beginPath();
    ctx.moveTo(0, py);
    ctx.lineTo(512, py);
    ctx.stroke();
  }

  // Soft golden afternoon window sunbeam across the wood
  const sunGrad = ctx.createLinearGradient(40, 0, 440, 512);
  sunGrad.addColorStop(0.0, 'rgba(255, 243, 210, 0.0)');
  sunGrad.addColorStop(0.35, 'rgba(255, 241, 200, 0.14)');
  sunGrad.addColorStop(0.65, 'rgba(255, 236, 188, 0.08)');
  sunGrad.addColorStop(1.0, 'rgba(255, 243, 210, 0.0)');
  ctx.fillStyle = sunGrad;
  ctx.fillRect(0, 0, 512, 512);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1.6, 1.4);
  return tex;
}

function applyCameraFromState(
  camera: THREE.PerspectiveCamera,
  renderer: THREE.WebGLRenderer,
  camState: DessertCameraState
): void {
  const mm = LENS_SPECS[camState.zoom].mm;
  const sensorHeightMm = 21.5;
  const vFovDeg = (2 * Math.atan(sensorHeightMm / (2 * mm)) * 180) / Math.PI;
  if (Math.abs(camera.fov - vFovDeg) > 0.01) {
    camera.fov = vFovDeg;
    camera.updateProjectionMatrix();
  }

  const elevRad = (camState.angleDeg * Math.PI) / 180;
  const distM = camState.distanceCm / 100;
  const offsetXM = camState.offsetXCm / 100;
  const lookY = 0.042;

  const camX = offsetXM;
  const camY = lookY + distM * Math.sin(elevRad);
  const camZ = distM * Math.cos(elevRad);

  camera.position.set(camX, camY, camZ);
  camera.lookAt(offsetXM, lookY, 0);

  if (camState.tiltOffsetDeg) {
    camera.rotateX((camState.tiltOffsetDeg * Math.PI) / 180);
  }

  renderer.toneMappingExposure = Math.pow(2, camState.exposure * 0.45);
}

export const DessertThreeScene = forwardRef<DessertThreeHandle, DessertThreeSceneProps>(
  ({ cam, className = 'w-full h-full' }, ref) => {
    const containerRef = useRef<HTMLDivElement | null>(null);
    const camRef = useRef<DessertCameraState>(cam);
    camRef.current = cam;

    const threeRef = useRef<{
      renderer: THREE.WebGLRenderer;
      scene: THREE.Scene;
      camera: THREE.PerspectiveCamera;
    } | null>(null);

    useImperativeHandle(ref, () => ({
      captureSnapshot: (overrideCam?: DessertCameraState) => {
        const ctx = threeRef.current;
        if (!ctx) return null;
        const { renderer, scene, camera } = ctx;
        const targetState = overrideCam ?? camRef.current;
        applyCameraFromState(camera, renderer, targetState);
        renderer.render(scene, camera);
        const url = renderer.domElement.toDataURL('image/jpeg', 0.92);
        if (overrideCam) {
          applyCameraFromState(camera, renderer, camRef.current);
          renderer.render(scene, camera);
        }
        return url;
      },
    }));

    useEffect(() => {
      const container = containerRef.current;
      if (!container) return;

      let disposed = false;
      const width = Math.max(1, container.clientWidth);
      const height = Math.max(1, container.clientHeight);

      // 1. WebGLRenderer (r187)
      const renderer = new THREE.WebGLRenderer({
        antialias: true,
        powerPreference: 'high-performance',
      });
      renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
      renderer.setSize(width, height);
      renderer.shadowMap.enabled = true;
      renderer.shadowMap.type = THREE.PCFShadowMap;
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.0;

      container.innerHTML = '';
      container.appendChild(renderer.domElement);

      // 2. Scene & RoomEnvironment IBL
      const scene = new THREE.Scene();
      scene.background = new THREE.Color(0x2b2018);

      const pmrem = new THREE.PMREMGenerator(renderer);
      const envRT = pmrem.fromScene(new RoomEnvironment(), 0.04);
      scene.environment = envRT.texture;
      scene.environmentIntensity = 0.65;

      // 3. Camera
      const camera = new THREE.PerspectiveCamera(45, width / height, 0.02, 20);

      // 4. Warm Golden-Hour Fujifilm Cafe Lighting Rig
      const hemi = new THREE.HemisphereLight(0xfff6e5, 0x563c28, 0.9);
      scene.add(hemi);

      const sun = new THREE.DirectionalLight(0xffe5b8, 3.05);
      sun.position.set(-0.85, 1.32, 0.72);
      sun.castShadow = true;
      sun.shadow.mapSize.set(2048, 2048);
      sun.shadow.camera.near = 0.2;
      sun.shadow.camera.far = 4.0;
      sun.shadow.camera.left = -0.55;
      sun.shadow.camera.right = 0.55;
      sun.shadow.camera.top = 0.55;
      sun.shadow.camera.bottom = -0.55;
      sun.shadow.bias = -0.0004;
      sun.shadow.normalBias = 0.012;
      scene.add(sun);

      const rim = new THREE.DirectionalLight(0xffcb8c, 0.95);
      rim.position.set(0.9, 0.7, -0.95);
      scene.add(rim);

      const frontFill = new THREE.DirectionalLight(0xfff0df, 0.45);
      frontFill.position.set(0.25, 0.55, 1.1);
      scene.add(frontFill);

      // 5. Photorealistic Seongsu Cafe Backdrop Plane
      const texLoader = new THREE.TextureLoader();
      const cafeBgTex = texLoader.load('/bg-cafe.jpg');
      cafeBgTex.colorSpace = THREE.SRGBColorSpace;
      const backdropMesh = new THREE.Mesh(
        new THREE.PlaneGeometry(3.8, 2.15),
        new THREE.MeshBasicMaterial({ map: cafeBgTex })
      );
      backdropMesh.position.set(0, 0.52, -1.65);
      scene.add(backdropMesh);

      // 6. Warm Oak Cafe Tabletop (y = 0)
      const woodTex = createWoodTexture();
      const tableMat = new THREE.MeshStandardMaterial({
        map: woodTex,
        roughness: 0.56,
        metalness: 0.02,
      });
      const table = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.036, 0.78), tableMat);
      table.position.set(0, -0.018, -0.06);
      table.receiveShadow = true;
      scene.add(table);

      // 7. Load Blender-sculpted GLB Dessert Scene (/models/dessert_scene.glb)
      const loader = new GLTFLoader();
      let loadedRoot: THREE.Object3D | null = null;

      loader
        .loadAsync('/models/dessert_scene.glb?v=5')
        .then((gltf) => {
          if (disposed) return;
          loadedRoot = gltf.scene;
          loadedRoot.traverse((node) => {
            if (node instanceof THREE.Mesh) {
              const mats = Array.isArray(node.material) ? node.material : [node.material];
              const isTransparent = mats.some(
                (m) =>
                  (m instanceof THREE.MeshStandardMaterial ||
                    m instanceof THREE.MeshPhysicalMaterial) &&
                  (m.transparent || m.opacity < 0.95)
              );
              node.castShadow = !isTransparent;
              node.receiveShadow = true;

              // Enhance glass/ice material rendering in WebGL
              for (const m of mats) {
                if (
                  (m instanceof THREE.MeshStandardMaterial ||
                    m instanceof THREE.MeshPhysicalMaterial) &&
                  m.opacity < 0.95
                ) {
                  m.transparent = true;
                  m.depthWrite = false;
                }
              }
            }
          });
          scene.add(loadedRoot);
        })
        .catch((err) => {
          console.error('Failed to load dessert_scene.glb:', err);
        });

      threeRef.current = { renderer, scene, camera };

      // 8. Render Loop (60Hz / 120Hz)
      renderer.setAnimationLoop(() => {
        applyCameraFromState(camera, renderer, camRef.current);
        renderer.render(scene, camera);
      });

      // 9. Responsive ResizeObserver
      const ro = new ResizeObserver((entries) => {
        const entry = entries[0];
        if (!entry) return;
        const w = Math.max(1, Math.floor(entry.contentRect.width));
        const h = Math.max(1, Math.floor(entry.contentRect.height));
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
        renderer.setSize(w, h);
      });
      ro.observe(container);

      return () => {
        disposed = true;
        ro.disconnect();
        renderer.setAnimationLoop(null);
        threeRef.current = null;

        scene.traverse((obj) => {
          if (obj instanceof THREE.Mesh) {
            obj.geometry.dispose();
            const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
            mats.forEach((m) => m.dispose());
          }
        });
        woodTex.dispose();
        cafeBgTex.dispose();
        envRT.dispose();
        pmrem.dispose();
        renderer.dispose();
      };
    }, []);

    return <div ref={containerRef} className={className} />;
  }
);

DessertThreeScene.displayName = 'DessertThreeScene';
