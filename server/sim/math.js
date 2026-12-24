// Right-handed 3D vector & quaternion math matching Three.js convention:
// +X = right wing, +Y = up, -Z = nose forward.
// Body-frame angular velocity (omega):
//   omega.x > 0 => pitch UP   (nose -Z rotates toward +Y)
//   omega.y > 0 => yaw LEFT   (nose -Z rotates toward -X)
//   omega.z < 0 => roll RIGHT (right wing +X rotates toward -Y)

export const Vec3 = {
  create(x = 0, y = 0, z = 0) {
    return { x, y, z };
  },
  clone(a) {
    return { x: a.x, y: a.y, z: a.z };
  },
  add(a, b) {
    return { x: a.x + b.x, y: a.y + b.y, z: a.z + b.z };
  },
  sub(a, b) {
    return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z };
  },
  scale(a, s) {
    return { x: a.x * s, y: a.y * s, z: a.z * s };
  },
  addScaled(a, b, s) {
    return { x: a.x + b.x * s, y: a.y + b.y * s, z: a.z + b.z * s };
  },
  dot(a, b) {
    return a.x * b.x + a.y * b.y + a.z * b.z;
  },
  cross(a, b) {
    return {
      x: a.y * b.z - a.z * b.y,
      y: a.z * b.x - a.x * b.z,
      z: a.x * b.y - a.y * b.x,
    };
  },
  lengthSq(a) {
    return a.x * a.x + a.y * a.y + a.z * a.z;
  },
  length(a) {
    return Math.sqrt(a.x * a.x + a.y * a.y + a.z * a.z);
  },
  distance(a, b) {
    const dx = a.x - b.x;
    const dy = a.y - b.y;
    const dz = a.z - b.z;
    return Math.sqrt(dx * dx + dy * dy + dz * dz);
  },
  normalize(a) {
    const len = Math.sqrt(a.x * a.x + a.y * a.y + a.z * a.z);
    if (len < 1e-8) return { x: 0, y: 0, z: 0 };
    return { x: a.x / len, y: a.y / len, z: a.z / len };
  },
};

export const Quat = {
  identity() {
    return { x: 0, y: 0, z: 0, w: 1 };
  },
  clone(q) {
    return { x: q.x, y: q.y, z: q.z, w: q.w };
  },
  fromAxisAngle(axis, angle) {
    const half = angle * 0.5;
    const s = Math.sin(half);
    const n = Vec3.normalize(axis);
    return { x: n.x * s, y: n.y * s, z: n.z * s, w: Math.cos(half) };
  },
  multiply(a, b) {
    return {
      w: a.w * b.w - a.x * b.x - a.y * b.y - a.z * b.z,
      x: a.w * b.x + a.x * b.w + a.y * b.z - a.z * b.y,
      y: a.w * b.y - a.x * b.z + a.y * b.w + a.z * b.x,
      z: a.w * b.z + a.x * b.y - a.y * b.x + a.z * b.w,
    };
  },
  normalize(q) {
    const len = Math.sqrt(q.x * q.x + q.y * q.y + q.z * q.z + q.w * q.w);
    if (len < 1e-8) return { x: 0, y: 0, z: 0, w: 1 };
    return { x: q.x / len, y: q.y / len, z: q.z / len, w: q.w / len };
  },
  conjugate(q) {
    return { x: -q.x, y: -q.y, z: -q.z, w: q.w };
  },
  rotateVec(v, q) {
    // v' = v + 2*w*(q_xyz x v) + 2*(q_xyz x (q_xyz x v))
    const tx = 2 * (q.y * v.z - q.z * v.y);
    const ty = 2 * (q.z * v.x - q.x * v.z);
    const tz = 2 * (q.x * v.y - q.y * v.x);
    return {
      x: v.x + q.w * tx + (q.y * tz - q.z * ty),
      y: v.y + q.w * ty + (q.z * tx - q.x * tz),
      z: v.z + q.w * tz + (q.x * ty - q.y * tx),
    };
  },
  inverseRotateVec(v, q) {
    return Quat.rotateVec(v, Quat.conjugate(q));
  },
  /**
   * Integrate body-frame angular velocity omega (rad/s) over dt seconds:
   * q_new = q * deltaQ(omega * dt)
   */
  integrateAngularVelocity(q, omega, dt) {
    const ox = omega.x * dt;
    const oy = omega.y * dt;
    const oz = omega.z * dt;
    const angle = Math.sqrt(ox * ox + oy * oy + oz * oz);
    if (angle < 1e-9) return q;
    const half = angle * 0.5;
    const s = Math.sin(half) / angle;
    const dq = { x: ox * s, y: oy * s, z: oz * s, w: Math.cos(half) };
    return Quat.normalize(Quat.multiply(q, dq));
  },
  toEulerYawPitchRoll(q) {
    const forward = Quat.rotateVec({ x: 0, y: 0, z: -1 }, q);
    const right = Quat.rotateVec({ x: 1, y: 0, z: 0 }, q);
    const up = Quat.rotateVec({ x: 0, y: 1, z: 0 }, q);
    // Heading in compass degrees: 0 = North (-Z), 90 = East (+X)
    const yaw = Math.atan2(forward.x, -forward.z);
    const pitch = Math.asin(clamp(forward.y, -1, 1));
    const roll = Math.atan2(-right.y, up.y);
    return { yaw, pitch, roll };
  },
};

export function clamp(value, min, max) {
  return value < min ? min : value > max ? max : value;
}

export function lerp(a, b, t) {
  return a + (b - a) * t;
}

export function moveToward(current, target, maxDelta) {
  if (Math.abs(target - current) <= maxDelta) return target;
  return current + Math.sign(target - current) * maxDelta;
}

/**
 * Shortest distance squared from point P to line segment AB.
 * Returns { distSq, t } where t is in [0, 1].
 */
export function pointToSegmentDistanceSq(p, a, b) {
  const abx = b.x - a.x;
  const aby = b.y - a.y;
  const abz = b.z - a.z;
  const lenSq = abx * abx + aby * aby + abz * abz;
  if (lenSq < 1e-8) {
    const dx = p.x - a.x;
    const dy = p.y - a.y;
    const dz = p.z - a.z;
    return { distSq: dx * dx + dy * dy + dz * dz, t: 0 };
  }
  const apx = p.x - a.x;
  const apy = p.y - a.y;
  const apz = p.z - a.z;
  const t = clamp((apx * abx + apy * aby + apz * abz) / lenSq, 0, 1);
  const cx = a.x + abx * t;
  const cy = a.y + aby * t;
  const cz = a.z + abz * t;
  const dx = p.x - cx;
  const dy = p.y - cy;
  const dz = p.z - cz;
  return { distSq: dx * dx + dy * dy + dz * dz, t };
}
