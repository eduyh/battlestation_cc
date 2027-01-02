import * as THREE from 'three';
import { getAircraftSpec } from '../shared/aircraftTypes.js';
import { createAircraftMesh } from './aircraftMesh.js';
import { buildWorldEnvironment } from './terrain.js';

export class FlightRenderer {
  constructor(glCanvas, playerId) {
    this.canvas = glCanvas;
    this.playerId = playerId;

    this.renderer = new THREE.WebGLRenderer({
      canvas: glCanvas,
      antialias: true,
      powerPreference: 'high-performance',
      logarithmicDepthBuffer: true,
    });
    const vv = window.visualViewport;
    this.viewportWidth = Math.max(1, Math.floor(vv?.width || window.innerWidth));
    this.viewportHeight = Math.max(1, Math.floor(vv?.height || window.innerHeight));
    this.maxPixelRatio = 2;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, this.maxPixelRatio));
    this.renderer.setSize(this.viewportWidth, this.viewportHeight, false);
    this._sizedOnce = true;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(70, this.viewportWidth / this.viewportHeight, 0.08, 22000);

    // Sky/ocean PMREM environment reflections with matching solar glint hotspot
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const envScene = new THREE.Scene();
    const envGeo = new THREE.SphereGeometry(50, 24, 16);
    const envMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      vertexShader: `varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
      fragmentShader: `
        varying vec3 vP;
        void main() {
          vec3 dir = normalize(vP);
          float h = clamp(dir.y, -1.0, 1.0);
          vec3 col = h >= 0.0
            ? mix(vec3(0.84, 0.91, 0.98), vec3(0.16, 0.43, 0.82), pow(h, 0.58))
            : mix(vec3(0.55, 0.68, 0.78), vec3(0.06, 0.22, 0.42), pow(-h, 0.5));
          vec3 sunDir = normalize(vec3(0.55, 0.42, -0.72));
          float sunDot = max(dot(dir, sunDir), 0.0);
          col += vec3(1.0, 0.90, 0.72) * exp(-abs(h) * 8.0) * 0.18;
          col += vec3(1.0, 0.92, 0.76) * pow(sunDot, 12.0) * 0.45;
          col += vec3(1.0, 0.96, 0.86) * pow(sunDot, 96.0) * 3.2;
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });
    envScene.add(new THREE.Mesh(envGeo, envMat));
    this.scene.environment = pmrem.fromScene(envScene, 0.04).texture;
    pmrem.dispose();
    envGeo.dispose();
    envMat.dispose();

    this.env = buildWorldEnvironment(this.scene);
    this._oceanTime = 0;
    this._sunDir = (this.env?.sunDir || new THREE.Vector3(0.55, 0.42, -0.72)).clone().normalize();
    this._sunRight = new THREE.Vector3(0, 1, 0).cross(this._sunDir).normalize();
    this._sunUp = new THREE.Vector3().crossVectors(this._sunDir, this._sunRight).normalize();

    // Dynamic gun-fire muzzle light illuminating cowling & cockpit panel
    this.gunLight = new THREE.PointLight(0xffb454, 0, 14, 1.8);
    this.scene.add(this.gunLight);
    this._gunLightIntensity = 0;

    /** @type {Map<number, { meshObj: any, colorScheme: string, aircraftType: string, interpPos: THREE.Vector3, interpQuat: THREE.Quaternion, initialized: boolean }>} */
    this.planes = new Map();
    /** @type {Map<number, THREE.Group>} */
    this.parachutes = new Map();

    // Game mode 3D objects (hot-air balloons, low-altitude buoys, landing beacons)
    this.modeGroup = new THREE.Group();
    this.scene.add(this.modeGroup);
    /** @type {Map<number, THREE.Group>} */
    this.balloonMeshes = new Map();
    /** @type {Map<number, { mesh: THREE.Group, interpPos: THREE.Vector3, interpQuat: THREE.Quaternion, initialized: boolean }>} */
    this.bossMeshes = new Map();
    this.landingBeacon = this._createLandingBeacon();
    this.landingBeacon.visible = false;
    this.modeGroup.add(this.landingBeacon);
    this._lastModeSig = '';

    // Dynamic bullet tracer lines pool
    this.tracersGroup = new THREE.Group();
    this.scene.add(this.tracersGroup);
    this.tracerMeshes = [];
    this.tracerGeo = new THREE.BoxGeometry(0.14, 0.14, 14);
    this.tracerMatBlue = new THREE.MeshBasicMaterial({ color: 0xffe082 });
    this.tracerMatRed = new THREE.MeshBasicMaterial({ color: 0xff8a65 });
    this.bulletMatDim = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.35 });

    // Particles for smoke & explosions (object-pooled to avoid GC/shader churn)
    this.particles = [];
    this.particlePool = [];
    this.particleGeo = new THREE.IcosahedronGeometry(1, 0);
    this.mobileQuality = false;
    this.maxParticles = 240;
    this.particleRateScale = 1.0;
    this.puffScaleBoost = 1.0;

    this.viewMode = 'cockpit'; // 'cockpit' | 'chase'
    this.lookYaw = 0;
    this.lookPitch = 0;
    this.currentFov = 70;
    this.currentPixelRatio = Math.min(window.devicePixelRatio || 1, 2);
    this.paneStates = [];
    this.gOverlayEl = document.getElementById('g-overlay');
    this.tempVec = new THREE.Vector3();
    this.tempQuat = new THREE.Quaternion();
  }

  _getPaneState(index) {
    while (this.paneStates.length <= index) {
      this.paneStates.push({
        camera: new THREE.PerspectiveCamera(70, this.viewportWidth / Math.max(1, this.viewportHeight), 0.08, 22000),
        lookYaw: 0,
        lookPitch: 0,
        currentFov: 70,
      });
    }
    return this.paneStates[index];
  }

  _computeTargetFov(aspect, zoom) {
    const base = zoom ? 32 : 70;
    if (aspect >= 1.35) return base;
    const scale = 1.35 / Math.max(aspect, 0.65);
    const vFov = (2 * Math.atan(Math.tan((base * Math.PI) / 360) * scale) * 180) / Math.PI;
    return Math.min(zoom ? 44 : 86, Math.max(base, vFov));
  }

  _updateShadowEnabled(paneCount = 1) {
    const enable = !this.mobileQuality && this.maxPixelRatio > 1.0 && paneCount <= 2;
    if (this.renderer.shadowMap.enabled !== enable) {
      this.renderer.shadowMap.enabled = enable;
    }
    if (this.env?.sun && this.env.sun.castShadow !== enable) {
      this.env.sun.castShadow = enable;
    }
  }

  setMaxPixelRatio(pr) {
    this.maxPixelRatio = Math.max(1, Math.min(2, pr || 2));
    const desired = Math.min(window.devicePixelRatio || 1, this.maxPixelRatio);
    this.currentPixelRatio = desired;
    this.renderer.setPixelRatio(desired);
    this.renderer.setSize(this.viewportWidth, this.viewportHeight, false);
    this._updateShadowEnabled(this._lastPaneCount || 1);
  }

  setMobileQuality(enabled) {
    this.mobileQuality = Boolean(enabled);
    this.maxParticles = this.mobileQuality ? 110 : 240;
    this.particleRateScale = this.mobileQuality ? 0.62 : 1.0;
    this.puffScaleBoost = this.mobileQuality ? 1.18 : 1.0;
    this._updateShadowEnabled(this._lastPaneCount || 1);
  }

  _acquireParticleMesh(color, opacity) {
    let mesh = this.particlePool.pop();
    if (!mesh) {
      const mat = new THREE.MeshBasicMaterial({
        color,
        transparent: true,
        opacity,
        depthWrite: false,
      });
      mesh = new THREE.Mesh(this.particleGeo, mat);
      this.scene.add(mesh);
    } else {
      mesh.material.color.setHex(color);
      mesh.material.opacity = opacity;
    }
    mesh.visible = true;
    return mesh;
  }

  _releaseParticle(idx) {
    const pt = this.particles[idx];
    if (!pt) return;
    pt.mesh.visible = false;
    this.particlePool.push(pt.mesh);
    this.particles.splice(idx, 1);
  }

  _ensureParticleBudget(allowPriority = false) {
    if (this.particles.length < this.maxParticles) return true;
    if (!allowPriority) return false;
    // Evict oldest ambient particle so high-impact bursts always show without exceeding budget
    const ambientIdx = this.particles.findIndex((p) => !p.priority);
    if (ambientIdx >= 0) {
      this._releaseParticle(ambientIdx);
      return true;
    }
    if (this.particles.length < this.maxParticles + 16) return true;
    this._releaseParticle(0);
    return true;
  }

  resize(width = null, height = null) {
    const vv = window.visualViewport;
    const w = Math.max(1, Math.floor(width || vv?.width || window.innerWidth));
    const h = Math.max(1, Math.floor(height || vv?.height || window.innerHeight));
    const desiredPR = Math.min(window.devicePixelRatio || 1, this.maxPixelRatio);
    if (this._sizedOnce && w === this.viewportWidth && h === this.viewportHeight && Math.abs(this.currentPixelRatio - desiredPR) <= 0.01) {
      return;
    }
    this.viewportWidth = w;
    this.viewportHeight = h;
    this.currentPixelRatio = desiredPR;
    this.renderer.setPixelRatio(desiredPR);
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this._sizedOnce = true;
  }

  setTargetPlayerId(id) {
    this.playerId = id;
  }

  setViewMode(mode) {
    this.viewMode = mode === 'chase' ? 'chase' : 'cockpit';
  }

  spawnExplosion(pos) {
    const total = this.mobileQuality ? 14 : 24;
    const fireCount = this.mobileQuality ? 8 : 13;
    for (let i = 0; i < total; i++) {
      if (!this._ensureParticleBudget(true)) break;
      const isFire = i < fireCount;
      const baseOpacity = isFire ? 0.95 : 0.75;
      const color = isFire ? (i % 2 === 0 ? 0xffae34 : 0xff4e2a) : 0x222222;
      const mesh = this._acquireParticleMesh(color, baseOpacity);
      mesh.position.set(pos[0], pos[1], pos[2]);
      const scale = (isFire ? 2.5 + Math.random() * 4.5 : 3.5 + Math.random() * 5.5) * this.puffScaleBoost;
      mesh.scale.setScalar(scale);
      this.particles.push({
        mesh,
        vel: new THREE.Vector3(
          (Math.random() - 0.5) * 65,
          (Math.random() - 0.3) * 55,
          (Math.random() - 0.5) * 65
        ),
        life: 0,
        maxLife: isFire ? 0.75 + Math.random() * 0.4 : 1.6 + Math.random() * 1.1,
        grow: (isFire ? 3.0 : 5.5) * this.puffScaleBoost,
        baseOpacity,
        currentOpacity: baseOpacity,
        priority: true,
      });
    }
  }

  spawnHitSpark(pos) {
    const count = this.mobileQuality ? 4 : 6;
    const sparkBoost = this.mobileQuality ? 1.15 : 1.0;
    for (let i = 0; i < count; i++) {
      if (!this._ensureParticleBudget(true)) break;
      const mesh = this._acquireParticleMesh(0xffd56b, 1);
      mesh.position.set(pos[0], pos[1], pos[2]);
      mesh.scale.setScalar((0.55 + Math.random() * 0.6) * sparkBoost);
      this.particles.push({
        mesh,
        vel: new THREE.Vector3(
          (Math.random() - 0.5) * 40,
          (Math.random() - 0.5) * 40,
          (Math.random() - 0.5) * 40
        ),
        life: 0,
        maxLife: 0.25 + Math.random() * 0.15,
        grow: 0.5 * sparkBoost,
        baseOpacity: 1.0,
        currentOpacity: 1.0,
        priority: true,
      });
    }
  }

  spawnBalloonPop(pos, team = 'neutral') {
    const palette = team === 'blue'
      ? [0x3ba6ff, 0xa8d8ff, 0xffffff]
      : team === 'red'
        ? [0xff4f4f, 0xffb347, 0xffffff]
        : [0xffd24d, 0xff9f1c, 0xffffff];
    const count = this.mobileQuality ? 12 : 20;
    for (let i = 0; i < count; i++) {
      if (!this._ensureParticleBudget(true)) break;
      const mesh = this._acquireParticleMesh(palette[i % palette.length], 0.95);
      mesh.position.set(pos[0], pos[1], pos[2]);
      mesh.scale.setScalar((2.0 + Math.random() * 2.8) * this.puffScaleBoost);
      this.particles.push({
        mesh,
        vel: new THREE.Vector3(
          (Math.random() - 0.5) * 90,
          (Math.random() - 0.25) * 75,
          (Math.random() - 0.5) * 90
        ),
        life: 0,
        maxLife: 0.55 + Math.random() * 0.45,
        grow: 2.2 * this.puffScaleBoost,
        baseOpacity: 0.95,
        currentOpacity: 0.95,
        priority: true,
      });
    }
  }

  _createBalloonMesh(team, r = 17) {
    const group = new THREE.Group();
    const isLow = team === 'low';
    const primary = team === 'blue'
      ? 0x2c9bff
      : team === 'red'
        ? 0xff4c4c
        : isLow
          ? 0xff5522
          : team === 'scramble'
            ? 0xff7b29
            : 0xffcf33;
    const secondary = 0xf8f9fb;
    const envMatA = new THREE.MeshStandardMaterial({
      color: primary,
      roughness: 0.55,
      metalness: 0.08,
      emissive: primary,
      emissiveIntensity: isLow ? 0.30 : 0.22,
    });
    const envMatB = new THREE.MeshStandardMaterial({ color: secondary, roughness: 0.65, metalness: 0.05 });

    const env = new THREE.Mesh(new THREE.SphereGeometry(r, 14, 12), envMatA);
    env.scale.set(1, isLow ? 1.06 : 1.16, 1);
    group.add(env);

    // Striped equatorial band for crisp distant readability
    const stripe = new THREE.Mesh(
      new THREE.TorusGeometry(r * 0.99, r * 0.14, 8, 20),
      envMatB
    );
    stripe.rotation.x = Math.PI / 2;
    group.add(stripe);

    // Top crown ring
    const crown = new THREE.Mesh(
      new THREE.TorusGeometry(r * 0.56, r * 0.08, 6, 16),
      envMatB
    );
    crown.rotation.x = Math.PI / 2;
    crown.position.y = r * (isLow ? 0.84 : 0.88);
    group.add(crown);

    if (isLow) {
      // Compact mooring collar only (no basket/ropes so low balloons hovering near sea level never dip below water)
      const collar = new THREE.Mesh(
        new THREE.CylinderGeometry(r * 0.28, r * 0.20, r * 0.22, 10),
        new THREE.MeshStandardMaterial({ color: 0x333b44, roughness: 0.72, metalness: 0.35 })
      );
      collar.position.y = -r * 1.06;
      group.add(collar);
    } else {
      // Skirt / burner neck
      const skirt = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.34, r * 0.22, r * 0.42, 10), envMatA);
      skirt.position.y = -r * 1.15;
      group.add(skirt);

      // Suspension ropes & wicker basket
      const basket = new THREE.Mesh(
        new THREE.BoxGeometry(r * 0.42, r * 0.32, r * 0.42),
        new THREE.MeshStandardMaterial({ color: 0x8b6239, roughness: 0.92 })
      );
      basket.position.y = -r * 1.72;
      group.add(basket);

      const ropeMat = new THREE.LineBasicMaterial({ color: 0xc2b280 });
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          const pts = [
            new THREE.Vector3(sx * r * 0.19, -r * 1.28, sz * r * 0.19),
            new THREE.Vector3(sx * r * 0.18, -r * 1.56, sz * r * 0.18),
          ];
          group.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), ropeMat));
        }
      }
    }

    group.userData.team = team;
    return group;
  }

  spawnBossExplosion(pos) {
    const offsets = [
      [0, 0, 0],
      [-12, 1, -2],
      [12, 1, -2],
      [0, 2, -10],
      [0, 3, 12],
    ];
    for (const [ox, oy, oz] of offsets) {
      this.spawnExplosion([pos[0] + ox, pos[1] + oy, pos[2] + oz]);
    }
  }

  _createB29Mesh(isFlagship = false) {
    const group = new THREE.Group();
    const matSilver = new THREE.MeshStandardMaterial({
      color: 0xdce4ec,
      metalness: 0.86,
      roughness: 0.20,
    });
    const matChrome = new THREE.MeshStandardMaterial({
      color: 0xf0f5fa,
      metalness: 0.92,
      roughness: 0.14,
    });
    const matDark = new THREE.MeshStandardMaterial({
      color: 0x222830,
      metalness: 0.45,
      roughness: 0.60,
    });
    const matGlass = new THREE.MeshPhysicalMaterial({
      color: 0x7cb3d8,
      metalness: 0.25,
      roughness: 0.12,
      transparent: true,
      opacity: 0.72,
    });
    const matRedBand = new THREE.MeshStandardMaterial({
      color: 0xc9352b,
      metalness: 0.35,
      roughness: 0.42,
    });
    const matBlur = new THREE.MeshBasicMaterial({
      color: 0x3a424c,
      transparent: true,
      opacity: 0.26,
      side: THREE.DoubleSide,
      depthWrite: false,
    });

    // Long gleaming pressurized cylindrical fuselage (-Z forward)
    const fuseMid = new THREE.Mesh(new THREE.CylinderGeometry(1.95, 1.9, 17, 16), matSilver);
    fuseMid.rotation.x = Math.PI / 2;
    group.add(fuseMid);

    // Rounded iconic B-29 greenhouse nose
    const nose = new THREE.Mesh(new THREE.SphereGeometry(1.95, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.55), matSilver);
    nose.rotation.x = -Math.PI / 2;
    nose.scale.set(1, 1.65, 1);
    nose.position.z = -8.5;
    group.add(nose);

    // Stepped glazed nose canopy panels
    const noseGlass = new THREE.Mesh(new THREE.SphereGeometry(1.97, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.30), matGlass);
    noseGlass.rotation.x = -Math.PI / 2;
    noseGlass.scale.set(1, 1.55, 1);
    noseGlass.position.z = -8.65;
    group.add(noseGlass);

    // Tapered rear fuselage & tail gunner cone
    const tailCone = new THREE.Mesh(new THREE.CylinderGeometry(1.9, 0.75, 11, 14), matSilver);
    tailCone.rotation.x = Math.PI / 2;
    tailCone.position.z = 14.0;
    group.add(tailCone);

    const tailBand = new THREE.Mesh(new THREE.CylinderGeometry(1.22, 1.05, 1.8, 14), matRedBand);
    tailBand.rotation.x = Math.PI / 2;
    tailBand.position.z = 16.5;
    group.add(tailBand);

    // High-aspect-ratio tapered main wing (43m wingspan)
    const wingShape = new THREE.Shape();
    wingShape.moveTo(0, -3.2);
    wingShape.lineTo(21.5, -1.0);
    wingShape.lineTo(21.5, 0.8);
    wingShape.lineTo(0, 3.0);
    wingShape.closePath();
    const wingGeo = new THREE.ExtrudeGeometry(wingShape, { depth: 0.45, bevelEnabled: false });
    wingGeo.rotateX(Math.PI / 2);
    const wingR = new THREE.Mesh(wingGeo, matSilver);
    wingR.position.set(0, 0.35, -0.5);
    group.add(wingR);
    const wingL = new THREE.Mesh(wingGeo, matSilver);
    wingL.scale.x = -1;
    wingL.position.set(0, 0.35, -0.5);
    group.add(wingL);

    // Horizontal stabilizer
    const hStab = new THREE.Mesh(new THREE.BoxGeometry(13.5, 0.28, 3.2), matSilver);
    hStab.position.set(0, 0.45, 16.2);
    group.add(hStab);

    // Iconic tall rounded B-29 vertical tail fin
    const finShape = new THREE.Shape();
    finShape.moveTo(0, 0);
    finShape.lineTo(2.4, 0);
    finShape.lineTo(-1.0, 7.6);
    finShape.lineTo(-3.6, 7.4);
    finShape.lineTo(-6.2, 1.8);
    finShape.lineTo(-6.2, 0);
    finShape.closePath();
    const finGeo = new THREE.ExtrudeGeometry(finShape, { depth: 0.36, bevelEnabled: false });
    finGeo.translate(0, 0, -0.18);
    finGeo.rotateY(-Math.PI / 2);
    const vFin = new THREE.Mesh(finGeo, matSilver);
    vFin.position.set(0, 0.9, 16.6);
    group.add(vFin);

    if (isFlagship) {
      // Bold crimson & gold flagship markings on the vertical tail fin
      const flagRed = new THREE.Mesh(new THREE.BoxGeometry(0.42, 2.1, 4.4), new THREE.MeshStandardMaterial({
        color: 0xd9322b,
        metalness: 0.32,
        roughness: 0.38,
      }));
      flagRed.position.set(0, 6.2, 18.6);
      group.add(flagRed);
      const flagGold = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.65, 4.5), new THREE.MeshStandardMaterial({
        color: 0xffcf40,
        emissive: 0x664400,
        emissiveIntensity: 0.35,
        metalness: 0.88,
        roughness: 0.20,
      }));
      flagGold.position.set(0, 4.8, 18.6);
      group.add(flagGold);
    }

    const matFlagCowl = isFlagship
      ? new THREE.MeshStandardMaterial({ color: 0xffd24d, emissive: 0x553800, emissiveIntensity: 0.25, metalness: 0.90, roughness: 0.18 })
      : null;

    // 4 massive radial engine nacelles with chrome cowlings & spinning 4-blade props
    const engineOffsets = [
      [-13.2, -0.3, -1.5],
      [-6.8, -0.3, -2.8],
      [6.8, -0.3, -2.8],
      [13.2, -0.3, -1.5],
    ];
    const props = [];
    for (const [ex, ey, ez] of engineOffsets) {
      const nacelle = new THREE.Mesh(new THREE.CylinderGeometry(1.15, 0.95, 5.4, 12), matChrome);
      nacelle.rotation.x = Math.PI / 2;
      nacelle.position.set(ex, ey, ez + 1.2);
      group.add(nacelle);
      if (matFlagCowl) {
        const cowlRing = new THREE.Mesh(new THREE.TorusGeometry(1.14, 0.12, 8, 16), matFlagCowl);
        cowlRing.position.set(ex, ey, ez - 1.35);
        group.add(cowlRing);
      }

      const cowlFace = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 0.95, 0.35, 12), matDark);
      cowlFace.rotation.x = Math.PI / 2;
      cowlFace.position.set(ex, ey, ez - 1.45);
      group.add(cowlFace);

      const propGroup = new THREE.Group();
      propGroup.position.set(ex, ey, ez - 1.75);
      for (let b = 0; b < 4; b++) {
        const blade = new THREE.Mesh(new THREE.BoxGeometry(0.24, 4.9, 0.08), matDark);
        blade.rotation.z = (b * Math.PI) / 4;
        propGroup.add(blade);
      }
      const blur = new THREE.Mesh(new THREE.CircleGeometry(2.55, 20), matBlur);
      propGroup.add(blur);
      group.add(propGroup);
      props.push(propGroup);
    }

    // 3 defensive gun turret domes (dorsal, ventral, tail)
    const addTurret = (x, y, z, dirZ) => {
      const dome = new THREE.Mesh(new THREE.SphereGeometry(0.85, 10, 8), matChrome);
      dome.position.set(x, y, z);
      group.add(dome);
      for (const sx of [-0.22, 0.22]) {
        const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 1.8, 6), matDark);
        barrel.rotation.x = Math.PI / 2;
        barrel.position.set(x + sx, y + 0.1, z + dirZ * 0.9);
        group.add(barrel);
      }
    };
    addTurret(0, 2.05, -2.5, 1);
    addTurret(0, -1.95, 3.0, 1);
    addTurret(0, 0.85, 19.3, 1);

    group.userData.props = props;
    group.userData.engineOffsets = engineOffsets;
    return group;
  }

  _createLandingBeacon() {
    const group = new THREE.Group();
    const mat = new THREE.MeshBasicMaterial({
      color: 0x4dff91,
      transparent: true,
      opacity: 0.65,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const pillar = new THREE.Mesh(new THREE.CylinderGeometry(4, 18, 220, 12, 1, true), mat);
    pillar.position.y = 110;
    group.add(pillar);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(32, 2.2, 8, 28), mat);
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 4;
    group.add(ring);
    return group;
  }

  _updateModeObjects(snapshot) {
    const mode = snapshot?.mode;
    const modeId = mode?.id || 'dogfight';
    const t = snapshot?.t ?? (performance.now() * 0.001);

    if (modeId !== this._lastModeSig) {
      for (const m of this.balloonMeshes.values()) this.modeGroup.remove(m);
      this.balloonMeshes.clear();
      for (const entry of this.bossMeshes.values()) this.modeGroup.remove(entry.mesh);
      this.bossMeshes.clear();
      this.landingBeacon.visible = false;
      this._lastModeSig = modeId;
    }

    if (!mode || modeId === 'dogfight') return;

    // 3-plane B-29 heavy bomber formation
    const bossList = Array.isArray(mode.bosses) ? mode.bosses : (mode.boss ? [mode.boss] : []);
    if (modeId === 'boss_b29' && bossList.length > 0) {
      const seen = new Set();
      for (const boss of bossList) {
        const bid = boss.id ?? 1;
        seen.add(bid);
        let entry = this.bossMeshes.get(bid);
        if (!entry) {
          const mesh = this._createB29Mesh(Boolean(boss.isFlagship));
          this.modeGroup.add(mesh);
          entry = {
            mesh,
            interpPos: new THREE.Vector3(boss.p[0], boss.p[1], boss.p[2]),
            interpQuat: new THREE.Quaternion(boss.q[0], boss.q[1], boss.q[2], boss.q[3]),
            initialized: false,
          };
          this.bossMeshes.set(bid, entry);
        }
        entry.mesh.visible = Boolean(boss.alive);
        if (boss.alive) {
          this.tempVec.set(boss.p[0], boss.p[1], boss.p[2]);
          this.tempQuat.set(boss.q[0], boss.q[1], boss.q[2], boss.q[3]);
          if (!entry.initialized || entry.interpPos.distanceTo(this.tempVec) > 80) {
            entry.interpPos.copy(this.tempVec);
            entry.interpQuat.copy(this.tempQuat);
            entry.initialized = true;
          } else {
            entry.interpPos.lerp(this.tempVec, 0.25);
            entry.interpQuat.slerp(this.tempQuat, 0.25);
          }
          entry.mesh.position.copy(entry.interpPos);
          entry.mesh.quaternion.copy(entry.interpQuat);
          const props = entry.mesh.userData.props || [];
          for (let i = 0; i < props.length; i++) {
            props[i].rotation.z = (boss.pa || 0) * (i % 2 === 0 ? 1 : -1);
          }
          const engOffsets = entry.mesh.userData.engineOffsets || [];
          const engs = boss.eng || [1, 1, 1, 1];
          for (let i = 0; i < engOffsets.length; i++) {
            const eHealth = engs[i] ?? 1;
            if (eHealth >= 0.6) continue;
            const chance = (eHealth < 0.25 ? 0.55 : 0.28) * this.particleRateScale;
            if (Math.random() > chance) continue;
            const [ex, ey, ez] = engOffsets[i];
            const wp = new THREE.Vector3(ex, ey, ez + 2.5).applyQuaternion(entry.interpQuat).add(entry.interpPos);
            this._spawnSmokePuff([wp.x, wp.y, wp.z], eHealth < 0.25 ? 'fire' : 'dark', 1 - eHealth);
          }
        }
      }
      for (const [bid, entry] of this.bossMeshes.entries()) {
        if (!seen.has(bid)) {
          this.modeGroup.remove(entry.mesh);
          this.bossMeshes.delete(bid);
        }
      }
      return;
    }

    // Balloons
    if (Array.isArray(mode.balloons) && mode.balloons.length > 0) {
      const seen = new Set();
      for (const b of mode.balloons) {
        seen.add(b.id);
        let mesh = this.balloonMeshes.get(b.id);
        if (!mesh) {
          mesh = this._createBalloonMesh(b.t, b.r || 17);
          this.modeGroup.add(mesh);
          this.balloonMeshes.set(b.id, mesh);
        }
        mesh.visible = Boolean(b.a);
        if (mesh.visible) {
          const bobAmp = b.t === 'low' ? 1.4 : 3.5;
          mesh.position.set(b.p[0], b.p[1] + Math.sin(t * 1.1 + b.id * 0.9) * bobAmp, b.p[2]);
          mesh.rotation.y = Math.sin(t * 0.28 + b.id) * 0.25;
        }
      }
      for (const [id, mesh] of this.balloonMeshes.entries()) {
        if (!seen.has(id)) {
          this.modeGroup.remove(mesh);
          this.balloonMeshes.delete(id);
        }
      }
    }
  }

  _createParachuteMesh() {
    const group = new THREE.Group();
    const canopyGeo = new THREE.SphereGeometry(2.4, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.55);
    const canopyMat = new THREE.MeshStandardMaterial({
      color: 0xf4f6f8,
      roughness: 0.78,
      metalness: 0.05,
      side: THREE.DoubleSide,
    });
    const canopy = new THREE.Mesh(canopyGeo, canopyMat);
    canopy.position.y = 1.1;
    group.add(canopy);

    const lineMat = new THREE.LineBasicMaterial({ color: 0xb8c0c8, transparent: true, opacity: 0.85 });
    for (let i = 0; i < 8; i++) {
      const ang = (i / 8) * Math.PI * 2;
      const pts = [
        new THREE.Vector3(Math.cos(ang) * 2.25, 0.9, Math.sin(ang) * 2.25),
        new THREE.Vector3(0, -3.2, 0),
      ];
      group.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), lineMat));
    }

    const pilotMat = new THREE.MeshStandardMaterial({ color: 0x3b4436, roughness: 0.8 });
    const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.28, 0.75, 4, 8), pilotMat);
    body.position.y = -3.7;
    group.add(body);
    const head = new THREE.Mesh(
      new THREE.SphereGeometry(0.22, 8, 8),
      new THREE.MeshStandardMaterial({ color: 0xd8b498, roughness: 0.7 })
    );
    head.position.y = -3.0;
    group.add(head);

    group.visible = false;
    return group;
  }

  _spawnSmokePuff(pos, smokeType = 'dark', intensity = 1) {
    if (!this._ensureParticleBudget(false)) return;
    let color = 0x1e1e1e;
    let baseOpacity = 0.5;
    let grow = 3.4;
    let maxLife = 1.4;
    let scale = 1.6 + Math.random() * 1.1;
    if (smokeType === 'white') {
      color = 0xdbe6ef;
      baseOpacity = 0.34;
      grow = 2.8;
      maxLife = 1.2;
      scale = 1.3 + Math.random() * 0.9;
    } else if (smokeType === 'fire' && Math.random() < 0.45) {
      color = 0xff6a24;
      baseOpacity = 0.72;
      grow = 2.0;
      maxLife = 0.7;
      scale = 1.2 + Math.random() * 0.9;
    } else if (smokeType === 'fire') {
      color = 0x1a1a1a;
      baseOpacity = 0.55;
      grow = 3.6;
      maxLife = 1.45;
      scale = 1.9 + Math.random() * 1.2;
    }
    scale *= this.puffScaleBoost;
    grow *= this.puffScaleBoost;
    baseOpacity = Math.min(0.85, baseOpacity * (0.65 + 0.35 * Math.min(1, intensity)));
    const mesh = this._acquireParticleMesh(color, baseOpacity);
    mesh.position.set(pos[0], pos[1], pos[2]);
    mesh.scale.setScalar(scale);
    this.particles.push({
      mesh,
      vel: new THREE.Vector3((Math.random() - 0.5) * 4, 3 + Math.random() * 4, (Math.random() - 0.5) * 4),
      life: 0,
      maxLife,
      grow,
      baseOpacity,
      currentOpacity: baseOpacity,
      priority: false,
    });
  }

  _spawnRocketTrail(pos, quatArr, throttle, ownerId) {
    if (!this._ensureParticleBudget(false)) return;
    this.tempQuat.set(quatArr[0], quatArr[1], quatArr[2], quatArr[3]);
    this.tempVec.set(0, 0.02, 3.85).applyQuaternion(this.tempQuat);
    const baseOpacity = throttle > 1.0 ? 0.20 : 0.15;
    const color = throttle > 1.0 ? 0xffdfb0 : 0xeef5fa;
    const boost = this.mobileQuality ? 1.12 : 1.0;
    const mesh = this._acquireParticleMesh(color, baseOpacity);
    mesh.position.set(pos[0] + this.tempVec.x, pos[1] + this.tempVec.y, pos[2] + this.tempVec.z);
    mesh.scale.setScalar((0.18 + Math.min(1.35, throttle) * 0.12) * boost);
    this.particles.push({
      mesh,
      vel: new THREE.Vector3((Math.random() - 0.5) * 1.2, (Math.random() - 0.5) * 1.2, (Math.random() - 0.5) * 1.2),
      life: 0,
      maxLife: 0.45 + Math.random() * 0.20,
      grow: 0.75 * boost,
      baseOpacity,
      currentOpacity: baseOpacity,
      fadePower: 1.5,
      isRocketTrail: true,
      ownerId,
      priority: false,
    });
  }

  _spawnWaterSpray(pos, vel = [0, 0, 0]) {
    const sides = this.mobileQuality ? [Math.random() < 0.5 ? -1 : 1] : [-1, 1];
    for (const side of sides) {
      if (!this._ensureParticleBudget(false)) return;
      const color = Math.random() > 0.35 ? 0xf2fbff : 0x9ce8f5;
      const mesh = this._acquireParticleMesh(color, 0.62);
      mesh.position.set(
        pos[0] + side * (1.2 + Math.random() * 0.6),
        0.55 + Math.random() * 0.35,
        pos[2] + (Math.random() - 0.5) * 1.4
      );
      mesh.scale.setScalar((0.55 + Math.random() * 0.45) * this.puffScaleBoost);
      this.particles.push({
        mesh,
        vel: new THREE.Vector3(
          side * (4 + Math.random() * 3) + (vel[0] || 0) * 0.12,
          2.8 + Math.random() * 2.5,
          (vel[2] || 0) * 0.12
        ),
        life: 0,
        maxLife: 0.55 + Math.random() * 0.35,
        grow: 2.2 * this.puffScaleBoost,
        baseOpacity: 0.62,
        currentOpacity: 0.62,
        priority: false,
      });
    }
  }

  _spawnWingtipVapor(entry, gExcess, velArr) {
    const tips = entry?.meshObj?.wingTips;
    if (!tips || !tips.length) return;
    const baseOpacity = 0.14 + gExcess * 0.16;
    const initScale = (0.16 + gExcess * 0.08) * this.puffScaleBoost;
    const maxLife = 0.24 + gExcess * 0.16;
    for (let i = 0; i < tips.length; i++) {
      if (!this._ensureParticleBudget(false)) break;
      const worldTip = tips[i].clone().applyQuaternion(entry.interpQuat).add(entry.interpPos);
      const mesh = this._acquireParticleMesh(0xf2f7ff, baseOpacity);
      mesh.position.copy(worldTip);
      mesh.scale.setScalar(initScale);
      this.particles.push({
        mesh,
        vel: new THREE.Vector3(
          (velArr?.[0] || 0) * 0.04,
          (velArr?.[1] || 0) * 0.04,
          (velArr?.[2] || 0) * 0.04
        ),
        life: 0,
        maxLife,
        grow: 1.4 * this.puffScaleBoost,
        baseOpacity,
        currentOpacity: baseOpacity,
        fadePower: 1.6,
        priority: false,
      });
    }
  }

  _syncEnvToCamera(cam = this.camera, focusPos = null) {
    if (this.env?.sky) {
      this.env.sky.position.copy(cam.position);
    }
    if (this.env?.sea) {
      const sea = this.env.sea;
      sea.position.x = cam.position.x;
      sea.position.z = cam.position.z;
      const map = sea.material?.map;
      if (map && sea.userData?.seaSize) {
        const uvScale = sea.userData.repeat / sea.userData.seaSize;
        map.offset.x = sea.position.x * uvScale + this._oceanTime * 0.045;
        map.offset.y = -sea.position.z * uvScale + this._oceanTime * 0.025;
        if (sea.material?.bumpMap) {
          sea.material.bumpMap.offset.x = sea.position.x * uvScale - this._oceanTime * 0.032;
          sea.material.bumpMap.offset.y = -sea.position.z * uvScale + this._oceanTime * 0.052;
        }
      }
    }
    if (this.env?.sun && this.env?.sunTarget && this.renderer.shadowMap.enabled) {
      const target = focusPos || cam.position;
      const texelStep = 130 / 2048;
      const rComp = Math.round(target.dot(this._sunRight) / texelStep) * texelStep;
      const uComp = Math.round(target.dot(this._sunUp) / texelStep) * texelStep;
      const dComp = target.dot(this._sunDir);
      this.env.sunTarget.position.set(0, 0, 0)
        .addScaledVector(this._sunRight, rComp)
        .addScaledVector(this._sunUp, uComp)
        .addScaledVector(this._sunDir, dComp);
      this.env.sun.position.copy(this.env.sunTarget.position).addScaledVector(this._sunDir, 180);
      this.env.sunTarget.updateMatrixWorld();
    }
  }

  _computeHudLead(selfPos, selfVelArr, targetPos, targetVelArr, muzzleSpd, drag = 0.00055) {
    const svx = selfVelArr?.[0] || 0;
    const svy = selfVelArr?.[1] || 0;
    const svz = selfVelArr?.[2] || 0;
    const tvx = targetVelArr?.[0] || 0;
    const tvy = targetVelArr?.[1] || 0;
    const tvz = targetVelArr?.[2] || 0;
    const dist0 = targetPos.distanceTo(selfPos);
    let t = Math.min(2.0, dist0 / Math.max(200, muzzleSpd));
    for (let iter = 0; iter < 2; iter++) {
      const effSpd = muzzleSpd / (1 + 0.5 * drag * muzzleSpd * t);
      const px = targetPos.x + (tvx - svx) * t;
      const py = targetPos.y + (tvy - svy) * t + 0.5 * 9.81 * t * t;
      const pz = targetPos.z + (tvz - svz) * t;
      const d = Math.hypot(px - selfPos.x, py - selfPos.y, pz - selfPos.z);
      t = Math.min(2.0, d / Math.max(200, effSpd));
    }
    return new THREE.Vector3(
      targetPos.x + (tvx - svx) * t,
      targetPos.y + (tvy - svy) * t + 0.5 * 9.81 * t * t,
      targetPos.z + (tvz - svz) * t
    );
  }

  _projectToScreen(worldVec, cam = this.camera, width = window.innerWidth, height = window.innerHeight) {
    const v = worldVec.clone().project(cam);
    const inFront = v.z < 1 && v.z > -1;
    return {
      x: (v.x * 0.5 + 0.5) * width,
      y: (-v.y * 0.5 + 0.5) * height,
      inFront,
    };
  }

  _updateWorldObjects(snapshot, dt) {
    this._oceanTime += dt;
    const activeIds = new Set(snapshot.aircraft.map((a) => a.id));
    for (const [id, entry] of this.planes.entries()) {
      if (!activeIds.has(id)) {
        this.scene.remove(entry.meshObj.root);
        this.planes.delete(id);
      }
    }
    for (const [id, para] of this.parachutes.entries()) {
      if (!activeIds.has(id)) {
        this.scene.remove(para);
        this.parachutes.delete(id);
      }
    }

    const interpAlpha = Math.min(1, dt * 24);
    const teamById = new Map();

    for (const ac of snapshot.aircraft) {
      teamById.set(ac.id, ac.team || ac.colorScheme);
      let entry = this.planes.get(ac.id);
      const desiredType = ac.aircraftType || 'mustang';
      const desiredScheme = ac.colorScheme || ac.team || 'blue';
      if (!entry || entry.aircraftType !== desiredType || entry.colorScheme !== desiredScheme) {
        if (entry) this.scene.remove(entry.meshObj.root);
        const meshObj = createAircraftMesh(desiredScheme, desiredType);
        this.scene.add(meshObj.root);
        entry = {
          meshObj,
          colorScheme: desiredScheme,
          aircraftType: desiredType,
          interpPos: new THREE.Vector3(ac.pos[0], ac.pos[1], ac.pos[2]),
          interpQuat: new THREE.Quaternion(ac.quat[0], ac.quat[1], ac.quat[2], ac.quat[3]),
          initialized: true,
        };
        this.planes.set(ac.id, entry);
      }

      this.tempVec.set(ac.pos[0], ac.pos[1], ac.pos[2]);
      this.tempQuat.set(ac.quat[0], ac.quat[1], ac.quat[2], ac.quat[3]);

      if (entry.interpPos.distanceTo(this.tempVec) > 60) {
        entry.interpPos.copy(this.tempVec);
        entry.interpQuat.copy(this.tempQuat);
      } else {
        entry.interpPos.lerp(this.tempVec, interpAlpha);
        entry.interpQuat.slerp(this.tempQuat, interpAlpha);
      }

      const isKing = Boolean(snapshot?.mode?.id === 'king_hunt' && ac.id === snapshot.mode.kingId);
      entry.meshObj.setKingGold?.(isKing);
      entry.meshObj.root.position.copy(entry.interpPos);
      entry.meshObj.root.quaternion.copy(entry.interpQuat);
      entry.meshObj.updateVisuals(ac, dt, false);
      entry.meshObj.setCockpitView(false);

      if (!ac.alive && ac.downedState === 'parachute') {
        entry.meshObj.root.visible = true;
        if (ac.pos[1] > 5) {
          entry.meshObj.root.rotateX(dt * 0.9);
          entry.meshObj.root.rotateZ(dt * 1.4);
          if (Math.random() < 0.65) {
            this._spawnSmokePuff(ac.pos, 'fire', 1.0);
          }
        }
      } else {
        entry.meshObj.root.visible = Boolean(ac.alive);
      }

      if (ac.alive) {
        const smokeLv = ac.smokeLevel ?? ((ac.engineDamaged || ac.hp < ac.maxHp * 0.45) ? 0.6 : 0);
        if (smokeLv > 0.08 && Math.random() < (0.14 + smokeLv * 0.44) * this.particleRateScale) {
          this._spawnSmokePuff(ac.pos, ac.smokeType || 'dark', smokeLv);
        }
      }

      let para = this.parachutes.get(ac.id);
      if (!ac.alive && ac.downedState === 'parachute' && Array.isArray(ac.parachutePos)) {
        if (!para) {
          para = this._createParachuteMesh();
          this.scene.add(para);
          this.parachutes.set(ac.id, para);
        }
        para.visible = true;
        para.position.set(ac.parachutePos[0], ac.parachutePos[1], ac.parachutePos[2]);
        const swayT = snapshot.t ?? (performance.now() * 0.001);
        para.rotation.z = Math.sin(swayT * 2.1 + ac.id) * 0.14;
        para.rotation.x = Math.cos(swayT * 1.5 + ac.id) * 0.06;
      } else if (para) {
        para.visible = false;
      }
      if (ac.alive && ac.onGround && ac.onWater && ac.airspeed > 4 && Math.random() < 0.55 * this.particleRateScale) {
        this._spawnWaterSpray(ac.pos, ac.vel);
      }
      if (ac.alive && ac.isRocket && !ac.rocketFuelEmpty && (ac.throttle || 0) > 0.05 && Math.random() < 0.45 * this.particleRateScale) {
        this._spawnRocketTrail(ac.pos, ac.quat, ac.throttle || 0, ac.id);
      }
      if (ac.alive && !ac.onGround && Math.abs(ac.gLoad || 0) >= 3.2 && (ac.airspeed || 0) >= 62) {
        const gExcess = Math.min(1, (Math.abs(ac.gLoad) - 3.2) / 3.5);
        if (Math.random() < (0.35 + gExcess * 0.55) * this.particleRateScale) {
          this._spawnWingtipVapor(entry, gExcess, ac.vel);
        }
      }
    }

    // Update projectiles / tracer streaks once per frame
    const projs = snapshot.projectiles || [];
    while (this.tracerMeshes.length < projs.length) {
      const m = new THREE.Mesh(this.tracerGeo, this.tracerMatBlue);
      this.tracersGroup.add(m);
      this.tracerMeshes.push(m);
    }
    for (let i = 0; i < this.tracerMeshes.length; i++) {
      const m = this.tracerMeshes[i];
      if (i >= projs.length) {
        m.visible = false;
        continue;
      }
      const p = projs[i];
      const pTeam = p.o < 0 ? 'red' : (teamById.get(p.o) || 'blue');
      m.visible = true;
      m.material = p.tr ? (pTeam === 'blue' ? this.tracerMatBlue : this.tracerMatRed) : this.bulletMatDim;
      m.scale.set(p.tr ? 1.3 : 0.55, p.tr ? 1.3 : 0.55, p.tr ? 1.6 : 0.45);
      m.position.set(p.p[0], p.p[1], p.p[2]);
      this.tempVec.set(p.p[0] + p.v[0], p.p[1] + p.v[1], p.p[2] + p.v[2]);
      m.lookAt(this.tempVec);
    }

    this._updateModeObjects(snapshot);

    // Update particles once per frame
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const pt = this.particles[i];
      pt.life += dt;
      if (pt.life >= pt.maxLife) {
        this._releaseParticle(i);
        continue;
      }
      const t = pt.life / pt.maxLife;
      pt.mesh.position.addScaledVector(pt.vel, dt);
      pt.mesh.scale.addScalar(pt.grow * dt);
      const fade = pt.fadePower ? Math.pow(1 - t, pt.fadePower) : (1 - t);
      pt.currentOpacity = fade * (pt.baseOpacity ?? 0.85);
      pt.mesh.material.opacity = pt.currentOpacity;
    }
  }

  _updatePaneCamera(paneState, self, enemy, lookState, viewMode, width, height, dt, cinematicOrbit = 0) {
    const cam = paneState.camera;
    const aspect = width / Math.max(1, height);
    if (Math.abs(cam.aspect - aspect) > 0.002) {
      cam.aspect = aspect;
      cam.updateProjectionMatrix();
    }

    const [lookX = 0, lookY = 0, , zoom = 0] = lookState || [];
    const targetFov = this._computeTargetFov(aspect, zoom);
    paneState.currentFov += (targetFov - paneState.currentFov) * Math.min(1, dt * 10);
    if (Math.abs(cam.fov - paneState.currentFov) > 0.05) {
      cam.fov = paneState.currentFov;
      cam.updateProjectionMatrix();
    }

    const selfEntry = self ? this.planes.get(self.id) : null;
    if (!self || !selfEntry) {
      return { gunsightScreen: null, enemyScreen: null, leadScreen: null, contacts: [] };
    }

    const selfPos = selfEntry.interpPos;
    const selfQuat = selfEntry.interpQuat;
    let gunsightScreen = null;

    if (cinematicOrbit > 0) {
      const ang = 0.45 + cinematicOrbit * 0.45;
      const dist = 14 + Math.min(6, cinematicOrbit * 3.0);
      const height = 4.2;
      const orbitOffset = new THREE.Vector3(Math.sin(ang) * dist, height, Math.cos(ang) * dist).applyQuaternion(selfQuat);
      const desiredPos = selfPos.clone().add(orbitOffset);
      desiredPos.y = Math.max(4, desiredPos.y);
      cam.position.lerp(desiredPos, Math.min(1, dt * 6));
      cam.up.set(0, 1, 0);
      cam.lookAt(selfPos);
    } else if (self.alive && viewMode === 'cockpit') {
      const headOffset = new THREE.Vector3(0, 0.80, 0.08).applyQuaternion(selfQuat);
      const camPos = selfPos.clone().add(headOffset);

      const shakeAmp = (self.buffet || 0) * 0.055 + (self.firing ? 0.012 : 0);
      if (shakeAmp > 0) {
        camPos.x += (Math.random() - 0.5) * shakeAmp;
        camPos.y += (Math.random() - 0.5) * shakeAmp;
      }
      cam.position.copy(camPos);

      let targetYaw = -lookX * (Math.PI * 0.72);
      let targetPitch = lookY * (Math.PI * 0.36);

      const lerpRate = Math.min(1, dt * 12);
      paneState.lookYaw += (targetYaw - paneState.lookYaw) * lerpRate;
      paneState.lookPitch += (targetPitch - paneState.lookPitch) * lerpRate;

      const lookQuat = new THREE.Quaternion().setFromEuler(
        new THREE.Euler(paneState.lookPitch, paneState.lookYaw, 0, 'YXZ')
      );
      cam.quaternion.copy(selfQuat).multiply(lookQuat);

      const forwardConvergence = new THREE.Vector3(0, 0, -300).applyQuaternion(selfQuat).add(selfPos);
      gunsightScreen = this._projectToScreen(forwardConvergence, cam, width, height);
    } else if (!self.alive && self.downedState === 'parachute' && Array.isArray(self.parachutePos)) {
      const paraPos = new THREE.Vector3(self.parachutePos[0], self.parachutePos[1], self.parachutePos[2]);
      const desiredPos = paraPos.clone().add(new THREE.Vector3(10, 3.5, 14));
      cam.position.lerp(desiredPos, Math.min(1, dt * 6));
      cam.up.set(0, 1, 0);
      cam.lookAt(paraPos);
    } else {
      const offset = self.alive
        ? new THREE.Vector3(0, 3.6, 13.5).applyQuaternion(selfQuat)
        : new THREE.Vector3(18, 12, 24);
      const desiredPos = selfPos.clone().add(offset);
      cam.position.lerp(desiredPos, Math.min(1, dt * 10));

      const lookTarget = self.alive
        ? selfPos.clone().add(new THREE.Vector3(0, 0.8, -18).applyQuaternion(selfQuat))
        : selfPos;
      const upVec = self.alive
        ? new THREE.Vector3(0, 1, 0).applyQuaternion(selfQuat)
        : new THREE.Vector3(0, 1, 0);
      cam.up.lerp(upVec, Math.min(1, dt * 8));
      cam.lookAt(lookTarget);
      cam.up.set(0, 1, 0);
    }

    return { gunsightScreen, enemyScreen: null, leadScreen: null, contacts: [] };
  }

  /**
   * Render 1 to 4 independent viewports from a single shared Three.js scene & WebGL context.
   * Each pane specifies { targetSlotId, viewMode, lookState, viewport: { x, y, w, h } }.
   */
  renderMulti(snapshot, panes, dt) {
    if (!panes || panes.length === 0) return [];
    this._lastPaneCount = panes.length;
    this._updateShadowEnabled(panes.length);

    const desiredPR = Math.min(window.devicePixelRatio || 1, panes.length >= 3 ? Math.min(1.25, this.maxPixelRatio) : this.maxPixelRatio);
    if (Math.abs(this.currentPixelRatio - desiredPR) > 0.01) {
      this.currentPixelRatio = desiredPR;
      this.renderer.setPixelRatio(desiredPR);
      this.renderer.setSize(this.viewportWidth, this.viewportHeight, false);
    }

    if (this.gOverlayEl) {
      this.gOverlayEl.style.background = 'transparent';
    }

    const totalW = this.viewportWidth;
    const totalH = this.viewportHeight;
    if (!snapshot || !snapshot.aircraft?.length) {
      this.renderer.setScissorTest(false);
      this.renderer.setViewport(0, 0, totalW, totalH);
      this._syncEnvToCamera(this.camera);
      this.renderer.render(this.scene, this.camera);
      return panes.map(() => ({}));
    }

    this._updateWorldObjects(snapshot, dt);

    const results = [];
    const updatedCockpits = new Set();
    const prevAutoClear = this.renderer.autoClear;
    this.renderer.autoClear = false;
    this.renderer.setScissorTest(true);

    for (let i = 0; i < panes.length; i++) {
      const pane = panes[i];
      const vp = pane.viewport;
      const paneState = this._getPaneState(i);
      const glY = totalH - (vp.y + vp.h);

      this.renderer.setViewport(vp.x, glY, vp.w, vp.h);
      this.renderer.setScissor(vp.x, glY, vp.w, vp.h);

      const self = snapshot.aircraft.find((a) => a.id === pane.targetSlotId) || snapshot.aircraft[i % snapshot.aircraft.length] || snapshot.aircraft[0];
      const selfTeam = self?.team || self?.colorScheme || 'blue';
      const selfEntry = self ? this.planes.get(self.id) : null;

      // Reset exterior canopies on all planes, then open cockpit for this pane's target aircraft only
      for (const entry of this.planes.values()) {
        entry.meshObj.setCockpitView(false);
      }
      if (self && selfEntry && self.alive && pane.viewMode === 'cockpit' && !(pane.cinematicOrbit > 0)) {
        selfEntry.meshObj.setCockpitView(true);
        if (!updatedCockpits.has(self.id)) {
          selfEntry.meshObj.cockpitInterior.update(self, dt, true);
          updatedCockpits.add(self.id);
        }
      }

      // Use locked target if still alive and opposing; in king_hunt prefer the King by default
      const mode = snapshot.mode;
      const isFfa = mode?.id === 'king_hunt' || mode?.id === 'deathmatch';
      const isBossRaid = mode?.id === 'boss_b29';
      const kingId = mode?.id === 'king_hunt' ? mode.kingId : null;
      let enemy = null;
      let bestEnemyDistSq = Infinity;
      if (self && !isBossRaid) {
        if (pane.lockedTargetId != null) {
          const locked = snapshot.aircraft.find(
            (ac) => ac.id === pane.lockedTargetId && ac.alive && ac.id !== self.id && (isFfa || (ac.team || ac.colorScheme) !== selfTeam)
          );
          if (locked) enemy = locked;
        }
        if (!enemy && isFfa && kingId != null && kingId !== self.id) {
          const kingAc = snapshot.aircraft.find((ac) => ac.id === kingId && ac.alive);
          if (kingAc) enemy = kingAc;
        }
        if (!enemy) {
          for (const ac of snapshot.aircraft) {
            if (!ac.alive || ac.id === self.id || (!isFfa && (ac.team || ac.colorScheme) === selfTeam)) continue;
            const dx = ac.pos[0] - self.pos[0];
            const dy = ac.pos[1] - self.pos[1];
            const dz = ac.pos[2] - self.pos[2];
            const dSq = dx * dx + dy * dy + dz * dz;
            if (dSq < bestEnemyDistSq) {
              bestEnemyDistSq = dSq;
              enemy = ac;
            }
          }
        }
      }

      const proj = this._updatePaneCamera(paneState, self, enemy, pane.lookState, pane.viewMode, vp.w, vp.h, dt, pane.cinematicOrbit || 0);
      let enemyScreen = null;
      let leadScreen = null;
      const contacts = [];
      const selfPos = selfEntry ? selfEntry.interpPos : null;

      if (self && selfPos) {
        for (const ac of snapshot.aircraft) {
          if (!ac.alive || ac.id === self.id) continue;
          const otherEntry = this.planes.get(ac.id);
          const otherPos = otherEntry ? otherEntry.interpPos : new THREE.Vector3(ac.pos[0], ac.pos[1], ac.pos[2]);
          const screen = this._projectToScreen(otherPos, paneState.camera, vp.w, vp.h);
          const dist = Math.round(otherPos.distanceTo(selfPos));
          const isFriendly = isBossRaid || (!isFfa && (ac.team || ac.colorScheme) === selfTeam);
          const isKingAc = Boolean(isFfa && ac.id === kingId);
          const isPrimary = Boolean(enemy && ac.id === enemy.id);
          contacts.push({ id: ac.id, name: ac.name, isFriendly, isPrimary, isKing: isKingAc, dist, screen });
          if (isPrimary) {
            enemyScreen = screen;
            const muzzleSpd = getAircraftSpec(self.aircraftType).gun?.muzzleSpeed || 820;
            const leadWorld = this._computeHudLead(selfPos, self.vel, otherPos, ac.vel, muzzleSpd);
            leadScreen = this._projectToScreen(leadWorld, paneState.camera, vp.w, vp.h);
          }
        }
      }

      // Compute per-pane mode objective projection & visual highlight
      let objectiveInfo = null;
      if (self && selfPos && mode && mode.id !== 'dogfight' && mode.id !== 'king_hunt') {
        const ps = mode.players?.[self.id];
        if (mode.id === 'balloon' || mode.id === 'balloon_low') {
          let bestB = null;
          let bestD = Infinity;
          for (const b of mode.balloons || []) {
            if (!b.a) continue;
            const d = Math.hypot(b.p[0] - selfPos.x, b.p[1] - selfPos.y, b.p[2] - selfPos.z);
            if (d < bestD) { bestD = d; bestB = b; }
          }
          if (bestB) {
            const tp = new THREE.Vector3(bestB.p[0], bestB.p[1], bestB.p[2]);
            objectiveInfo = {
              kind: 'balloon',
              label: '風船',
              worldPos: bestB.p,
              dist: Math.round(bestD),
              screen: this._projectToScreen(tp, paneState.camera, vp.w, vp.h),
              color: mode.id === 'balloon_low' ? '#ff6b4a' : '#ffae42',
            };
          }
        } else if (mode.id === 'boss_b29') {
          const bossList = (Array.isArray(mode.bosses) ? mode.bosses : (mode.boss ? [mode.boss] : [])).filter((b) => b.alive);
          if (bossList.length > 0) {
            const muzzleSpd = getAircraftSpec(self.aircraftType).gun?.muzzleSpeed || 820;
            const bossTargets = [];
            let primary = null;
            let bestDist = Infinity;
            for (const b of bossList) {
              const bp = new THREE.Vector3(b.p[0], b.p[1], b.p[2]);
              const dist = Math.round(bp.distanceTo(selfPos));
              const screen = this._projectToScreen(bp, paneState.camera, vp.w, vp.h);
              const t = { id: b.id, label: b.label || `B-29 #${b.id}`, isFlagship: Boolean(b.isFlagship), dist, screen, isPrimary: false, leadScreen: null, boss: b };
              bossTargets.push(t);
              if (dist < bestDist) {
                bestDist = dist;
                primary = t;
              }
            }
            if (primary) {
              primary.isPrimary = true;
              const b = primary.boss;
              const bPos = new THREE.Vector3(b.p[0], b.p[1], b.p[2]);
              const leadWorld = this._computeHudLead(selfPos, self.vel, bPos, b.v || [0, 0, 0], muzzleSpd);
              primary.leadScreen = this._projectToScreen(leadWorld, paneState.camera, vp.w, vp.h);
              objectiveInfo = {
                kind: 'boss',
                label: primary.label,
                worldPos: b.p,
                dist: primary.dist,
                screen: primary.screen,
                leadScreen: primary.leadScreen,
                color: '#ff5c5c',
                bossTargets: bossTargets.map(({ id, label, isFlagship, dist, screen, isPrimary, leadScreen }) => ({
                  id, label, isFlagship, dist, screen, isPrimary, leadScreen,
                })),
              };
            }
          }
        } else if (mode.id === 'landing_challenge' && ps && ps.targetPos && ps.progress < ps.total) {
          this.landingBeacon.visible = true;
          this.landingBeacon.position.set(ps.targetPos[0], ps.targetPos[1], ps.targetPos[2]);
          const tp = new THREE.Vector3(ps.targetPos[0], ps.targetPos[1] + 24, ps.targetPos[2]);
          objectiveInfo = {
            kind: 'landing',
            label: ps.targetBaseName || 'LANDING',
            worldPos: ps.targetPos,
            dist: Math.round(tp.distanceTo(selfPos)),
            screen: this._projectToScreen(tp, paneState.camera, vp.w, vp.h),
            color: '#4dff91',
          };
        } else {
          this.landingBeacon.visible = false;
        }
      } else {
        this.landingBeacon.visible = false;
      }

      if (self && selfEntry && self.alive && self.firing) {
        const muzzleWorld = new THREE.Vector3(0, 0.45, -2.4).applyQuaternion(selfEntry.interpQuat).add(selfEntry.interpPos);
        this.gunLight.position.copy(muzzleWorld);
        this._gunLightIntensity = 2.6 + Math.random() * 2.2;
      } else {
        this._gunLightIntensity = 0;
      }
      this.gunLight.intensity = this._gunLightIntensity;

      this._syncEnvToCamera(paneState.camera, selfEntry ? selfEntry.interpPos : null);
      for (let j = 0; j < this.particles.length; j++) {
        const pt = this.particles[j];
        if (!pt.isRocketTrail) continue;
        if (self && pane.viewMode === 'chase' && pt.ownerId === self.id) {
          const distToCam = pt.mesh.position.distanceTo(paneState.camera.position);
          if (distToCam < 10) {
            pt.mesh.visible = false;
          } else {
            pt.mesh.visible = true;
            pt.mesh.material.opacity = (pt.currentOpacity ?? 0) * 0.35;
          }
        } else {
          pt.mesh.visible = true;
          pt.mesh.material.opacity = pt.currentOpacity ?? 0;
        }
      }
      this.renderer.clear(true, true, true);
      this.renderer.render(this.scene, paneState.camera);

      results.push({
        self,
        enemy,
        contacts,
        objectiveInfo,
        gunsightScreen: proj.gunsightScreen,
        enemyScreen,
        leadScreen,
      });
    }

    this.renderer.setScissorTest(false);
    this.renderer.autoClear = prevAutoClear;
    return results;
  }

  render(snapshot, lookState, dt) {
    const out = this.renderMulti(snapshot, [{
      targetSlotId: this.playerId,
      viewMode: this.viewMode,
      lookState,
      viewport: { x: 0, y: 0, w: this.viewportWidth, h: this.viewportHeight },
    }], dt);
    return out[0] || {};
  }
}
