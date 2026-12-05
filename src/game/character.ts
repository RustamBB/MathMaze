import { angleDiff, type Vec } from '../core/geometry';

/** Everything needed to draw the traveller for one frame. */
export interface TravellerPose {
  pos: Vec;
  /** Direction the upper body and flashlight face. */
  aim: number;
  /** Direction of travel (only meaningful while moving). */
  moveAngle: number;
  moving: boolean;
  /** Walk cycle phase in radians; one full turn = two steps. */
  walkPhase: number;
  lightOn: boolean;
  time: number;
}

const SKIN = '#d8a47f';
const SKIN_SHADE = '#a8775a';
const HAIR = '#2e2119';
const HAIR_LIGHT = '#5a4130';
const COAT = '#3e4d5f';
const COAT_LIGHT = '#61758c';
const COAT_DARK = '#27313d';
const TROUSERS = '#2a2d35';
const BOOT = '#3b2a1f';
const PACK = '#6b5434';
const PACK_LIGHT = '#8b6e45';
const PACK_DARK = '#4a3923';
const BEDROLL = '#7d3f2f';
const METAL = '#a3a9b3';

/**
 * Leg direction: walking forward the legs follow the movement; walking
 * backwards (moving away from where we aim) the traveller back-pedals, so the
 * legs keep facing the aim and the stride runs in reverse.
 */
export function legAngle(pose: TravellerPose): { angle: number; reverse: boolean } {
  if (!pose.moving) return { angle: pose.aim, reverse: false };
  const diff = angleDiff(pose.moveAngle, pose.aim);
  if (Math.abs(diff) > Math.PI * 0.6) return { angle: pose.moveAngle + Math.PI, reverse: true };
  return { angle: pose.moveAngle, reverse: false };
}

function capsule(ctx: CanvasRenderingContext2D, x1: number, y1: number, x2: number, y2: number, width: number, color: string): void {
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();
}

/** Draws a top-down traveller with coat, backpack and flashlight. +x is forward. */
export function drawTraveller(ctx: CanvasRenderingContext2D, pose: TravellerPose): void {
  const { pos } = pose;
  const legs = legAngle(pose);
  const stride = pose.moving ? Math.sin(pose.walkPhase) : 0;
  const bob = pose.moving ? Math.abs(Math.cos(pose.walkPhase)) * 0.6 : 0;
  const breathe = 1 + Math.sin(pose.time * 2.1) * 0.015;

  ctx.save();
  ctx.translate(pos.x, pos.y);

  // Soft contact shadow on the floor.
  const shadow = ctx.createRadialGradient(0, 2, 2, 0, 2, 17);
  shadow.addColorStop(0, 'rgba(0,0,0,0.45)');
  shadow.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = shadow;
  ctx.beginPath();
  ctx.ellipse(0, 2, 17, 15, 0, 0, Math.PI * 2);
  ctx.fill();

  // --- legs (follow the walking direction) ------------------------------
  ctx.save();
  ctx.rotate(legs.angle);
  const reach = 9;
  for (const side of [-1, 1]) {
    const swing = stride * reach * (side === -1 ? 1 : -1) * (legs.reverse ? -1 : 1);
    const lift = pose.moving ? Math.max(0, Math.cos(pose.walkPhase) * side) : 0;
    const fx = swing;
    const fy = side * 5.2;
    capsule(ctx, 0, side * 4.2, fx, fy, 5.6, TROUSERS);
    // Boot: slightly larger when the foot is lifted toward the viewer.
    ctx.fillStyle = BOOT;
    ctx.beginPath();
    ctx.ellipse(fx + 2.2, fy, 4.4 + lift * 0.5, 2.9 + lift * 0.3, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.08)';
    ctx.beginPath();
    ctx.ellipse(fx + 3.2, fy - side * 0.6, 1.8, 1, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();

  // --- upper body (faces the flashlight) ---------------------------------
  ctx.rotate(pose.aim);
  ctx.scale(breathe + bob * 0.02, breathe + bob * 0.02);

  // Backpack with a rolled blanket on top.
  ctx.fillStyle = PACK_DARK;
  roundedRect(ctx, -14.5, -8.5, 10, 17, 3.2);
  ctx.fill();
  const packGrad = ctx.createLinearGradient(-14, -8, -6, 8);
  packGrad.addColorStop(0, PACK_LIGHT);
  packGrad.addColorStop(1, PACK);
  ctx.fillStyle = packGrad;
  roundedRect(ctx, -13.8, -7.6, 8.6, 15.2, 2.8);
  ctx.fill();
  ctx.fillStyle = PACK_DARK;
  roundedRect(ctx, -12.6, -4.5, 4.4, 9, 1.5);
  ctx.fill();
  ctx.fillStyle = METAL;
  ctx.fillRect(-10.9, -0.8, 1.4, 1.6);
  // Bedroll across the top of the pack.
  const roll = ctx.createLinearGradient(-17, 0, -13, 0);
  roll.addColorStop(0, '#5a2b20');
  roll.addColorStop(0.5, BEDROLL);
  roll.addColorStop(1, '#5a2b20');
  ctx.fillStyle = roll;
  roundedRect(ctx, -17.2, -10, 4.4, 20, 2.2);
  ctx.fill();
  ctx.strokeStyle = 'rgba(0,0,0,0.35)';
  ctx.lineWidth = 0.8;
  for (const y of [-5, 5]) {
    ctx.beginPath();
    ctx.moveTo(-17.2, y);
    ctx.lineTo(-12.8, y);
    ctx.stroke();
  }

  // Left arm swings opposite the stride; drawn before the coat so the shoulder covers it.
  const armSwing = pose.moving ? -stride * 5 * (legs.reverse ? -1 : 1) : Math.sin(pose.time * 1.3) * 0.6;
  capsule(ctx, -0.5, -9.5, 2.2 + armSwing, -11.6, 5.2, COAT_DARK);
  capsule(ctx, -0.5, -9.5, 2.2 + armSwing, -11.6, 3.6, COAT);
  ctx.fillStyle = SKIN;
  ctx.beginPath();
  ctx.arc(4.4 + armSwing, -11.8, 2.1, 0, Math.PI * 2);
  ctx.fill();

  // Right arm reaches forward holding the flashlight.
  capsule(ctx, 1, 9, 10.5, 5.2, 5.2, COAT_DARK);
  capsule(ctx, 1, 9, 10.5, 5.2, 3.6, COAT);
  capsule(ctx, 10.5, 5.2, 14.5, 3.6, 4.2, COAT);

  // Coat over shoulders and torso.
  const coat = ctx.createRadialGradient(3, -3, 1, 0, 0, 13);
  coat.addColorStop(0, COAT_LIGHT);
  coat.addColorStop(0.6, COAT);
  coat.addColorStop(1, COAT_DARK);
  ctx.fillStyle = coat;
  ctx.beginPath();
  ctx.ellipse(-0.5, 0, 7.6, 11.6, 0, 0, Math.PI * 2);
  ctx.fill();
  // Collar and pack straps.
  ctx.strokeStyle = PACK_DARK;
  ctx.lineWidth = 1.8;
  for (const side of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(-6, side * 6.5);
    ctx.quadraticCurveTo(0, side * 7.5, 4.5, side * 4.8);
    ctx.stroke();
  }
  ctx.fillStyle = '#8a3f32'; // scarf
  ctx.beginPath();
  ctx.ellipse(0.8, 0, 3.6, 6.4, 0, 0, Math.PI * 2);
  ctx.fill();

  // Hand and flashlight.
  ctx.fillStyle = SKIN;
  ctx.beginPath();
  ctx.arc(15, 3.4, 2.3, 0, Math.PI * 2);
  ctx.fill();
  const torch = ctx.createLinearGradient(0, 1, 0, 5);
  torch.addColorStop(0, '#d4d9e0');
  torch.addColorStop(1, '#5c626b');
  ctx.fillStyle = torch;
  roundedRect(ctx, 14, 1.6, 9, 3.4, 1.2);
  ctx.fill();
  ctx.fillStyle = METAL;
  roundedRect(ctx, 21.5, 0.9, 2.6, 4.8, 0.9);
  ctx.fill();
  if (pose.lightOn) {
    const lens = ctx.createRadialGradient(24.4, 3.3, 0, 24.4, 3.3, 5);
    lens.addColorStop(0, 'rgba(255,245,210,1)');
    lens.addColorStop(1, 'rgba(255,220,150,0)');
    ctx.fillStyle = lens;
    ctx.beginPath();
    ctx.arc(24.4, 3.3, 5, 0, Math.PI * 2);
    ctx.fill();
  }

  // Head: ears, face peeking out at the front, hair on top.
  ctx.fillStyle = SKIN_SHADE;
  for (const side of [-1, 1]) {
    ctx.beginPath();
    ctx.ellipse(0.8, side * 5.7, 1.5, 1.2, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.fillStyle = SKIN;
  ctx.beginPath();
  ctx.ellipse(3.2, 0, 3.6, 4.6, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = SKIN_SHADE;
  ctx.beginPath();
  ctx.ellipse(6.4, 0, 1.1, 1.3, 0, 0, Math.PI * 2); // nose
  ctx.fill();
  const hair = ctx.createRadialGradient(0.5, -1.5, 0.5, -0.5, 0, 6.4);
  hair.addColorStop(0, HAIR_LIGHT);
  hair.addColorStop(1, HAIR);
  ctx.fillStyle = hair;
  ctx.beginPath();
  ctx.ellipse(-0.6, 0, 5.6, 5.5, 0, 0, Math.PI * 2);
  ctx.fill();
  // A few strands for texture.
  ctx.strokeStyle = 'rgba(255,255,255,0.08)';
  ctx.lineWidth = 0.6;
  for (let i = -2; i <= 2; i++) {
    ctx.beginPath();
    ctx.moveTo(3, i * 1.6);
    ctx.quadraticCurveTo(-1, i * 2.2, -5, i * 1.4);
    ctx.stroke();
  }

  ctx.restore();
}

function roundedRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/** A left or right boot print. */
export function drawFootprint(ctx: CanvasRenderingContext2D, pos: Vec, angle: number, alpha: number, wet = 0): void {
  ctx.save();
  ctx.translate(pos.x, pos.y);
  ctx.rotate(angle);
  ctx.fillStyle = `rgba(0,0,0,${alpha * (1 + wet * 0.6)})`;
  ctx.beginPath();
  ctx.ellipse(1.2, 0, 3.4, 2.1, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.ellipse(-3.2, 0, 1.7, 1.6, 0, 0, Math.PI * 2);
  ctx.fill();
  if (wet > 0) {
    // A thin film of water catches the light.
    ctx.fillStyle = `rgba(170,200,240,${alpha * wet * 0.9})`;
    ctx.beginPath();
    ctx.ellipse(1.8, -0.6, 1.6, 0.8, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}
