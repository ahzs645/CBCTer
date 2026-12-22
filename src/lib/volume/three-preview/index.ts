import type { PreparedVolumeFor3D, VolumeCursor } from '../../../types';
import type { CropBounds } from '../../../domain/types';
import type {
  ThreeModule,
  ThreePreviewInstance,
  TrackballControlsModule,
  SurfaceMeshPreview,
  ObjMeshPreview,
  ThreePreviewOptions,
  VolumeRenderOptions,
  VolumeViewPreset,
} from '../types';
import {
  applyDistanceLimits,
  cursorToWorldTarget,
  resolveAxisScale,
} from './camera';
import { buildCursorPlanes } from './cursor-planes';
import {
  applyCurve,
  buildColormap,
  buildMaterial,
  buildVolumeMesh,
  curveFloor,
  levelFractions,
} from './volume-object';
import { MODE } from './volume-shader';

/** Ray step (voxels) at rest, and while the view is being turned. */
const FINE_STEP = 0.7;
const FAST_STEP = 1.8;
const PIXEL_BUDGET = 1.6e6;
/** Slower than this while turning (ms per frame) and the picture coarsens. */
const SLOW_FRAME = 42;
const COARSEST = 0.3;

export type {
  SurfaceMeshPreview,
  ObjMeshPreview,
  ThreePreviewInstance,
  ThreePreviewOptions,
  ToothLabels,
  VolumeColormap,
  VolumeLook,
  VolumeRenderOptions,
  VolumeRenderStyle,
  VolumeViewPreset,
} from '../types';

export async function createThreePreview(
  host: HTMLDivElement,
  volume: PreparedVolumeFor3D,
  options: ThreePreviewOptions = {},
): Promise<ThreePreviewInstance> {
  const [three, trackballControls] = await Promise.all([
    import('three'),
    import('three/addons/controls/TrackballControls.js'),
  ]);

  return buildPreview(
    three,
    trackballControls,
    host,
    volume,
    options,
  );
}

function buildPreview(
  three: ThreeModule,
  trackballControls: TrackballControlsModule,
  host: HTMLDivElement,
  volume: PreparedVolumeFor3D,
  options: ThreePreviewOptions,
): ThreePreviewInstance {
  host.replaceChildren();

  const scene = new three.Scene();
  scene.background = new three.Color(0x050b13);

  const renderer = new three.WebGLRenderer({
    antialias: true,
    alpha: false,
    powerPreference: 'high-performance',
    preserveDrawingBuffer: true,
  });
  renderer.domElement.style.display = 'block';
  renderer.domElement.style.width = '100%';
  renderer.domElement.style.height = '100%';
  // Every pixel marches a ray, so large panes are held to a pixel budget.
  const sharpRatio = () =>
    Math.min(
      window.devicePixelRatio || 1,
      2,
      Math.sqrt(
        PIXEL_BUDGET / Math.max(1, host.clientWidth * host.clientHeight),
      ),
    );
  renderer.setPixelRatio(sharpRatio());
  renderer.setSize(
    Math.max(1, host.clientWidth),
    Math.max(1, host.clientHeight),
    false,
  );
  renderer.outputColorSpace = three.SRGBColorSpace;
  renderer.localClippingEnabled = true;
  renderer.setClearColor(0x050b13, 1);
  host.appendChild(renderer.domElement);
  options.onContextStatusChange?.('ok');

  const handleContextLost = (event: Event) => {
    event.preventDefault();
    options.onContextStatusChange?.('lost');
  };
  const handleContextRestored = () => {
    options.onContextStatusChange?.('restored');
    requestRender();
    window.setTimeout(() => options.onContextStatusChange?.('ok'), 1800);
  };
  renderer.domElement.addEventListener('webglcontextlost', handleContextLost);
  renderer.domElement.addEventListener(
    'webglcontextrestored',
    handleContextRestored,
  );

  const camera = new three.PerspectiveCamera(
    12,
    Math.max(1, host.clientWidth) / Math.max(1, host.clientHeight),
    0.1,
    500,
  );

  // Lights for surface meshes (e.g. the 3-D face): MeshStandardMaterial renders
  // black with no light source. The volume shader and the MeshBasic cursor planes
  // don't need these. A hemisphere fill plus a camera-mounted key light keep a
  // generated surface evenly lit from whatever angle it's orbited to.
  scene.add(new three.HemisphereLight(0xffffff, 0x2a3340, 2.2));
  const keyLight = new three.DirectionalLight(0xffffff, 2.6);
  keyLight.position.set(0.5, 0.8, 1);
  camera.add(keyLight);
  scene.add(camera);

  const controls = new trackballControls.TrackballControls(
    camera,
    renderer.domElement,
  );
  controls.rotateSpeed = 0.95;
  controls.zoomSpeed = 1.05;
  controls.panSpeed = 0.3;
  controls.dynamicDampingFactor = 0.18;
  controls.staticMoving = false;
  controls.noPan = true;
  controls.minDistance = 1.2;
  controls.maxDistance = 10;

  const axisScale = resolveAxisScale(volume.spacing);
  const colormap = buildColormap(three);
  const object = buildMaterial(three, volume, colormap, axisScale);
  const { material, uniforms } = object;
  const mesh = buildVolumeMesh(three, volume, material);
  scene.add(mesh);

  mesh.scale.set(axisScale[0], axisScale[1], axisScale[2]);

  let cropPlanes: import('three').Plane[] = [];
  const applyCropBounds = (bounds: CropBounds | null | undefined) => {
    // The volume cuts its rays at the box; meshes are clipped by planes.
    uniforms.uMin.value.fromArray(bounds?.enabled ? bounds.min : [0, 0, 0]);
    uniforms.uMax.value.fromArray(
      bounds?.enabled ? bounds.max : volume.dimensions.map((n) => n - 1),
    );
    if (!bounds?.enabled) {
      cropPlanes = [];
      for (const child of surfaceRoot.children) {
        const surfaceMaterial = (child as { material?: unknown }).material;
        if (surfaceMaterial && !Array.isArray(surfaceMaterial)) {
          (surfaceMaterial as { clippingPlanes?: unknown[] }).clippingPlanes = [];
        }
      }
      return;
    }
    const min = [
      bounds.min[0] * axisScale[0],
      bounds.min[1] * axisScale[1],
      bounds.min[2] * axisScale[2],
    ];
    const max = [
      bounds.max[0] * axisScale[0],
      bounds.max[1] * axisScale[1],
      bounds.max[2] * axisScale[2],
    ];
    const planes = [
      new three.Plane(new three.Vector3(1, 0, 0), -min[0]),
      new three.Plane(new three.Vector3(-1, 0, 0), max[0]),
      new three.Plane(new three.Vector3(0, 1, 0), -min[1]),
      new three.Plane(new three.Vector3(0, -1, 0), max[1]),
      new three.Plane(new three.Vector3(0, 0, 1), -min[2]),
      new three.Plane(new three.Vector3(0, 0, -1), max[2]),
    ];
    cropPlanes = planes;
    for (const child of surfaceRoot.children) {
      const surfaceMaterial = (child as { material?: unknown }).material;
      if (surfaceMaterial && !Array.isArray(surfaceMaterial)) {
        (surfaceMaterial as { clippingPlanes?: typeof planes; needsUpdate?: boolean }).clippingPlanes = planes;
        (surfaceMaterial as { needsUpdate?: boolean }).needsUpdate = true;
      }
    }
  };

  const worldSize = [
    Math.max(1, volume.dimensions[0] - 1) * axisScale[0],
    Math.max(1, volume.dimensions[1] - 1) * axisScale[1],
    Math.max(1, volume.dimensions[2] - 1) * axisScale[2],
  ] as const;
  const maxWorldEdge = Math.max(...worldSize) || 1;

  const center = new three.Vector3(
    ((volume.dimensions[0] - 1) / 2) * axisScale[0],
    ((volume.dimensions[1] - 1) / 2) * axisScale[1],
    ((volume.dimensions[2] - 1) / 2) * axisScale[2],
  );
  const cursorPlanes = buildCursorPlanes(three, worldSize, center);
  scene.add(cursorPlanes.root);

  const surfaceRoot = new three.Group();
  // Surfaces are emitted in mm (vertex = voxel × spacing), but the volume mesh,
  // cursor planes, and crop planes all live in the scene's world units, which are
  // voxel × axisScale (axisScale = spacing / minSpacing). Dividing mm by minSpacing
  // maps a surface into that world space: it stays origin-anchored and its extents
  // match the volume exactly, for any mask resolution. Without this a surface
  // renders minSpacing× too small (~5-7×) and floats in a corner of the volume.
  const positiveSpacing = volume.spacing.filter((value) => value > 0);
  const surfaceMinSpacing =
    positiveSpacing.length > 0 ? Math.min(...positiveSpacing) : 1;
  surfaceRoot.scale.setScalar(1 / surfaceMinSpacing);
  scene.add(surfaceRoot);
  let surfaceDisposers: Array<() => void> = [];

  const objRoot = new three.Group();
  objRoot.name = 'ImportedObjMeshes';
  scene.add(objRoot);
  let objDisposers: Array<() => void> = [];

  // Optional reference floor grid (off by default).
  const grid = new three.GridHelper(
    maxWorldEdge * 1.8,
    18,
    0x3b5b7a,
    0x24384d,
  );
  grid.position.set(center.x, 0, center.z);
  grid.visible = false;
  scene.add(grid);

  const levels = levelFractions(volume);
  let render: VolumeRenderOptions = {
    renderStyle: 'lit',
    look: 'natural',
    colorTeeth: false,
    threshold: 0.5,
    opacity: 1,
    climLow: 0,
    climHigh: 1,
    colormap: 'grayscale',
  };
  let hasTeeth = false;
  const applyRender = () => {
    const shift = (render.threshold - 0.5) * 0.6;
    uniforms.uMode.value = MODE[render.renderStyle];
    uniforms.uOpacity.value = Math.min(1, Math.max(0, render.opacity));
    // Projections have no surface to cut at; the cut-off darkens them instead.
    uniforms.uWindow.value.set(
      Math.min(render.climLow, render.climHigh) + shift,
      Math.max(render.climLow, render.climHigh),
    );
    uniforms.uIso.value = Math.min(0.98, Math.max(0.02, levels.hard + shift));
    uniforms.uTint.value =
      render.colorTeeth && hasTeeth && render.renderStyle === 'lit' ? 1 : 0;
    applyCurve(
      colormap,
      render.renderStyle,
      render.look,
      render.colormap,
      levels,
      shift,
    );
    // Outlined teeth show even where their greys alone would not.
    uniforms.uFloor.value = uniforms.uTint.value
      ? Math.min(curveFloor(colormap), levels.soft)
      : curveFloor(colormap);
  };
  applyRender();

  camera.near = Math.max(0.1, maxWorldEdge / 2048);

  const initialUp = camera.up.clone();
  const initialTarget = center.clone();
  const initialDirection = new three.Vector3(0.16, -0.68, 1).normalize();
  let currentTarget = initialTarget.clone();

  const fitCameraToTarget = (
    target: import('three').Vector3,
    direction = initialDirection,
    padding = 1.08,
    up?: import('three').Vector3,
  ) => {
    const corners = [
      new three.Vector3(0, 0, 0),
      new three.Vector3(worldSize[0], 0, 0),
      new three.Vector3(0, worldSize[1], 0),
      new three.Vector3(0, 0, worldSize[2]),
      new three.Vector3(worldSize[0], worldSize[1], 0),
      new three.Vector3(worldSize[0], 0, worldSize[2]),
      new three.Vector3(0, worldSize[1], worldSize[2]),
      new three.Vector3(worldSize[0], worldSize[1], worldSize[2]),
    ];
    let radius = 1;
    for (const corner of corners) {
      radius = Math.max(radius, corner.distanceTo(target));
    }
    // Fit the bounding sphere in the narrower of the two FOVs: on a portrait
    // phone the horizontal FOV is the tighter one, and fitting vertically
    // pushed the sides of the volume out of frame.
    const vFov = (camera.fov * Math.PI) / 180;
    const hFov = 2 * Math.atan(Math.tan(vFov / 2) * camera.aspect);
    const fitFov = Math.min(vFov, hFov);
    const distance = (radius / Math.sin(fitFov / 2)) * padding;
    if (up) camera.up.copy(up);
    camera.position.copy(target.clone().add(direction.clone().multiplyScalar(distance)));
    camera.near = Math.max(0.01, distance / 2000);
    applyDistanceLimits(camera, controls, worldSize, target);
    controls.target.copy(target);
    camera.lookAt(target);
    controls.update();
  };

  fitCameraToTarget(currentTarget);
  cursorPlanes.update(currentTarget);

  let frame = 0;
  let interactionActive = false;
  let settleFrames = 0;
  // Share of the full resolution used while turning; found by timing frames.
  let motionScale = 1;
  let lastMoving = 0;
  let slowFrames = 0;
  const setRatio = (ratio: number) => {
    if (Math.abs(renderer.getPixelRatio() - ratio) > 0.01)
      renderer.setPixelRatio(ratio);
  };
  let fpsFrames = 0;
  let fpsStartedAt = performance.now();
  const requestRender = () => {
    if (frame !== 0) return;

    frame = window.requestAnimationFrame(() => {
      frame = 0;
      controls.update();
      const moving = interactionActive || settleFrames > 0;
      uniforms.uStep.value = moving ? FAST_STEP : FINE_STEP;
      const now = performance.now();
      if (moving && lastMoving) {
        slowFrames = now - lastMoving > SLOW_FRAME ? slowFrames + 1 : 0;
        if (slowFrames >= 3 && motionScale > COARSEST) {
          motionScale = Math.max(COARSEST, motionScale * 0.7);
          slowFrames = 0;
        }
      }
      lastMoving = moving ? now : 0;
      setRatio(sharpRatio() * (moving ? motionScale : 1));
      renderer.render(scene, camera);
      fpsFrames += 1;
      if (now - fpsStartedAt >= 500) {
        options.onFpsChange?.(
          interactionActive || settleFrames > 0
            ? Math.round((fpsFrames * 1000) / (now - fpsStartedAt))
            : null,
        );
        fpsFrames = 0;
        fpsStartedAt = now;
      }
      if (interactionActive || settleFrames > 0) {
        // The frame after the last settling one is drawn in full detail.
        settleFrames = interactionActive ? 6 : settleFrames - 1;
        requestRender();
      }
    });
  };
  const startInteractionRender = () => {
    interactionActive = true;
    settleFrames = 6;
    requestRender();
  };
  const stopInteractionRender = () => {
    interactionActive = false;
    settleFrames = 6;
    requestRender();
  };
  controls.addEventListener('change', requestRender);
  controls.addEventListener('start', startInteractionRender);
  controls.addEventListener('end', stopInteractionRender);

  const resizeObserver = new ResizeObserver(() => {
    const width = Math.max(1, host.clientWidth);
    const height = Math.max(1, host.clientHeight);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    renderer.setSize(width, height, false);
    controls.handleResize();
    requestRender();
  });
  resizeObserver.observe(host);
  controls.handleResize();
  requestRender();

  // Fit the camera to the loaded surface meshes (used to feature a generated
  // surface such as the 3-D face). Returns false if no surface is loaded yet.
  let pendingFrame = false;
  const fitToSurfaces = (): boolean => {
    const box = new three.Box3().setFromObject(surfaceRoot);
    if (box.isEmpty()) return false;
    const c = box.getCenter(new three.Vector3());
    const size = box.getSize(new three.Vector3());
    // Bounding-sphere radius, and a distance that actually fits it in this
    // camera's narrow (12°) FOV — radius / sin(fov/2). A fixed multiple would
    // frame for ~60° and leave the surface overflowing the telephoto frame.
    const radius = Math.max(size.length() * 0.5, 1);
    const vFov = (camera.fov * Math.PI) / 180;
    const distance = (radius / Math.sin(vFov / 2)) * 1.1;
    currentTarget = c.clone();
    // Front-ish 3/4 angle (world: x=L/R, −y=anterior, z=sup/inf).
    const dir = new three.Vector3(0.45, -1, 0.5).normalize();
    camera.position.copy(c.clone().add(dir.multiplyScalar(distance)));
    controls.minDistance = distance * 0.15;
    controls.maxDistance = distance * 8;
    camera.near = Math.max(0.01, distance / 1000);
    camera.far = distance * 50;
    camera.updateProjectionMatrix();
    controls.target.copy(c);
    camera.lookAt(c);
    cursorPlanes.update(currentTarget);
    controls.update();
    requestRender();
    return true;
  };

  return {
    frameSurfaces() {
      if (!fitToSurfaces()) pendingFrame = true;
    },
    focusCursor(cursor: VolumeCursor | null) {
      if (!cursor) {
        currentTarget = initialTarget.clone();
        cursorPlanes.update(currentTarget);
        requestRender();
        return;
      }

      const target = cursorToWorldTarget(three, volume, axisScale, cursor);
      currentTarget = target;
      applyDistanceLimits(camera, controls, worldSize, currentTarget);
      controls.target.copy(currentTarget);
      cursorPlanes.update(currentTarget);
      camera.lookAt(currentTarget);
      controls.update();
      requestRender();
    },
    setPlanesVisible(visible) {
      cursorPlanes.root.visible = visible;
      requestRender();
    },
    setGridVisible(visible) {
      grid.visible = visible;
      requestRender();
    },
    setSurfaceMeshes(surfaces: SurfaceMeshPreview[]) {
      for (const dispose of surfaceDisposers) dispose();
      surfaceDisposers = [];
      surfaceRoot.clear();
      requestRender();
      if (surfaces.length === 0) return;

      void import('three/addons/loaders/STLLoader.js')
        .then(({ STLLoader }) => {
          const loader = new STLLoader();
          for (const surface of surfaces) {
            if (!surface.visible) continue;
            const geometry = loader.parse(surface.stl.slice(0));
            geometry.computeVertexNormals();
            const material = new three.MeshStandardMaterial({
              color: new three.Color(surface.color),
              opacity: surface.opacity,
              transparent: surface.opacity < 1,
              roughness: 0.68,
              metalness: 0.02,
              side: three.DoubleSide,
            });
            material.clippingPlanes = cropPlanes;
            const surfaceMesh = new three.Mesh(geometry, material);
            surfaceMesh.name = `surface-${surface.id}`;
            surfaceRoot.add(surfaceMesh);
            surfaceDisposers.push(() => {
              geometry.dispose();
              material.dispose();
            });
          }
          if (pendingFrame) {
            pendingFrame = false;
            fitToSurfaces();
          }
          requestRender();
        })
        .catch(() => {
          // Surface preview is secondary; downloads remain available.
        });
    },
    setObjMeshes(meshes: ObjMeshPreview[]) {
      for (const dispose of objDisposers) dispose();
      objDisposers = [];
      objRoot.clear();
      requestRender();
      if (meshes.length === 0) return;

      void import('three/addons/loaders/OBJLoader.js')
        .then(({ OBJLoader }) => {
          const loader = new OBJLoader();
          for (const preview of meshes) {
            if (!preview.visible) continue;
            const object = loader.parse(preview.obj);
            object.name = `obj-${preview.id}`;
            const material = new three.MeshStandardMaterial({
              color: new three.Color(preview.color),
              roughness: 0.42,
              metalness: 0.18,
              side: three.DoubleSide,
              depthTest: false,
              depthWrite: false,
            });
            object.traverse((child) => {
              const meshChild = child as {
                isMesh?: boolean;
                material?: typeof material;
                renderOrder?: number;
              };
              if (!meshChild.isMesh) return;
              meshChild.material = material;
              meshChild.renderOrder = 999;
            });
            const box = new three.Box3().setFromObject(object);
            if (!box.isEmpty()) {
              const objCenter = box.getCenter(new three.Vector3());
              const size = box.getSize(new three.Vector3());
              const longest = Math.max(size.x, size.y, size.z, 1);
              const targetSize = maxWorldEdge * 0.28;
              const scale = targetSize / longest;
              object.scale.setScalar(scale);
              object.position.copy(center.clone().sub(objCenter.multiplyScalar(scale)));
            }
            objRoot.add(object);
            objDisposers.push(() => {
              object.traverse((child) => {
                const meshChild = child as {
                  isMesh?: boolean;
                  geometry?: { dispose: () => void };
                };
                if (meshChild.isMesh) meshChild.geometry?.dispose();
              });
              material.dispose();
            });
          }
          requestRender();
        })
        .catch(() => {
          // Imported OBJ overlays are optional and should not break the volume.
        });
    },
    setTeeth(teeth) {
      object.setTeeth(teeth);
      hasTeeth = Boolean(teeth);
      applyRender();
      requestRender();
    },
    setCropBounds(bounds) {
      applyCropBounds(bounds);
      requestRender();
    },
    setRenderOptions(options) {
      render = { ...render, ...options };
      applyRender();
      requestRender();
    },
    setView(preset: VolumeViewPreset) {
      // Same framing as the initial view (whole volume in the narrow 12° FOV);
      // a fixed 2.6× edge distance showed only about half the volume. Side
      // views keep superior (+z) up; top/bottom keep anterior (−y) up, so the
      // presets come out square instead of arbitrarily rolled.
      const views: Record<
        VolumeViewPreset,
        { direction: [number, number, number]; up: [number, number, number] }
      > = {
        front: { direction: [0, -1, 0], up: [0, 0, 1] },
        back: { direction: [0, 1, 0], up: [0, 0, 1] },
        left: { direction: [-1, 0, 0], up: [0, 0, 1] },
        right: { direction: [1, 0, 0], up: [0, 0, 1] },
        top: { direction: [0, 0, 1], up: [0, -1, 0] },
        bottom: { direction: [0, 0, -1], up: [0, -1, 0] },
      };
      const view = views[preset];
      fitCameraToTarget(
        currentTarget,
        new three.Vector3(...view.direction),
        1.08,
        new three.Vector3(...view.up),
      );
      requestRender();
    },
    resetView() {
      fitCameraToTarget(currentTarget, initialDirection, 1.08, initialUp);
      requestRender();
    },
    snapshot() {
      try {
        uniforms.uStep.value = FINE_STEP;
        setRatio(sharpRatio());
        renderer.render(scene, camera);
        return renderer.domElement.toDataURL('image/png');
      } catch {
        return null;
      }
    },
    dispose() {
      window.cancelAnimationFrame(frame);
      controls.removeEventListener('change', requestRender);
      controls.removeEventListener('start', startInteractionRender);
      controls.removeEventListener('end', stopInteractionRender);
      resizeObserver.disconnect();
      controls.dispose();
      renderer.domElement.removeEventListener('webglcontextlost', handleContextLost);
      renderer.domElement.removeEventListener(
        'webglcontextrestored',
        handleContextRestored,
      );
      mesh.geometry.dispose();
      object.dispose();
      cursorPlanes.dispose();
      for (const dispose of surfaceDisposers) dispose();
      for (const dispose of objDisposers) dispose();
      surfaceRoot.clear();
      objRoot.clear();
      grid.geometry.dispose();
      const gridMaterial = grid.material;
      if (Array.isArray(gridMaterial)) {
        for (const entry of gridMaterial) entry.dispose();
      } else {
        gridMaterial.dispose();
      }
      colormap.dispose();
      renderer.dispose();
      host.replaceChildren();
    },
  };
}
