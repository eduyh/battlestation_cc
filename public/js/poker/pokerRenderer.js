// Three.js WW2 Bunker Poker Table Renderer for BATTLE STATION : POKR (max 10 soldiers)
// Reuses real WW2 soldier rigs from ../army/armyMesh.js seated on stenciled ammo crates
// around a high-detail walnut & baize-felt oval table beneath a warm swaying bunker lamp.
import * as THREE from 'three';
import {
  POKER_MAX_SEATS,
  POKER_RANK_LABEL,
  POKER_SUIT_SYMBOL,
  parseCard,
} from '../../games/poker/PokerEngine.js';
import { createSoldierMesh } from '../army/armyMesh.js';

const TABLE_RX = 2.65;
const TABLE_RZ = 1.62;
const TABLE_TOP_Y = 0.78;
const SEAT_RX = 3.25;
const SEAT_RZ = 2.15;

function makeRnd(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function makeBumpFromCanvas(srcCanvas, repeatX = 1, repeatY = 1) {
  const w = srcCanvas.width;
  const h = srcCanvas.height;
  const bc = document.createElement('canvas');
  bc.width = w;
  bc.height = h;
  const bctx = bc.getContext('2d');
  const sctx = srcCanvas.getContext('2d');
  const src = sctx.getImageData(0, 0, w, h);
  const dst = bctx.createImageData(w, h);
  const sd = src.data;
  const dd = dst.data;
  for (let i = 0; i < sd.length; i += 4) {
    const lum = Math.min(255, Math.max(0, Math.round(sd[i] * 0.299 + sd[i + 1] * 0.587 + sd[i + 2] * 0.114)));
    dd[i] = lum;
    dd[i + 1] = lum;
    dd[i + 2] = lum;
    dd[i + 3] = 255;
  }
  bctx.putImageData(dst, 0, 0);
  const tex = new THREE.CanvasTexture(bc);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.colorSpace = THREE.NoColorSpace;
  return tex;
}

function makeFeltTexturePair() {
  const w = 1024;
  const h = 640;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  const rnd = makeRnd(19440606);

  const grad = ctx.createRadialGradient(w * 0.5, h * 0.5, 42, w * 0.5, h * 0.5, 560);
  grad.addColorStop(0.0, '#2e764e');
  grad.addColorStop(0.65, '#1e5437');
  grad.addColorStop(1.0, '#10311f');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // Fine woven wool-baize micro-grain
  for (let i = 0; i < 8200; i++) {
    ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.032)' : 'rgba(8,20,12,0.045)';
    ctx.fillRect(rnd() * w, rnd() * h, 2 + rnd() * 2, 1.5);
  }
  // Subtle chalk/glass ring wear marks from late-night bunker games
  ctx.strokeStyle = 'rgba(220,210,180,0.06)';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.arc(w * 0.72, h * 0.36, 34, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(w * 0.25, h * 0.62, 26, 0, Math.PI * 2);
  ctx.stroke();

  // Crisp double gold betting oval
  ctx.strokeStyle = 'rgba(242, 222, 152, 0.44)';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.ellipse(w * 0.5, h * 0.5, 392, 216, 0, 0, Math.PI * 2);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(242, 222, 152, 0.24)';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.ellipse(w * 0.5, h * 0.5, 378, 202, 0, 0, Math.PI * 2);
  ctx.stroke();

  // Sharp stenciled emblem
  ctx.fillStyle = 'rgba(244, 224, 156, 0.18)';
  ctx.font = '900 44px serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('BATTLE STATION : POKR', w * 0.5, h * 0.34);
  ctx.font = '700 22px monospace';
  ctx.fillText("OFFICERS & ENLISTED MESS • HOLD'EM", w * 0.5, h * 0.66);

  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  const bump = makeBumpFromCanvas(c, 1, 1);
  return { map, bump };
}

function makeWalnutRailTexturePair() {
  const s = 512;
  const c = document.createElement('canvas');
  c.width = s;
  c.height = s;
  const ctx = c.getContext('2d');
  const rnd = makeRnd(19440812);
  ctx.fillStyle = '#5a361d';
  ctx.fillRect(0, 0, s, s);
  for (let y = 0; y < s; y++) {
    const wave = Math.sin(y * 0.14) * 14 + Math.sin(y * 0.04) * 9;
    const r = Math.max(0, Math.min(255, Math.round(96 + wave)));
    const g = Math.max(0, Math.min(255, Math.round(58 + wave * 0.65)));
    const b = Math.max(0, Math.min(255, Math.round(32 + wave * 0.40)));
    ctx.fillStyle = `rgb(${r},${g},${b})`;
    ctx.fillRect(0, y, s, 1);
  }
  ctx.strokeStyle = 'rgba(28,14,6,0.28)';
  for (let i = 0; i < 40; i++) {
    ctx.beginPath();
    const y0 = rnd() * s;
    ctx.moveTo(0, y0);
    ctx.bezierCurveTo(s * 0.33, y0 + (rnd() - 0.5) * 14, s * 0.66, y0 + (rnd() - 0.5) * 14, s, y0);
    ctx.stroke();
  }
  const map = new THREE.CanvasTexture(c);
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(3, 1);
  map.colorSpace = THREE.SRGBColorSpace;
  const bump = makeBumpFromCanvas(c, 3, 1);
  return { map, bump };
}

function makeConcreteWallTexturePair() {
  const s = 512;
  const c = document.createElement('canvas');
  c.width = s;
  c.height = s;
  const ctx = c.getContext('2d');
  const rnd = makeRnd(19440614);
  ctx.fillStyle = '#474036';
  ctx.fillRect(0, 0, s, s);
  for (let y = 0; y < s; y += 64) {
    const v = Math.floor(rnd() * 12) - 6;
    ctx.fillStyle = `rgb(${74 + v},${67 + v},${57 + v})`;
    ctx.fillRect(0, y, s, 62);
    ctx.fillStyle = 'rgba(18,14,10,0.42)';
    ctx.fillRect(0, y + 62, s, 2);
  }
  for (let y = 32; y < s; y += 128) {
    for (let x = 64; x < s; x += 128) {
      ctx.fillStyle = 'rgba(16,14,12,0.62)';
      ctx.beginPath();
      ctx.arc(x, y, 5, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  // Damp streaks & hairline cracks
  for (let x = 0; x < s; x += 36) {
    const g = ctx.createLinearGradient(0, 0, 0, 120 + (x * 7) % 180);
    g.addColorStop(0, 'rgba(20,16,12,0.34)');
    g.addColorStop(1, 'rgba(20,16,12,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x, 0, 10 + (x % 14), 240);
  }
  ctx.strokeStyle = 'rgba(18,14,10,0.46)';
  ctx.lineWidth = 1.6;
  for (let i = 0; i < 6; i++) {
    let cx = rnd() * s;
    let cy = rnd() * s;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    for (let k = 0; k < 5; k++) {
      cx += (rnd() - 0.5) * 44;
      cy += rnd() * 38;
      ctx.lineTo(cx, cy);
    }
    ctx.stroke();
  }
  for (let i = 0; i < 2800; i++) {
    ctx.fillStyle = i % 2 === 0 ? 'rgba(255,244,224,0.04)' : 'rgba(12,10,8,0.12)';
    ctx.fillRect(rnd() * s, rnd() * s, 2 + rnd() * 4, 2 + rnd() * 3);
  }
  const map = new THREE.CanvasTexture(c);
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(3, 1);
  map.colorSpace = THREE.SRGBColorSpace;
  const bump = makeBumpFromCanvas(c, 3, 1);
  return { map, bump };
}

function makeFloorPlankTexturePair() {
  const s = 512;
  const c = document.createElement('canvas');
  c.width = s;
  c.height = s;
  const ctx = c.getContext('2d');
  const rnd = makeRnd(19440905);
  ctx.fillStyle = '#2d231a';
  ctx.fillRect(0, 0, s, s);
  const rows = 10;
  const rh = s / rows;
  for (let r = 0; r < rows; r++) {
    const y = r * rh;
    const v = Math.floor(rnd() * 14) - 7;
    ctx.fillStyle = `rgb(${56 + v},${44 + v},${32 + v})`;
    ctx.fillRect(0, y + 1.5, s, rh - 3);
    ctx.strokeStyle = 'rgba(22,16,10,0.30)';
    for (let g = 0; g < 6; g++) {
      const gy = y + 6 + (g / 6) * (rh - 12);
      ctx.beginPath();
      ctx.moveTo(0, gy);
      ctx.bezierCurveTo(s * 0.33, gy + (rnd() - 0.5) * 6, s * 0.66, gy + (rnd() - 0.5) * 6, s, gy);
      ctx.stroke();
    }
    ctx.fillStyle = 'rgba(14,10,6,0.62)';
    ctx.fillRect(0, y + rh - 2.5, s, 2.5);
    ctx.fillRect((r * 139) % s, y, 2.5, rh);
    for (const nx of [(r * 139 + 12) % s, (r * 139 + s - 12) % s]) {
      ctx.beginPath();
      ctx.arc(nx, y + 10, 2.5, 0, Math.PI * 2);
      ctx.arc(nx, y + rh - 10, 2.5, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  const map = new THREE.CanvasTexture(c);
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(4, 4);
  map.colorSpace = THREE.SRGBColorSpace;
  const bump = makeBumpFromCanvas(c, 4, 4);
  return { map, bump };
}

function makeAmmoCrateTexturePair() {
  const s = 256;
  const c = document.createElement('canvas');
  c.width = s;
  c.height = s;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#4e4530';
  ctx.fillRect(0, 0, s, s);
  for (let y = 0; y < s; y += 64) {
    ctx.fillStyle = y % 128 === 0 ? '#554b35' : '#4a412d';
    ctx.fillRect(0, y + 2, s, 60);
    ctx.fillStyle = 'rgba(20,16,10,0.46)';
    ctx.fillRect(0, y + 62, s, 2);
  }
  ctx.strokeStyle = '#362f20';
  ctx.lineWidth = 18;
  ctx.strokeRect(9, 9, s - 18, s - 18);
  ctx.fillStyle = 'rgba(222,208,162,0.45)';
  ctx.font = '800 22px monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('AMMO • 30 CAL', s * 0.5, s * 0.44);
  ctx.font = '700 16px monospace';
  ctx.fillText('ORDNANCE DEPT', s * 0.5, s * 0.60);
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  const bump = makeBumpFromCanvas(c, 1, 1);
  return { map, bump };
}

function makeChipTextures(baseHex, stripeHex) {
  const s = 128;
  // Top face medallion
  const ct = document.createElement('canvas');
  ct.width = s;
  ct.height = s;
  const tctx = ct.getContext('2d');
  tctx.fillStyle = baseHex;
  tctx.fillRect(0, 0, s, s);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    tctx.save();
    tctx.translate(s * 0.5, s * 0.5);
    tctx.rotate(a);
    tctx.fillStyle = stripeHex;
    tctx.fillRect(-7, -s * 0.5, 14, 18);
    tctx.restore();
  }
  tctx.strokeStyle = stripeHex;
  tctx.lineWidth = 5;
  tctx.beginPath();
  tctx.arc(s * 0.5, s * 0.5, s * 0.30, 0, Math.PI * 2);
  tctx.stroke();
  tctx.strokeStyle = 'rgba(255,255,255,0.25)';
  tctx.lineWidth = 2;
  tctx.beginPath();
  tctx.arc(s * 0.5, s * 0.5, s * 0.22, 0, Math.PI * 2);
  tctx.stroke();
  const topTex = new THREE.CanvasTexture(ct);
  topTex.colorSpace = THREE.SRGBColorSpace;

  // Cylinder side edge spots
  const cs = document.createElement('canvas');
  cs.width = 256;
  cs.height = 32;
  const sctx = cs.getContext('2d');
  sctx.fillStyle = baseHex;
  sctx.fillRect(0, 0, 256, 32);
  sctx.fillStyle = stripeHex;
  for (let i = 0; i < 6; i++) {
    sctx.fillRect(i * (256 / 6) + 10, 0, 14, 32);
  }
  const sideTex = new THREE.CanvasTexture(cs);
  sideTex.wrapS = THREE.RepeatWrapping;
  sideTex.colorSpace = THREE.SRGBColorSpace;
  return { topTex, sideTex };
}

function makeDealerButtonTexture() {
  const s = 128;
  const c = document.createElement('canvas');
  c.width = s;
  c.height = s;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(s * 0.45, s * 0.40, 8, s * 0.5, s * 0.5, s * 0.5);
  g.addColorStop(0, '#fff0b2');
  g.addColorStop(0.7, '#d9ab49');
  g.addColorStop(1, '#916c22');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, s, s);
  ctx.strokeStyle = '#5c4212';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.arc(s * 0.5, s * 0.5, s * 0.40, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = '#3d2a08';
  ctx.font = '900 26px serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('DEALER', s * 0.5, s * 0.52);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeTacticalMapTexture() {
  const w = 512;
  const h = 320;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#cbbca0';
  ctx.fillRect(0, 0, w, h);
  // Coastline sea wash
  ctx.fillStyle = '#6f8794';
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(w, 0);
  ctx.lineTo(w, 84);
  ctx.bezierCurveTo(380, 62, 240, 128, 120, 96);
  ctx.lineTo(0, 118);
  ctx.closePath();
  ctx.fill();
  // Sector grid lines
  ctx.strokeStyle = 'rgba(54,48,36,0.32)';
  ctx.lineWidth = 1.5;
  for (let x = 0; x <= w; x += 64) {
    ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke();
  }
  for (let y = 0; y <= h; y += 64) {
    ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke();
  }
  // Red advance arrows & objective rings
  ctx.strokeStyle = '#9c2d24';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(150, 74); ctx.lineTo(190, 185);
  ctx.moveTo(310, 68); ctx.lineTo(300, 198);
  ctx.stroke();
  for (const [ox, oy] of [[192, 195], [302, 208], [398, 174]]) {
    ctx.beginPath();
    ctx.arc(ox, oy, 18, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.fillStyle = '#2c251c';
  ctx.font = '900 18px monospace';
  ctx.fillText('SECTOR NORMANDY • 1944', 18, h - 18);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeLightConeTexture() {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 128;
  const ctx = c.getContext('2d');
  const g = ctx.createLinearGradient(0, 0, 0, 128);
  g.addColorStop(0.0, 'rgba(255,232,175,0.28)');
  g.addColorStop(0.4, 'rgba(255,222,155,0.11)');
  g.addColorStop(1.0, 'rgba(255,212,140,0.0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 128);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeSmokeMoteTexture() {
  const c = document.createElement('canvas');
  c.width = 32;
  c.height = 32;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(16, 16, 0, 16, 16, 16);
  g.addColorStop(0.0, 'rgba(255,244,218,0.82)');
  g.addColorStop(0.45, 'rgba(235,218,184,0.34)');
  g.addColorStop(1.0, 'rgba(235,218,184,0.0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 32, 32);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeCardBackTexture() {
  const w = 256;
  const h = 352;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#efe2c3';
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = '#36462f';
  ctx.fillRect(16, 16, w - 32, h - 32);
  // Subtle olive-gold diamond lattice
  ctx.strokeStyle = 'rgba(214,180,108,0.22)';
  ctx.lineWidth = 2;
  for (let i = -h; i < w + h; i += 24) {
    ctx.beginPath(); ctx.moveTo(i, 16); ctx.lineTo(i + h, h - 16); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(i, h - 16); ctx.lineTo(i + h, 16); ctx.stroke();
  }
  ctx.strokeStyle = '#d6b46c';
  ctx.lineWidth = 6;
  ctx.strokeRect(26, 26, w - 52, h - 52);
  ctx.lineWidth = 2;
  ctx.strokeRect(36, 36, w - 72, h - 72);
  // Sharper center star medallion
  ctx.fillStyle = '#d6b46c';
  ctx.beginPath();
  ctx.arc(w * 0.5, h * 0.5, 58, 0, Math.PI * 2);
  ctx.fillStyle = '#293724';
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#e0be72';
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const r = i % 2 === 0 ? 48 : 20;
    const a = -Math.PI * 0.5 + (i / 10) * Math.PI * 2;
    const px = w * 0.5 + Math.cos(a) * r;
    const py = h * 0.5 + Math.sin(a) * r;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fill();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeCardFaceTexture(code) {
  const card = parseCard(code);
  const w = 256;
  const h = 352;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  // Aged linen parchment face
  ctx.fillStyle = '#f6eedb';
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = 'rgba(130,112,82,0.08)';
  ctx.lineWidth = 1;
  for (let y = 0; y < h; y += 6) {
    ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke();
  }
  ctx.strokeStyle = '#b4a585';
  ctx.lineWidth = 8;
  ctx.strokeRect(4, 4, w - 8, h - 8);
  ctx.strokeStyle = 'rgba(120,104,76,0.28)';
  ctx.lineWidth = 2;
  ctx.strokeRect(18, 18, w - 36, h - 36);

  if (card) {
    const red = card.suit === 'h' || card.suit === 'd';
    const col = red ? '#b72822' : '#1f2326';
    const rTxt = POKER_RANK_LABEL[card.rank];
    const sTxt = POKER_SUIT_SYMBOL[card.suit];
    ctx.fillStyle = col;

    // Top-left index
    ctx.font = '900 58px Georgia, serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText(rTxt, 24, 20);
    ctx.font = '700 48px serif';
    ctx.fillText(sTxt, 28, 78);

    // Bottom-right rotated 180-degree index
    ctx.save();
    ctx.translate(w, h);
    ctx.rotate(Math.PI);
    ctx.font = '900 58px Georgia, serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText(rTxt, 24, 20);
    ctx.font = '700 48px serif';
    ctx.fillText(sTxt, 28, 78);
    ctx.restore();

    // Crisp central suit emblem
    ctx.font = '700 132px serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(sTxt, w * 0.5, h * 0.51);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export class PokerRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    this._disposed = false;
    this._ownedGeos = [];
    this._ownedMats = [];
    this._ownedTexs = [];

    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(window.innerWidth, window.innerHeight, false);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.12;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this._maxAniso = Math.min(8, this.renderer.capabilities?.getMaxAnisotropy?.() || 4);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x16120e);
    this.scene.fog = new THREE.FogExp2(0x1a140f, 0.062);

    this.camera = new THREE.PerspectiveCamera(52, window.innerWidth / Math.max(1, window.innerHeight), 0.1, 40);
    this._camPos = new THREE.Vector3(0, 4.6, 5.4);
    this._camLook = new THREE.Vector3(0, 0.9, 0);
    this._tmpVec = new THREE.Vector3();
    this._tmpDealerGoal = new THREE.Vector3();
    this._goalPos = new THREE.Vector3();
    this._goalLook = new THREE.Vector3();

    // Warm WW2 bunker lamp lighting w/ real-time shadows + procedural indoor IBL
    const hemi = new THREE.HemisphereLight(0xffdfb0, 0x261d14, 0.56);
    this.scene.add(hemi);

    const lampSpot = new THREE.SpotLight(0xffdf9e, 46, 18, Math.PI * 0.44, 0.58, 1.35);
    lampSpot.position.set(0, 3.6, 0);
    lampSpot.target.position.set(0, 0.5, 0);
    lampSpot.castShadow = true;
    lampSpot.shadow.mapSize.set(2048, 2048);
    lampSpot.shadow.bias = -0.0005;
    lampSpot.shadow.normalBias = 0.02;
    lampSpot.shadow.camera.near = 0.6;
    lampSpot.shadow.camera.far = 12;
    this._lampSpot = lampSpot;
    this.scene.add(lampSpot, lampSpot.target);

    const fillWarm = new THREE.PointLight(0xffba6e, 9, 14);
    fillWarm.position.set(0, 2.2, 2.5);
    this.scene.add(fillWarm);

    this._envMap = this._buildBunkerEnvMap();
    this.scene.environment = this._envMap;

    this._buildRoom();
    this._buildTable();
    this._buildPerimeterProps();
    this._buildSmokeMotes();

    this._cardBackTex = this._ownTex(makeCardBackTexture());
    this._cardBackTex.anisotropy = this._maxAniso;
    this._cardTexCache = new Map();
    this._cardGeo = this._ownGeo(new THREE.PlaneGeometry(0.28, 0.39));
    this._cardBackMat = this._ownMat(new THREE.MeshStandardMaterial({ map: this._cardBackTex, roughness: 0.72, side: THREE.DoubleSide }));

    // Striped vintage clay poker chips (side + top medallion materials)
    this._chipGeo = this._ownGeo(new THREE.CylinderGeometry(0.085, 0.085, 0.026, 16));
    const goldChip = makeChipTextures('#d9a83c', '#fff3c4');
    const blueChip = makeChipTextures('#2f6db8', '#e6f0fa');
    const redChip = makeChipTextures('#b83c32', '#fae8e6');
    this._ownTex(goldChip.topTex); this._ownTex(goldChip.sideTex);
    this._ownTex(blueChip.topTex); this._ownTex(blueChip.sideTex);
    this._ownTex(redChip.topTex); this._ownTex(redChip.sideTex);
    this._chipMatGold = [
      this._ownMat(new THREE.MeshStandardMaterial({ map: goldChip.sideTex, roughness: 0.42, metalness: 0.16 })),
      this._ownMat(new THREE.MeshStandardMaterial({ map: goldChip.topTex, roughness: 0.40, metalness: 0.16 })),
      this._ownMat(new THREE.MeshStandardMaterial({ map: goldChip.topTex, roughness: 0.40, metalness: 0.16 })),
    ];
    this._chipMatBlue = [
      this._ownMat(new THREE.MeshStandardMaterial({ map: blueChip.sideTex, roughness: 0.44, metalness: 0.14 })),
      this._ownMat(new THREE.MeshStandardMaterial({ map: blueChip.topTex, roughness: 0.42, metalness: 0.14 })),
      this._ownMat(new THREE.MeshStandardMaterial({ map: blueChip.topTex, roughness: 0.42, metalness: 0.14 })),
    ];
    this._chipMatRed = [
      this._ownMat(new THREE.MeshStandardMaterial({ map: redChip.sideTex, roughness: 0.44, metalness: 0.14 })),
      this._ownMat(new THREE.MeshStandardMaterial({ map: redChip.topTex, roughness: 0.42, metalness: 0.14 })),
      this._ownMat(new THREE.MeshStandardMaterial({ map: redChip.topTex, roughness: 0.42, metalness: 0.14 })),
    ];
    this._ringGeo = this._ownGeo(new THREE.RingGeometry(0.42, 0.50, 24));
    this._ringGeo.rotateX(-Math.PI / 2);

    // Shared articulated arm & hand geometries/materials (attached when building soldier rigs)
    const armR = 0.054;
    this._armUpperGeo = this._ownGeo(new THREE.CylinderGeometry(armR * 1.08, armR * 0.90, 0.26, 8));
    this._armUpperGeo.translate(0, -0.13, 0);
    this._armElbowGeo = this._ownGeo(new THREE.SphereGeometry(armR * 0.90, 8, 6));
    this._armForeGeo = this._ownGeo(new THREE.CylinderGeometry(armR * 0.88, armR * 0.72, 0.24, 8));
    this._armForeGeo.translate(0, -0.12, 0);
    this._armCuffGeo = this._ownGeo(new THREE.CylinderGeometry(armR * 0.78, armR * 0.78, 0.034, 8));
    this._handPalmGeo = this._ownGeo(new THREE.SphereGeometry(0.044, 8, 6));
    this._handFingersGeo = this._ownGeo(new THREE.BoxGeometry(0.050, 0.046, 0.024));
    this._handThumbGeo = this._ownGeo(new THREE.CylinderGeometry(0.013, 0.011, 0.048, 6));

    this._armMats = {
      blue: {
        uniform: this._ownMat(new THREE.MeshStandardMaterial({ color: 0x6e6a46, roughness: 0.86, metalness: 0.03 })),
        uniformAlt: this._ownMat(new THREE.MeshStandardMaterial({ color: 0x586240, roughness: 0.86, metalness: 0.03 })),
        skin: this._ownMat(new THREE.MeshStandardMaterial({ color: 0xddb593, roughness: 0.78, metalness: 0.0 })),
      },
      red: {
        uniform: this._ownMat(new THREE.MeshStandardMaterial({ color: 0x4f5a55, roughness: 0.86, metalness: 0.03 })),
        uniformAlt: this._ownMat(new THREE.MeshStandardMaterial({ color: 0x434d49, roughness: 0.86, metalness: 0.03 })),
        skin: this._ownMat(new THREE.MeshStandardMaterial({ color: 0xd9b18f, roughness: 0.78, metalness: 0.0 })),
      },
    };

    this._seatPos = [];
    for (let i = 0; i < POKER_MAX_SEATS; i++) {
      // Seat 0 sits front-center (+Z), advancing clockwise around the oval
      const theta = Math.PI * 0.5 + (i / POKER_MAX_SEATS) * Math.PI * 2;
      this._seatPos.push({
        theta,
        x: Math.cos(theta) * SEAT_RX,
        z: Math.sin(theta) * SEAT_RZ,
        tx: Math.cos(theta) * (TABLE_RX - 0.55),
        tz: Math.sin(theta) * (TABLE_RZ - 0.40),
        bx: Math.cos(theta) * (TABLE_RX - 1.05),
        bz: Math.sin(theta) * (TABLE_RZ - 0.72),
      });
    }

    // Stenciled wooden ammo-crate stools for all 10 seats
    const cratePair = makeAmmoCrateTexturePair();
    this._ownTex(cratePair.map);
    this._ownTex(cratePair.bump);
    const crateGeo = this._ownGeo(new THREE.BoxGeometry(0.56, 0.44, 0.44));
    const crateMat = this._ownMat(new THREE.MeshStandardMaterial({
      map: cratePair.map,
      bumpMap: cratePair.bump,
      bumpScale: 0.025,
      roughness: 0.88,
    }));
    this._stools = this._seatPos.map((sp) => {
      const m = new THREE.Mesh(crateGeo, crateMat);
      m.position.set(sp.x, 0.22, sp.z);
      m.lookAt(0, 0.22, 0);
      m.castShadow = true;
      m.receiveShadow = true;
      this.scene.add(m);
      return m;
    });

    // Engraved brass DEALER button puck
    const dealerTex = this._ownTex(makeDealerButtonTexture());
    const dealerSideMat = this._ownMat(new THREE.MeshStandardMaterial({ color: 0xc99c3c, roughness: 0.30, metalness: 0.82 }));
    const dealerTopMat = this._ownMat(new THREE.MeshStandardMaterial({ map: dealerTex, roughness: 0.28, metalness: 0.78 }));
    this.dealerBtn = new THREE.Mesh(
      this._ownGeo(new THREE.CylinderGeometry(0.115, 0.115, 0.032, 22)),
      [dealerSideMat, dealerTopMat, dealerSideMat],
    );
    this.dealerBtn.position.set(0, TABLE_TOP_Y + 0.02, 0.95);
    this.dealerBtn.castShadow = true;
    this.dealerBtn.receiveShadow = true;
    this.scene.add(this.dealerBtn);

    // Center deck shoe
    this.deckShoe = new THREE.Mesh(
      this._ownGeo(new THREE.BoxGeometry(0.30, 0.11, 0.40)),
      this._cardBackMat,
    );
    this.deckShoe.position.set(-0.98, TABLE_TOP_Y + 0.06, -0.45);
    this.deckShoe.rotation.y = 0.2;
    this.deckShoe.castShadow = true;
    this.deckShoe.receiveShadow = true;
    this.scene.add(this.deckShoe);

    this.soldierRigs = new Map(); // seat -> { key, rig }
    this.fxGroup = new THREE.Group();
    this.scene.add(this.fxGroup);

    // Pre-allocated dynamic pools (reused every frame without creating/destroying GPU buffers)
    this._boardCardMeshes = [];
    for (let cIdx = 0; cIdx < 5; cIdx++) {
      const m = new THREE.Mesh(this._cardGeo, this._cardBackMat);
      m.rotation.x = -Math.PI / 2;
      m.position.set((cIdx - 2) * 0.36, TABLE_TOP_Y + 0.052, 0.0);
      m.receiveShadow = true;
      m.castShadow = false;
      m.visible = false;
      this.fxGroup.add(m);
      this._boardCardMeshes.push(m);
    }

    this._potStack = this._makePooledChipStack(8, this._chipMatGold);
    this._potStack.position.set(0.0, TABLE_TOP_Y + 0.04, 0.44);

    this._seatRingMeshes = [];
    this._seatChipStacks = [];
    this._seatBetStacks = [];
    this._holeCardMeshes = [];
    for (let i = 0; i < POKER_MAX_SEATS; i++) {
      const sp = this._seatPos[i];

      const ringMat = this._ownMat(new THREE.MeshBasicMaterial({
        color: 0x5eb0ff,
        transparent: true,
        opacity: 0.65,
        side: THREE.DoubleSide,
      }));
      const ring = new THREE.Mesh(this._ringGeo, ringMat);
      ring.position.set(sp.x, 0.03, sp.z);
      ring.visible = false;
      this.fxGroup.add(ring);
      this._seatRingMeshes.push(ring);

      const chipStack = this._makePooledChipStack(8, this._chipMatBlue);
      chipStack.position.set(sp.tx + Math.sin(sp.theta) * 0.16, TABLE_TOP_Y + 0.04, sp.tz - Math.cos(sp.theta) * 0.16);
      this._seatChipStacks.push(chipStack);

      const betStack = this._makePooledChipStack(8, this._chipMatGold);
      betStack.position.set(sp.bx, TABLE_TOP_Y + 0.04, sp.bz);
      this._seatBetStacks.push(betStack);

      const holes = [];
      for (let h = 0; h < 2; h++) {
        const cardMesh = new THREE.Mesh(this._cardGeo, this._cardBackMat);
        cardMesh.rotation.x = -Math.PI / 2;
        cardMesh.rotation.z = -(sp.theta - Math.PI / 2) + (h === 0 ? 0.12 : -0.12);
        const off = (h === 0 ? -0.11 : 0.11);
        cardMesh.position.set(
          sp.tx + Math.sin(sp.theta) * off,
          TABLE_TOP_Y + 0.05 + h * 0.004,
          sp.tz - Math.cos(sp.theta) * off,
        );
        cardMesh.receiveShadow = true;
        cardMesh.castShadow = false;
        cardMesh.visible = false;
        this.fxGroup.add(cardMesh);
        holes.push(cardMesh);
      }
      this._holeCardMeshes.push(holes);
    }

    this._elapsed = 0;
  }

  _ownGeo(g) {
    this._ownedGeos.push(g);
    return g;
  }

  _ownMat(m) {
    this._ownedMats.push(m);
    return m;
  }

  _ownTex(t) {
    this._ownedTexs.push(t);
    return t;
  }

  _buildBunkerEnvMap() {
    if (!this.renderer || typeof document === 'undefined' || !THREE.PMREMGenerator) return null;
    try {
      const pmrem = new THREE.PMREMGenerator(this.renderer);
      const envScene = new THREE.Scene();
      const c = document.createElement('canvas');
      c.width = 256;
      c.height = 128;
      const ctx = c.getContext('2d');
      const g = ctx.createLinearGradient(0, 0, 0, 128);
      g.addColorStop(0.0, '#ffecd0');
      g.addColorStop(0.28, '#9b7b52');
      g.addColorStop(0.55, '#3b2e22');
      g.addColorStop(1.0, '#18130e');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, 256, 128);
      const envTex = new THREE.CanvasTexture(c);
      envTex.colorSpace = THREE.SRGBColorSpace;
      const geo = new THREE.SphereGeometry(12, 16, 12);
      const mat = new THREE.MeshBasicMaterial({ map: envTex, side: THREE.BackSide });
      envScene.add(new THREE.Mesh(geo, mat));
      const rt = pmrem.fromScene(envScene, 0.05);
      geo.dispose();
      mat.dispose();
      envTex.dispose();
      pmrem.dispose();
      this._ownTex(rt.texture);
      return rt.texture;
    } catch {
      return null;
    }
  }

  _makePooledChipStack(maxChips = 8, defaultMat = this._chipMatGold) {
    const g = new THREE.Group();
    for (let i = 0; i < maxChips; i++) {
      const chip = new THREE.Mesh(this._chipGeo, defaultMat);
      chip.position.set((i % 2 === 0 ? 0.008 : -0.006), i * 0.027 + 0.014, 0);
      chip.castShadow = true;
      chip.receiveShadow = true;
      chip.visible = false;
      g.add(chip);
    }
    g.visible = false;
    this.fxGroup.add(g);
    return g;
  }

  _setChipStack(stackGroup, amount, mat) {
    if (!amount || amount <= 0) {
      stackGroup.visible = false;
      return;
    }
    stackGroup.visible = true;
    const count = Math.max(1, Math.min(stackGroup.children.length, Math.ceil(amount / 120)));
    for (let i = 0; i < stackGroup.children.length; i++) {
      const chip = stackGroup.children[i];
      const vis = i < count;
      chip.visible = vis;
      if (vis && chip.material !== mat) chip.material = mat;
    }
  }

  _buildRoom() {
    const floorPair = makeFloorPlankTexturePair();
    floorPair.map.anisotropy = this._maxAniso;
    this._ownTex(floorPair.map);
    this._ownTex(floorPair.bump);
    const floorMat = this._ownMat(new THREE.MeshStandardMaterial({
      map: floorPair.map,
      bumpMap: floorPair.bump,
      bumpScale: 0.04,
      roughness: 0.92,
    }));
    const floor = new THREE.Mesh(this._ownGeo(new THREE.PlaneGeometry(20, 20)), floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    this.scene.add(floor);

    const wallPair = makeConcreteWallTexturePair();
    wallPair.map.anisotropy = this._maxAniso;
    this._ownTex(wallPair.map);
    this._ownTex(wallPair.bump);
    const wallMat = this._ownMat(new THREE.MeshStandardMaterial({
      map: wallPair.map,
      bumpMap: wallPair.bump,
      bumpScale: 0.055,
      roughness: 0.93,
    }));
    const walls = [
      [0, 2.5, -5.8, 16, 5.2, 0.3],
      [0, 2.5, 5.8, 16, 5.2, 0.3],
      [-7.2, 2.5, 0, 0.3, 5.2, 12],
      [7.2, 2.5, 0, 0.3, 5.2, 12],
    ];
    for (const [x, y, z, w, h, d] of walls) {
      const m = new THREE.Mesh(this._ownGeo(new THREE.BoxGeometry(w, h, d)), wallMat);
      m.position.set(x, y, z);
      m.receiveShadow = true;
      this.scene.add(m);
    }

    // Timber ceiling beams
    const beamMat = this._ownMat(new THREE.MeshStandardMaterial({ color: 0x2a1f16, roughness: 0.92 }));
    const beamGeo = this._ownGeo(new THREE.BoxGeometry(14.6, 0.28, 0.32));
    for (const bz of [-3.6, -1.2, 1.2, 3.6]) {
      const b = new THREE.Mesh(beamGeo, beamMat);
      b.position.set(0, 4.4, bz);
      b.castShadow = true;
      this.scene.add(b);
    }

    // Hanging enamel lamp assembly (pivoted at ceiling for subtle sway)
    const lampGroup = new THREE.Group();
    lampGroup.position.set(0, 4.4, 0);
    const cord = new THREE.Mesh(
      this._ownGeo(new THREE.CylinderGeometry(0.015, 0.015, 1.4, 6)),
      this._ownMat(new THREE.MeshBasicMaterial({ color: 0x111111 })),
    );
    cord.position.set(0, -0.7, 0);
    const shade = new THREE.Mesh(
      this._ownGeo(new THREE.ConeGeometry(0.55, 0.30, 20, 1, true)),
      this._ownMat(new THREE.MeshStandardMaterial({ color: 0x2c5c3e, roughness: 0.32, metalness: 0.55, side: THREE.DoubleSide })),
    );
    shade.position.set(0, -1.45, 0);
    this._bulbMat = this._ownMat(new THREE.MeshBasicMaterial({ color: 0xfff0c0 }));
    const bulb = new THREE.Mesh(
      this._ownGeo(new THREE.SphereGeometry(0.09, 10, 8)),
      this._bulbMat,
    );
    bulb.position.set(0, -1.54, 0);
    // Subtle additive volumetric light cone beneath the shade
    const coneTex = this._ownTex(makeLightConeTexture());
    const lightCone = new THREE.Mesh(
      this._ownGeo(new THREE.ConeGeometry(2.55, 3.1, 24, 1, true)),
      this._ownMat(new THREE.MeshBasicMaterial({
        map: coneTex,
        transparent: true,
        opacity: 0.38,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
      })),
    );
    lightCone.position.set(0, -3.02, 0);
    lampGroup.add(cord, shade, bulb, lightCone);
    this._lampGroup = lampGroup;
    this.scene.add(lampGroup);
  }

  _buildTable() {
    const railPair = makeWalnutRailTexturePair();
    railPair.map.anisotropy = this._maxAniso;
    this._ownTex(railPair.map);
    this._ownTex(railPair.bump);
    const railMat = this._ownMat(new THREE.MeshStandardMaterial({
      map: railPair.map,
      bumpMap: railPair.bump,
      bumpScale: 0.025,
      roughness: 0.38,
      metalness: 0.16,
    }));
    const rail = new THREE.Mesh(this._ownGeo(new THREE.CylinderGeometry(1, 1, 0.16, 48)), railMat);
    rail.scale.set(TABLE_RX, 1, TABLE_RZ);
    rail.position.y = TABLE_TOP_Y - 0.05;
    rail.castShadow = true;
    rail.receiveShadow = true;
    this.scene.add(rail);

    // Dark padded leather inner rim collar + subtle brass accent studs
    const leatherMat = this._ownMat(new THREE.MeshStandardMaterial({ color: 0x261a14, roughness: 0.56, metalness: 0.08 }));
    const rim = new THREE.Mesh(this._ownGeo(new THREE.CylinderGeometry(1, 1, 0.075, 48)), leatherMat);
    rim.scale.set(TABLE_RX - 0.11, 1, TABLE_RZ - 0.085);
    rim.position.y = TABLE_TOP_Y + 0.002;
    rim.receiveShadow = true;
    this.scene.add(rim);

    const studGeo = this._ownGeo(new THREE.SphereGeometry(0.018, 6, 5));
    const studMat = this._ownMat(new THREE.MeshStandardMaterial({ color: 0xd4aa4f, roughness: 0.28, metalness: 0.85 }));
    const studCount = 24;
    for (let i = 0; i < studCount; i++) {
      const a = (i / studCount) * Math.PI * 2;
      const st = new THREE.Mesh(studGeo, studMat);
      st.position.set(Math.cos(a) * (TABLE_RX - 0.06), TABLE_TOP_Y + 0.032, Math.sin(a) * (TABLE_RZ - 0.045));
      this.scene.add(st);
    }

    const feltPair = makeFeltTexturePair();
    feltPair.map.anisotropy = this._maxAniso;
    this._ownTex(feltPair.map);
    this._ownTex(feltPair.bump);
    const feltGeo = this._ownGeo(new THREE.CylinderGeometry(1, 1, 0.06, 48));
    const felt = new THREE.Mesh(
      feltGeo,
      this._ownMat(new THREE.MeshStandardMaterial({
        map: feltPair.map,
        bumpMap: feltPair.bump,
        bumpScale: 0.012,
        roughness: 0.94,
        metalness: 0.0,
      })),
    );
    felt.scale.set(TABLE_RX - 0.18, 1, TABLE_RZ - 0.14);
    felt.position.y = TABLE_TOP_Y + 0.012;
    felt.receiveShadow = true;
    this.scene.add(felt);

    // Table pedestal legs
    const legMat = this._ownMat(new THREE.MeshStandardMaterial({ color: 0x352012, roughness: 0.82 }));
    const legGeo = this._ownGeo(new THREE.CylinderGeometry(0.18, 0.28, TABLE_TOP_Y - 0.1, 12));
    for (const lx of [-1.2, 1.2]) {
      const leg = new THREE.Mesh(legGeo, legMat);
      leg.position.set(lx, (TABLE_TOP_Y - 0.1) * 0.5, 0);
      leg.castShadow = true;
      leg.receiveShadow = true;
      this.scene.add(leg);
    }

    // Subtle tabletop storytelling props tucked clear of seats/cards/dealer button
    // 1. Dark-green enamel tin coffee mug
    const mugGrp = new THREE.Group();
    const mugMat = this._ownMat(new THREE.MeshStandardMaterial({ color: 0x2f4734, roughness: 0.34, metalness: 0.45 }));
    const mugBody = new THREE.Mesh(this._ownGeo(new THREE.CylinderGeometry(0.056, 0.052, 0.115, 14)), mugMat);
    mugBody.position.y = 0.057;
    const coffeeMat = this._ownMat(new THREE.MeshStandardMaterial({ color: 0x1b110a, roughness: 0.18, metalness: 0.15 }));
    const coffee = new THREE.Mesh(this._ownGeo(new THREE.CircleGeometry(0.048, 12)), coffeeMat);
    coffee.rotation.x = -Math.PI / 2;
    coffee.position.y = 0.105;
    const mugHandle = new THREE.Mesh(this._ownGeo(new THREE.TorusGeometry(0.032, 0.009, 6, 12, Math.PI)), mugMat);
    mugHandle.position.set(0.054, 0.058, 0);
    mugHandle.rotation.z = -Math.PI * 0.5;
    mugGrp.add(mugBody, coffee, mugHandle);
    mugGrp.position.set(1.18, TABLE_TOP_Y + 0.04, -0.46);
    mugGrp.traverse((n) => { if (n.isMesh) { n.castShadow = true; n.receiveShadow = true; } });
    this.scene.add(mugGrp);

    // 2. Brass trench ashtray with glowing cigarette ember
    const trayGrp = new THREE.Group();
    const brassMat = this._ownMat(new THREE.MeshStandardMaterial({ color: 0xc29742, roughness: 0.28, metalness: 0.85 }));
    const trayBase = new THREE.Mesh(this._ownGeo(new THREE.CylinderGeometry(0.088, 0.078, 0.028, 16)), brassMat);
    trayBase.position.y = 0.014;
    const cigBody = new THREE.Mesh(
      this._ownGeo(new THREE.CylinderGeometry(0.007, 0.007, 0.085, 6)),
      this._ownMat(new THREE.MeshStandardMaterial({ color: 0xeae2d2, roughness: 0.85 })),
    );
    cigBody.rotation.z = Math.PI * 0.5;
    cigBody.rotation.y = 0.4;
    cigBody.position.set(0.02, 0.034, 0.02);
    const ember = new THREE.Mesh(
      this._ownGeo(new THREE.SphereGeometry(0.0085, 6, 6)),
      this._ownMat(new THREE.MeshBasicMaterial({ color: 0xff6220 })),
    );
    ember.position.set(0.056, 0.034, 0.004);
    trayGrp.add(trayBase, cigBody, ember);
    trayGrp.position.set(-1.26, TABLE_TOP_Y + 0.04, 0.40);
    trayGrp.traverse((n) => { if (n.isMesh) { n.castShadow = true; n.receiveShadow = true; } });
    this.scene.add(trayGrp);
  }

  _buildPerimeterProps() {
    // 1. Framed WW2 Normandy tactical map board on back concrete wall
    const mapTex = this._ownTex(makeTacticalMapTexture());
    const mapFrame = new THREE.Mesh(
      this._ownGeo(new THREE.BoxGeometry(3.55, 2.25, 0.10)),
      this._ownMat(new THREE.MeshStandardMaterial({ color: 0x3b2818, roughness: 0.85 })),
    );
    mapFrame.position.set(0, 2.35, -5.60);
    const mapFace = new THREE.Mesh(
      this._ownGeo(new THREE.PlaneGeometry(3.32, 2.02)),
      this._ownMat(new THREE.MeshStandardMaterial({ map: mapTex, roughness: 0.78 })),
    );
    mapFace.position.set(0, 2.35, -5.54);
    this.scene.add(mapFrame, mapFace);

    // 2. Corner stacked supply crates, steel oil drums & sandbag bolsters (well outside seats)
    const cratePair = makeAmmoCrateTexturePair();
    this._ownTex(cratePair.map);
    this._ownTex(cratePair.bump);
    const propCrateMat = this._ownMat(new THREE.MeshStandardMaterial({
      map: cratePair.map,
      bumpMap: cratePair.bump,
      bumpScale: 0.03,
      roughness: 0.90,
    }));
    const drumMat = this._ownMat(new THREE.MeshStandardMaterial({ color: 0x3c4338, roughness: 0.54, metalness: 0.62 }));
    const bagMat = this._ownMat(new THREE.MeshStandardMaterial({ color: 0x6f6246, roughness: 0.95 }));
    const bigCrateGeo = this._ownGeo(new THREE.BoxGeometry(0.95, 0.65, 0.72));
    const drumGeo = this._ownGeo(new THREE.CylinderGeometry(0.32, 0.32, 0.92, 14));
    const bagGeo = this._ownGeo(new THREE.BoxGeometry(0.92, 0.32, 0.46));

    for (const sx of [-1, 1]) {
      const c1 = new THREE.Mesh(bigCrateGeo, propCrateMat);
      c1.position.set(sx * 5.8, 0.325, -4.4);
      c1.rotation.y = sx * 0.18;
      c1.castShadow = true; c1.receiveShadow = true;
      const c2 = new THREE.Mesh(bigCrateGeo, propCrateMat);
      c2.position.set(sx * 5.75, 0.975, -4.45);
      c2.rotation.y = -sx * 0.12;
      c2.castShadow = true; c2.receiveShadow = true;
      const drum = new THREE.Mesh(drumGeo, drumMat);
      drum.position.set(sx * 5.9, 0.46, 3.8);
      drum.castShadow = true; drum.receiveShadow = true;
      const bag = new THREE.Mesh(bagGeo, bagMat);
      bag.position.set(sx * 4.5, 0.16, -4.9);
      bag.rotation.y = sx * 0.1;
      bag.castShadow = true; bag.receiveShadow = true;
      this.scene.add(c1, c2, drum, bag);
    }
  }

  _buildSmokeMotes() {
    const count = 90;
    const pos = new Float32Array(count * 3);
    const rnd = makeRnd(19440704);
    for (let i = 0; i < count; i++) {
      const r = rnd() * 2.4;
      const a = rnd() * Math.PI * 2;
      pos[i * 3] = Math.cos(a) * r;
      pos[i * 3 + 1] = 0.85 + rnd() * 2.4;
      pos[i * 3 + 2] = Math.sin(a) * r * 0.72;
    }
    const geo = this._ownGeo(new THREE.BufferGeometry());
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const tex = this._ownTex(makeSmokeMoteTexture());
    const mat = this._ownMat(new THREE.PointsMaterial({
      map: tex,
      size: 0.11,
      transparent: true,
      opacity: 0.34,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }));
    this._smokeMotes = new THREE.Points(geo, mat);
    this._smokeBasePos = pos.slice();
    this.scene.add(this._smokeMotes);
  }

  _attachPokerArms(rig, team) {
    const spec = rig.spec;
    const pal = team === 'red' ? this._armMats.red : this._armMats.blue;
    const buildArm = (sx) => {
      const shoulder = new THREE.Group();
      shoulder.position.set(sx * spec.shoulderX * 0.96, spec.torsoH - 0.055, -0.01);

      const upper = new THREE.Mesh(this._armUpperGeo, pal.uniform);
      const elbowBall = new THREE.Mesh(this._armElbowGeo, pal.uniform);
      elbowBall.position.set(0, -0.26, 0);
      shoulder.add(upper, elbowBall);

      const elbow = new THREE.Group();
      elbow.position.set(0, -0.26, 0);
      const fore = new THREE.Mesh(this._armForeGeo, pal.uniform);
      const cuff = new THREE.Mesh(this._armCuffGeo, pal.uniformAlt);
      cuff.position.set(0, -0.225, 0);

      const hand = new THREE.Group();
      hand.position.set(0, -0.26, 0);
      const palm = new THREE.Mesh(this._handPalmGeo, pal.skin);
      palm.scale.set(0.88, 1.12, 0.62);
      const fingers = new THREE.Mesh(this._handFingersGeo, pal.skin);
      fingers.position.set(0, -0.034, -0.004);
      const thumb = new THREE.Mesh(this._handThumbGeo, pal.skin);
      thumb.position.set(-sx * 0.030, -0.008, -0.018);
      thumb.rotation.z = sx * 0.55;
      thumb.rotation.x = 0.35;
      hand.add(palm, fingers, thumb);

      elbow.add(fore, cuff, hand);
      shoulder.add(elbow);
      rig.upperPivot.add(shoulder);
      return { shoulder, elbow, hand };
    };
    const arms = { leftArm: buildArm(-1), rightArm: buildArm(1) };
    rig.pokerArms = arms;
    return arms;
  }

  _getCardMat(code) {
    if (!code) return this._cardBackMat;
    if (!this._cardTexCache.has(code)) {
      const tex = makeCardFaceTexture(code);
      tex.anisotropy = this._maxAniso;
      const mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.65, side: THREE.DoubleSide });
      this._cardTexCache.set(code, mat);
    }
    return this._cardTexCache.get(code);
  }

  _project(wx, wy, wz) {
    this._tmpVec.set(wx, wy, wz);
    this._tmpVec.project(this.camera);
    const inFront = this._tmpVec.z >= -1 && this._tmpVec.z <= 1;
    return {
      inFront,
      x: (this._tmpVec.x * 0.5 + 0.5) * this.canvas.clientWidth,
      y: (-this._tmpVec.y * 0.5 + 0.5) * this.canvas.clientHeight,
    };
  }

  resize(w, h) {
    if (this._disposed) return;
    const nw = Math.max(1, Math.floor(w || window.innerWidth));
    const nh = Math.max(1, Math.floor(h || window.innerHeight));
    this.camera.aspect = nw / nh;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(nw, nh, false);
  }

  render(state, { viewMode = 'seat', yourSeat = 0, spectatorRevealHands = false } = {}, dt = 1 / 60) {
    if (this._disposed) return { projectedSeats: [] };
    this._elapsed += dt;
    const t = this._elapsed;

    // Gentle overhead bunker lamp sway, incandescent breathing & drifting smoke motes
    if (this._lampGroup) {
      this._lampGroup.rotation.z = Math.sin(t * 0.65) * 0.018;
      this._lampGroup.rotation.x = Math.cos(t * 0.48) * 0.012;
    }
    if (this._lampSpot) {
      this._lampSpot.intensity = 45 + Math.sin(t * 1.9) * 1.5 + Math.sin(t * 4.7) * 0.5;
    }
    if (this._smokeMotes && this._smokeBasePos) {
      const attr = this._smokeMotes.geometry.attributes.position;
      const arr = attr.array;
      for (let i = 0; i < arr.length; i += 3) {
        const bx = this._smokeBasePos[i];
        const by = this._smokeBasePos[i + 1];
        const bz = this._smokeBasePos[i + 2];
        const yOff = ((by - 0.85) + t * 0.14) % 2.4;
        arr[i] = bx + Math.sin(t * 0.45 + i * 0.13) * 0.16;
        arr[i + 1] = 0.85 + yOff;
        arr[i + 2] = bz + Math.cos(t * 0.38 + i * 0.17) * 0.12;
      }
      attr.needsUpdate = true;
    }

    // 1. Update seated WW2 soldier rigs
    for (let i = 0; i < POKER_MAX_SEATS; i++) {
      const s = state?.seats?.[i];
      const existing = this.soldierRigs.get(i);
      if (!s || !s.occupied) {
        if (existing) {
          this.scene.remove(existing.rig.root);
          this.soldierRigs.delete(i);
        }
        continue;
      }

      const key = `${s.team}:${s.classId}`;
      let entry = existing;
      if (!entry || entry.key !== key) {
        if (entry) this.scene.remove(entry.rig.root);
        const rig = createSoldierMesh(s.team, s.classId, 'painted');
        if (rig.weaponGroup) rig.weaponGroup.visible = false;
        this._attachPokerArms(rig, s.team);
        rig.root.traverse((n) => {
          if (n.isMesh) {
            n.castShadow = true;
            n.receiveShadow = true;
          }
        });
        rig.root.scale.setScalar(1.02);
        this.scene.add(rig.root);
        entry = { key, rig };
        this.soldierRigs.set(i, entry);
      }

      const sp = this._seatPos[i];
      const rig = entry.rig;
      rig.root.position.set(sp.x, 0.0, sp.z);
      rig.root.lookAt(0, 0, 0);
      rig.root.rotateY(Math.PI); // ARMY mesh faces -Z

      // Seated pose on ammo crate
      rig.bodyPivot.position.y = -0.34;
      rig.leftLeg.rotation.x = 1.42;
      rig.rightLeg.rotation.x = 1.42;
      rig.leftKnee.rotation.x = -1.42;
      rig.rightKnee.rotation.x = -1.42;

      const isActing = state.actingSeat === i;
      const isWinner = state.winners?.some((w) => w.seat === i);
      const bob = isWinner ? Math.abs(Math.sin(t * 7.0)) * 0.07 : Math.sin(t * 1.4 + i) * 0.012;
      rig.upperPivot.position.y = rig.spec.waistY + bob;

      if (s.folded) {
        rig.upperPivot.rotation.x = 0.14;
        rig.headPivot.rotation.y = Math.sin(i + 1) * 0.25;
      } else if (isActing) {
        rig.upperPivot.rotation.x = -0.18 + Math.sin(t * 3.0) * 0.03;
        rig.headPivot.rotation.y = 0;
      } else {
        rig.upperPivot.rotation.x = -0.05;
        // Turn head subtly toward active player or center
        const lookSeat = state.actingSeat >= 0 ? state.actingSeat : -1;
        if (lookSeat >= 0 && lookSeat !== i) {
          const lsp = this._seatPos[lookSeat];
          const toAct = Math.atan2(-(lsp.x - sp.x), -(lsp.z - sp.z)) - rig.root.rotation.y;
          const clamped = Math.max(-0.55, Math.min(0.55, Math.atan2(Math.sin(toAct), Math.cos(toAct))));
          rig.headPivot.rotation.y += (clamped - rig.headPivot.rotation.y) * Math.min(1, dt * 4);
        } else {
          rig.headPivot.rotation.y *= 0.92;
        }
      }

      // Animate seated soldier arms & hands (positive rotation.x swings forward toward table)
      if (rig.pokerArms) {
        const { leftArm, rightArm } = rig.pokerArms;
        if (isWinner) {
          const wave = Math.sin(t * 8 + i) * 0.22;
          leftArm.shoulder.rotation.set(2.25 + wave, 0, -0.34);
          leftArm.elbow.rotation.set(0.42, 0, 0.10);
          rightArm.shoulder.rotation.set(2.25 - wave, 0, 0.34);
          rightArm.elbow.rotation.set(0.42, 0, -0.10);
        } else if (s.folded || s.busted) {
          leftArm.shoulder.rotation.set(0.22, 0, 0.06);
          leftArm.elbow.rotation.set(0.68, 0, 0.26);
          rightArm.shoulder.rotation.set(0.22, 0, -0.06);
          rightArm.elbow.rotation.set(0.68, 0, -0.26);
        } else if (isActing) {
          const tap = Math.sin(t * 4.5);
          leftArm.shoulder.rotation.set(0.62, 0, 0.10);
          leftArm.elbow.rotation.set(1.18, 0, 0.34);
          rightArm.shoulder.rotation.set(0.56 + tap * 0.05, 0, -0.08);
          rightArm.elbow.rotation.set(1.02 + tap * 0.08, 0, -0.24);
        } else {
          const sway = Math.sin(t * 1.4 + i) * 0.03;
          leftArm.shoulder.rotation.set(0.48 + sway, 0, 0.08);
          leftArm.elbow.rotation.set(1.06 - sway * 0.5, 0, 0.26);
          rightArm.shoulder.rotation.set(0.46 - sway, 0, -0.08);
          rightArm.elbow.rotation.set(1.04 + sway * 0.5, 0, -0.26);
        }
      }
    }

    // 2. Pooled dynamic cards, chips, turn halos (zero GPU allocations per frame)
    const projectedSeats = [];
    if (state) {
      // Dealer button slides smoothly
      if (state.dealerSeat >= 0) {
        const dsp = this._seatPos[state.dealerSeat];
        this.dealerBtn.visible = true;
        this._tmpDealerGoal.set(dsp.bx * 0.92, TABLE_TOP_Y + 0.04, dsp.bz * 0.92);
        this.dealerBtn.position.lerp(this._tmpDealerGoal, Math.min(1, dt * 8));
      } else {
        this.dealerBtn.visible = false;
      }

      // Community cards (5 centered slots on felt)
      for (let cIdx = 0; cIdx < 5; cIdx++) {
        const code = state.communityCards?.[cIdx];
        const m = this._boardCardMeshes[cIdx];
        if (!code) {
          m.visible = false;
          continue;
        }
        m.visible = true;
        const mat = this._getCardMat(code);
        if (m.material !== mat) m.material = mat;
      }

      // Center pot chip stack
      this._setChipStack(this._potStack, state.pot, this._chipMatGold);

      // Per-seat hole cards, bet stacks & status rings
      for (let i = 0; i < POKER_MAX_SEATS; i++) {
        const s = state.seats?.[i];
        const ring = this._seatRingMeshes[i];
        const chipStack = this._seatChipStacks[i];
        const betStack = this._seatBetStacks[i];
        const holes = this._holeCardMeshes[i];

        if (!s || !s.occupied) {
          ring.visible = false;
          chipStack.visible = false;
          betStack.visible = false;
          holes[0].visible = false;
          holes[1].visible = false;
          continue;
        }

        const sp = this._seatPos[i];
        const isActing = state.actingSeat === i;
        const isWinner = state.winners?.some((w) => w.seat === i);
        const isYou = i === yourSeat;

        // Subtle ring on table edge / floor
        if (isActing || isWinner || isYou) {
          const rCol = isWinner ? 0x52ffa8 : (isActing ? 0xffd166 : 0x5eb0ff);
          ring.visible = true;
          ring.material.color.setHex(rCol);
          ring.material.opacity = isActing ? (0.55 + Math.sin(t * 6) * 0.3) : 0.65;
        } else {
          ring.visible = false;
        }

        // Seat chip stack
        this._setChipStack(chipStack, s.chips, s.team === 'blue' ? this._chipMatBlue : this._chipMatRed);

        // Seat current street bet stack
        this._setChipStack(betStack, s.bet, this._chipMatGold);

        // Seat 2 hole cards on felt (face-down during play unless showdown or spectator reveal ON!)
        if (s.holeCards?.length >= 2 && !s.folded) {
          const revealOnTable = (state.phase === 'showdown' && Boolean(state.showdownRevealed) && !s.folded)
            || (Boolean(spectatorRevealHands) && Boolean(s.holeCards[0]));
          for (let h = 0; h < 2; h++) {
            const cardMat = revealOnTable ? this._getCardMat(s.holeCards[h]) : this._cardBackMat;
            const cardMesh = holes[h];
            cardMesh.visible = true;
            if (cardMesh.material !== cardMat) cardMesh.material = cardMat;
          }
        } else {
          holes[0].visible = false;
          holes[1].visible = false;
        }

        projectedSeats.push({
          seat: i,
          screen: this._project(sp.x, 1.56, sp.z),
        });
      }
    } else {
      this.dealerBtn.visible = false;
      this._potStack.visible = false;
      for (let cIdx = 0; cIdx < 5; cIdx++) this._boardCardMeshes[cIdx].visible = false;
      for (let i = 0; i < POKER_MAX_SEATS; i++) {
        this._seatRingMeshes[i].visible = false;
        this._seatChipStacks[i].visible = false;
        this._seatBetStacks[i].visible = false;
        this._holeCardMeshes[i][0].visible = false;
        this._holeCardMeshes[i][1].visible = false;
      }
    }

    // 3. Camera positioning
    if (viewMode === 'seat' && yourSeat >= 0) {
      const sp = this._seatPos[yourSeat];
      const out = 1.48;
      this._goalPos.set(sp.x * out, 2.25, sp.z * out);
      this._goalLook.set(0, TABLE_TOP_Y + 0.18, 0);
    } else {
      this._goalPos.set(Math.sin(t * 0.08) * 1.4, 4.9, 5.2);
      this._goalLook.set(0, 0.72, 0);
    }
    this._camPos.lerp(this._goalPos, Math.min(1, dt * 4.5));
    this._camLook.lerp(this._goalLook, Math.min(1, dt * 5.0));
    this.camera.position.copy(this._camPos);
    this.camera.lookAt(this._camLook);

    this.renderer.render(this.scene, this.camera);
    return { projectedSeats };
  }

  dispose() {
    if (this._disposed) return;
    this._disposed = true;

    for (const entry of this.soldierRigs.values()) {
      this.scene.remove(entry.rig.root);
    }
    this.soldierRigs.clear();

    for (const mat of this._cardTexCache.values()) {
      mat.map?.dispose?.();
      mat.dispose?.();
    }
    this._cardTexCache.clear();

    for (const tex of this._ownedTexs) tex.dispose?.();
    for (const geo of this._ownedGeos) geo.dispose?.();
    for (const mat of this._ownedMats) mat.dispose?.();
    this._ownedTexs = [];
    this._ownedGeos = [];
    this._ownedMats = [];

    this.renderer.renderLists?.dispose?.();
    this.renderer.dispose?.();
    this.renderer.forceContextLoss?.();
  }
}
