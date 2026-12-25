import * as THREE from 'three';
import { getAircraftSpec } from '../shared/aircraftTypes.js';

const PANEL_W = 1024;
const PANEL_H = 512;

function clamp(v, min, max) {
  return v < min ? min : v > max ? max : v;
}

function drawBezel(ctx, cx, cy, r) {
  // Outer metal ring
  ctx.save();
  const grad = ctx.createRadialGradient(cx - r * 0.25, cy - r * 0.25, r * 0.88, cx, cy, r * 1.14);
  grad.addColorStop(0, '#5a6066');
  grad.addColorStop(0.6, '#23272b');
  grad.addColorStop(1, '#0e1012');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(cx, cy, r * 1.11, 0, Math.PI * 2);
  ctx.fill();

  // Four corner mounting screws
  ctx.fillStyle = '#4c5258';
  for (let i = 0; i < 4; i++) {
    const a = Math.PI * 0.25 + (i * Math.PI) / 2;
    const sx = cx + Math.cos(a) * r * 1.07;
    const sy = cy + Math.sin(a) * r * 1.07;
    ctx.beginPath();
    ctx.arc(sx, sy, 4, 0, Math.PI * 2);
    ctx.fill();
  }

  // Dial face
  ctx.fillStyle = '#111417';
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fill();

  // Inner bezel drop-shadow vignette for depth
  const innerShadow = ctx.createRadialGradient(cx, cy, r * 0.65, cx, cy, r);
  innerShadow.addColorStop(0, 'rgba(0,0,0,0)');
  innerShadow.addColorStop(1, 'rgba(0,0,0,0.48)');
  ctx.fillStyle = innerShadow;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawGlassHighlight(ctx, cx, cy, r) {
  // Subtle diagonal glass specular reflection over instrument face
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, r - 2, 0, Math.PI * 2);
  ctx.clip();
  const grad = ctx.createLinearGradient(cx - r, cy - r, cx + r * 0.8, cy + r * 0.8);
  grad.addColorStop(0, 'rgba(255,255,255,0.09)');
  grad.addColorStop(0.32, 'rgba(255,255,255,0.03)');
  grad.addColorStop(0.35, 'rgba(255,255,255,0.0)');
  grad.addColorStop(1, 'rgba(255,255,255,0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(cx - r, cy - r, r * 2, r * 2);
  ctx.restore();
}

function drawNeedle(ctx, cx, cy, angleRad, length, tail = 14, width = 3.5, color = '#f4f0e1') {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(angleRad);
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(0, -length);
  ctx.lineTo(width * 0.55, 0);
  ctx.lineTo(width * 0.4, tail);
  ctx.lineTo(-width * 0.4, tail);
  ctx.lineTo(-width * 0.55, 0);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#2d3236';
  ctx.beginPath();
  ctx.arc(0, 0, 7, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawArcTicks(ctx, cx, cy, r, startAngle, endAngle, steps, majorEvery, labelFn, labelR) {
  ctx.save();
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const a = startAngle + (endAngle - startAngle) * t;
    const isMajor = i % majorEvery === 0;
    const cos = Math.sin(a);
    const sin = -Math.cos(a);
    const inner = r - (isMajor ? 14 : 8);
    ctx.strokeStyle = isMajor ? '#ece8d8' : '#9aa09a';
    ctx.lineWidth = isMajor ? 2.6 : 1.4;
    ctx.beginPath();
    ctx.moveTo(cx + cos * inner, cy + sin * inner);
    ctx.lineTo(cx + cos * (r - 2), cy + sin * (r - 2));
    ctx.stroke();

    if (isMajor && labelFn) {
      const txt = labelFn(i, t);
      if (txt !== null && txt !== '') {
        ctx.fillStyle = '#e7e2d1';
        ctx.font = 'bold 14px monospace';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(txt, cx + cos * labelR, cy + sin * labelR);
      }
    }
  }
  ctx.restore();
}

function drawGaugeLabel(ctx, cx, cy, topText, subText) {
  ctx.save();
  ctx.textAlign = 'center';
  ctx.fillStyle = '#cfd6c6';
  ctx.font = 'bold 12px monospace';
  if (topText) ctx.fillText(topText, cx, cy - 26);
  ctx.fillStyle = '#9aa596';
  ctx.font = '11px monospace';
  if (subText) ctx.fillText(subText, cx, cy + 32);
  ctx.restore();
}

function drawColorArc(ctx, cx, cy, r, startAngle, endAngle, color, width = 6) {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  // Convert 0=up clockwise angles to canvas 0=right clockwise angles
  ctx.beginPath();
  ctx.arc(cx, cy, r, startAngle - Math.PI / 2, endAngle - Math.PI / 2);
  ctx.stroke();
  ctx.restore();
}

const COCKPIT_THEMES = {
  mustang: {
    interiorHex: 0x3d4c34, // USAAF zinc chromate green
    frameHex: 0x1e2226,
    panelBg: '#171b1f',
    subBg: '#20252b',
    labelColor: '#cfd6c6',
    needleColor: '#f7f2dc',
    bezelRings: null,
    stickStyle: 'standard',
    sightStyle: 'k14',
    labels: { asi: 'AIRSPEED', alt: 'ALT', vsi: 'CLIMB', rpm: 'RPM', oil: 'OIL', g: 'ACCEL' },
    hasWepLamp: true,
    canopyStyle: 'bubble',
    upperHoodLip: false,
  },
  zero: {
    interiorHex: 0x4c5c46, // Mitsubishi cockpit grey-green
    floorHex: 0x2c585c,    // Aotake metallic teal interior bay
    frameHex: 0x222923,
    panelBg: '#0c0f0d',
    subBg: '#1a201b',
    labelColor: '#e8dfc4',
    needleColor: '#efe3ba',
    bezelRings: null,
    stickStyle: 'standard',
    sightStyle: 'type98',
    labels: { asi: '速度', alt: '高度', vsi: '昇降', rpm: '回転', oil: '油温', g: '過重' },
    hasWepLamp: false,
    canopyStyle: 'greenhouse',
    upperHoodLip: false,
  },
  spitfire: {
    interiorHex: 0x5a6c5d, // RAF cockpit grey-green
    frameHex: 0x232a24,
    panelBg: '#151917',
    subBg: '#212724',
    labelColor: '#dfd9c4',
    needleColor: '#eae4cf',
    bezelRings: null,
    stickStyle: 'spade', // iconic Spitfire ring spade grip!
    sightStyle: 'mk2',
    labels: { asi: 'AIRSPEED', alt: 'ALTITUDE', vsi: 'CLIMB', rpm: 'RPM', oil: 'OIL', g: 'G' },
    hasWepLamp: true,
    canopyStyle: 'malcolm',
    upperHoodLip: false,
  },
  fw190: {
    interiorHex: 0x2c333c, // Luftwaffe RLM 66 dark blue-grey
    frameHex: 0x21272e,
    panelBg: '#1d232a',
    subBg: '#283039',
    labelColor: '#e2e6e9',
    needleColor: '#f2da46', // Luftwaffe yellow instrument needles
    bezelRings: { asi: '#e0b83a', alt: '#e6eaee', oil: '#b0713b' }, // Luftwaffe color-coded gauge rings
    stickStyle: 'standard',
    sightStyle: 'revi16b',
    labels: { asi: 'FAHRT', alt: 'HÖHE', vsi: 'STEIG', rpm: 'U/MIN', oil: 'ÖL', g: 'G' },
    hasWepLamp: true,
    canopyStyle: 'angular',
    upperHoodLip: true,
  },
  bf109: {
    interiorHex: 0x2a3139, // Luftwaffe RLM 66 dark blue-grey
    frameHex: 0x1f252c,
    panelBg: '#1c2228',
    subBg: '#272f37',
    labelColor: '#e2e6e9',
    needleColor: '#f2da46',
    bezelRings: { asi: '#e0b83a', alt: '#e6eaee', oil: '#b0713b' },
    stickStyle: 'standard',
    sightStyle: 'revi16b',
    labels: { asi: 'FAHRT', alt: 'HÖHE', vsi: 'STEIG', rpm: 'U/MIN', oil: 'ÖL', g: 'G' },
    hasWepLamp: true,
    canopyStyle: 'erla_haube',
    upperHoodLip: false,
  },
  p38: {
    interiorHex: 0x3b4d38, // USAAF twin-engine cockpit green
    frameHex: 0x1d2320,
    panelBg: '#161b19',
    subBg: '#202624',
    labelColor: '#d7dfd1',
    needleColor: '#f7f3dc',
    bezelRings: null,
    stickStyle: 'yoke', // iconic P-38 control wheel!
    twinThrottle: true,
    gearLayout: 'tricycle',
    sightStyle: 'n3',
    labels: { asi: 'AIRSPEED', alt: 'ALT', vsi: 'CLIMB', rpm: 'L/R RPM', oil: 'OIL', g: 'ACCEL' },
    hasWepLamp: true,
    canopyStyle: 'lightning',
    upperHoodLip: false,
  },
  shinden: {
    interiorHex: 0x3e4b3c, // late-war IJN dark olive cockpit
    floorHex: 0x285256,    // Aotake metallic teal interior bay
    frameHex: 0x202721,
    panelBg: '#101411',
    subBg: '#1c231d',
    labelColor: '#e8e0c5',
    needleColor: '#f4e8c0',
    bezelRings: null,
    stickStyle: 'standard',
    gearLayout: 'tricycle',
    sightStyle: 'type4',
    labels: { asi: '速度', alt: '高度', vsi: '昇降', rpm: '回転', oil: '油温', g: '過重' },
    hasWepLamp: true,
    canopyStyle: 'shinden',
    upperHoodLip: false,
  },
  savoia: {
    interiorHex: 0x5c2c1b, // varnished mahogany wood cockpit
    frameHex: 0x3b2216,
    panelBg: '#462214',
    subBg: '#5a2d1b',
    labelColor: '#f5e8c8',
    needleColor: '#f4d97c',
    bezelRings: null,
    stickStyle: 'standard',
    gearLayout: 'seaplane',
    sightStyle: 'aldis',
    labels: { asi: 'AIRSPEED', alt: 'ALT', vsi: 'CLIMB', rpm: 'RPM', oil: 'OIL', g: 'G' },
    hasWepLamp: false,
    canopyStyle: 'open_savoia',
    upperHoodLip: false,
  },
  curtiss: {
    interiorHex: 0x22324f, // navy-aluminum vintage racer cockpit
    frameHex: 0x1a2230,
    panelBg: '#1c2432',
    subBg: '#273144',
    labelColor: '#ece4c8',
    needleColor: '#f2cc52',
    bezelRings: null,
    stickStyle: 'standard',
    gearLayout: 'seaplane',
    sightStyle: 'aldis',
    labels: { asi: 'AIRSPEED', alt: 'ALT', vsi: 'CLIMB', rpm: 'RPM', oil: 'OIL', g: 'G' },
    hasWepLamp: false,
    canopyStyle: 'open_curtiss',
    upperHoodLip: false,
  },
  me263: {
    interiorHex: 0x2b323b, // Luftwaffe RLM 66 rocket interceptor cockpit
    frameHex: 0x1e242b,
    panelBg: '#192026',
    subBg: '#252d36',
    labelColor: '#e2e6e9',
    needleColor: '#f2da46',
    bezelRings: { asi: '#e0b83a', alt: '#e6eaee', oil: '#d45a3a' },
    stickStyle: 'standard',
    gearLayout: 'tricycle',
    isRocket: true,
    sightStyle: 'revi16b',
    labels: { asi: 'FAHRT', alt: 'HÖHE', vsi: 'STEIG', rpm: 'SCHUB', oil: 'TREIB', g: 'G' },
    hasWepLamp: true,
    canopyStyle: 'komet_bubble',
    upperHoodLip: false,
  },
};

// ==================== MODULAR ANALOG GAUGE HELPERS ====================

function drawASI(ctx, cx, cy, r, airspeedKmh, theme, glassDials, aircraftType = 'mustang') {
  const spec = getAircraftSpec(aircraftType);
  const vStallRed = (spec.vStallLandKmh || 125) + 10;
  const vTakeoff = spec.vTakeoffKmh || 180;
  const vLand = spec.vLandKmh || 155;

  const maxKmh = spec.propulsion === 'rocket' ? 1050 : 700;
  const cautionStart = spec.propulsion === 'rocket' ? 850 : 560;
  const tickStep = spec.propulsion === 'rocket' ? 50 : 25;
  drawBezel(ctx, cx, cy, r);
  if (theme.bezelRings?.asi) drawColorArc(ctx, cx, cy, r * 1.05, 0, Math.PI * 2, theme.bezelRings.asi, 5);
  const aStart = -2.35;
  const aEnd = 2.35;
  const toA = (kmh) => aStart + (aEnd - aStart) * clamp(kmh / maxKmh, 0, 1);
  drawColorArc(ctx, cx, cy, r - 6, toA(0), toA(vStallRed), '#c93c3c', 6);
  drawColorArc(ctx, cx, cy, r - 6, toA(vStallRed), toA(cautionStart), '#3ea862', 6);
  drawColorArc(ctx, cx, cy, r - 6, toA(cautionStart), toA(maxKmh), '#d9a432', 6);
  drawArcTicks(ctx, cx, cy, r - 2, aStart, aEnd, maxKmh / tickStep, spec.propulsion === 'rocket' ? 3 : 4, (i) => String(i * tickStep), r - 25);

  // Takeoff reference marker: cyan-white inward triangle ▲ on outer rim
  {
    const a = toA(vTakeoff);
    const sx = Math.sin(a);
    const sy = -Math.cos(a);
    ctx.save();
    ctx.translate(cx + sx * (r - 1), cy + sy * (r - 1));
    ctx.rotate(a);
    ctx.fillStyle = '#7ceeff';
    ctx.strokeStyle = '#0c161d';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(0, 11);
    ctx.lineTo(-5.5, 0);
    ctx.lineTo(5.5, 0);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  // Landing reference marker: bright green/amber dot ● on outer rim
  {
    const a = toA(vLand);
    const mx = cx + Math.sin(a) * (r - 6);
    const my = cy - Math.cos(a) * (r - 6);
    ctx.save();
    ctx.fillStyle = '#ffe066';
    ctx.strokeStyle = '#0c161d';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.arc(mx, my, 4.8, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  drawGaugeLabel(ctx, cx, cy, theme.labels.asi, 'KM/H');
  // Digital readout window
  const dw = r >= 80 ? 48 : 42;
  ctx.fillStyle = '#090b0d';
  ctx.fillRect(cx - dw / 2, cy + r * 0.44, dw, 18);
  ctx.fillStyle = '#eae2c8';
  ctx.font = `bold ${r >= 80 ? 13 : 11}px monospace`;
  ctx.textAlign = 'center';
  ctx.fillText(String(Math.round(airspeedKmh)), cx, cy + r * 0.44 + 13);
  drawNeedle(ctx, cx, cy, toA(airspeedKmh), r - 16, 14, 3.8, theme.needleColor);
  glassDials.push([cx, cy, r]);
}

function drawAI(ctx, cx, cy, r, pitchDeg, rollDeg, glassDials) {
  drawBezel(ctx, cx, cy, r);
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, r - 4, 0, Math.PI * 2);
  ctx.clip();

  ctx.translate(cx, cy);
  ctx.rotate((-rollDeg * Math.PI) / 180);
  const pitchScale = r * 0.022;
  const pitchPx = clamp(pitchDeg, -45, 45) * pitchScale;
  ctx.translate(0, pitchPx);

  ctx.fillStyle = '#2b6cb0';
  ctx.fillRect(-r * 1.8, -r * 2.2, r * 3.6, r * 2.2);
  ctx.fillStyle = '#6f4e32';
  ctx.fillRect(-r * 1.8, 0, r * 3.6, r * 2.2);
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(-r * 1.5, 0);
  ctx.lineTo(r * 1.5, 0);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(255,255,255,0.8)';
  ctx.fillStyle = '#ffffff';
  ctx.font = '10px monospace';
  ctx.textAlign = 'left';
  for (let deg = -30; deg <= 30; deg += 10) {
    if (deg === 0) continue;
    const py = -deg * pitchScale;
    const hw = deg % 20 === 0 ? r * 0.32 : r * 0.18;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(-hw, py);
    ctx.lineTo(hw, py);
    ctx.stroke();
    if (deg % 20 === 0) {
      ctx.fillText(String(Math.abs(deg)), hw + 4, py + 4);
    }
  }
  ctx.restore();

  drawArcTicks(ctx, cx, cy, r - 4, -Math.PI / 3, Math.PI / 3, 6, 3, null, 0);
  const wingOuter = r * 0.48;
  const wingInner = r * 0.15;
  ctx.save();
  ctx.strokeStyle = '#ffbe3d';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(cx - wingOuter, cy);
  ctx.lineTo(cx - wingInner, cy);
  ctx.lineTo(cx - wingInner, cy + 8);
  ctx.moveTo(cx + wingOuter, cy);
  ctx.lineTo(cx + wingInner, cy);
  ctx.lineTo(cx + wingInner, cy + 8);
  ctx.stroke();
  ctx.fillStyle = '#ffbe3d';
  ctx.beginPath();
  ctx.arc(cx, cy, 3.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
  glassDials.push([cx, cy, r]);
}

function drawALT(ctx, cx, cy, r, altM, theme, glassDials) {
  drawBezel(ctx, cx, cy, r);
  if (theme.bezelRings?.alt) drawColorArc(ctx, cx, cy, r * 1.05, 0, Math.PI * 2, theme.bezelRings.alt, 4);
  drawArcTicks(ctx, cx, cy, r - 2, 0, Math.PI * 2, 50, 5, (i) => (i === 50 ? '' : String(i / 5)), r - 24);
  drawGaugeLabel(ctx, cx, cy, theme.labels.alt, 'M ×100');
  const dw = r >= 80 ? 56 : 48;
  ctx.fillStyle = '#090b0d';
  ctx.fillRect(cx - dw / 2, cy + r * 0.44, dw, 18);
  ctx.fillStyle = '#eae2c8';
  ctx.font = `bold ${r >= 80 ? 13 : 11}px monospace`;
  ctx.textAlign = 'center';
  ctx.fillText(String(Math.round(altM)), cx, cy + r * 0.44 + 13);
  const shortA = ((altM / 1000) % 10) * (Math.PI * 2 / 10);
  const longA = ((altM / 100) % 10) * (Math.PI * 2 / 10);
  drawNeedle(ctx, cx, cy, shortA, r * 0.52, 12, 5.5, '#cfd6d0');
  drawNeedle(ctx, cx, cy, longA, r - 16, 14, 3.4, theme.needleColor);
  glassDials.push([cx, cy, r]);
}

function drawVSI(ctx, cx, cy, r, climbRate, theme, glassDials) {
  drawBezel(ctx, cx, cy, r);
  const aStart = -Math.PI * 1.3;
  const aEnd = Math.PI * 0.3;
  drawArcTicks(ctx, cx, cy, r - 2, aStart, aEnd, 12, 2, (i) => String(-30 + i * 5), r - 24);
  drawGaugeLabel(ctx, cx, cy, theme.labels.vsi, 'M/S');
  const vNorm = clamp((climbRate + 30) / 60, 0, 1);
  const needleA = aStart + (aEnd - aStart) * vNorm;
  drawNeedle(ctx, cx, cy, needleA, r - 16, 13, 3.4, theme.needleColor);
  glassDials.push([cx, cy, r]);
}

function drawHDG(ctx, cx, cy, r, headingDeg, glassDials) {
  drawBezel(ctx, cx, cy, r);
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate((-headingDeg * Math.PI) / 180);
  const dirs = ['N', '3', '6', 'E', '12', '15', 'S', '21', '24', 'W', '30', '33'];
  for (let i = 0; i < 36; i++) {
    const a = (i * Math.PI * 2) / 36;
    const sx = Math.sin(a), sy = -Math.cos(a);
    const major = i % 3 === 0;
    ctx.strokeStyle = major ? '#f0ecdc' : '#8b918c';
    ctx.lineWidth = major ? 2.2 : 1.2;
    ctx.beginPath();
    ctx.moveTo(sx * (r - (major ? 12 : 7)), sy * (r - (major ? 12 : 7)));
    ctx.lineTo(sx * (r - 2), sy * (r - 2));
    ctx.stroke();
    if (major) {
      ctx.fillStyle = i === 0 ? '#ff9d3b' : '#f0ecdc';
      ctx.font = `bold ${r >= 68 ? 12 : 10}px monospace`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(dirs[i / 3], sx * (r - 22), sy * (r - 22));
    }
  }
  ctx.restore();
  ctx.fillStyle = '#ff9d3b';
  ctx.beginPath();
  ctx.moveTo(cx, cy - r + 14);
  ctx.lineTo(cx - 7, cy - r + 2);
  ctx.lineTo(cx + 7, cy - r + 2);
  ctx.closePath();
  ctx.fill();
  glassDials.push([cx, cy, r]);
}

function drawSlip(ctx, cx, cy, r, betaDeg, glassDials) {
  drawBezel(ctx, cx, cy, r);
  const wingW = r * 0.47;
  ctx.strokeStyle = '#eae5d0';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(cx - wingW, cy - r * 0.18);
  ctx.lineTo(cx + wingW, cy - r * 0.18);
  ctx.moveTo(cx, cy - r * 0.42);
  ctx.lineTo(cx, cy - r * 0.18);
  ctx.stroke();

  const tubeW = r * 1.22;
  const tubeY = cy + r * 0.18;
  ctx.fillStyle = '#d4d8cf';
  ctx.fillRect(cx - tubeW / 2, tubeY, tubeW, 16);
  ctx.strokeStyle = '#1b1f23';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(cx - 9, tubeY);
  ctx.lineTo(cx - 9, tubeY + 16);
  ctx.moveTo(cx + 9, tubeY);
  ctx.lineTo(cx + 9, tubeY + 16);
  ctx.stroke();
  const maxSlide = tubeW / 2 - 8;
  const ballX = cx + clamp(betaDeg * 2.4, -maxSlide, maxSlide);
  ctx.fillStyle = '#111417';
  ctx.beginPath();
  ctx.arc(ballX, tubeY + 8, 6.2, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#aeb6ab';
  ctx.font = 'bold 11px monospace';
  ctx.textAlign = 'center';
  ctx.fillText('SLIP', cx, tubeY + 32);
  glassDials.push([cx, cy, r]);
}

function drawRPM(ctx, cx, cy, r, rpm, theme, glassDials) {
  drawBezel(ctx, cx, cy, r);
  const aStart = -2.25;
  const aEnd = 2.25;
  const toA = (v) => aStart + (aEnd - aStart) * clamp(v / 3500, 0, 1);
  drawColorArc(ctx, cx, cy, r - 5, toA(2800), toA(3500), '#d94545', 5);
  drawArcTicks(ctx, cx, cy, r - 2, aStart, aEnd, 14, 2, (i) => String(i * 2.5), r - 21);
  drawGaugeLabel(ctx, cx, cy, theme.labels.rpm, '×100');
  drawNeedle(ctx, cx, cy, toA(rpm), r - 14, 12, 3.2, theme.needleColor);
  glassDials.push([cx, cy, r]);
}

function drawOIL(ctx, cx, cy, r, temp, theme, glassDials) {
  drawBezel(ctx, cx, cy, r);
  if (theme.bezelRings?.oil) drawColorArc(ctx, cx, cy, r * 1.05, 0, Math.PI * 2, theme.bezelRings.oil, 4);
  const aStart = -2.1;
  const aEnd = 2.1;
  const toA = (v) => aStart + (aEnd - aStart) * clamp((v - 40) / 90, 0, 1);
  drawColorArc(ctx, cx, cy, r - 5, toA(40), toA(102), '#3ea862', 5);
  drawColorArc(ctx, cx, cy, r - 5, toA(102), toA(118), '#e5b23c', 5);
  drawColorArc(ctx, cx, cy, r - 5, toA(118), toA(130), '#d94545', 5);
  drawArcTicks(ctx, cx, cy, r - 2, aStart, aEnd, 9, 3, (i) => String(40 + i * 10), r - 21);
  drawGaugeLabel(ctx, cx, cy, theme.labels.oil, '°C');
  drawNeedle(ctx, cx, cy, toA(temp), r - 14, 12, 3.2, theme.needleColor);
  glassDials.push([cx, cy, r]);
}

function drawGMeter(ctx, cx, cy, r, gLoad, theme, glassDials) {
  drawBezel(ctx, cx, cy, r);
  const aStart = -2.2;
  const aEnd = 2.2;
  const toA = (v) => aStart + (aEnd - aStart) * clamp((v + 4) / 14, 0, 1);
  drawColorArc(ctx, cx, cy, r - 5, toA(5.5), toA(10), '#d94545', 5);
  drawColorArc(ctx, cx, cy, r - 5, toA(-4), toA(-2.2), '#d94545', 5);
  drawArcTicks(ctx, cx, cy, r - 2, aStart, aEnd, 14, 2, (i) => String(-4 + i), r - 19);
  drawGaugeLabel(ctx, cx, cy, theme.labels.g, 'G');
  drawNeedle(ctx, cx, cy, toA(gLoad), r - 13, 11, 3.2, '#ffbe3d');
  glassDials.push([cx, cy, r]);
}

function drawRocketThrust(ctx, cx, cy, r, throttle, theme, glassDials) {
  drawBezel(ctx, cx, cy, r);
  const aStart = -2.25;
  const aEnd = 2.25;
  const pct = clamp((throttle || 0) * 100, 0, 130);
  const toA = (v) => aStart + (aEnd - aStart) * clamp(v / 130, 0, 1);
  drawColorArc(ctx, cx, cy, r - 5, toA(0), toA(100), '#3ea862', 5);
  drawColorArc(ctx, cx, cy, r - 5, toA(100), toA(130), '#ffae34', 5);
  drawArcTicks(ctx, cx, cy, r - 2, aStart, aEnd, 13, 2, (i) => String(i * 10), r - 22);
  drawGaugeLabel(ctx, cx, cy, theme.labels.rpm, '%');
  drawNeedle(ctx, cx, cy, toA(pct), r - 14, 12, 3.2, theme.needleColor);
  glassDials.push([cx, cy, r]);
}

function drawRocketFuel(ctx, cx, cy, r, fuel, fuelMax, theme, glassDials) {
  drawBezel(ctx, cx, cy, r);
  if (theme.bezelRings?.oil) drawColorArc(ctx, cx, cy, r * 1.05, 0, Math.PI * 2, theme.bezelRings.oil, 4);
  const aStart = -2.15;
  const aEnd = 2.15;
  const pct = fuelMax > 0 ? clamp((fuel / fuelMax) * 100, 0, 100) : 0;
  const toA = (v) => aStart + (aEnd - aStart) * clamp(v / 100, 0, 1);
  drawColorArc(ctx, cx, cy, r - 5, toA(0), toA(20), '#d94545', 6);
  drawColorArc(ctx, cx, cy, r - 5, toA(20), toA(100), '#3ea862', 5);
  drawArcTicks(ctx, cx, cy, r - 2, aStart, aEnd, 10, 2, (i) => String(i * 10), r - 21);
  drawGaugeLabel(ctx, cx, cy, theme.labels.oil, '%');
  drawNeedle(ctx, cx, cy, toA(pct), r - 14, 12, 3.2, pct < 20 ? '#ff5c5c' : theme.needleColor);
  glassDials.push([cx, cy, r]);
}

function drawStatusBlock(ctx, sx, sy, state, theme) {
  const ammo = state?.weapons?.[0]?.ammo ?? 0;
  const hp = state?.hp ?? 100;
  const stall = (state?.stallFactor || 0) > 0.15;
  const overheat = Boolean(state?.overheated);
  const engineHot = Boolean(state?.engineHot);
  const wep = theme.hasWepLamp && (state?.throttle || 0) > 1.005 && !state?.wepEmpty;
  const engDmg = Boolean(state?.engineDamaged);
  const gearPos = state?.gearPos ?? 0;
  const gearTarget = state?.gearTarget ?? 0;
  const flapStage = state?.flapStage ?? 0;
  const braking = Boolean(state?.braking);
  const gearInTransit = Math.abs(gearPos - gearTarget) > 0.03;

  // Ammo drum
  ctx.fillStyle = '#0a0d10';
  ctx.fillRect(sx, sy, 74, 40);
  ctx.strokeStyle = '#535961';
  ctx.lineWidth = 2;
  ctx.strokeRect(sx, sy, 74, 40);
  ctx.fillStyle = '#aeb6ab';
  ctx.font = 'bold 9px monospace';
  ctx.textAlign = 'center';
  ctx.fillText('AMMO', sx + 37, sy + 12);
  ctx.fillStyle = ammo < 120 ? '#ff6b57' : '#f4eed9';
  ctx.font = 'bold 17px monospace';
  ctx.fillText(String(ammo).padStart(3, '0'), sx + 37, sy + 33);

  // Gear indicator (SEA / FLOAT badge for seaplanes, 3-green L N/T R for wheeled aircraft)
  ctx.fillStyle = '#0a0d10';
  ctx.fillRect(sx, sy + 46, 74, 28);
  ctx.strokeRect(sx, sy + 46, 74, 28);
  if (theme.gearLayout === 'seaplane') {
    ctx.fillStyle = state?.onWater ? '#38e8ff' : '#2a8fa8';
    ctx.font = 'bold 10px monospace';
    ctx.fillText(state?.onWater ? 'ON WATER' : 'SEAPLANE', sx + 37, sy + 64);
  } else {
    const blinkOn = Math.floor(performance.now() / 160) % 2 === 0;
    const gearCol = gearInTransit
      ? (blinkOn ? '#ffae34' : '#55360a')
      : gearPos > 0.95
        ? '#3ad17c'
        : '#2a2f35';
    const midGearLabel = theme.gearLayout === 'tricycle' ? 'N' : 'T';
    for (const [label, dx] of [['L', 15], [midGearLabel, 37], ['R', 59]]) {
      ctx.beginPath();
      ctx.arc(sx + dx, sy + 60, 7, 0, Math.PI * 2);
      ctx.fillStyle = gearCol;
      ctx.fill();
      ctx.fillStyle = gearPos > 0.05 ? '#101417' : '#7b8288';
      ctx.font = 'bold 7px monospace';
      ctx.fillText(label, sx + dx, sy + 62.5);
    }
  }

  // Auto-flap stage readout + brake lamp
  const flapTxt = flapStage === 0 ? 'A-UP' : flapStage === 1 ? 'A-CM' : 'A-LN';
  ctx.fillStyle = '#0a0d10';
  ctx.fillRect(sx, sy + 78, 74, 24);
  ctx.fillStyle = braking ? '#ffae34' : '#d6ddcf';
  ctx.font = 'bold 9px monospace';
  ctx.fillText(`FL:${flapTxt}${braking ? ' B' : ''}`, sx + 37, sy + 94);

  // HP bar
  ctx.fillStyle = '#0a0d10';
  ctx.fillRect(sx, sy + 106, 74, 20);
  ctx.fillStyle = hp > 50 ? '#3ad17c' : hp > 25 ? '#f5b942' : '#ff4d4d';
  ctx.fillRect(sx + 3, sy + 116, (68 * clamp(hp, 0, 100)) / 100, 7);
  ctx.fillStyle = '#cfd6c6';
  ctx.font = 'bold 8px monospace';
  ctx.fillText('HP', sx + 37, sy + 114);

  // Warning lamps (2x2) — Rocket shows STL / LOW / MAX / GLD, Zero shows MIL instead of WEP
  const fuelRatio = (state?.rocketFuelMax || 0) > 0 ? (state.rocketFuel ?? 0) / state.rocketFuelMax : 1;
  const lamps = theme.isRocket
    ? [
        { label: 'STL', on: stall, color: '#ff3b30', x: sx + 19, y: sy + 144 },
        { label: 'LOW', on: fuelRatio > 0 && fuelRatio < 0.20, color: '#ffae34', x: sx + 55, y: sy + 144 },
        { label: 'MAX', on: !state?.rocketFuelEmpty && (state?.throttle || 0) > 1.005, color: '#ff9f2e', x: sx + 19, y: sy + 174 },
        { label: 'GLD', on: Boolean(state?.rocketFuelEmpty), color: '#ff3b30', x: sx + 55, y: sy + 174 },
      ]
    : [
        { label: 'STL', on: stall, color: '#ff3b30', x: sx + 19, y: sy + 144 },
        { label: 'OVH', on: overheat || engineHot, color: overheat ? '#ff3b30' : '#ffae34', x: sx + 55, y: sy + 144 },
        theme.hasWepLamp
          ? { label: 'WEP', on: wep, color: '#ffae34', x: sx + 19, y: sy + 174 }
          : { label: 'MIL', on: (state?.throttle || 0) >= 0.96, color: '#3ad17c', x: sx + 19, y: sy + 174 },
        { label: 'ENG', on: engDmg, color: '#f5d042', x: sx + 55, y: sy + 174 },
      ];
  for (const lamp of lamps) {
    ctx.beginPath();
    ctx.arc(lamp.x, lamp.y, 11, 0, Math.PI * 2);
    ctx.fillStyle = lamp.on ? lamp.color : '#231c1b';
    ctx.fill();
    ctx.strokeStyle = '#5c6268';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = lamp.on ? '#111' : '#858a8e';
    ctx.font = 'bold 8px monospace';
    ctx.fillText(lamp.label, lamp.x, lamp.y + 3);
  }
}

function drawPanelScrews(ctx, points) {
  ctx.save();
  for (const [x, y] of points) {
    ctx.fillStyle = '#5b6369';
    ctx.beginPath();
    ctx.arc(x, y, 4.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#181c1f';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(x - 3, y);
    ctx.lineTo(x + 3, y);
    ctx.stroke();
  }
  ctx.restore();
}

function renderPanelCanvas(ctx, state, theme = COCKPIT_THEMES.mustang, aircraftType = 'mustang') {
  ctx.fillStyle = theme.panelBg;
  ctx.fillRect(0, 0, PANEL_W, PANEL_H);

  const airspeedKmh = (state?.airspeed || 0) * 3.6;
  const altM = Math.max(0, state?.pos?.[1] || 0);
  const headingDeg = state?.headingDeg || 0;
  const pitchDeg = state?.pitchDeg || 0;
  const rollDeg = state?.rollDeg || 0;
  const climbRate = state?.climbRate || 0;
  const betaDeg = state?.betaDeg || 0;
  const rpm = state?.rpm || 0;
  const temp = state?.engineTemp || 40;
  const gLoad = state?.gLoad ?? 1.0;
  const glassDials = [];

  if (aircraftType === 'zero') {
    // IJN Arched hump silhouette — darkened upper-left and upper-right corners
    ctx.save();
    ctx.fillStyle = theme.subBg;
    ctx.strokeStyle = '#364038';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(16, 268);
    ctx.quadraticCurveTo(145, 250, 200, 178);
    ctx.quadraticCurveTo(232, 48, 340, 34);
    ctx.lineTo(684, 34);
    ctx.quadraticCurveTo(792, 48, 824, 178);
    ctx.quadraticCurveTo(879, 250, 1008, 268);
    ctx.lineTo(1008, 494);
    ctx.lineTo(16, 494);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Subtle lower sub-panel divider
    ctx.strokeStyle = '#2d362f';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(24, 280);
    ctx.lineTo(1000, 280);
    ctx.stroke();

    // Small IJN aluminum placard tags on lower shoulders
    ctx.fillStyle = '#252c26';
    ctx.strokeStyle = '#535e54';
    ctx.lineWidth = 1.5;
    ctx.fillRect(36, 232, 118, 26);
    ctx.strokeRect(36, 232, 118, 26);
    ctx.fillRect(870, 232, 118, 26);
    ctx.strokeRect(870, 232, 118, 26);
    ctx.fillStyle = '#e6dec2';
    ctx.font = 'bold 12px monospace';
    ctx.textAlign = 'center';
    ctx.fillText('零式艦戦 計器板', 95, 249);
    ctx.fillText('発動機 空冷', 929, 249);
    ctx.restore();

    // Upper central arch: ASI, AI (king), ALT
    drawASI(ctx, 308, 148, 80, airspeedKmh, theme, glassDials, aircraftType);
    drawAI(ctx, 512, 148, 90, pitchDeg, rollDeg, glassDials);
    drawALT(ctx, 716, 148, 80, altM, theme, glassDials);
    // Lower row: HDG, VSI, SLIP, RPM, OIL, G, STATUS
    drawHDG(ctx, 104, 376, 62, headingDeg, glassDials);
    drawVSI(ctx, 252, 376, 62, climbRate, theme, glassDials);
    drawSlip(ctx, 398, 376, 60, betaDeg, glassDials);
    drawRPM(ctx, 548, 376, 66, rpm, theme, glassDials);
    drawOIL(ctx, 702, 376, 64, temp, theme, glassDials);
    drawGMeter(ctx, 842, 376, 56, gLoad, theme, glassDials);
    drawStatusBlock(ctx, 922, 292, state, theme);
  } else if (aircraftType === 'spitfire') {
    // Outer RAF panel wings
    ctx.fillStyle = theme.subBg;
    ctx.strokeStyle = '#36403a';
    ctx.lineWidth = 2;
    ctx.fillRect(20, 24, 984, 460);
    ctx.strokeRect(20, 24, 984, 460);

    // Iconic central RAF Blind-Flying 6-Pack plate (2x3)
    ctx.fillStyle = '#1b201d';
    ctx.fillRect(248, 28, 528, 448);
    ctx.strokeStyle = '#536259';
    ctx.lineWidth = 5;
    ctx.strokeRect(248, 28, 528, 448);
    ctx.strokeStyle = '#2e3732';
    ctx.lineWidth = 2;
    ctx.strokeRect(256, 36, 512, 432);
    drawPanelScrews(ctx, [
      [262, 42], [512, 42], [762, 42],
      [262, 252], [762, 252],
      [262, 462], [512, 462], [762, 462],
    ]);

    // Central 6-pack: Top = ASI, AI, VSI | Bottom = ALT, HDG, SLIP
    drawASI(ctx, 338, 148, 70, airspeedKmh, theme, glassDials, aircraftType);
    drawAI(ctx, 512, 148, 74, pitchDeg, rollDeg, glassDials);
    drawVSI(ctx, 686, 148, 70, climbRate, theme, glassDials);
    drawALT(ctx, 338, 352, 70, altM, theme, glassDials);
    drawHDG(ctx, 512, 352, 70, headingDeg, glassDials);
    drawSlip(ctx, 686, 352, 70, betaDeg, glassDials);

    // Left wing: RPM, G
    drawRPM(ctx, 132, 152, 74, rpm, theme, glassDials);
    drawGMeter(ctx, 132, 352, 68, gLoad, theme, glassDials);
    // Right wing: OIL, STATUS
    drawOIL(ctx, 892, 148, 72, temp, theme, glassDials);
    drawStatusBlock(ctx, 855, 266, state, theme);
  } else if (aircraftType === 'fw190') {
    // Lower wide engine Gerätebrett
    ctx.fillStyle = theme.subBg;
    ctx.strokeStyle = '#404b57';
    ctx.lineWidth = 2.5;
    ctx.fillRect(18, 270, 988, 222);
    ctx.strokeRect(18, 270, 988, 222);

    // Drop shadow below protruding upper flight panel
    ctx.fillStyle = 'rgba(0,0,0,0.45)';
    ctx.fillRect(78, 254, 876, 16);

    // Protruding narrower upper flight panel (RLM 66 stepped block)
    ctx.fillStyle = '#303944';
    ctx.strokeStyle = '#566370';
    ctx.lineWidth = 3.5;
    ctx.fillRect(74, 22, 876, 232);
    ctx.strokeRect(74, 22, 876, 232);
    drawPanelScrews(ctx, [
      [88, 36], [512, 36], [936, 36],
      [88, 240], [512, 240], [936, 240],
    ]);

    // Upper flight block: ASI (yellow ring), AI, ALT (white ring), HDG
    drawASI(ctx, 196, 138, 82, airspeedKmh, theme, glassDials, aircraftType);
    drawAI(ctx, 408, 138, 86, pitchDeg, rollDeg, glassDials);
    drawALT(ctx, 620, 138, 82, altM, theme, glassDials);
    drawHDG(ctx, 826, 138, 78, headingDeg, glassDials);

    // Lower engine block: VSI, SLIP, RPM, OIL (brown ring), G, STATUS
    drawVSI(ctx, 118, 382, 68, climbRate, theme, glassDials);
    drawSlip(ctx, 286, 382, 64, betaDeg, glassDials);
    drawRPM(ctx, 460, 382, 70, rpm, theme, glassDials);
    drawOIL(ctx, 640, 382, 68, temp, theme, glassDials);
    drawGMeter(ctx, 812, 382, 64, gLoad, theme, glassDials);
    drawStatusBlock(ctx, 918, 288, state, theme);
  } else if (aircraftType === 'bf109') {
    // Compact arched Luftwaffe Bf 109 K-4 Gerätebrett with MW-50 accent strip
    ctx.fillStyle = theme.subBg;
    ctx.strokeStyle = '#3f4a56';
    ctx.lineWidth = 2.5;
    ctx.fillRect(28, 30, 968, 456);
    ctx.strokeRect(28, 30, 968, 456);

    ctx.fillStyle = '#2d353e';
    ctx.strokeStyle = '#53606d';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(58, 268);
    ctx.lineTo(58, 128);
    ctx.quadraticCurveTo(512, -10, 966, 128);
    ctx.lineTo(966, 268);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Thin yellow MW-50 accent bar along the upper panel edge
    ctx.fillStyle = '#e0b83a';
    ctx.fillRect(422, 264, 180, 6);

    drawPanelScrews(ctx, [
      [74, 138], [512, 54], [950, 138],
      [74, 254], [950, 254],
    ]);

    // Arched upper row: ASI, AI, ALT, VSI
    drawASI(ctx, 200, 168, 78, airspeedKmh, theme, glassDials, aircraftType);
    drawAI(ctx, 412, 138, 84, pitchDeg, rollDeg, glassDials);
    drawALT(ctx, 622, 138, 82, altM, theme, glassDials);
    drawVSI(ctx, 824, 168, 74, climbRate, theme, glassDials);

    // Lower compact row: HDG, SLIP, RPM, OIL, G, STATUS
    drawHDG(ctx, 118, 378, 68, headingDeg, glassDials);
    drawSlip(ctx, 286, 380, 62, betaDeg, glassDials);
    drawRPM(ctx, 458, 380, 68, rpm, theme, glassDials);
    drawOIL(ctx, 636, 380, 68, temp, theme, glassDials);
    drawGMeter(ctx, 804, 380, 62, gLoad, theme, glassDials);
    drawStatusBlock(ctx, 908, 288, state, theme);
  } else if (aircraftType === 'p38') {
    // USAAF P-38L twin-engine panel with dual L/R RPM sub-marks
    ctx.fillStyle = theme.subBg;
    ctx.strokeStyle = '#3b4742';
    ctx.lineWidth = 2.5;
    ctx.fillRect(18, 20, 988, 472);
    ctx.strokeRect(18, 20, 988, 472);

    drawPanelScrews(ctx, [
      [30, 34], [512, 34], [994, 34],
      [30, 260], [994, 260],
      [30, 480], [512, 480], [994, 480],
    ]);

    // Top row: ASI, AI, ALT, VSI
    drawASI(ctx, 134, 148, 88, airspeedKmh, theme, glassDials, aircraftType);
    drawAI(ctx, 376, 148, 94, pitchDeg, rollDeg, glassDials);
    drawALT(ctx, 616, 148, 88, altM, theme, glassDials);
    drawVSI(ctx, 862, 148, 86, climbRate, theme, glassDials);

    // Bottom row: HDG, SLIP, dual L/R RPM, OIL, G, STATUS
    drawHDG(ctx, 130, 386, 72, headingDeg, glassDials);
    drawSlip(ctx, 322, 386, 66, betaDeg, glassDials);
    drawRPM(ctx, 506, 386, 70, rpm, theme, glassDials);
    ctx.fillStyle = '#8ef5b4';
    ctx.font = 'bold 11px monospace';
    ctx.textAlign = 'center';
    ctx.fillText('L', 474, 424);
    ctx.fillText('R', 538, 424);
    drawOIL(ctx, 678, 386, 68, temp, theme, glassDials);
    drawGMeter(ctx, 842, 386, 62, gLoad, theme, glassDials);
    drawStatusBlock(ctx, 922, 294, state, theme);
  } else if (aircraftType === 'shinden') {
    // Late-war IJN experimental J7W1 Shinden dark panel with red-trimmed placards
    ctx.fillStyle = theme.subBg;
    ctx.strokeStyle = '#3b4a3c';
    ctx.lineWidth = 3;
    ctx.fillRect(16, 20, 992, 472);
    ctx.strokeRect(16, 20, 992, 472);

    // Sleek experimental divider bar
    ctx.strokeStyle = '#313d32';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(24, 278);
    ctx.lineTo(1000, 278);
    ctx.stroke();

    drawPanelScrews(ctx, [
      [30, 34], [512, 34], [994, 34],
      [30, 478], [512, 478], [994, 478],
    ]);

    // Upper flight block: ASI, AI, ALT
    drawASI(ctx, 298, 144, 84, airspeedKmh, theme, glassDials, aircraftType);
    drawAI(ctx, 512, 144, 92, pitchDeg, rollDeg, glassDials);
    drawALT(ctx, 726, 144, 84, altM, theme, glassDials);

    // Lower block: HDG, VSI, SLIP, RPM, OIL, G, STATUS (N L R)
    drawHDG(ctx, 102, 382, 64, headingDeg, glassDials);
    drawVSI(ctx, 250, 382, 64, climbRate, theme, glassDials);
    drawSlip(ctx, 396, 382, 60, betaDeg, glassDials);
    drawRPM(ctx, 546, 382, 68, rpm, theme, glassDials);
    drawOIL(ctx, 700, 382, 64, temp, theme, glassDials);
    drawGMeter(ctx, 842, 382, 58, gLoad, theme, glassDials);
    drawStatusBlock(ctx, 922, 290, state, theme);
  } else if (aircraftType === 'savoia') {
    // 1920s varnished mahogany instrument panel (NO aircraft/engine name labels!)
    const woodGrad = ctx.createLinearGradient(0, 0, PANEL_W, 0);
    woodGrad.addColorStop(0, '#4f2414');
    woodGrad.addColorStop(0.35, '#6d351d');
    woodGrad.addColorStop(0.7, '#582917');
    woodGrad.addColorStop(1, '#441f12');
    ctx.fillStyle = woodGrad;
    ctx.fillRect(16, 18, 992, 476);
    ctx.strokeStyle = '#9c7838';
    ctx.lineWidth = 3.5;
    ctx.strokeRect(16, 18, 992, 476);
    // Subtle wood grain striations
    ctx.strokeStyle = 'rgba(30,12,6,0.22)';
    ctx.lineWidth = 2;
    for (let gy = 38; gy < 490; gy += 22) {
      ctx.beginPath();
      ctx.moveTo(18, gy);
      ctx.bezierCurveTo(320, gy + 6, 680, gy - 6, 1006, gy);
      ctx.stroke();
    }
    drawPanelScrews(ctx, [[32, 34], [512, 34], [992, 34], [32, 478], [512, 478], [992, 478]]);
    drawASI(ctx, 148, 152, 86, airspeedKmh, theme, glassDials, aircraftType);
    drawAI(ctx, 392, 152, 92, pitchDeg, rollDeg, glassDials);
    drawALT(ctx, 632, 152, 86, altM, theme, glassDials);
    drawVSI(ctx, 868, 152, 82, climbRate, theme, glassDials);
    drawHDG(ctx, 134, 386, 70, headingDeg, glassDials);
    drawSlip(ctx, 326, 386, 64, betaDeg, glassDials);
    drawRPM(ctx, 506, 386, 68, rpm, theme, glassDials);
    drawOIL(ctx, 678, 386, 66, temp, theme, glassDials);
    drawGMeter(ctx, 842, 386, 60, gLoad, theme, glassDials);
    drawStatusBlock(ctx, 922, 294, state, theme);
  } else if (aircraftType === 'curtiss') {
    // 1920s brushed-aluminum & navy racer panel (NO aircraft/engine name labels!)
    ctx.fillStyle = theme.subBg;
    ctx.fillRect(16, 18, 992, 476);
    ctx.strokeStyle = '#c8a646';
    ctx.lineWidth = 3;
    ctx.strokeRect(16, 18, 992, 476);
    ctx.strokeStyle = 'rgba(255,255,255,0.06)';
    ctx.lineWidth = 1;
    for (let gy = 26; gy < 490; gy += 12) {
      ctx.beginPath();
      ctx.moveTo(20, gy);
      ctx.lineTo(1004, gy);
      ctx.stroke();
    }
    drawPanelScrews(ctx, [[32, 34], [512, 34], [992, 34], [32, 478], [512, 478], [992, 478]]);
    drawASI(ctx, 148, 152, 86, airspeedKmh, theme, glassDials, aircraftType);
    drawAI(ctx, 392, 152, 92, pitchDeg, rollDeg, glassDials);
    drawALT(ctx, 632, 152, 86, altM, theme, glassDials);
    drawVSI(ctx, 868, 152, 82, climbRate, theme, glassDials);
    drawHDG(ctx, 134, 386, 70, headingDeg, glassDials);
    drawSlip(ctx, 326, 386, 64, betaDeg, glassDials);
    drawRPM(ctx, 506, 386, 68, rpm, theme, glassDials);
    drawOIL(ctx, 678, 386, 66, temp, theme, glassDials);
    drawGMeter(ctx, 842, 386, 60, gLoad, theme, glassDials);
    drawStatusBlock(ctx, 922, 294, state, theme);
  } else if (aircraftType === 'me263') {
    // Luftwaffe RLM 66 tailless rocket interceptor panel (NO aircraft/engine name labels!)
    ctx.fillStyle = theme.subBg;
    ctx.strokeStyle = '#404b57';
    ctx.lineWidth = 2.5;
    ctx.fillRect(18, 22, 988, 468);
    ctx.strokeRect(18, 22, 988, 468);
    drawPanelScrews(ctx, [[32, 36], [512, 36], [992, 36], [32, 476], [512, 476], [992, 476]]);
    drawASI(ctx, 148, 150, 88, airspeedKmh, theme, glassDials, aircraftType);
    drawAI(ctx, 392, 150, 94, pitchDeg, rollDeg, glassDials);
    drawALT(ctx, 632, 150, 88, altM, theme, glassDials);
    drawVSI(ctx, 868, 150, 82, climbRate, theme, glassDials);
    drawHDG(ctx, 134, 384, 70, headingDeg, glassDials);
    drawSlip(ctx, 326, 384, 64, betaDeg, glassDials);
    drawRocketThrust(ctx, 506, 384, 70, state?.throttle || 0, theme, glassDials);
    drawRocketFuel(ctx, 678, 384, 68, state?.rocketFuel ?? 0, state?.rocketFuelMax || 360, theme, glassDials);
    drawGMeter(ctx, 842, 384, 60, gLoad, theme, glassDials);
    drawStatusBlock(ctx, 922, 292, state, theme);
  } else {
    // Mustang (USAAF wide 2-row panel)
    ctx.strokeStyle = '#363d44';
    ctx.lineWidth = 2;
    ctx.strokeRect(14, 14, PANEL_W - 28, PANEL_H - 28);
    ctx.fillStyle = theme.subBg;
    ctx.fillRect(24, 24, PANEL_W - 48, 250);
    ctx.fillRect(24, 286, PANEL_W - 48, 200);
    drawPanelScrews(ctx, [
      [34, 34], [512, 34], [990, 34],
      [34, 264], [990, 264],
      [34, 476], [990, 476],
    ]);

    // Top row: ASI, AI (large), ALT, VSI
    drawASI(ctx, 132, 148, 92, airspeedKmh, theme, glassDials, aircraftType);
    drawAI(ctx, 372, 148, 98, pitchDeg, rollDeg, glassDials);
    drawALT(ctx, 612, 148, 92, altM, theme, glassDials);
    drawVSI(ctx, 860, 148, 90, climbRate, theme, glassDials);
    // Bottom row: HDG, SLIP, RPM, OIL, G, STATUS
    drawHDG(ctx, 132, 386, 74, headingDeg, glassDials);
    drawSlip(ctx, 326, 386, 68, betaDeg, glassDials);
    drawRPM(ctx, 508, 386, 70, rpm, theme, glassDials);
    drawOIL(ctx, 678, 386, 68, temp, theme, glassDials);
    drawGMeter(ctx, 842, 386, 64, gLoad, theme, glassDials);
    drawStatusBlock(ctx, 922, 296, state, theme);
  }

  for (const [gx, gy, gr] of glassDials) {
    drawGlassHighlight(ctx, gx, gy, gr);
  }
}

// ==================== PER-AIRCRAFT 3D GUNSIGHT BUILDER ====================

function buildGunsight(sightStyle, matMetal, matGrip) {
  const sightRoot = new THREE.Group();
  const matCombiner = new THREE.MeshPhysicalMaterial({
    color: 0xb8f5de,
    transparent: true,
    opacity: 0.18,
    roughness: 0.05,
    metalness: 0.15,
    clearcoat: 1.0,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const matBrass = new THREE.MeshStandardMaterial({ color: 0xb9964c, roughness: 0.35, metalness: 0.85 });
  const edgeMat = new THREE.MeshBasicMaterial({ color: 0x3b4844 });
  const greenEdgeMat = new THREE.MeshBasicMaterial({ color: 0x6ce8b2, transparent: true, opacity: 0.5 });

  if (sightStyle === 'type98') {
    // IJN Type 98: slender elongated black optical tube extending forward with brass rings + circular reflector glass
    const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.024, 0.24, 16), matGrip);
    tube.rotation.x = Math.PI / 2;
    tube.position.set(0, 0.706, -0.68);
    sightRoot.add(tube);

    for (const rz of [-0.60, -0.71, -0.785]) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.0245, 0.0032, 6, 18), matBrass);
      ring.position.set(0, 0.706, rz);
      sightRoot.add(ring);
    }

    // Low support arm & pedestal
    const pedestal = new THREE.Mesh(new THREE.BoxGeometry(0.028, 0.052, 0.036), matMetal);
    pedestal.position.set(0, 0.678, -0.64);
    sightRoot.add(pedestal);
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.036, 0.024), matMetal);
    arm.position.set(0, 0.735, -0.618);
    arm.rotation.x = -0.22;
    sightRoot.add(arm);

    // Circular reflector glass centered at (0, 0.785, -0.61)
    const circleGlass = new THREE.Mesh(new THREE.CircleGeometry(0.050, 24), matCombiner);
    circleGlass.position.set(0, 0.785, -0.61);
    circleGlass.rotation.x = -0.32;
    circleGlass.renderOrder = 4;
    sightRoot.add(circleGlass);

    const frameRing = new THREE.Mesh(new THREE.TorusGeometry(0.052, 0.0042, 8, 28), matMetal);
    frameRing.position.set(0, 0.785, -0.61);
    frameRing.rotation.x = -0.32;
    sightRoot.add(frameRing);
  } else if (sightStyle === 'mk2') {
    // RAF Mk.II: twin thin tubular struts, rounded compact hood, top knob & compact rounded-rect glass
    const strutMat = matMetal;
    for (const side of [-1, 1]) {
      const strut = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.007, 0.095, 8), strutMat);
      strut.position.set(side * 0.036, 0.692, -0.625);
      strut.rotation.z = side * 0.14;
      strut.rotation.x = -0.18;
      sightRoot.add(strut);
    }

    const hood = new THREE.Mesh(new THREE.CylinderGeometry(0.038, 0.042, 0.115, 16), matMetal);
    hood.rotation.x = Math.PI / 2;
    hood.position.set(0, 0.71, -0.642);
    sightRoot.add(hood);

    const lensRing = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.024, 0.026, 14), matGrip);
    lensRing.position.set(0, 0.742, -0.632);
    sightRoot.add(lensRing);

    const topKnob = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.016, 10), matBrass);
    topKnob.position.set(0.028, 0.746, -0.665);
    sightRoot.add(topKnob);

    const glass = new THREE.Mesh(new THREE.PlaneGeometry(0.092, 0.086), matCombiner);
    glass.position.set(0, 0.785, -0.61);
    glass.rotation.x = -0.34;
    glass.renderOrder = 4;
    sightRoot.add(glass);

    for (const side of [-1, 1]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.006, 0.086, 0.007), edgeMat);
      post.position.set(side * 0.048, 0.785, -0.61);
      post.rotation.x = -0.34;
      sightRoot.add(post);
    }
    const topEdge = new THREE.Mesh(new THREE.BoxGeometry(0.096, 0.004, 0.004), edgeMat);
    topEdge.position.set(0, 0.826, -0.625);
    topEdge.rotation.x = -0.34;
    sightRoot.add(topEdge);
  } else if (sightStyle === 'revi16b') {
    // Luftwaffe Revi 16B: slightly right-offset angled mount, slim barrel, tilted combiner + flipped-aside smoked sun-filter
    const mountBase = new THREE.Mesh(new THREE.BoxGeometry(0.042, 0.028, 0.08), matMetal);
    mountBase.position.set(0.038, 0.676, -0.64);
    sightRoot.add(mountBase);

    const angledArm = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.068, 0.04), matMetal);
    angledArm.position.set(0.022, 0.698, -0.635);
    angledArm.rotation.z = 0.52;
    sightRoot.add(angledArm);

    const body = new THREE.Mesh(new THREE.BoxGeometry(0.062, 0.048, 0.12), matGrip);
    body.position.set(0, 0.712, -0.638);
    sightRoot.add(body);

    const lensGlass = new THREE.Mesh(
      new THREE.CircleGeometry(0.020, 14),
      new THREE.MeshBasicMaterial({ color: 0xffae26, transparent: true, opacity: 0.45 })
    );
    lensGlass.rotation.x = -Math.PI / 2;
    lensGlass.position.set(0, 0.738, -0.625);
    sightRoot.add(lensGlass);

    const glass = new THREE.Mesh(new THREE.PlaneGeometry(0.088, 0.092), matCombiner);
    glass.position.set(0, 0.785, -0.61);
    glass.rotation.x = -0.36;
    glass.renderOrder = 4;
    sightRoot.add(glass);

    for (const side of [-1, 1]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.006, 0.092, 0.008), edgeMat);
      post.position.set(side * 0.046, 0.785, -0.61);
      post.rotation.x = -0.36;
      sightRoot.add(post);
    }

    // Flipped-aside smoked sun-filter hinged on upper-left edge
    const sunFilterMat = new THREE.MeshPhysicalMaterial({
      color: 0x3b2c1a,
      transparent: true,
      opacity: 0.48,
      roughness: 0.08,
      metalness: 0.1,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const sunFilter = new THREE.Mesh(new THREE.PlaneGeometry(0.068, 0.068), sunFilterMat);
    sunFilter.position.set(-0.082, 0.808, -0.608);
    sunFilter.rotation.set(-0.28, 0.42, 0.25);
    sunFilter.renderOrder = 4;
    sightRoot.add(sunFilter);
    const hingePin = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, 0.036, 8), matMetal);
    hingePin.position.set(-0.052, 0.808, -0.618);
    hingePin.rotation.x = -0.36;
    sightRoot.add(hingePin);
  } else if (sightStyle === 'n3') {
    // USAAF N-3B (P-38L): compact reflector body, side rheostat knob & crisp rectangular glass
    const base = new THREE.Mesh(new THREE.BoxGeometry(0.088, 0.052, 0.11), matMetal);
    base.position.set(0, 0.698, -0.635);
    sightRoot.add(base);
    const rheostat = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.026, 12), matBrass);
    rheostat.rotation.z = Math.PI / 2;
    rheostat.position.set(-0.052, 0.70, -0.62);
    sightRoot.add(rheostat);
    const glass = new THREE.Mesh(new THREE.PlaneGeometry(0.104, 0.094), matCombiner);
    glass.position.set(0, 0.785, -0.61);
    glass.rotation.x = -0.34;
    glass.renderOrder = 4;
    sightRoot.add(glass);
    for (const side of [-1, 1]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.0065, 0.094, 0.007), edgeMat);
      post.position.set(side * 0.053, 0.785, -0.61);
      post.rotation.x = -0.34;
      sightRoot.add(post);
    }
  } else if (sightStyle === 'type4') {
    // Late-war IJN Type 4 (Shinden): compact wide-glass reflector sight with gold-green tint
    const matShindenGlass = matCombiner.clone();
    matShindenGlass.color.setHex(0xd8f5b2);
    const base = new THREE.Mesh(new THREE.BoxGeometry(0.082, 0.048, 0.115), matGrip);
    base.position.set(0, 0.696, -0.635);
    sightRoot.add(base);
    const lensRing = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.026, 0.024, 14), matBrass);
    lensRing.position.set(0, 0.728, -0.625);
    sightRoot.add(lensRing);
    const glass = new THREE.Mesh(new THREE.PlaneGeometry(0.118, 0.096), matShindenGlass);
    glass.position.set(0, 0.785, -0.61);
    glass.rotation.x = -0.34;
    glass.renderOrder = 4;
    sightRoot.add(glass);
    for (const side of [-1, 1]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.006, 0.096, 0.007), edgeMat);
      post.position.set(side * 0.060, 0.785, -0.61);
      post.rotation.x = -0.34;
      sightRoot.add(post);
    }
    const topEdge = new THREE.Mesh(new THREE.BoxGeometry(0.122, 0.004, 0.004), edgeMat);
    topEdge.position.set(0, 0.831, -0.626);
    topEdge.rotation.x = -0.34;
    sightRoot.add(topEdge);
  } else if (sightStyle === 'aldis') {
    // 1920s Aldis vintage brass/blued-steel tubular optical sight + ring-and-bead frame
    const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.017, 0.019, 0.28, 14), matGrip);
    tube.rotation.x = Math.PI / 2;
    tube.position.set(0, 0.708, -0.66);
    sightRoot.add(tube);
    for (const rz of [-0.56, -0.68, -0.78]) {
      const collar = new THREE.Mesh(new THREE.TorusGeometry(0.0195, 0.003, 6, 16), matBrass);
      collar.position.set(0, 0.708, rz);
      sightRoot.add(collar);
    }
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.005, 0.005, 0.056, 8), matBrass);
    post.position.set(0, 0.735, -0.62);
    sightRoot.add(post);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.044, 0.0036, 8, 24), matBrass);
    ring.position.set(0, 0.782, -0.61);
    ring.rotation.x = -0.25;
    sightRoot.add(ring);
  } else {
    // USAAF K-14 (Mustang): wide housing, large projection lens, side range knob, front crash pad & large glass
    const sightGroup = new THREE.Group();
    sightGroup.position.set(0, 0.70, -0.635);
    const sightBody = new THREE.Mesh(new THREE.BoxGeometry(0.105, 0.058, 0.13), matMetal);
    sightGroup.add(sightBody);
    const lensBarrel = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.030, 0.034, 16), matGrip);
    lensBarrel.position.set(0, 0.032, 0.01);
    sightGroup.add(lensBarrel);
    const lensGlass = new THREE.Mesh(
      new THREE.CircleGeometry(0.024, 16),
      new THREE.MeshBasicMaterial({ color: 0xffb347, transparent: true, opacity: 0.42 })
    );
    lensGlass.rotation.x = -Math.PI / 2;
    lensGlass.position.set(0, 0.050, 0.01);
    sightGroup.add(lensGlass);
    const rangeKnob = new THREE.Mesh(new THREE.CylinderGeometry(0.013, 0.013, 0.024, 12), matMetal);
    rangeKnob.rotation.z = Math.PI / 2;
    rangeKnob.position.set(0.058, 0.0, 0.018);
    sightGroup.add(rangeKnob);
    const padFront = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 0.032, 12), matGrip);
    padFront.rotation.z = Math.PI / 2;
    padFront.position.set(0, 0.006, 0.075);
    sightGroup.add(padFront);
    sightRoot.add(sightGroup);

    const glass = new THREE.Mesh(new THREE.PlaneGeometry(0.11, 0.108), matCombiner);
    glass.position.set(0, 0.785, -0.61);
    glass.rotation.x = -0.34;
    glass.renderOrder = 4;
    sightRoot.add(glass);

    for (const side of [-1, 1]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.007, 0.108, 0.008), edgeMat);
      post.position.set(side * 0.056, 0.785, -0.61);
      post.rotation.x = -0.34;
      sightRoot.add(post);
    }
    const topEdge = new THREE.Mesh(new THREE.BoxGeometry(0.114, 0.004, 0.004), greenEdgeMat);
    topEdge.position.set(0, 0.836, -0.629);
    topEdge.rotation.x = -0.34;
    sightRoot.add(topEdge);
  }

  return sightRoot;
}

function buildCanopyFrame(canopyStyle, matFrame, matInterior, matPaneGlass) {
  const g = new THREE.Group();

  // Shared corner vertices so every strut connects cleanly with zero floating gaps
  const BL = new THREE.Vector3(-0.40, 0.59, -0.22);
  const FL = new THREE.Vector3(-0.31, 0.655, -0.58);
  const FC = new THREE.Vector3(0.0, 0.678, -0.71);
  const FR = new THREE.Vector3(0.31, 0.655, -0.58);
  const BR = new THREE.Vector3(0.40, 0.59, -0.22);
  const TL = new THREE.Vector3(-0.20, 1.00, -0.34);
  const TR = new THREE.Vector3(0.20, 1.00, -0.34);

  const thick = canopyStyle === 'angular' ? 0.026 : canopyStyle === 'bubble' ? 0.018 : 0.021;
  const sideThick = canopyStyle === 'angular' ? 0.024 : 0.019;

  // Lower coaming sill (common base)
  g.add(createStrut(BL, FL, sideThick, sideThick, matFrame));
  g.add(createStrut(FL, FC, sideThick, sideThick, matFrame));
  g.add(createStrut(FC, FR, sideThick, sideThick, matFrame));
  g.add(createStrut(FR, BR, sideThick, sideThick, matFrame));

  // Sliding canopy side rails extending aft
  g.add(createStrut(BL, new THREE.Vector3(-0.40, 0.59, 0.64), 0.020, 0.022, matFrame));
  g.add(createStrut(BR, new THREE.Vector3(0.40, 0.59, 0.64), 0.020, 0.022, matFrame));

  if (canopyStyle === 'bubble') {
    // Mustang P-51D: sleek slim 3-pane windscreen + unobstructed 360° bubble (NO overhead stringers or mid bow!)
    g.add(createStrut(FL, TL, thick, thick + 0.002, matFrame));
    g.add(createStrut(FR, TR, thick, thick + 0.002, matFrame));
    g.add(createStrut(TL, TR, thick, thick + 0.002, matFrame));
    g.add(createTubeArch([BL, new THREE.Vector3(-0.34, 0.87, -0.26), TL], 0.011, matFrame));
    g.add(createTubeArch([BR, new THREE.Vector3(0.34, 0.87, -0.26), TR], 0.011, matFrame));

    g.add(createQuadPane(FL, FR, TR, TL, matPaneGlass));
    g.add(createQuadPane(BL, FL, TL, new THREE.Vector3(-0.34, 0.87, -0.26), matPaneGlass));
    g.add(createQuadPane(FR, BR, new THREE.Vector3(0.34, 0.87, -0.26), TR, matPaneGlass));

    // Low rear aft bow only
    g.add(createTubeArch([
      new THREE.Vector3(-0.40, 0.59, 0.64),
      new THREE.Vector3(-0.26, 0.82, 0.62),
      new THREE.Vector3(0, 0.90, 0.60),
      new THREE.Vector3(0.26, 0.82, 0.62),
      new THREE.Vector3(0.40, 0.59, 0.64),
    ], 0.012, matFrame));

    const headrest = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.24, 0.055), matInterior);
    headrest.position.set(0, 0.72, 0.36);
    g.add(headrest);
  } else if (canopyStyle === 'greenhouse') {
    // A6M Zero: iconic fine multi-bar IJN greenhouse cage (center sightline still 100% open)
    g.add(createStrut(FL, TL, 0.019, 0.021, matFrame));
    g.add(createStrut(FR, TR, 0.019, 0.021, matFrame));
    g.add(createStrut(TL, TR, 0.019, 0.021, matFrame));
    g.add(createTubeArch([BL, new THREE.Vector3(-0.35, 0.88, -0.26), TL], 0.012, matFrame));
    g.add(createTubeArch([BR, new THREE.Vector3(0.35, 0.88, -0.26), TR], 0.012, matFrame));

    g.add(createQuadPane(FL, FR, TR, TL, matPaneGlass));
    g.add(createQuadPane(BL, FL, TL, new THREE.Vector3(-0.35, 0.88, -0.26), matPaneGlass));
    g.add(createQuadPane(FR, BR, new THREE.Vector3(0.35, 0.88, -0.26), TR, matPaneGlass));

    // Twin overhead longitudinal stringers
    g.add(createTubeArch([
      TL,
      new THREE.Vector3(-0.19, 1.035, -0.10),
      new THREE.Vector3(-0.18, 1.025, 0.12),
      new THREE.Vector3(-0.14, 0.90, 0.60),
    ], 0.011, matFrame));
    g.add(createTubeArch([
      TR,
      new THREE.Vector3(0.19, 1.035, -0.10),
      new THREE.Vector3(0.18, 1.025, 0.12),
      new THREE.Vector3(0.14, 0.90, 0.60),
    ], 0.011, matFrame));

    // Overhead cross-arch
    g.add(createTubeArch([
      new THREE.Vector3(-0.19, 1.035, -0.10),
      new THREE.Vector3(0, 1.055, -0.10),
      new THREE.Vector3(0.19, 1.035, -0.10),
    ], 0.011, matFrame));

    // Mid canopy bow + rear greenhouse cross-rib
    const RL = new THREE.Vector3(-0.40, 0.59, 0.16);
    const RR = new THREE.Vector3(0.40, 0.59, 0.16);
    g.add(createTubeArch([
      RL,
      new THREE.Vector3(-0.33, 0.93, 0.14),
      new THREE.Vector3(-0.18, 1.025, 0.12),
      new THREE.Vector3(0, 1.045, 0.12),
      new THREE.Vector3(0.18, 1.025, 0.12),
      new THREE.Vector3(0.33, 0.93, 0.14),
      RR,
    ], 0.012, matFrame));

    g.add(createTubeArch([
      new THREE.Vector3(-0.38, 0.68, 0.38),
      new THREE.Vector3(-0.33, 0.80, 0.36),
      new THREE.Vector3(-0.16, 0.965, 0.36),
      new THREE.Vector3(0, 0.985, 0.36),
      new THREE.Vector3(0.16, 0.965, 0.36),
      new THREE.Vector3(0.33, 0.80, 0.36),
      new THREE.Vector3(0.38, 0.68, 0.38),
    ], 0.010, matFrame));

    // Slim horizontal mid-window side rails (distinctive IJN greenhouse framing)
    for (const side of [-1, 1]) {
      g.add(createStrut(
        new THREE.Vector3(side * 0.36, 0.785, -0.25),
        new THREE.Vector3(side * 0.36, 0.79, 0.14),
        0.009, 0.009, matFrame
      ));
      g.add(createStrut(
        new THREE.Vector3(side * 0.36, 0.79, 0.14),
        new THREE.Vector3(side * 0.33, 0.79, 0.36),
        0.009, 0.009, matFrame
      ));
      g.add(createStrut(
        new THREE.Vector3(side * 0.33, 0.79, 0.36),
        new THREE.Vector3(side * 0.25, 0.79, 0.60),
        0.009, 0.009, matFrame
      ));
    }

    // Rear canopy end bow
    g.add(createTubeArch([
      new THREE.Vector3(-0.40, 0.59, 0.64),
      new THREE.Vector3(-0.24, 0.84, 0.61),
      new THREE.Vector3(-0.14, 0.90, 0.60),
      new THREE.Vector3(0, 0.92, 0.59),
      new THREE.Vector3(0.14, 0.90, 0.60),
      new THREE.Vector3(0.24, 0.84, 0.61),
      new THREE.Vector3(0.40, 0.59, 0.64),
    ], 0.012, matFrame));

    const headrest = new THREE.Mesh(new THREE.BoxGeometry(0.21, 0.23, 0.05), matInterior);
    headrest.position.set(0, 0.72, 0.36);
    g.add(headrest);
  } else if (canopyStyle === 'malcolm') {
    // Spitfire Mk.IX: windscreen pillars anchored cleanly on FL/FR with rounded RAF top arch & domed Malcolm hood
    const mTL = new THREE.Vector3(-0.18, 0.99, -0.34);
    const mTR = new THREE.Vector3(0.18, 0.99, -0.34);
    g.add(createStrut(FL, mTL, 0.020, 0.022, matFrame));
    g.add(createStrut(FR, mTR, 0.020, 0.022, matFrame));
    g.add(createTubeArch([
      mTL,
      new THREE.Vector3(-0.09, 1.022, -0.345),
      new THREE.Vector3(0, 1.032, -0.348),
      new THREE.Vector3(0.09, 1.022, -0.345),
      mTR,
    ], 0.012, matFrame));

    g.add(createTubeArch([BL, new THREE.Vector3(-0.35, 0.875, -0.26), mTL], 0.013, matFrame));
    g.add(createTubeArch([BR, new THREE.Vector3(0.35, 0.875, -0.26), mTR], 0.013, matFrame));
    g.add(createQuadPane(FL, FR, mTR, mTL, matPaneGlass));
    g.add(createQuadPane(BL, FL, mTL, new THREE.Vector3(-0.35, 0.875, -0.26), matPaneGlass));
    g.add(createQuadPane(FR, BR, new THREE.Vector3(0.35, 0.875, -0.26), mTR, matPaneGlass));

    // Domed Malcolm sliding hood bow (taller rounded curve)
    const domeMid = new THREE.Vector3(0, 1.075, 0.14);
    g.add(createTubeArch([
      new THREE.Vector3(-0.40, 0.59, 0.16),
      new THREE.Vector3(-0.34, 0.94, 0.15),
      new THREE.Vector3(-0.19, 1.045, 0.14),
      domeMid,
      new THREE.Vector3(0.19, 1.045, 0.14),
      new THREE.Vector3(0.34, 0.94, 0.15),
      new THREE.Vector3(0.40, 0.59, 0.16),
    ], 0.013, matFrame));

    // Single sleek overhead center spine rail aft behind pilot head
    g.add(createTubeArch([
      domeMid,
      new THREE.Vector3(0, 1.02, 0.38),
      new THREE.Vector3(0, 0.93, 0.60),
    ], 0.010, matFrame));

    // Rear canopy end bow
    g.add(createTubeArch([
      new THREE.Vector3(-0.40, 0.59, 0.64),
      new THREE.Vector3(-0.26, 0.84, 0.61),
      new THREE.Vector3(0, 0.93, 0.60),
      new THREE.Vector3(0.26, 0.84, 0.61),
      new THREE.Vector3(0.40, 0.59, 0.64),
    ], 0.013, matFrame));

    // Tapered RAF upper armor headrest
    const headrest = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.125, 0.28, 8), matInterior);
    headrest.position.set(0, 0.74, 0.36);
    g.add(headrest);
  } else if (canopyStyle === 'lightning') {
    // P-38L Lightning: crisp flat bulletproof windscreen + twin overhead rails + mid roll-over bow (center sightline 100% open)
    const lTL = new THREE.Vector3(-0.20, 0.99, -0.34);
    const lTR = new THREE.Vector3(0.20, 0.99, -0.34);
    const lML = new THREE.Vector3(-0.19, 1.00, 0.18);
    const lMR = new THREE.Vector3(0.19, 1.00, 0.18);
    const lRL = new THREE.Vector3(-0.15, 0.92, 0.60);
    const lRR = new THREE.Vector3(0.15, 0.92, 0.60);

    g.add(createStrut(FL, lTL, 0.022, 0.024, matFrame));
    g.add(createStrut(FR, lTR, 0.022, 0.024, matFrame));
    g.add(createStrut(lTL, lTR, 0.022, 0.024, matFrame));
    g.add(createStrut(BL, new THREE.Vector3(-0.34, 0.86, -0.26), 0.018, 0.020, matFrame));
    g.add(createStrut(new THREE.Vector3(-0.34, 0.86, -0.26), lTL, 0.018, 0.020, matFrame));
    g.add(createStrut(BR, new THREE.Vector3(0.34, 0.86, -0.26), 0.018, 0.020, matFrame));
    g.add(createStrut(new THREE.Vector3(0.34, 0.86, -0.26), lTR, 0.018, 0.020, matFrame));

    g.add(createQuadPane(FL, FR, lTR, lTL, matPaneGlass));
    g.add(createQuadPane(BL, FL, lTL, new THREE.Vector3(-0.34, 0.86, -0.26), matPaneGlass));
    g.add(createQuadPane(FR, BR, new THREE.Vector3(0.34, 0.86, -0.26), lTR, matPaneGlass));

    // Twin overhead roof rails + mid roll-over bow
    g.add(createStrut(lTL, lML, 0.017, 0.017, matFrame));
    g.add(createStrut(lTR, lMR, 0.017, 0.017, matFrame));
    g.add(createStrut(lML, lRL, 0.016, 0.016, matFrame));
    g.add(createStrut(lMR, lRR, 0.016, 0.016, matFrame));
    g.add(createTubeArch([
      new THREE.Vector3(-0.40, 0.59, 0.18),
      new THREE.Vector3(-0.34, 0.90, 0.18),
      lML,
      new THREE.Vector3(0, 1.02, 0.18),
      lMR,
      new THREE.Vector3(0.34, 0.90, 0.18),
      new THREE.Vector3(0.40, 0.59, 0.18),
    ], 0.015, matFrame));
    g.add(createTubeArch([
      new THREE.Vector3(-0.40, 0.59, 0.64),
      new THREE.Vector3(-0.26, 0.84, 0.62),
      lRL, lRR,
      new THREE.Vector3(0.26, 0.84, 0.62),
      new THREE.Vector3(0.40, 0.59, 0.64),
    ], 0.013, matFrame));

    const armorHeadrest = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.28, 0.06), matFrame);
    armorHeadrest.position.set(0, 0.72, 0.36);
    g.add(armorHeadrest);
  } else if (canopyStyle === 'shinden') {
    // J7W1 Shinden: streamlined slim-pillar late-war windscreen + single sleek overhead arch + tapered rear fairing
    const sTL = new THREE.Vector3(-0.18, 0.97, -0.34);
    const sTR = new THREE.Vector3(0.18, 0.97, -0.34);
    g.add(createStrut(FL, sTL, 0.017, 0.019, matFrame));
    g.add(createStrut(FR, sTR, 0.017, 0.019, matFrame));
    g.add(createTubeArch([sTL, new THREE.Vector3(0, 1.005, -0.345), sTR], 0.011, matFrame));
    g.add(createTubeArch([BL, new THREE.Vector3(-0.34, 0.86, -0.26), sTL], 0.011, matFrame));
    g.add(createTubeArch([BR, new THREE.Vector3(0.34, 0.86, -0.26), sTR], 0.011, matFrame));

    g.add(createQuadPane(FL, FR, sTR, sTL, matPaneGlass));
    g.add(createQuadPane(BL, FL, sTL, new THREE.Vector3(-0.34, 0.86, -0.26), matPaneGlass));
    g.add(createQuadPane(FR, BR, new THREE.Vector3(0.34, 0.86, -0.26), sTR, matPaneGlass));

    const sApex = new THREE.Vector3(0, 1.015, 0.14);
    g.add(createTubeArch([
      new THREE.Vector3(-0.40, 0.59, 0.16),
      new THREE.Vector3(-0.32, 0.90, 0.15),
      new THREE.Vector3(-0.17, 0.995, 0.14),
      sApex,
      new THREE.Vector3(0.17, 0.995, 0.14),
      new THREE.Vector3(0.32, 0.90, 0.15),
      new THREE.Vector3(0.40, 0.59, 0.16),
    ], 0.012, matFrame));
    g.add(createTubeArch([sApex, new THREE.Vector3(0, 0.96, 0.42), new THREE.Vector3(0, 0.89, 0.64)], 0.010, matFrame));
    g.add(createTubeArch([
      new THREE.Vector3(-0.40, 0.59, 0.64),
      new THREE.Vector3(-0.24, 0.81, 0.64),
      new THREE.Vector3(0, 0.89, 0.64),
      new THREE.Vector3(0.24, 0.81, 0.64),
      new THREE.Vector3(0.40, 0.59, 0.64),
    ], 0.012, matFrame));

    const headrest = new THREE.Mesh(new THREE.BoxGeometry(0.20, 0.22, 0.05), matInterior);
    headrest.position.set(0, 0.72, 0.36);
    g.add(headrest);
  } else if (canopyStyle === 'open_savoia') {
    // 1920s open flying-boat cockpit: low curved brass-framed windscreen, NO canopy roof bars
    const matBrassRim = new THREE.MeshStandardMaterial({ color: 0xc8a44c, roughness: 0.36, metalness: 0.78 });
    const sBL = new THREE.Vector3(-0.37, 0.60, -0.38);
    const sFL = new THREE.Vector3(-0.24, 0.66, -0.58);
    const sFC = new THREE.Vector3(0, 0.68, -0.64);
    const sFR = new THREE.Vector3(0.24, 0.66, -0.58);
    const sBR = new THREE.Vector3(0.37, 0.60, -0.38);
    const sTopL = new THREE.Vector3(-0.22, 0.85, -0.44);
    const sTopC = new THREE.Vector3(0, 0.885, -0.47);
    const sTopR = new THREE.Vector3(0.22, 0.85, -0.44);
    g.add(createTubeArch([sBL, sFL, sFC, sFR, sBR], 0.014, matBrassRim));
    g.add(createTubeArch([sBL, sTopL, sTopC, sTopR, sBR], 0.011, matBrassRim));
    g.add(createQuadPane(sFL, sFR, sTopR, sTopL, matPaneGlass));
    g.add(createQuadPane(sBL, sFL, sTopL, sBL, matPaneGlass));
    g.add(createQuadPane(sFR, sBR, sBR, sTopR, matPaneGlass));
  } else if (canopyStyle === 'open_curtiss') {
    // 1920s open racer cockpit: compact angled windscreen + leather coaming, NO canopy roof bars
    const cBL = new THREE.Vector3(-0.35, 0.60, -0.36);
    const cFL = new THREE.Vector3(-0.23, 0.66, -0.56);
    const cFR = new THREE.Vector3(0.23, 0.66, -0.56);
    const cBR = new THREE.Vector3(0.35, 0.60, -0.36);
    const cTopL = new THREE.Vector3(-0.18, 0.84, -0.42);
    const cTopR = new THREE.Vector3(0.18, 0.84, -0.42);
    g.add(createStrut(cFL, cTopL, 0.013, 0.014, matFrame));
    g.add(createStrut(cFR, cTopR, 0.013, 0.014, matFrame));
    g.add(createStrut(cTopL, cTopR, 0.013, 0.014, matFrame));
    g.add(createStrut(cBL, cTopL, 0.011, 0.011, matFrame));
    g.add(createStrut(cBR, cTopR, 0.011, 0.011, matFrame));
    g.add(createQuadPane(cFL, cFR, cTopR, cTopL, matPaneGlass));
    g.add(createQuadPane(cBL, cFL, cTopL, cBL, matPaneGlass));
    g.add(createQuadPane(cFR, cBR, cBR, cTopR, matPaneGlass));
  } else if (canopyStyle === 'komet_bubble') {
    // Sleek frameless German rocket bubble windscreen + thick slanted armored headrest (center 100% open)
    const kTL = new THREE.Vector3(-0.19, 0.96, -0.34);
    const kTR = new THREE.Vector3(0.19, 0.96, -0.34);
    g.add(createStrut(FL, kTL, 0.017, 0.019, matFrame));
    g.add(createStrut(FR, kTR, 0.017, 0.019, matFrame));
    g.add(createTubeArch([kTL, new THREE.Vector3(0, 0.99, -0.35), kTR], 0.011, matFrame));
    g.add(createTubeArch([BL, new THREE.Vector3(-0.34, 0.85, -0.26), kTL], 0.012, matFrame));
    g.add(createTubeArch([BR, new THREE.Vector3(0.34, 0.85, -0.26), kTR], 0.012, matFrame));
    g.add(createQuadPane(FL, FR, kTR, kTL, matPaneGlass));
    g.add(createQuadPane(BL, FL, kTL, new THREE.Vector3(-0.34, 0.85, -0.26), matPaneGlass));
    g.add(createQuadPane(FR, BR, new THREE.Vector3(0.34, 0.85, -0.26), kTR, matPaneGlass));
    g.add(createTubeArch([
      new THREE.Vector3(-0.40, 0.59, 0.64),
      new THREE.Vector3(-0.24, 0.82, 0.62),
      new THREE.Vector3(0, 0.88, 0.60),
      new THREE.Vector3(0.24, 0.82, 0.62),
      new THREE.Vector3(0.40, 0.59, 0.64),
    ], 0.012, matFrame));
    const armorSlab = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.28, 0.07), matFrame);
    armorSlab.position.set(0, 0.72, 0.36);
    armorSlab.rotation.x = -0.18;
    g.add(armorSlab);
  } else if (canopyStyle === 'erla_haube') {
    // Bf 109 K-4 Erla Haube: crisp angled clear-view windscreen, wide open sides, single rear bow & Galland-Panzer
    const eTL = new THREE.Vector3(-0.18, 0.96, -0.34);
    const eTR = new THREE.Vector3(0.18, 0.96, -0.34);
    g.add(createStrut(FL, eTL, 0.017, 0.019, matFrame));
    g.add(createStrut(FR, eTR, 0.017, 0.019, matFrame));
    g.add(createStrut(eTL, eTR, 0.017, 0.019, matFrame));
    g.add(createStrut(BL, eTL, 0.014, 0.016, matFrame));
    g.add(createStrut(BR, eTR, 0.014, 0.016, matFrame));
    g.add(createQuadPane(FL, FR, eTR, eTL, matPaneGlass));
    g.add(createQuadPane(BL, FL, eTL, BL, matPaneGlass));
    g.add(createQuadPane(FR, BR, BR, eTR, matPaneGlass));

    g.add(createTubeArch([
      new THREE.Vector3(-0.40, 0.59, 0.48),
      new THREE.Vector3(-0.27, 0.85, 0.46),
      new THREE.Vector3(0, 0.93, 0.45),
      new THREE.Vector3(0.27, 0.85, 0.46),
      new THREE.Vector3(0.40, 0.59, 0.48),
    ], 0.013, matFrame));

    // Galland-Panzer angled armor headrest with clear upper armored glass block
    const armorBase = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.22, 0.055), matFrame);
    armorBase.position.set(0, 0.68, 0.36);
    armorBase.rotation.x = -0.18;
    g.add(armorBase);
    const armorGlass = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.14, 0.03), matPaneGlass);
    armorGlass.position.set(0, 0.83, 0.33);
    armorGlass.rotation.x = -0.18;
    g.add(armorGlass);
  } else {
    // Fw 190A-8: heavy angular RLM 66 straight-segmented frames & thick slanted German armored headrest
    const aTL = new THREE.Vector3(-0.21, 0.985, -0.34);
    const aTR = new THREE.Vector3(0.21, 0.985, -0.34);
    const aSL = new THREE.Vector3(-0.34, 0.84, -0.25);
    const aSR = new THREE.Vector3(0.34, 0.84, -0.25);
    g.add(createStrut(FL, aTL, thick, thick + 0.004, matFrame));
    g.add(createStrut(FR, aTR, thick, thick + 0.004, matFrame));
    g.add(createStrut(aTL, aTR, thick, thick + 0.004, matFrame));
    // Crisp straight-segmented side windscreen pillars
    g.add(createStrut(BL, aSL, 0.022, 0.024, matFrame));
    g.add(createStrut(aSL, aTL, 0.022, 0.024, matFrame));
    g.add(createStrut(BR, aSR, 0.022, 0.024, matFrame));
    g.add(createStrut(aSR, aTR, 0.022, 0.024, matFrame));

    // Heavy triangular German corner gussets
    for (const [topPt, sidePt, inX] of [[aTL, FL, 0.044], [aTR, FR, -0.044]]) {
      const dirDown = new THREE.Vector3().subVectors(sidePt, topPt).normalize().multiplyScalar(0.062);
      const gGeo = new THREE.BufferGeometry();
      const p2 = new THREE.Vector3(topPt.x + inX, topPt.y, topPt.z);
      const p3 = new THREE.Vector3().addVectors(topPt, dirDown);
      gGeo.setAttribute('position', new THREE.Float32BufferAttribute([
        topPt.x, topPt.y, topPt.z, p2.x, p2.y, p2.z, p3.x, p3.y, p3.z,
      ], 3));
      gGeo.computeVertexNormals();
      g.add(new THREE.Mesh(gGeo, matFrame));
    }

    g.add(createQuadPane(FL, FR, aTR, aTL, matPaneGlass));
    g.add(createQuadPane(BL, FL, aTL, aSL, matPaneGlass));
    g.add(createQuadPane(FR, BR, aSR, aTR, matPaneGlass));

    // Flat-topped straight angular canopy roof beams
    const mTL = new THREE.Vector3(-0.20, 0.995, 0.14);
    const mTR = new THREE.Vector3(0.20, 0.995, 0.14);
    const rTL = new THREE.Vector3(-0.16, 0.91, 0.56);
    const rTR = new THREE.Vector3(0.16, 0.91, 0.56);
    g.add(createStrut(aTL, mTL, 0.022, 0.022, matFrame));
    g.add(createStrut(aTR, mTR, 0.022, 0.022, matFrame));
    g.add(createStrut(mTL, rTL, 0.022, 0.022, matFrame));
    g.add(createStrut(mTR, rTR, 0.022, 0.022, matFrame));
    g.add(createStrut(mTL, mTR, 0.024, 0.024, matFrame));
    g.add(createStrut(rTL, rTR, 0.022, 0.022, matFrame));
    // Angular side ribs at mid and rear
    g.add(createStrut(new THREE.Vector3(-0.40, 0.59, 0.16), new THREE.Vector3(-0.34, 0.84, 0.15), 0.022, 0.022, matFrame));
    g.add(createStrut(new THREE.Vector3(-0.34, 0.84, 0.15), mTL, 0.022, 0.022, matFrame));
    g.add(createStrut(new THREE.Vector3(0.40, 0.59, 0.16), new THREE.Vector3(0.34, 0.84, 0.15), 0.022, 0.022, matFrame));
    g.add(createStrut(new THREE.Vector3(0.34, 0.84, 0.15), mTR, 0.022, 0.022, matFrame));
    g.add(createStrut(new THREE.Vector3(-0.40, 0.59, 0.64), rTL, 0.022, 0.022, matFrame));
    g.add(createStrut(new THREE.Vector3(0.40, 0.59, 0.64), rTR, 0.022, 0.022, matFrame));

    // Thick slanted German armored headrest / shoulder shield
    const armorSlab = new THREE.Mesh(new THREE.BoxGeometry(0.30, 0.30, 0.075), matFrame);
    armorSlab.position.set(0, 0.72, 0.38);
    armorSlab.rotation.x = -0.18;
    g.add(armorSlab);
    const pad = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.14, 0.03), matInterior);
    pad.position.set(0, 0.75, 0.335);
    pad.rotation.x = -0.18;
    g.add(pad);
  }

  return g;
}

function createStrut(p1, p2, width, depth, mat) {
  const diff = new THREE.Vector3().subVectors(p2, p1);
  const len = diff.length();
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(width, len, depth), mat);
  mesh.position.addVectors(p1, p2).multiplyScalar(0.5);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), diff.normalize());
  return mesh;
}

function createTubeArch(points, radius, mat, tubularSegs = 24) {
  const curve = new THREE.CatmullRomCurve3(points);
  const geo = new THREE.TubeGeometry(curve, tubularSegs, radius, 8, false);
  return new THREE.Mesh(geo, mat);
}

function createQuadPane(a, b, c, d, mat) {
  const geo = new THREE.BufferGeometry();
  const positions = new Float32Array([
    a.x, a.y, a.z,
    b.x, b.y, b.z,
    c.x, c.y, c.z,
    d.x, d.y, d.z,
  ]);
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setIndex([0, 1, 2, 0, 2, 3]);
  geo.computeVertexNormals();
  const mesh = new THREE.Mesh(geo, mat);
  mesh.renderOrder = 3;
  return mesh;
}

/**
 * Create a detailed 3D WW2 cockpit interior with real-time animated analog instruments,
 * 3D reflector gunsight housing & combiner glass, windscreen framing, moving stick & throttle.
 */
export function createCockpitInterior(aircraftType = 'mustang') {
  const theme = COCKPIT_THEMES[aircraftType] || COCKPIT_THEMES.mustang;
  const group = new THREE.Group();

  const canvas = document.createElement('canvas');
  canvas.width = PANEL_W;
  canvas.height = PANEL_H;
  const ctx = canvas.getContext('2d');
  renderPanelCanvas(ctx, null, theme, aircraftType);

  const panelTex = new THREE.CanvasTexture(canvas);
  panelTex.colorSpace = THREE.SRGBColorSpace;
  panelTex.anisotropy = 4;

  const matMetal = new THREE.MeshStandardMaterial({ color: theme.frameHex, roughness: 0.72, metalness: 0.35 });
  const matInterior = new THREE.MeshStandardMaterial({ color: theme.interiorHex, roughness: 0.85, metalness: 0.1 });
  const matFloor = new THREE.MeshStandardMaterial({ color: theme.floorHex || theme.interiorHex, roughness: 0.8, metalness: theme.floorHex ? 0.32 : 0.1 });
  const matGrip = new THREE.MeshStandardMaterial({ color: 0x16181a, roughness: 0.65, metalness: 0.25 });
  const matRedKnob = new THREE.MeshStandardMaterial({ color: 0xc92c2c, roughness: 0.4, metalness: 0.2 });

  // Main instrument panel face (positioned cleanly below sightline in front of pilot)
  const panelMat = new THREE.MeshStandardMaterial({
    map: panelTex,
    emissive: new THREE.Color(0xffffff),
    emissiveMap: panelTex,
    emissiveIntensity: 0.45, // subtle WW2 radium/backlit glow for readability in backlight
    roughness: 0.55,
    metalness: 0.2,
  });
  const panelFace = new THREE.Mesh(new THREE.PlaneGeometry(0.72, 0.34), panelMat);
  panelFace.position.set(0, 0.49, -0.56);
  panelFace.rotation.x = -0.22;
  group.add(panelFace);

  // Panel backing box
  const panelBox = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.38, 0.08), matMetal);
  panelBox.position.set(0, 0.49, -0.61);
  panelBox.rotation.x = -0.22;
  group.add(panelBox);

  // Glare shield (low horizontal curved cowling strictly below y <= 0.695 so front view is completely clear)
  const glareShield = new THREE.Mesh(new THREE.BoxGeometry(0.78, 0.036, 0.24), matMetal);
  glareShield.position.set(0, 0.658, -0.72);
  glareShield.rotation.x = 0.02;
  group.add(glareShield);
  const glareCurveGeo = new THREE.CylinderGeometry(0.39, 0.39, 0.24, 20, 1, false, Math.PI * 0.5, Math.PI);
  glareCurveGeo.rotateX(Math.PI / 2); // X in [-0.39,0.39], Y in [0,0.39], Z in [-0.12,0.12]
  glareCurveGeo.scale(1, 0.08, 1);    // Low arch: Y in [0, 0.031]
  const glareCurve = new THREE.Mesh(glareCurveGeo, matMetal);
  glareCurve.position.set(0, 0.664, -0.72);
  group.add(glareCurve);

  // Subtle protruding upper instrument cowl hood lip for Fw 190 stepped upper Gerätebrett
  if (theme.upperHoodLip) {
    const hoodLip = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.022, 0.068), matMetal);
    hoodLip.position.set(0, 0.652, -0.585);
    hoodLip.rotation.x = -0.08;
    group.add(hoodLip);
  }

  // Cockpit floor plate (aotake teal on Zero!) so ocean never peeks through the carved opening
  const floorPlate = new THREE.Mesh(new THREE.BoxGeometry(0.84, 0.04, 1.38), matFloor);
  floorPlate.position.set(0, 0.08, -0.02);
  group.add(floorPlate);

  // Side cockpit walls, trim wheel & toggle switches
  for (const side of [-1, 1]) {
    const wall = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.5, 1.05), matInterior);
    wall.position.set(side * 0.42, 0.34, -0.12);
    group.add(wall);

    const rail = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.036, 1.08), matMetal);
    rail.position.set(side * 0.402, 0.585, -0.12);
    group.add(rail);
  }
  // Elevator trim wheel on left sidewall
  const trimWheel = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.065, 0.018, 16), matGrip);
  trimWheel.rotation.z = Math.PI / 2;
  trimWheel.position.set(-0.38, 0.46, -0.08);
  group.add(trimWheel);
  const trimRim = new THREE.Mesh(new THREE.TorusGeometry(0.065, 0.008, 6, 16), matMetal);
  trimRim.rotation.y = Math.PI / 2;
  trimRim.position.set(-0.38, 0.46, -0.08);
  group.add(trimRim);
  // Right side electrical switch bank
  const switchBox = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.045, 0.24), matMetal);
  switchBox.position.set(0.365, 0.45, -0.32);
  group.add(switchBox);
  const matChrome = new THREE.MeshStandardMaterial({ color: 0xcbd2d9, roughness: 0.25, metalness: 0.9 });
  for (let i = 0; i < 4; i++) {
    const tog = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, 0.024, 6), matChrome);
    tog.rotation.z = 0.65;
    tog.position.set(0.34, 0.478, -0.39 + i * 0.048);
    group.add(tog);
  }

  // Side throttle quadrant (left side)
  const throttleBase = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.08, 0.26), matMetal);
  throttleBase.position.set(-0.35, 0.44, -0.3);
  group.add(throttleBase);

  const throttlePivot = new THREE.Group();
  throttlePivot.position.set(-0.35, 0.45, -0.3);
  if (theme.twinThrottle) {
    for (const dx of [-0.018, 0.018]) {
      const arm = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.14, 0.016), matMetal);
      arm.position.set(dx, 0.07, 0);
      throttlePivot.add(arm);
      const knob = new THREE.Mesh(new THREE.CylinderGeometry(0.019, 0.019, 0.028, 10), matRedKnob);
      knob.rotation.z = Math.PI / 2;
      knob.position.set(dx, 0.14, 0);
      throttlePivot.add(knob);
    }
  } else {
    const thrArm = new THREE.Mesh(new THREE.BoxGeometry(0.015, 0.14, 0.018), matMetal);
    thrArm.position.y = 0.07;
    throttlePivot.add(thrArm);
    const thrKnob = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.055, 10), matRedKnob);
    thrKnob.rotation.z = Math.PI / 2;
    thrKnob.position.set(0.018, 0.14, 0);
    throttlePivot.add(thrKnob);
  }
  group.add(throttlePivot);

  // Animated control stick / P-38 control wheel yoke
  const stickPivot = new THREE.Group();
  stickPivot.position.set(0, 0.06, -0.26);
  let yokeWheelPivot = null;
  if (theme.stickStyle === 'yoke') {
    const column = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.026, 0.34, 10), matMetal);
    column.position.y = 0.17;
    stickPivot.add(column);
    yokeWheelPivot = new THREE.Group();
    yokeWheelPivot.position.set(0, 0.34, 0.03);
    const crossBar = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.022, 0.022), matMetal);
    yokeWheelPivot.add(crossBar);
    for (const side of [-1, 1]) {
      const horn = new THREE.Mesh(new THREE.CylinderGeometry(0.017, 0.017, 0.13, 10), matGrip);
      horn.position.set(side * 0.12, 0.055, 0);
      yokeWheelPivot.add(horn);
      const trigger = new THREE.Mesh(new THREE.SphereGeometry(0.011, 8, 8), matRedKnob);
      trigger.position.set(side * 0.12, 0.115, 0.012);
      yokeWheelPivot.add(trigger);
    }
    stickPivot.add(yokeWheelPivot);
  } else {
    const stickShaft = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.02, 0.38, 8), matMetal);
    stickShaft.position.y = 0.19;
    stickPivot.add(stickShaft);
    if (theme.stickStyle === 'spade') {
      const spade = new THREE.Mesh(new THREE.TorusGeometry(0.052, 0.011, 8, 18), matGrip);
      spade.position.y = 0.40;
      stickPivot.add(spade);
      const fireBtn = new THREE.Mesh(new THREE.SphereGeometry(0.012, 8, 8), matRedKnob);
      fireBtn.position.set(0, 0.40, 0.015);
      stickPivot.add(fireBtn);
    } else {
      const stickGrip = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.019, 0.12, 8), matGrip);
      stickGrip.position.y = 0.36;
      stickGrip.rotation.x = 0.2;
      stickPivot.add(stickGrip);
      const gunTrigger = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.025, 0.02), matRedKnob);
      gunTrigger.position.set(0, 0.425, 0.005);
      stickPivot.add(gunTrigger);
    }
  }
  group.add(stickPivot);

  // Per-aircraft 3D optical gunsight housing & combiner glass
  group.add(buildGunsight(theme.sightStyle, matMetal, matGrip));

  // --- Per-Aircraft Armored Windscreen & Canopy Frame (center sightline always clear) ---
  const matFrame = new THREE.MeshStandardMaterial({
    color: theme.frameHex,
    roughness: 0.52,
    metalness: 0.58,
  });
  const matPaneGlass = new THREE.MeshPhysicalMaterial({
    color: 0xcce8f8,
    transparent: true,
    opacity: 0.08,
    roughness: 0.05,
    metalness: 0.1,
    clearcoat: 1.0,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  group.add(buildCanopyFrame(theme.canopyStyle || 'bubble', matFrame, matInterior, matPaneGlass));

  let redrawAccum = 0.05; // force initial draw

  return {
    group,
    update(state, dt, shouldDrawCanvas = true) {
      // Animate stick / yoke and throttle smoothly every frame
      if (yokeWheelPivot) {
        stickPivot.rotation.z = 0;
        yokeWheelPivot.rotation.z = -(state?.aileron || 0) * 0.65;
      } else {
        stickPivot.rotation.z = -(state?.aileron || 0) * 0.32;
      }
      stickPivot.rotation.x = -(state?.elevator || 0) * 0.28;
      const thrNorm = clamp((state?.throttle || 0) / 1.12, 0, 1);
      throttlePivot.rotation.x = -0.65 + thrNorm * 1.3;

      if (!shouldDrawCanvas) return;
      redrawAccum += dt || 0.016;
      if (redrawAccum >= 0.033) {
        redrawAccum = 0;
        renderPanelCanvas(ctx, state, theme, aircraftType);
        panelTex.needsUpdate = true;
      }
    },
  };
}
