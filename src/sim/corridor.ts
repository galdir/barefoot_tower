import type { SimParams } from './params.js';
import type { Obstacle } from './types.js';

/**
 * Builds the default first playable corridor with desks and crates spaced
 * so every obstacle is comfortably jumpable with a single jump.
 */
export function buildDefaultCorridorObstacles(params: SimParams): Obstacle[] {
  return [
    {
      id: 'desk-1',
      kind: 'desk',
      material: 'wood',
      x: 0.72,
      y: 0,
      width: params.deskWidth,
      height: params.deskHeight,
    },
    {
      id: 'crate-1',
      kind: 'crate',
      material: 'wood',
      x: 1.28,
      y: 0,
      width: params.crateWidth,
      height: params.crateHeight,
    },
    {
      id: 'desk-2',
      kind: 'desk',
      material: 'wood',
      x: 1.92,
      y: 0,
      width: params.deskWidth,
      height: params.deskHeight,
    },
    {
      id: 'crate-2',
      kind: 'metal_crate',
      material: 'metal',
      x: 2.38,
      y: 0,
      width: params.crateWidth,
      height: params.crateHeight,
    },
    {
      id: 'crate-3',
      kind: 'crate',
      material: 'wood',
      x: 2.95,
      y: 0,
      width: params.crateWidth,
      height: params.crateHeight,
    },
    {
      id: 'desk-3',
      kind: 'desk',
      material: 'wood',
      x: 3.42,
      y: 0,
      width: params.deskWidth,
      height: params.deskHeight,
    },
  ];
}
