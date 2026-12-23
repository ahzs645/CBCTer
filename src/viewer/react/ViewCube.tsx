import type { VolumeViewPreset } from '../core';

/** Corners of a cube seen from above; H is the corner hidden behind C. */
const [T, RT, C, LT, LB, B, RB] = [
  '8,1.5', '14,4.8', '8,8', '2,4.8', '2,11.2', '8,14.5', '14,11.2',
];
const H = C;
const FACES: Record<VolumeViewPreset, string[]> = {
  front: [LT, C, B, LB],
  left: [C, RT, RB, B],
  top: [T, RT, C, LT],
  back: [T, RT, RB, H],
  right: [T, LT, LB, H],
  bottom: [LB, H, RB, B],
};
const HIDDEN: VolumeViewPreset[] = ['back', 'right', 'bottom'];

/**
 * The side the camera looks at, as on the view buttons of 3D programs: a cube
 * with that face filled. For the three far sides the cube is drawn see-through.
 */
export function ViewCube({ face }: { face: VolumeViewPreset }) {
  const lines = HIDDEN.includes(face) ? [T, LB, RB] : [B, LT, RT];
  return (
    <svg
      viewBox="0 0 16 16"
      className="h-4 w-4"
      fill="none"
      stroke="currentColor"
      strokeLinejoin="round"
      strokeLinecap="round"
      aria-hidden="true"
    >
      <polygon points={FACES[face].join(' ')} className="fill-sky-400" stroke="none" />
      <polygon points={[T, RT, RB, B, LB, LT].join(' ')} />
      {lines.map((point) => (
        <polyline key={point} points={`${C} ${point}`} />
      ))}
    </svg>
  );
}
