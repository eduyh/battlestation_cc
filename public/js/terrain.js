import * as THREE from 'three';
import { ISLANDS, SEAPLANE_ZONES, WORLD_RADIUS, getTerrainMeshHeight } from '../shared/terrainMath.js';

function createSkyDome() {
  const skyGeo = new THREE.SphereGeometry(14000, 32, 20);
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthTest: false,
    depthWrite: false,
    uniforms: {
      topColor: { value: new THREE.Color(0x1f5ca8) },
      midColor: { value: new THREE.Color(0x6da6db) },
      horizonColor: { value: new THREE.Color(0xdbe9f4) },
      sunDir: { value: new THREE.Vector3(0.55, 0.42, -0.72).normalize() },
    },
    vertexShader: `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform vec3 topColor;
      uniform vec3 midColor;
      uniform vec3 horizonColor;
      uniform vec3 sunDir;
      varying vec3 vDir;
      void main() {
        vec3 dir = normalize(vDir);
        float h = clamp(dir.y, 0.0, 1.0);
        vec3 col = mix(horizonColor, midColor, smoothstep(0.0, 0.25, h));
        col = mix(col, topColor, smoothstep(0.2, 0.85, h));
        float sunAmt = max(dot(dir, sunDir), 0.0);
        col += vec3(1.0, 0.92, 0.72) * pow(sunAmt, 240.0) * 1.4;
        col += vec3(1.0, 0.88, 0.7) * pow(sunAmt, 16.0) * 0.22;
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  const mesh = new THREE.Mesh(skyGeo, skyMat);
  mesh.renderOrder = -1000;
  mesh.frustumCulled = false;
  return mesh;
}

function createOceanTexture() {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = '#164b7a';
  ctx.fillRect(0, 0, size, size);

  // Subtle low-contrast periodic wave bands to give motion cues without distant shimmer
  let seed = 9001;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  for (let i = 0; i < 420; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const w = 18 + rand() * 54;
    const h = 3 + rand() * 7;
    const bright = rand() > 0.5;
    ctx.fillStyle = bright ? 'rgba(95, 165, 220, 0.08)' : 'rgba(8, 30, 52, 0.12)';
    ctx.fillRect(x, y, w, h);
    if (x + w > size) ctx.fillRect(x - size, y, w, h);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.anisotropy = 4;
  tex.repeat.set(60, 60);
  return tex;
}

function createIslandMesh(island) {
  if (island.shape === 'flat_airstrip' && island.runway) {
    const hRad = island.runway.heading || 0;
    const cosH = Math.cos(hRad);
    const sinH = Math.sin(hRad);
    const geo = new THREE.PlaneGeometry(540, 1440, 38, 92);
    geo.rotateX(-Math.PI / 2);

    const pos = geo.attributes.position;
    const colors = new Float32Array(pos.count * 3);
    const c = new THREE.Color();
    const cSandWet = new THREE.Color(0xbca980);
    const cBeach = new THREE.Color(0xd9ca9e);
    const cGrass = new THREE.Color(0x4d7b3a);

    for (let i = 0; i < pos.count; i++) {
      const lx = pos.getX(i);
      const lz = pos.getZ(i);
      const wx = island.x + lx * cosH + lz * sinH;
      const wz = island.z - lx * sinH + lz * cosH;
      const rawH = getTerrainMeshHeight(wx, wz);
      const h = rawH < 0 ? rawH * 2.2 - 1.5 : rawH;
      pos.setY(i, h);

      if (rawH < 1.5) {
        c.copy(cSandWet);
      } else if (rawH < 5.5) {
        c.copy(cSandWet).lerp(cBeach, (rawH - 1.5) / 4.0);
      } else if (rawH < 11.5) {
        c.copy(cBeach).lerp(cGrass, (rawH - 5.5) / 6.0);
      } else {
        c.copy(cGrass);
      }
      colors[i * 3] = c.r;
      colors[i * 3 + 1] = c.g;
      colors[i * 3 + 2] = c.b;
    }

    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.computeVertexNormals();

    const mat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.94,
      metalness: 0.02,
      flatShading: false,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(island.x, 0, island.z);
    mesh.rotation.y = hRad;
    return mesh;
  }

  const size = island.radius * 2.45;
  const segs = 88;
  const geo = new THREE.PlaneGeometry(size, size, segs, segs);
  geo.rotateX(-Math.PI / 2);

  const pos = geo.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  const c = new THREE.Color();
  const cSandWet = new THREE.Color(0xbca980);
  const cBeach = new THREE.Color(0xd7c79a);
  const cGrass = new THREE.Color(0x52803c);
  const cForest = new THREE.Color(0x365c29);
  const cRock = new THREE.Color(0x69645a);
  const cPeak = new THREE.Color(0x56504b);

  for (let i = 0; i < pos.count; i++) {
    const wx = island.x + pos.getX(i);
    const wz = island.z + pos.getZ(i);
    const rawH = getTerrainMeshHeight(wx, wz);
    // Drop submerged coastline skirt cleanly below sea level (y=0) to prevent shoreline Z-fighting
    const h = rawH < 0 ? rawH * 2.2 - 1.5 : rawH;
    pos.setY(i, h);

    if (rawH < 2.5) {
      c.copy(cSandWet);
    } else if (rawH < 18) {
      c.copy(cSandWet).lerp(cBeach, (rawH - 2.5) / 15.5);
    } else if (rawH < 48) {
      c.copy(cBeach).lerp(cGrass, (rawH - 18) / 30);
    } else if (rawH < 160) {
      c.copy(cGrass).lerp(cForest, (rawH - 48) / 112);
    } else if (rawH < 285) {
      c.copy(cForest).lerp(cRock, (rawH - 160) / 125);
    } else {
      c.copy(cRock).lerp(cPeak, Math.min(1, (rawH - 285) / 160));
    }
    colors[i * 3] = c.r;
    colors[i * 3 + 1] = c.g;
    colors[i * 3 + 2] = c.b;
  }

  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();

  const mat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.94,
    metalness: 0.02,
    flatShading: false,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.set(island.x, 0, island.z);
  return mesh;
}

function createRunwayMesh(rw) {
  const group = new THREE.Group();
  // Deep embedded slab (4m tall) so terrain undulation never pokes through edges
  const strip = new THREE.Mesh(
    new THREE.BoxGeometry(rw.width, 4.0, rw.length),
    new THREE.MeshStandardMaterial({
      color: 0x45494e,
      roughness: 0.92,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    })
  );
  group.add(strip);

  // Dashed white centerline lifted slightly above asphalt with polygonOffset to eliminate Z-fighting
  const dashMat = new THREE.MeshBasicMaterial({
    color: 0xf1f3f5,
    polygonOffset: true,
    polygonOffsetFactor: -3,
    polygonOffsetUnits: -3,
  });
  const dashCount = Math.floor(rw.length / 46);
  for (let i = 0; i < dashCount; i++) {
    const z = -rw.length * 0.45 + i * 46;
    const dash = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 18), dashMat);
    dash.rotation.x = -Math.PI / 2;
    dash.position.set(0, 2.08, z);
    group.add(dash);
  }

  // Runway edge stripes
  const edgeStripeGeo = new THREE.PlaneGeometry(1.1, rw.length - 12);
  for (const side of [-1, 1]) {
    const es = new THREE.Mesh(edgeStripeGeo, dashMat);
    es.rotation.x = -Math.PI / 2;
    es.position.set(side * (rw.width * 0.5 - 1.4), 2.07, 0);
    group.add(es);
  }

  // Threshold piano-key stripes (6 bars at both ends)
  const keyGeo = new THREE.PlaneGeometry(3.2, 22);
  for (const endSign of [-1, 1]) {
    const zEnd = endSign * (rw.length * 0.5 - 22);
    for (let k = 0; k < 6; k++) {
      const sideX = (k < 3 ? -1 : 1) * (6.5 + (k % 3) * 5.8);
      const key = new THREE.Mesh(keyGeo, dashMat);
      key.rotation.x = -Math.PI / 2;
      key.position.set(sideX, 2.08, zEnd);
      group.add(key);
    }
  }

  // --- Lightweight low-poly airbase decorations on outer (-X) side (clear of runway deck) ---
  const apronMat = new THREE.MeshStandardMaterial({
    color: 0x6c7075,
    roughness: 0.94,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  const apron = new THREE.Mesh(new THREE.BoxGeometry(48, 0.25, 170), apronMat);
  apron.position.set(-62, 1.98, 0);
  group.add(apron);

  // Quonset / arched hangar
  const hangarGroup = new THREE.Group();
  const metalMat = new THREE.MeshStandardMaterial({ color: 0x7d858c, roughness: 0.68, metalness: 0.3 });
  const darkMat = new THREE.MeshBasicMaterial({ color: 0x1b1e22 });
  const hangarBody = new THREE.Mesh(new THREE.BoxGeometry(24, 9, 34), metalMat);
  hangarBody.position.set(0, 4.5, 0);
  hangarGroup.add(hangarBody);
  const hangarRoof = new THREE.Mesh(new THREE.CylinderGeometry(12, 12, 34.4, 12, 1, false, 0, Math.PI), metalMat);
  hangarRoof.rotation.x = Math.PI / 2;
  hangarRoof.rotation.z = Math.PI / 2;
  hangarRoof.scale.set(1, 0.55, 1);
  hangarRoof.position.set(0, 9, 0);
  hangarGroup.add(hangarRoof);
  const hangarDoor = new THREE.Mesh(new THREE.PlaneGeometry(22, 8), darkMat);
  hangarDoor.rotation.y = Math.PI / 2;
  hangarDoor.position.set(12.1, 4.0, 0);
  hangarGroup.add(hangarDoor);
  hangarGroup.position.set(-76, 1.95, -42);
  group.add(hangarGroup);

  // Control tower
  const towerGroup = new THREE.Group();
  const concreteMat = new THREE.MeshStandardMaterial({ color: 0xd8d3c5, roughness: 0.85 });
  const glassMat = new THREE.MeshStandardMaterial({ color: 0x76d4ea, roughness: 0.2, metalness: 0.45 });
  const shaft = new THREE.Mesh(new THREE.BoxGeometry(10, 20, 10), concreteMat);
  shaft.position.y = 10;
  towerGroup.add(shaft);
  const cabBase = new THREE.Mesh(new THREE.BoxGeometry(13.5, 2.2, 13.5), concreteMat);
  cabBase.position.y = 20.5;
  towerGroup.add(cabBase);
  const cabGlass = new THREE.Mesh(new THREE.BoxGeometry(12.6, 4.2, 12.6), glassMat);
  cabGlass.position.y = 23.6;
  towerGroup.add(cabGlass);
  const cabRoof = new THREE.Mesh(new THREE.BoxGeometry(14.5, 1.4, 14.5), new THREE.MeshStandardMaterial({ color: 0x565c63, roughness: 0.7 }));
  cabRoof.position.y = 26.2;
  towerGroup.add(cabRoof);
  const antenna = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.3, 8, 6), metalMat);
  antenna.position.y = 30.8;
  towerGroup.add(antenna);
  towerGroup.position.set(-64, 1.95, 34);
  group.add(towerGroup);

  // Fuel tanks
  const tankMat = new THREE.MeshStandardMaterial({ color: 0xebedf0, roughness: 0.65, metalness: 0.15 });
  for (const tz of [-88, -102]) {
    const tank = new THREE.Mesh(new THREE.CylinderGeometry(5, 5, 10, 12), tankMat);
    tank.position.set(-76, 6.95, tz);
    group.add(tank);
  }

  // Windsock pole with orange/white cone
  const sockPole = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.25, 11, 6), metalMat);
  sockPole.position.set(-46, 7.45, 105);
  group.add(sockPole);
  const sockCone = new THREE.Mesh(new THREE.ConeGeometry(1.1, 5.5, 8, 1, true), new THREE.MeshBasicMaterial({ color: 0xff6e1f, side: THREE.DoubleSide }));
  sockCone.rotation.z = -Math.PI / 2;
  sockCone.position.set(-43.2, 12.4, 105);
  group.add(sockCone);

  // Wooden seaplane pier / jetty on the inner (+X) shoreline facing the parallel sea lane
  const pierWoodMat = new THREE.MeshStandardMaterial({ color: 0x8a6946, roughness: 0.9 });
  const pierY = 2.5 - (rw.elevation - 1.4);
  const pierDeck = new THREE.Mesh(new THREE.BoxGeometry(67, 1.0, 11), pierWoodMat);
  pierDeck.position.set(161.5, pierY, 0);
  group.add(pierDeck);
  for (let px = 134; px <= 192; px += 14.5) {
    for (const pz of [-4.2, 4.2]) {
      const piling = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.55, 6.0, 6), pierWoodMat);
      piling.position.set(px, pierY - 2.6, pz);
      group.add(piling);
    }
  }

  // Runway top sits cleanly at rw.elevation + 0.6
  group.position.set(rw.x, rw.elevation - 1.4, rw.z);
  group.rotation.y = rw.heading;
  return group;
}

function createSeaplaneZoneMesh(zone) {
  const group = new THREE.Group();
  const baseColor = 0x1fd2e8;

  // Distinct bright Adriatic turquoise water strip lifted slightly above sea level to prevent Z-fighting
  const stripMat = new THREE.MeshBasicMaterial({
    color: baseColor,
    transparent: true,
    opacity: 0.42,
    depthWrite: false,
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  const strip = new THREE.Mesh(new THREE.PlaneGeometry(zone.width, zone.length), stripMat);
  strip.rotation.x = -Math.PI / 2;
  group.add(strip);

  // Crisp pale-white outer boundary lane stripes
  const edgeMat = new THREE.MeshBasicMaterial({
    color: 0xf4fcff,
    transparent: true,
    opacity: 0.65,
    depthWrite: false,
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -3,
    polygonOffsetUnits: -3,
  });
  const edgeGeo = new THREE.PlaneGeometry(2.8, zone.length);
  for (const side of [-1, 1]) {
    const edge = new THREE.Mesh(edgeGeo, edgeMat);
    edge.rotation.x = -Math.PI / 2;
    edge.position.set(side * (zone.width * 0.5 - 1.5), 0.04, 0);
    group.add(edge);
  }

  // Subtle dashed centerline markers
  const dashMat = new THREE.MeshBasicMaterial({
    color: 0xe6fbff,
    transparent: true,
    opacity: 0.35,
    depthWrite: false,
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -3,
    polygonOffsetUnits: -3,
  });
  const dashGeo = new THREE.PlaneGeometry(2.4, 22);
  const dashCount = Math.floor(zone.length / 64);
  for (let i = 0; i < dashCount; i++) {
    const z = -zone.length * 0.44 + i * 64;
    const dash = new THREE.Mesh(dashGeo, dashMat);
    dash.rotation.x = -Math.PI / 2;
    dash.position.set(0, 0.05, z);
    group.add(dash);
  }

  // 6 floating orange/white marker buoys along lane corners and midpoints
  const buoyOrange = new THREE.MeshStandardMaterial({ color: 0xff6b22, roughness: 0.5 });
  const buoyWhite = new THREE.MeshStandardMaterial({ color: 0xfafafa, roughness: 0.5 });
  for (const side of [-1, 1]) {
    for (const zFrac of [-0.45, 0, 0.45]) {
      const buoy = new THREE.Group();
      const base = new THREE.Mesh(new THREE.CylinderGeometry(2.4, 3.0, 2.2, 8), buoyOrange);
      base.position.y = 1.0;
      buoy.add(base);
      const top = new THREE.Mesh(new THREE.ConeGeometry(1.8, 3.6, 8), buoyWhite);
      top.position.y = 3.6;
      buoy.add(top);
      buoy.position.set(side * (zone.width * 0.5 + 4), 0, zFrac * zone.length);
      group.add(buoy);
    }
  }

  group.position.set(zone.x, 0.14, zone.z);
  group.rotation.y = zone.heading || 0;
  return group;
}

function createLighthouseMesh(island) {
  const group = new THREE.Group();
  const baseY = getTerrainMeshHeight(island.x, island.z);
  const redMat = new THREE.MeshStandardMaterial({ color: 0xd93829, roughness: 0.65 });
  const whiteMat = new THREE.MeshStandardMaterial({ color: 0xf6f6f2, roughness: 0.65 });
  const lampMat = new THREE.MeshBasicMaterial({ color: 0xfff3b0 });

  for (let i = 0; i < 4; i++) {
    const rBot = 6.5 - i * 0.9;
    const rTop = 5.6 - i * 0.9;
    const seg = new THREE.Mesh(new THREE.CylinderGeometry(rTop, rBot, 9, 10), i % 2 === 0 ? whiteMat : redMat);
    seg.position.y = i * 9 + 4.5;
    group.add(seg);
  }
  const lantern = new THREE.Mesh(new THREE.CylinderGeometry(3.2, 3.2, 4.2, 10), lampMat);
  lantern.position.y = 38;
  group.add(lantern);
  const roof = new THREE.Mesh(new THREE.ConeGeometry(4.0, 5.2, 10), redMat);
  roof.position.y = 42.6;
  group.add(roof);

  group.position.set(island.x, baseY - 1.5, island.z);
  return group;
}

function createClouds() {
  const cloudGroup = new THREE.Group();
  const cloudMat = new THREE.MeshLambertMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0.82,
  });
  const puffGeo = new THREE.IcosahedronGeometry(1, 1);

  // Deterministic pseudo-random cloud field around combat arena (critical for speed & turn cues)
  let seed = 4219;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  for (let i = 0; i < 65; i++) {
    const cluster = new THREE.Group();
    const angle = rand() * Math.PI * 2;
    const dist = 450 + rand() * 5200;
    const alt = 580 + rand() * 1450;
    cluster.position.set(Math.cos(angle) * dist, alt, Math.sin(angle) * dist);

    const puffs = 3 + Math.floor(rand() * 4);
    for (let p = 0; p < puffs; p++) {
      const m = new THREE.Mesh(puffGeo, cloudMat);
      const sx = 65 + rand() * 95;
      const sy = 24 + rand() * 34;
      const sz = 55 + rand() * 85;
      m.scale.set(sx, sy, sz);
      m.position.set((rand() - 0.5) * 160, (rand() - 0.5) * 28, (rand() - 0.5) * 120);
      cluster.add(m);
    }
    cloudGroup.add(cluster);
  }
  return cloudGroup;
}

export function buildWorldEnvironment(scene) {
  scene.fog = new THREE.FogExp2(0xc4d9ec, 0.000095);

  const sky = createSkyDome();
  scene.add(sky);

  // Lighting
  const hemi = new THREE.HemisphereLight(0xdceeff, 0x2f5370, 0.85);
  scene.add(hemi);

  const sun = new THREE.DirectionalLight(0xfff1d6, 1.55);
  sun.position.set(2200, 1700, -2800);
  scene.add(sun);

  // Ocean plane (textured with mipmaps and synced to camera XZ in renderer for zero clipping/flicker)
  const seaSize = WORLD_RADIUS * 4.2;
  const seaGeo = new THREE.PlaneGeometry(seaSize, seaSize, 1, 1);
  seaGeo.rotateX(-Math.PI / 2);
  const oceanTex = createOceanTexture();
  const seaMat = new THREE.MeshStandardMaterial({
    map: oceanTex,
    roughness: 0.42,
    metalness: 0.14,
  });
  const sea = new THREE.Mesh(seaGeo, seaMat);
  sea.position.y = 0;
  sea.userData.seaSize = seaSize;
  sea.userData.repeat = 60;
  scene.add(sea);

  // Subtle combat zone boundary ring clearly separated above sea level
  const ringGeo = new THREE.RingGeometry(WORLD_RADIUS - 20, WORLD_RADIUS + 20, 96);
  ringGeo.rotateX(-Math.PI / 2);
  const boundaryRing = new THREE.Mesh(
    ringGeo,
    new THREE.MeshBasicMaterial({
      color: 0xffb347,
      transparent: true,
      opacity: 0.24,
      side: THREE.DoubleSide,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    })
  );
  boundaryRing.position.y = 12;
  scene.add(boundaryRing);

  // Islands, runways & landmarks
  for (const island of ISLANDS) {
    scene.add(createIslandMesh(island));
    if (island.runway) {
      scene.add(createRunwayMesh(island.runway));
    }
    if (island.lighthouse) {
      scene.add(createLighthouseMesh(island));
    }
  }

  // Seaplane turquoise takeoff/landing water lanes
  for (const zone of SEAPLANE_ZONES) {
    scene.add(createSeaplaneZoneMesh(zone));
  }

  // Clouds
  const clouds = createClouds();
  scene.add(clouds);

  return { sky, sea, clouds };
}
