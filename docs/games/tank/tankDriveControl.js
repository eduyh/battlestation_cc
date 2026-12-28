// Pure drive-mode, cruise-gear (Option B), and LT optics press-cycle helpers for BATTLE STATION : TANK
import { wrapAngle } from './TankWorld.js';

function clamp(v, lo = -1, hi = 1) {
  return Math.max(lo, Math.min(hi, v));
}

/**
 * Compute normalized tank drivetrain input from raw stick/keyboard values and bumpers.
 * Supports:
 * - LB + RB simultaneous hold: emergency brake + Neutral
 * - LB / RB hold: direct hull turn (zero-speed pivot turn / armor angling, even in Follow Drive ON)
 * - Cruise Gear (gearNotch !== 0, Option B): left-stick X steers without dropping gear;
 *   strong opposite Y pull cancels cruise gear to N and brakes
 * - Follow Drive ON (gearNotch === 0): camera-relative heading alignment with auto-reverse
 *   (no 180° flip within ±55° of rear) and zero-speed pivot turn bias for large errors
 * - Classic Tank Drive (followDrive === false, gearNotch === 0): direct Y throttle / X steer
 */
export function computeTankDriveInput({
  rawX = 0,
  rawY = 0,
  followDrive = false,
  camYaw = 0,
  hullYaw = 0,
  speed = 0,
  gearNotch = 0,
  lbHeld = false,
  rbHeld = false,
  maxSteer = 1,
} = {}) {
  const steerLim = clamp(maxSteer, 0.05, 1);

  // Priority 1: LB + RB simultaneous hold -> emergency brake + Neutral
  if (lbHeld && rbHeld) {
    return { throttle: 0, steer: 0, gearNeutral: true, brake: true };
  }

  // Priority 2: LB or RB hold -> direct hull turn (overrides Follow Drive for pivot / angling)
  if (lbHeld || rbHeld) {
    const steer = (rbHeld ? 1 : 0) - (lbHeld ? 1 : 0);
    const throttle = gearNotch !== 0 ? 0 : (Math.abs(rawY) >= 0.15 ? clamp(rawY, -1, 1) : 0);
    return { throttle, steer, gearNeutral: false, brake: false };
  }

  // Priority 3: Cruise Gear active (Option B, applies in BOTH Follow Drive ON & OFF)
  if (gearNotch !== 0) {
    if (Math.sign(rawY) !== Math.sign(gearNotch) && Math.abs(rawY) >= 0.80 && Math.abs(rawX) < 0.55) {
      return { throttle: 0, steer: 0, gearNeutral: true, brake: true };
    }
    return { throttle: 0, steer: clamp(rawX, -steerLim, steerLim), gearNeutral: false, brake: false };
  }

  // Priority 4: Follow Drive ON (camera-relative, Gear N)
  if (followDrive) {
    const mag = Math.min(1, Math.hypot(rawX, rawY));
    if (mag < 0.12) {
      return { throttle: 0, steer: 0, gearNeutral: false, brake: false };
    }
    const desiredHeading = wrapAngle(camYaw - Math.atan2(rawX, rawY));
    const err = wrapAngle(desiredHeading - hullYaw);
    const absErr = Math.abs(err);

    // Auto-reverse without 180° flip when desired heading is behind hull (|err| > 125°)
    if (absErr > (125 * Math.PI) / 180) {
      const revErr = wrapAngle(err - Math.PI);
      const steer = clamp(-revErr / 0.55, -steerLim, steerLim);
      const throttle = -mag * Math.max(0.35, Math.cos(revErr));
      return { throttle, steer, gearNeutral: false, brake: false };
    }

    const steer = clamp(-err / 0.55, -steerLim, steerLim);
    const throttle = (absErr > 0.95 && Math.abs(speed) < 0.6)
      ? 0
      : mag * Math.max(0.20, Math.cos(err));
    return { throttle, steer, gearNeutral: false, brake: false };
  }

  // Priority 5: Classic Tank Drive (Gear N)
  return { throttle: clamp(rawY, -1, 1), steer: clamp(rawX, -1, 1), gearNeutral: false, brake: false };
}

/**
 * Resolve Gear Up (+1) / Gear Down (-1) button action.
 * In Follow Drive ON, pressing the opposite direction while moving or in opposing gear
 * triggers an emergency brake + Neutral instead of stepping one notch.
 */
export function resolveGearStepAction({
  dir = 0,
  followDrive = false,
  speed = 0,
  gearNotch = 0,
} = {}) {
  if (followDrive) {
    if (dir < 0 && (speed > 0.4 || gearNotch > 0)) return 'emergency_brake';
    if (dir > 0 && (speed < -0.4 || gearNotch < 0)) return 'emergency_brake';
  }
  return dir > 0 ? 'step_up' : 'step_down';
}

/**
 * Handle edge-triggered gamepad LT press to cycle optics/magnification/binoculars.
 */
export function stepPadLtPress({
  viewMode = 'external',
  allowExternalView = true,
  hatchOpen = false,
  commanderInjured = false,
  mags = [2.5, 5.0],
  padLtGunnerActive = false,
  padBinoToggle = false,
  scopeMagIdx = 0,
} = {}) {
  const magList = Array.isArray(mags) && mags.length > 0 ? mags : [2.5, 5.0];

  if (viewMode === 'external' && allowExternalView) {
    if (!padLtGunnerActive) {
      return { padLtGunnerActive: true, padBinoToggle: false, scopeMagIdx: 0, toast: null };
    }
    if (magList.length > 1 && scopeMagIdx < magList.length - 1) {
      return { padLtGunnerActive: true, padBinoToggle: false, scopeMagIdx: scopeMagIdx + 1, toast: null };
    }
    return { padLtGunnerActive: false, padBinoToggle: false, scopeMagIdx: 0, toast: null };
  }

  if (viewMode === 'gunner') {
    if (magList.length > 1) {
      return { padLtGunnerActive, padBinoToggle: false, scopeMagIdx: (scopeMagIdx + 1) % magList.length, toast: null };
    }
    return { padLtGunnerActive, padBinoToggle: false, scopeMagIdx: 0, toast: `倍率 ${magList[0].toFixed(1)}x（固定）` };
  }

  if (viewMode === 'commander') {
    if (hatchOpen && !commanderInjured) {
      return { padLtGunnerActive: false, padBinoToggle: !padBinoToggle, scopeMagIdx, toast: null };
    }
    return { padLtGunnerActive: false, padBinoToggle: false, scopeMagIdx, toast: 'ハッチ閉鎖中（H / 十字↓で開放）' };
  }

  return { padLtGunnerActive, padBinoToggle, scopeMagIdx, toast: null };
}
