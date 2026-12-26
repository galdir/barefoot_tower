import type { CorridorState, Obstacle, RayHit, SurfaceMaterial, TrajectoryResult, Vec2 } from './types.js';

const EPS = 1e-7;

export function getObstacleMaterial(obstacle: Obstacle): SurfaceMaterial {
  if (obstacle.material) return obstacle.material;
  if (obstacle.kind === 'metal_crate') return 'metal';
  if (obstacle.kind === 'closed_door') return 'closed_door';
  return 'wood';
}

export function isReflectiveMaterial(material: SurfaceMaterial): boolean {
  return material !== 'wood';
}

export function reflectVector(dx: number, dy: number, nx: number, ny: number): Vec2 {
  const dot = dx * nx + dy * ny;
  return {
    x: dx - 2 * dot * nx,
    y: dy - 2 * dot * ny,
  };
}

function intersectRayAabb(
  ox: number,
  oy: number,
  dx: number,
  dy: number,
  maxDist: number,
  minX: number,
  minY: number,
  maxX: number,
  maxY: number,
): { distance: number; nx: number; ny: number } | null {
  let tMin = 0;
  let tMax = maxDist;
  let hitNx = 0;
  let hitNy = 0;

  if (Math.abs(dx) < EPS) {
    if (ox < minX || ox > maxX) return null;
  } else {
    const invD = 1 / dx;
    let t1 = (minX - ox) * invD;
    let t2 = (maxX - ox) * invD;
    let n1 = -1;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
      n1 = 1;
    }
    if (t1 > tMin) {
      tMin = t1;
      hitNx = n1;
      hitNy = 0;
    }
    tMax = Math.min(tMax, t2);
    if (tMin > tMax) return null;
  }

  if (Math.abs(dy) < EPS) {
    if (oy < minY || oy > maxY) return null;
  } else {
    const invD = 1 / dy;
    let t1 = (minY - oy) * invD;
    let t2 = (maxY - oy) * invD;
    let n1 = -1;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
      n1 = 1;
    }
    if (t1 > tMin) {
      tMin = t1;
      hitNx = 0;
      hitNy = n1;
    }
    tMax = Math.min(tMax, t2);
    if (tMin > tMax) return null;
  }

  if (tMin <= EPS || tMin > maxDist + EPS) return null;
  // Ensure the ray is moving into the surface
  if (dx * hitNx + dy * hitNy >= 0) return null;
  return { distance: tMin, nx: hitNx, ny: hitNy };
}

/**
 * Finds the closest solid corridor boundary or obstacle intersected by a ray.
 * Ignores characters.
 */
export function raycastCorridor(
  ox: number,
  oy: number,
  dx: number,
  dy: number,
  maxDist: number,
  corridor: CorridorState,
): RayHit | null {
  let best: RayHit | null = null;

  const tryHit = (
    distance: number,
    nx: number,
    ny: number,
    material: SurfaceMaterial,
    surfaceId: string,
  ) => {
    if (distance <= EPS || distance > maxDist + EPS) return;
    if (dx * nx + dy * ny >= 0) return;
    if (!best || distance < best.distance) {
      best = {
        x: ox + dx * distance,
        y: oy + dy * distance,
        nx,
        ny,
        distance,
        material,
        surfaceId,
      };
    }
  };

  // Floor (y = baseY)
  const baseY = corridor.baseY ?? 0;
  const ceilingY = baseY + corridor.floorHeight;
  if (dy < -EPS) {
    tryHit((baseY - oy) / dy, 0, 1, 'floor', 'floor');
  }
  // Ceiling (y = baseY + floorHeight)
  if (dy > EPS) {
    tryHit((ceilingY - oy) / dy, 0, -1, 'ceiling', 'ceiling');
  }
  // Left wall (x = 0)
  if (dx < -EPS) {
    tryHit((0 - ox) / dx, 1, 0, 'wall', 'left-wall');
  }
  // Right wall (x = corridor.width)
  if (dx > EPS) {
    tryHit((corridor.width - ox) / dx, -1, 0, 'wall', 'right-wall');
  }

  // Obstacles
  for (const obs of corridor.obstacles) {
    const hit = intersectRayAabb(
      ox,
      oy,
      dx,
      dy,
      maxDist,
      obs.x,
      obs.y,
      obs.x + obs.width,
      obs.y + obs.height,
    );
    if (hit) {
      tryHit(hit.distance, hit.nx, hit.ny, getObstacleMaterial(obs), obs.id);
    }
  }

  return best;
}

/**
 * Checks whether a directed segment (p0 -> p1) intersects an AABB.
 * Returns normalized t in [0, 1] of the earliest intersection or null.
 */
export function segmentIntersectsAabb(
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  minX: number,
  minY: number,
  maxX: number,
  maxY: number,
): number | null {
  const dx = x1 - x0;
  const dy = y1 - y0;
  let tMin = 0;
  let tMax = 1;

  if (Math.abs(dx) < EPS) {
    if (x0 < minX || x0 > maxX) return null;
  } else {
    const invD = 1 / dx;
    let t1 = (minX - x0) * invD;
    let t2 = (maxX - x0) * invD;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
    }
    tMin = Math.max(tMin, t1);
    tMax = Math.min(tMax, t2);
    if (tMin > tMax) return null;
  }

  if (Math.abs(dy) < EPS) {
    if (y0 < minY || y0 > maxY) return null;
  } else {
    const invD = 1 / dy;
    let t1 = (minY - y0) * invD;
    let t2 = (maxY - y0) * invD;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
    }
    tMin = Math.max(tMin, t1);
    tMax = Math.min(tMax, t2);
    if (tMin > tMax) return null;
  }

  return tMin >= 0 && tMin <= 1 ? tMin : null;
}

/**
 * Computes the expected pistol path including at most one geometric reflection.
 * Ignores characters.
 */
export function computePistolTrajectory(
  originX: number,
  originY: number,
  rawDirX: number,
  rawDirY: number,
  corridor: CorridorState,
  maxRange: number,
): TrajectoryResult {
  const len = Math.hypot(rawDirX, rawDirY);
  if (len < EPS || maxRange <= 0) {
    return {
      points: [{ x: originX, y: originY }],
      reflection: null,
      endReason: 'range',
    };
  }

  const dx = rawDirX / len;
  const dy = rawDirY / len;
  const points: Vec2[] = [{ x: originX, y: originY }];

  const firstHit = raycastCorridor(originX, originY, dx, dy, maxRange, corridor);
  if (!firstHit) {
    points.push({ x: originX + dx * maxRange, y: originY + dy * maxRange });
    return { points, reflection: null, endReason: 'range' };
  }

  points.push({ x: firstHit.x, y: firstHit.y });
  if (!isReflectiveMaterial(firstHit.material)) {
    return { points, reflection: null, endReason: 'absorbed' };
  }

  const remaining = maxRange - firstHit.distance;
  if (remaining <= EPS) {
    return { points, reflection: firstHit, endReason: 'range' };
  }

  const refl = reflectVector(dx, dy, firstHit.nx, firstHit.ny);
  const startX = firstHit.x + firstHit.nx * 1e-5;
  const startY = firstHit.y + firstHit.ny * 1e-5;
  const secondHit = raycastCorridor(startX, startY, refl.x, refl.y, remaining, corridor);
  if (!secondHit) {
    points.push({ x: startX + refl.x * remaining, y: startY + refl.y * remaining });
    return { points, reflection: firstHit, endReason: 'range' };
  }

  points.push({ x: secondHit.x, y: secondHit.y });
  return { points, reflection: firstHit, endReason: 'reflected_end' };
}
