import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DessertCameraState } from '../dessertOptics';
import { LENS_SPECS } from '../types';

/**
 * Clean Studio Diorama (Pre-vis / Architectural Model) configuration.
 */
export const DIORAMA_CONFIG = {
  bgColor: '#EAE6DF',
  exposure: 1.05,
  fogNear: 4.5,
  fogFar: 11,
  envIntensity: 0.25,
  keyColor: '#FFF2DC',
  keyIntensity: 1.2,
  hemiSkyColor: '#E6EEFF',
  hemiGroundColor: '#C8B59E',
  hemiIntensity: 0.35,
  pendantColor: '#FFE0AD',
  pendantIntensity: 0.8,
  pendantDistance: 3.5,
  pendantDecay: 2,
  minRoughness: 0.78,
  maxMetalness: 0.05,
};

export interface DessertThreeHandle {
  captureSnapshot: (overrideCam?: DessertCameraState) => string | null;
}

interface DessertThreeSceneProps {
  cam: DessertCameraState;
  className?: string;
}

/** Unify loaded GLB meshes with diorama matte finish & shadow rules (transparent/Coffee_Cup excluded from castShadow) */
function applyDioramaMaterials(root: THREE.Object3D): void {
  root.traverse((node) => {
    if (!(node instanceof THREE.Mesh)) return;

    const mats = Array.isArray(node.material) ? node.material : [node.material];
    const isTransparent = mats.some(
      (m) =>
        (m instanceof THREE.MeshStandardMaterial || m instanceof THREE.MeshPhysicalMaterial) &&
        (m.transparent || m.opacity < 1)
    );
    const isGlassCup = node.name === 'Coffee_Cup' || node.name.startsWith('Coffee_Cup');
    const isBackWall = node.name.startsWith('Wall_');

    node.castShadow = !isBackWall && !isGlassCup && !isTransparent;
    node.receiveShadow = true;

    for (const m of mats) {
      if (m instanceof THREE.MeshStandardMaterial || m instanceof THREE.MeshPhysicalMaterial) {
        if (!isTransparent) {
          m.roughness = Math.max(m.roughness, DIORAMA_CONFIG.minRoughness);
          m.metalness = Math.min(m.metalness, DIORAMA_CONFIG.maxMetalness);
          if (m instanceof THREE.MeshPhysicalMaterial) {
            m.clearcoat = 0;
            m.clearcoatRoughness = 1;
          }
        } else {
          m.transparent = true;
          m.depthWrite = false;
        }
        m.needsUpdate = true;
      }
    }
  });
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
  const azimuthRad = THREE.MathUtils.degToRad(camState.azimuthDeg ?? 0);
  const distM = camState.distanceCm / 100;
  const targetY = 0.042;

  // Project panOffset.x along camera's azimuth-rotated local right vector (cosA, 0, -sinA)
  // so panning matches screen left/right even when orbiting ±80° from the side!
  const localPanX = (camState.panOffset?.x ?? 0) + camState.offsetXCm / 100;
  const localPanY = camState.panOffset?.y ?? 0;
  const cosA = Math.cos(azimuthRad);
  const sinA = Math.sin(azimuthRad);
  const worldPanX = localPanX * cosA;
  const worldPanZ = -localPanX * sinA;

  const horiz = distM * Math.cos(elevRad);
  const camX = horiz * sinA + worldPanX;
  const camY = targetY + distM * Math.sin(elevRad) + localPanY;
  const camZ = horiz * cosA + worldPanZ;

  camera.position.set(camX, camY, camZ);
  camera.lookAt(worldPanX, targetY + localPanY, worldPanZ);

  if (camState.tiltOffsetDeg) {
    camera.rotateX((camState.tiltOffsetDeg * Math.PI) / 180);
  }

  renderer.toneMappingExposure =
    DIORAMA_CONFIG.exposure * Math.pow(2, camState.exposure * 0.45);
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

      // 1. Renderer & Studio Diorama Background + Matching Fog
      const renderer = new THREE.WebGLRenderer({
        antialias: true,
        powerPreference: 'high-performance',
      });
      renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
      renderer.setSize(width, height);
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = DIORAMA_CONFIG.exposure;
      renderer.shadowMap.enabled = true;
      renderer.shadowMap.type = THREE.PCFSoftShadowMap;

      container.innerHTML = '';
      container.appendChild(renderer.domElement);

      const scene = new THREE.Scene();
      scene.background = new THREE.Color(DIORAMA_CONFIG.bgColor);
      scene.fog = new THREE.Fog(
        DIORAMA_CONFIG.bgColor,
        DIORAMA_CONFIG.fogNear,
        DIORAMA_CONFIG.fogFar
      );

      // Built-in RoomEnvironment IBL (subtle studio bounce without excessive gloss)
      const pmrem = new THREE.PMREMGenerator(renderer);
      const envRT = pmrem.fromScene(new RoomEnvironment(), 0.04);
      scene.environment = envRT.texture;
      scene.environmentIntensity = DIORAMA_CONFIG.envIntensity;

      // 2. Camera
      const camera = new THREE.PerspectiveCamera(45, width / height, 0.02, 20);

      // 3. 3-Point Studio Lighting Rig (Inside-Room Diagonal Side-Backlight)
      const fillLight = new THREE.HemisphereLight(
        DIORAMA_CONFIG.hemiSkyColor,
        DIORAMA_CONFIG.hemiGroundColor,
        DIORAMA_CONFIG.hemiIntensity
      );
      scene.add(fillLight);

      const keyLight = new THREE.DirectionalLight(
        DIORAMA_CONFIG.keyColor,
        DIORAMA_CONFIG.keyIntensity
      );
      keyLight.position.set(2.2, 2.8, -1.2);
      keyLight.target.position.set(0, 0, 0);
      keyLight.castShadow = true;
      keyLight.shadow.mapSize.set(2048, 2048);
      keyLight.shadow.camera.near = 0.5;
      keyLight.shadow.camera.far = 10;
      keyLight.shadow.camera.left = -1.6;
      keyLight.shadow.camera.right = 1.6;
      keyLight.shadow.camera.top = 1.6;
      keyLight.shadow.camera.bottom = -1.6;
      keyLight.shadow.bias = -0.0003;
      keyLight.shadow.normalBias = 0.02;
      keyLight.shadow.radius = 3;
      scene.add(keyLight);
      scene.add(keyLight.target);

      // Accent Light: warm glow from background pendant lamp (no shadow)
      const accentLight = new THREE.PointLight(
        DIORAMA_CONFIG.pendantColor,
        DIORAMA_CONFIG.pendantIntensity,
        DIORAMA_CONFIG.pendantDistance,
        DIORAMA_CONFIG.pendantDecay
      );
      accentLight.position.set(0.55, 1.35, -2.15);
      accentLight.castShadow = false;
      scene.add(accentLight);

      // 4. Load full 4-layer cafe_table_diorama.glb (Table, Cake, Clutter, Chairs, Plant, Window Wall)
      const loader = new GLTFLoader();
      loader
        .loadAsync('/models/cafe_table_diorama.glb')
        .then((gltf) => {
          if (disposed) return;
          applyDioramaMaterials(gltf.scene);
          scene.add(gltf.scene);
        })
        .catch((err) => {
          console.error('Failed to load cafe_table_diorama.glb:', err);
        });

      threeRef.current = { renderer, scene, camera };

      // 6. Render Loop
      renderer.setAnimationLoop(() => {
        applyCameraFromState(camera, renderer, camRef.current);
        renderer.render(scene, camera);
      });

      // 7. Responsive ResizeObserver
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
        envRT.dispose();
        pmrem.dispose();
        renderer.dispose();
      };
    }, []);

    return <div ref={containerRef} className={className} />;
  }
);

DessertThreeScene.displayName = 'DessertThreeScene';
