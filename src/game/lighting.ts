import { raySegment, type Segment, type Vec } from '../core/geometry';

/**
 * Casts `rays` evenly spaced rays between `fromAngle` and `toAngle` and returns
 * the points where each stops (on a wall or at `radius`). The result traces
 * the edge of what is visible from `origin`.
 */
export function castRays(
  origin: Vec,
  fromAngle: number,
  toAngle: number,
  radius: number,
  rays: number,
  segments: readonly Segment[],
): Vec[] {
  const points: Vec[] = [];
  const steps = Math.max(1, rays - 1);
  for (let i = 0; i < rays; i++) {
    const ang = fromAngle + ((toAngle - fromAngle) * i) / steps;
    const dx = Math.cos(ang);
    const dy = Math.sin(ang);
    let best = radius;
    for (const s of segments) {
      const t = raySegment(origin.x, origin.y, dx, dy, s.a, s.b);
      if (t >= 0 && t < best) best = t;
    }
    points.push({ x: origin.x + dx * best, y: origin.y + dy * best });
  }
  return points;
}

/** Is `target` visible from `origin` (no segment blocks the straight line)? */
export function hasLineOfSight(origin: Vec, target: Vec, segments: readonly Segment[]): boolean {
  const dx = target.x - origin.x;
  const dy = target.y - origin.y;
  const d = Math.hypot(dx, dy);
  if (d < 1e-6) return true;
  const ux = dx / d;
  const uy = dy / d;
  for (const s of segments) {
    const t = raySegment(origin.x, origin.y, ux, uy, s.a, s.b);
    if (t >= 0 && t < d - 1e-3) return false;
  }
  return true;
}

export interface LightState {
  /** Flashlight cone reach in world units. */
  coneRadius: number;
  /** Half of the cone opening angle, radians. */
  coneHalfAngle: number;
  /** Small glow around the player that is always present. */
  ambientRadius: number;
  /** 0..1 multiplier for flicker / brightness. */
  intensity: number;
}

/** Light shape as a function of battery percentage and whether the flashlight is on. */
export function lightFor(battery: number, on: boolean, time: number): LightState {
  const ambientRadius = 58;
  if (!on || battery <= 0) {
    return { coneRadius: 0, coneHalfAngle: 0, ambientRadius: battery <= 0 ? 44 : ambientRadius, intensity: 0.85 };
  }
  const level = Math.max(0, Math.min(1, battery / 100));
  const coneRadius = 170 + 210 * Math.sqrt(level);
  let intensity = 1;
  if (battery < 20) {
    // Low battery flicker: mostly steady with occasional dips.
    const n = Math.sin(time * 23.1) * Math.sin(time * 7.7 + 1.3);
    intensity = n > 0.75 ? 0.35 : 0.85 + 0.15 * Math.sin(time * 3);
  }
  return { coneRadius, coneHalfAngle: 0.52, ambientRadius, intensity };
}
