import { X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { useTranslation } from '../../i18n';
import type { ToothInstance } from '../../lib/case/types';
import {
  selectionBounds,
  toothValues,
} from '../../lib/case/toothSelection';
import { lowerJaw } from '../../lib/dental/lowerJaw';
import { compute } from '../../lib/dental/computeClient';
import type { Vec3 } from '../../types';
import { Button } from '../Button';
import { Hint } from './PanelSection';
import { useFocusTrap } from './useFocusTrap';

const IVORY = 0xf1e8d2;
const PICKED = 0x38bdf8;
/** Widest opening of the jaw, in degrees; close to a wide human bite. */
const MAX_OPEN = 32;
const MAX_SPREAD_MM = 14;

type View = 'front' | 'right' | 'left' | 'upper' | 'lower';
const VIEWS: Record<View, Vec3> = {
  front: [0, 0.12, 1],
  right: [-1, 0.1, 0.05],
  left: [1, 0.1, 0.05],
  // Looking onto the chewing surfaces of each jaw.
  upper: [0, -1, 0.02],
  lower: [0, 1, 0.02],
};

export interface ModelTooth extends ToothInstance {
  shownFdi: number | null;
  name: string;
}

interface Scene {
  frame: (view: View) => void;
  pose: (openDegrees: number, spreadMm: number) => void;
  pick: (id: string | null) => void;
}

/**
 * Every outlined tooth as a solid model. The lower jaw can be swung open and
 * the teeth moved apart, which shows contacts and roots that a scan taken
 * with the teeth together hides. Models are drawn from the outlines at reduced
 * detail; the export form gives full-detail files.
 */
export default function TeethModelView({
  teeth,
  dims,
  spacing,
  leftSign,
  superiorSign,
  anteriorY,
  selectedId,
  read,
  onClose,
  onShow,
}: {
  teeth: ModelTooth[];
  dims: Vec3;
  spacing: Vec3;
  leftSign: 1 | -1;
  superiorSign: 1 | -1;
  anteriorY: 1 | -1;
  selectedId: string | null;
  read: (groupId: string, start: Vec3, shape: Vec3) => Promise<Uint16Array>;
  onClose: () => void;
  /** Select this tooth and go to it in the slices. */
  onShow: (id: string) => void;
}) {
  const { t } = useTranslation();
  const dialogRef = useFocusTrap<HTMLDivElement>();
  const hostRef = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<Scene | null>(null);
  // The set of teeth is fixed while the view is open.
  const [input] = useState(() => ({
    teeth: teeth.filter((tooth) => tooth.review !== 'rejected'),
    read,
  }));
  const [done, setDone] = useState(0);
  const [failed, setFailed] = useState('');
  const [open, setOpen] = useState(0);
  const [spread, setSpread] = useState(0);
  const [picked, setPicked] = useState<string | null>(selectedId);
  const [lowerIds] = useState(() =>
    lowerJaw(input.teeth, spacing[2] * superiorSign),
  );
  const hasBothJaws =
    lowerIds.size > 0 && lowerIds.size < input.teeth.length;

  useEffect(() => {
    const host = hostRef.current;
    if (!host || !input.teeth.length) return;
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true });
    } catch {
      queueMicrotask(() => setFailed(t('dental.model3d.noWebgl')));
      return;
    }
    let live = true;
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x05070a);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.domElement.style.touchAction = 'none';
    host.appendChild(renderer.domElement);
    const camera = new THREE.PerspectiveCamera(30, 1, 1, 2000);
    const controls = new OrbitControls(camera, renderer.domElement);
    scene.add(new THREE.HemisphereLight(0xffffff, 0x334155, 1.6));
    const key = new THREE.DirectionalLight(0xffffff, 1.8);
    key.position.set(0.4, 0.6, 1);
    camera.add(key);
    scene.add(camera);
    const upper = new THREE.Group();
    const lower = new THREE.Group();
    scene.add(upper, lower);

    // Patient space: +x to the patient's left, +y up, +z towards the front,
    // so the default view faces the patient. Origin at the middle of the teeth.
    const place = (x: number, y: number, z: number): Vec3 => [
      x * leftSign,
      z * superiorSign,
      y * anteriorY,
    ];
    const centres = input.teeth.map((tooth) =>
      place(...(tooth.centroid.map((v, a) => v * spacing[a]) as Vec3)),
    );
    const span = (axis: number) => {
      const values = centres.map((c) => c[axis]);
      return [Math.min(...values), Math.max(...values)];
    };
    const [sx, sy, sz] = [span(0), span(1), span(2)];
    const middle: Vec3 = [
      (sx[0] + sx[1]) / 2,
      (sy[0] + sy[1]) / 2,
      (sz[0] + sz[1]) / 2,
    ];
    // The jaw turns about a line roughly through the joints: well behind and
    // a little above the last teeth.
    const hinge = new THREE.Vector3(0, 32, sz[0] - middle[2] - 42);
    const meshes: Array<{ mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>; out: THREE.Vector3; id: string }> = [];
    let pose = { open: 0, spread: 0 };
    let raf = 0;
    const draw = () => {
      raf = 0;
      renderer.render(scene, camera);
    };
    const redraw = () => {
      if (!raf && live) raf = requestAnimationFrame(draw);
    };
    controls.addEventListener('change', redraw);
    const applyPose = () => {
      for (const { mesh, out } of meshes)
        mesh.position.copy(out).multiplyScalar(pose.spread);
      const turn = new THREE.Matrix4()
        .makeTranslation(hinge.x, hinge.y, hinge.z)
        .multiply(new THREE.Matrix4().makeRotationX((pose.open * Math.PI) / 180))
        .multiply(new THREE.Matrix4().makeTranslation(-hinge.x, -hinge.y, -hinge.z));
      lower.matrixAutoUpdate = false;
      lower.matrix.copy(turn);
      lower.updateMatrixWorld(true);
      // Keep the opening mouth centred as the lower jaw drops.
      scene.position.y = pose.open * 0.55;
      redraw();
    };
    const frame = (view: View) => {
      const radius =
        Math.max(sx[1] - sx[0], sy[1] - sy[0], sz[1] - sz[0], 20) / 2 + 14;
      const fit = radius / Math.sin((camera.fov * Math.PI) / 360) / Math.min(1, camera.aspect);
      camera.position.copy(
        new THREE.Vector3(...VIEWS[view]).normalize().multiplyScalar(fit),
      );
      camera.up.set(0, view === 'upper' || view === 'lower' ? 0 : 1, view === 'upper' ? 1 : view === 'lower' ? -1 : 0);
      upper.visible = view !== 'lower';
      lower.visible = view !== 'upper';
      controls.target.set(0, 0, 0);
      controls.update();
      redraw();
    };
    const size = () => {
      const w = Math.max(1, host.clientWidth);
      const h = Math.max(1, host.clientHeight);
      renderer.setSize(w, h);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      redraw();
    };
    size();
    frame('front');
    const observer = new ResizeObserver(size);
    observer.observe(host);

    const paint = (id: string | null) => {
      for (const item of meshes)
        item.mesh.material.color.setHex(item.id === id ? PICKED : IVORY);
      redraw();
    };
    let chosen = selectedId;
    sceneRef.current = {
      frame,
      pose: (openDegrees, spreadMm) => {
        pose = { open: openDegrees, spread: spreadMm };
        applyPose();
      },
      pick: (id) => {
        chosen = id;
        paint(id);
      },
    };

    // A tap selects; a drag turns the model.
    let down: [number, number] | null = null;
    const onDown = (event: globalThis.PointerEvent) => {
      down = [event.clientX, event.clientY];
    };
    const onUp = (event: globalThis.PointerEvent) => {
      if (!down || Math.hypot(event.clientX - down[0], event.clientY - down[1]) > 6) return;
      const box = renderer.domElement.getBoundingClientRect();
      const ray = new THREE.Raycaster();
      ray.setFromCamera(
        new THREE.Vector2(
          ((event.clientX - box.left) / box.width) * 2 - 1,
          1 - ((event.clientY - box.top) / box.height) * 2,
        ),
        camera,
      );
      const hit = ray.intersectObjects(
        [upper, lower].filter((group) => group.visible),
      )[0];
      setPicked((hit?.object.userData.id as string | undefined) ?? null);
    };
    renderer.domElement.addEventListener('pointerdown', onDown);
    renderer.domElement.addEventListener('pointerup', onUp);

    const build = async () => {
      for (const [index, tooth] of input.teeth.entries()) {
        const box = selectionBounds([tooth], dims, 2)!;
        const mesh = await compute('toothMesh', {
          labels: await input.read(tooth.groupId, box.start, box.shape),
          shape: box.shape,
          start: box.start,
          spacing,
          values: toothValues(tooth),
        });
        if (!live) return;
        if (mesh.indices.length) {
          const p = mesh.positions;
          for (let i = 0; i < p.length; i += 3) {
            const at = place(p[i], p[i + 1], p[i + 2]);
            p[i] = at[0] - middle[0];
            p[i + 1] = at[1] - middle[1];
            p[i + 2] = at[2] - middle[2];
          }
          const geometry = new THREE.BufferGeometry();
          geometry.setAttribute('position', new THREE.BufferAttribute(p, 3));
          geometry.setIndex(new THREE.BufferAttribute(mesh.indices, 1));
          geometry.computeVertexNormals();
          const solid = new THREE.Mesh(
            geometry,
            new THREE.MeshStandardMaterial({
              color: tooth.id === chosen ? PICKED : IVORY,
              roughness: 0.42,
              side: THREE.DoubleSide,
            }),
          );
          // Mirrored scans turn the faces inside out, and with them the light.
          if (leftSign * superiorSign * anteriorY > 0) flipNormals(geometry);
          solid.userData.id = tooth.id;
          const c = centres[index];
          meshes.push({
            mesh: solid,
            id: tooth.id,
            out: new THREE.Vector3(c[0] - middle[0], 0, c[2] - (sz[0] - 4)).normalize(),
          });
          (lowerIds.has(tooth.id) ? lower : upper).add(solid);
          applyPose();
        }
        setDone(index + 1);
      }
    };
    build().catch((e) => {
      if (live) setFailed(e instanceof Error ? e.message : String(e));
    });

    return () => {
      live = false;
      sceneRef.current = null;
      cancelAnimationFrame(raf);
      observer.disconnect();
      controls.dispose();
      for (const { mesh } of meshes) {
        mesh.geometry.dispose();
        mesh.material.dispose();
      }
      renderer.dispose();
      renderer.domElement.remove();
    };
    // Everything but the outlines is fixed for one scan.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [input]);
  useEffect(() => sceneRef.current?.pose(open, spread), [open, spread]);
  useEffect(() => sceneRef.current?.pick(picked), [picked]);

  const chosen = input.teeth.find((tooth) => tooth.id === picked);
  const slider = (
    label: string,
    value: number,
    max: number,
    unit: string,
    change: (value: number) => void,
  ) => (
    <label className="block text-xs text-slate-300">
      <span className="flex justify-between">
        <span>{label}</span>
        <span className="font-mono">{unit}</span>
      </span>
      <input type="range" min={0} max={max} step={0.5} value={value} aria-label={label} onChange={(event) => change(Number(event.target.value))} className="h-8 w-full accent-sky-400 [@media(pointer:coarse)]:h-11" />
    </label>
  );
  return (
    <div
      ref={dialogRef}
      tabIndex={-1}
      role="dialog"
      aria-modal="true"
      aria-label={t('dental.model3d.title')}
      className="fixed inset-0 z-[60] flex flex-col bg-slate-950 pb-[env(safe-area-inset-bottom)] pt-[env(safe-area-inset-top)] text-slate-100 outline-none"
      onKeyDown={(event) => {
        if (event.key === 'Escape') onClose();
      }}
    >
      <header className="flex items-center gap-2 border-b border-slate-800 px-3 py-2">
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-1">
          <h2 className="truncate text-sm font-semibold">
            {t('dental.model3d.title')}
          </h2>
          <Hint
            more={`${t('dental.model3d.about')}${hasBothJaws ? ` ${t('dental.model3d.aboutJaw')}` : ''}`}
          />
        </div>
        <Button variant="quiet" size="icon" onClick={onClose} aria-label={t('dental.model3d.close')} className="h-11 w-11 md:h-8 md:w-8">
          <X className="h-4 w-4" aria-hidden="true" />
        </Button>
      </header>
      <div className="relative min-h-0 flex-1">
        <div ref={hostRef} data-testid="teeth-model" data-ready={done} className="absolute inset-0 overflow-hidden" />
        {failed ? (
          <p role="alert" className="absolute inset-x-3 top-3 rounded bg-rose-950/80 p-2 text-sm text-rose-200">{failed}</p>
        ) : done < input.teeth.length ? (
          <p role="status" className="absolute left-3 top-3 rounded bg-slate-950/80 px-2 py-1 text-xs text-slate-300">
            {t('dental.model3d.building', { n: done + 1, total: input.teeth.length })}
          </p>
        ) : null}
        <div className="absolute inset-x-0 bottom-2 flex justify-center gap-1 px-2">
          {(Object.keys(VIEWS) as View[])
            .filter((view) => hasBothJaws || (view !== 'upper' && view !== 'lower'))
            .map((view) => (
              <Button key={view} variant="secondary" size="sm" className="touch-target" onClick={() => sceneRef.current?.frame(view)}>
                {t(`dental.model3d.views.${view}`)}
              </Button>
            ))}
        </div>
      </div>
      <div className="grid gap-x-6 gap-y-1 border-t border-slate-800 px-3 py-2 sm:grid-cols-[1fr_1fr_16rem]">
        {hasBothJaws
          ? slider(t('dental.model3d.open'), open, MAX_OPEN, `${Math.round(open)}°`, setOpen)
          : null}
        {slider(t('dental.model3d.spread'), spread, MAX_SPREAD_MM, t('dental.units.mm', { value: Math.round(spread) }), setSpread)}
        <div className="flex min-h-11 items-center justify-between gap-3 text-sm">
          <span className="min-w-0 truncate" aria-live="polite">{chosen ? chosen.name : t('dental.model3d.tap')}</span>
          {chosen ? (
            <Button variant="primary" size="sm" className="touch-target" onClick={() => onShow(chosen.id)}>
              {t('dental.model3d.show')}
            </Button>
          ) : null}
        </div>
      </div>
    </div>
  );
}

function flipNormals(geometry: THREE.BufferGeometry) {
  const normal = geometry.getAttribute('normal');
  for (let i = 0; i < normal.count; i += 1)
    normal.setXYZ(i, -normal.getX(i), -normal.getY(i), -normal.getZ(i));
}
