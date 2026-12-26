import type { SimParams } from './params.js';
import type { BuildingState, FloorState, Obstacle, StairShaft } from './types.js';

/**
 * Fixed duct destination map (0-based floor indices).
 * Spec (1-based): 1->3, 2->5, 3->1, 4->2, 5->4.
 */
export const DUCT_DESTINATION_MAP: Readonly<Record<number, number>> = Object.freeze({
  0: 2,
  1: 4,
  2: 0,
  3: 1,
  4: 3,
});

function floorObstaclesFor(floorIndex: number, baseY: number, params: SimParams): Obstacle[] {
  const f = floorIndex + 1;
  const dw = params.deskWidth;
  const dh = params.deskHeight;
  const cw = params.crateWidth;
  const ch = params.crateHeight;

  // Every obstacle is positioned in the lanes between:
  //   left stair (0.28), left duct (1.05), elevator (2.00), right duct (2.95), right stair (3.72)
  // leaving wide, unobstructed accesses, spawn points ([0.48, 1.78, 2.22, 3.52]), and patrol lanes.
  switch (floorIndex) {
    case 0:
      return [
        { id: `f${f}-desk-1`, kind: 'desk', material: 'wood', x: 1.32, y: baseY, width: dw, height: dh },
        { id: `f${f}-metal-1`, kind: 'metal_crate', material: 'metal', x: 2.38, y: baseY, width: cw, height: ch },
        { id: `f${f}-desk-2`, kind: 'desk', material: 'wood', x: 3.16, y: baseY, width: dw, height: dh },
      ];
    case 1:
      return [
        { id: `f${f}-desk-1`, kind: 'desk', material: 'wood', x: 0.62, y: baseY, width: dw, height: dh },
        { id: `f${f}-crate-1`, kind: 'crate', material: 'wood', x: 1.48, y: baseY, width: cw, height: ch },
        { id: `f${f}-metal-1`, kind: 'metal_crate', material: 'metal', x: 2.48, y: baseY, width: cw, height: ch },
        { id: `f${f}-desk-2`, kind: 'desk', material: 'wood', x: 3.20, y: baseY, width: dw, height: dh },
      ];
    case 2:
      return [
        { id: `f${f}-crate-1`, kind: 'crate', material: 'wood', x: 0.68, y: baseY, width: cw, height: ch },
        { id: `f${f}-metal-1`, kind: 'metal_crate', material: 'metal', x: 1.44, y: baseY, width: cw, height: ch },
        { id: `f${f}-desk-1`, kind: 'desk', material: 'wood', x: 2.34, y: baseY, width: dw, height: dh },
        { id: `f${f}-crate-2`, kind: 'crate', material: 'wood', x: 3.22, y: baseY, width: cw, height: ch },
      ];
    case 3:
      return [
        { id: `f${f}-desk-1`, kind: 'desk', material: 'wood', x: 0.62, y: baseY, width: dw, height: dh },
        { id: `f${f}-crate-1`, kind: 'crate', material: 'wood', x: 1.46, y: baseY, width: cw, height: ch },
        { id: `f${f}-desk-2`, kind: 'desk', material: 'wood', x: 2.36, y: baseY, width: dw, height: dh },
        { id: `f${f}-metal-1`, kind: 'metal_crate', material: 'metal', x: 3.22, y: baseY, width: cw, height: ch },
      ];
    default:
      return [
        { id: `f${f}-metal-1`, kind: 'metal_crate', material: 'metal', x: 0.68, y: baseY, width: cw, height: ch },
        { id: `f${f}-desk-1`, kind: 'desk', material: 'wood', x: 1.38, y: baseY, width: dw, height: dh },
        { id: `f${f}-crate-1`, kind: 'crate', material: 'wood', x: 2.46, y: baseY, width: cw, height: ch },
        { id: `f${f}-desk-2`, kind: 'desk', material: 'wood', x: 3.18, y: baseY, width: dw, height: dh },
      ];
  }
}

/**
 * Builds the fixed five-floor building with:
 * - 4 screen-width floors
 * - 2 stair shafts near the ends spanning all 5 floors
 * - central elevator access on every floor
 * - alternating duct entrances with opposite-side ceiling exits
 * - jumpable obstacles leaving unobstructed accesses and patrol space
 */
export function buildBuilding(
  params: SimParams,
  customFloor0Obstacles?: readonly Obstacle[],
): BuildingState {
  const floorCount = params.floorCount;
  const floorWidth = params.corridorWidth;
  const floorHeight = params.floorHeight;

  const stairs: StairShaft[] = [
    {
      id: 'stair-left',
      x: params.stairLeftX,
      bottomFloor: 0,
      topFloor: floorCount - 1,
    },
    {
      id: 'stair-right',
      x: params.stairRightX,
      bottomFloor: 0,
      topFloor: floorCount - 1,
    },
  ];

  const floors: FloorState[] = [];
  for (let i = 0; i < floorCount; i += 1) {
    const baseY = i * floorHeight;
    const isEven = i % 2 === 0;
    const ductX = isEven ? params.ductLeftX : params.ductRightX;
    const exitX = isEven ? params.ductRightX : params.ductLeftX;
    const targetFloorIndex = DUCT_DESTINATION_MAP[i] ?? (i + 2) % floorCount;

    const obstacles =
      i === 0 && customFloor0Obstacles
        ? customFloor0Obstacles.map((o) => ({ ...o, y: o.y + baseY }))
        : floorObstaclesFor(i, baseY, params);

    // Candidate spawn X coordinates well clear of stairs, elevator, ducts, and default obstacles
    const spawnPoints = [0.48, 1.78, 2.22, 3.52];

    floors.push({
      index: i,
      width: floorWidth,
      baseY,
      height: floorHeight,
      obstacles,
      elevator: {
        id: `elevator-f${i + 1}`,
        floorIndex: i,
        x: params.elevatorX,
        width: params.elevatorWidth,
      },
      duct: {
        id: `duct-f${i + 1}`,
        floorIndex: i,
        targetFloorIndex,
        x: ductX,
        exitX,
        width: params.ductWidth,
      },
      spawnPoints,
    });
  }

  return {
    floorCount,
    floorWidth,
    floorHeight,
    floors,
    stairs,
  };
}
