import * as THREE from 'three';

function createContactShadowTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(64, 64, 14, 64, 64, 62);
  grad.addColorStop(0, 'rgba(0, 0, 0, 0.82)');
  grad.addColorStop(0.55, 'rgba(0, 0, 0, 0.38)');
  grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export class CarModel3D {
  public root = new THREE.Group();
  public bodyGroup = new THREE.Group();
  public steeringWheel = new THREE.Group();

  private wheels: THREE.Group[] = [];
  private frontSteerPivots: THREE.Group[] = [];
  private brakeMat: THREE.MeshStandardMaterial;
  private reverseMat: THREE.MeshStandardMaterial;
  private thrusterMat: THREE.MeshStandardMaterial;
  private headLightMat: THREE.MeshStandardMaterial;
  private headlightBeamMat: THREE.MeshBasicMaterial;
  private bodyMaterials: THREE.Material[] = [];
  private geometries: THREE.BufferGeometry[] = [];
  private textures: THREE.Texture[] = [];

  constructor() {
    // Grounded contact shadow beneath the car
    const shadowTex = createContactShadowTexture();
    this.textures.push(shadowTex);
    const shadowGeo = new THREE.PlaneGeometry(2.85, 5.3);
    shadowGeo.rotateX(-Math.PI / 2);
    this.geometries.push(shadowGeo);
    const shadowMat = new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      depthWrite: false,
      opacity: 0.78,
    });
    this.bodyMaterials.push(shadowMat);
    const shadowMesh = new THREE.Mesh(shadowGeo, shadowMat);
    shadowMesh.position.y = 0.04;
    this.root.add(shadowMesh);

    this.root.add(this.bodyGroup);

    // Calibrated futuristic materials (satin titanium pearl + matte carbon + neon cyan + glass)
    const hullMat = new THREE.MeshPhysicalMaterial({
      color: '#CBD5E1',
      metalness: 0.72,
      roughness: 0.18,
      clearcoat: 1.0,
      clearcoatRoughness: 0.07,
    });
    const carbonMat = new THREE.MeshStandardMaterial({
      color: '#0F172A',
      roughness: 0.78,
      metalness: 0.25,
    });
    const alloyMat = new THREE.MeshStandardMaterial({
      color: '#94A3B8',
      roughness: 0.22,
      metalness: 0.88,
    });
    const canopyMat = new THREE.MeshPhysicalMaterial({
      color: '#082F49',
      roughness: 0.05,
      metalness: 0.15,
      clearcoat: 1.0,
      clearcoatRoughness: 0.04,
    });
    this.headLightMat = new THREE.MeshStandardMaterial({
      color: '#E0F2FE',
      emissive: '#38BDF8',
      emissiveIntensity: 2.6,
      roughness: 0.15,
    });
    this.thrusterMat = new THREE.MeshStandardMaterial({
      color: '#A5F3FC',
      emissive: '#06B6D4',
      emissiveIntensity: 1.8,
      roughness: 0.18,
    });
    this.brakeMat = new THREE.MeshStandardMaterial({
      color: '#FB7185',
      emissive: '#F43F5E',
      emissiveIntensity: 1.1,
      roughness: 0.2,
    });
    this.reverseMat = new THREE.MeshStandardMaterial({
      color: '#E0F2FE',
      emissive: '#F8FAFC',
      emissiveIntensity: 0.08,
      roughness: 0.18,
    });
    this.headlightBeamMat = new THREE.MeshBasicMaterial({
      color: '#BAE6FD',
      transparent: true,
      opacity: 0.12,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const tireMat = new THREE.MeshStandardMaterial({
      color: '#0B0F17',
      roughness: 0.88,
      metalness: 0.08,
    });

    this.bodyMaterials.push(
      hullMat,
      carbonMat,
      alloyMat,
      canopyMat,
      this.headLightMat,
      this.thrusterMat,
      this.brakeMat,
      this.reverseMat,
      this.headlightBeamMat,
      tireMat
    );

    // 1. Futuristic Wedge Cyber-Tourer Monocoque Hull (facing -Z after rotateY(Math.PI / 2))
    const lowerProfile = new THREE.Shape();
    lowerProfile.moveTo(-2.18, 0.34);
    lowerProfile.lineTo(2.12, 0.24);
    lowerProfile.lineTo(2.26, 0.38);
    lowerProfile.lineTo(2.15, 0.56);
    lowerProfile.lineTo(1.12, 0.78);
    lowerProfile.lineTo(-1.35, 0.88);
    lowerProfile.lineTo(-2.18, 0.76);
    lowerProfile.closePath();

    const hullGeo = new THREE.ExtrudeGeometry(lowerProfile, {
      depth: 1.66,
      bevelEnabled: true,
      bevelThickness: 0.1,
      bevelSize: 0.07,
      bevelSegments: 2,
    });
    hullGeo.translate(0, 0, -0.83);
    hullGeo.rotateY(Math.PI / 2);
    this.geometries.push(hullGeo);

    const hullMesh = new THREE.Mesh(hullGeo, hullMat);
    hullMesh.castShadow = true;
    hullMesh.receiveShadow = true;
    this.bodyGroup.add(hullMesh);

    // 2. Panoramic Low-Slung Fighter Canopy
    const canopyProfile = new THREE.Shape();
    canopyProfile.moveTo(-1.28, 0.76);
    canopyProfile.lineTo(1.06, 0.74);
    canopyProfile.lineTo(0.28, 1.24);
    canopyProfile.lineTo(-0.88, 1.22);
    canopyProfile.closePath();

    const canopyGeo = new THREE.ExtrudeGeometry(canopyProfile, {
      depth: 1.32,
      bevelEnabled: true,
      bevelThickness: 0.06,
      bevelSize: 0.05,
      bevelSegments: 2,
    });
    canopyGeo.translate(0, 0, -0.66);
    canopyGeo.rotateY(Math.PI / 2);
    this.geometries.push(canopyGeo);

    const canopyMesh = new THREE.Mesh(canopyGeo, canopyMat);
    canopyMesh.castShadow = true;
    this.bodyGroup.add(canopyMesh);

    // Central Aero Dorsal Spine Fin
    const spineGeo = new THREE.BoxGeometry(0.14, 0.14, 1.55);
    this.geometries.push(spineGeo);
    const spineMesh = new THREE.Mesh(spineGeo, hullMat);
    spineMesh.position.set(0, 1.23, 0.65);
    this.bodyGroup.add(spineMesh);

    // 3. Lower Carbon Aero Ground-Effect Chassis, Front Splitter & Side Pods
    const splitterGeo = new THREE.BoxGeometry(2.04, 0.08, 0.34);
    this.geometries.push(splitterGeo);
    const frontSplitter = new THREE.Mesh(splitterGeo, carbonMat);
    frontSplitter.position.set(0, 0.24, -2.22);
    this.bodyGroup.add(frontSplitter);

    const diffuserGeo = new THREE.BoxGeometry(1.94, 0.14, 0.28);
    this.geometries.push(diffuserGeo);
    const rearDiffuser = new THREE.Mesh(diffuserGeo, carbonMat);
    rearDiffuser.position.set(0, 0.3, 2.18);
    this.bodyGroup.add(rearDiffuser);

    // Sculpted Side Aero Intake Pods + Glowing Cyan Vent Strips
    const podGeo = new THREE.BoxGeometry(0.22, 0.24, 2.45);
    const trimGlowGeo = new THREE.BoxGeometry(0.05, 0.05, 1.9);
    this.geometries.push(podGeo, trimGlowGeo);
    for (const sx of [-0.97, 0.97]) {
      const pod = new THREE.Mesh(podGeo, carbonMat);
      pod.position.set(sx, 0.42, 0.06);
      this.bodyGroup.add(pod);

      const glow = new THREE.Mesh(trimGlowGeo, this.thrusterMat);
      glow.position.set(sx + Math.sign(sx) * 0.1, 0.44, 0.08);
      this.bodyGroup.add(glow);
    }

    // 4. Twin Rear Plasma Thruster Exhaust Rings
    const exhaustOuterGeo = new THREE.CylinderGeometry(0.16, 0.19, 0.2, 16);
    exhaustOuterGeo.rotateX(Math.PI / 2);
    const exhaustCoreGeo = new THREE.CylinderGeometry(0.11, 0.11, 0.22, 14);
    exhaustCoreGeo.rotateX(Math.PI / 2);
    this.geometries.push(exhaustOuterGeo, exhaustCoreGeo);
    for (const ex of [-0.46, 0.46]) {
      const outer = new THREE.Mesh(exhaustOuterGeo, alloyMat);
      outer.position.set(ex, 0.46, 2.24);
      const core = new THREE.Mesh(exhaustCoreGeo, this.thrusterMat);
      core.position.set(ex, 0.46, 2.25);
      this.bodyGroup.add(outer, core);
    }

    // 5. Sleek Aero Blade Side Mirrors / Sensor Fins
    const finGeo = new THREE.BoxGeometry(0.26, 0.05, 0.16);
    this.geometries.push(finGeo);
    for (const mx of [-0.94, 0.94]) {
      const fin = new THREE.Mesh(finGeo, hullMat);
      fin.position.set(mx, 0.86, -0.58);
      fin.rotation.z = Math.sign(mx) * 0.18;
      this.bodyGroup.add(fin);
    }

    // 6. Full-Width Front Cyber LED Blade + Forward Light Beams
    const frontLedGeo = new THREE.BoxGeometry(1.76, 0.065, 0.09);
    const beamGeo = new THREE.PlaneGeometry(1.65, 13);
    beamGeo.rotateX(-Math.PI / 2);
    beamGeo.translate(0, 0, -6.5);
    this.geometries.push(frontLedGeo, beamGeo);

    const frontLedBar = new THREE.Mesh(frontLedGeo, this.headLightMat);
    frontLedBar.position.set(0, 0.44, -2.28);
    this.bodyGroup.add(frontLedBar);

    for (const hx of [-0.66, 0.66]) {
      const beam = new THREE.Mesh(beamGeo, this.headlightBeamMat);
      beam.position.set(hx, 0.18, -2.22);
      this.bodyGroup.add(beam);
    }

    // 7. Full-Width Rear Crimson Lightbar + Reverse Backup Lamps + Split Futuristic Aero Wing
    const rearLedGeo = new THREE.BoxGeometry(1.72, 0.075, 0.08);
    const reverseLedGeo = new THREE.BoxGeometry(0.28, 0.055, 0.085);
    this.geometries.push(rearLedGeo, reverseLedGeo);
    const rearLedBar = new THREE.Mesh(rearLedGeo, this.brakeMat);
    rearLedBar.position.set(0, 0.68, 2.24);
    this.bodyGroup.add(rearLedBar);

    for (const rx of [-0.62, 0.62]) {
      const revLamp = new THREE.Mesh(reverseLedGeo, this.reverseMat);
      revLamp.position.set(rx, 0.56, 2.24);
      this.bodyGroup.add(revLamp);
    }

    const wingMainGeo = new THREE.BoxGeometry(2.02, 0.055, 0.34);
    const wingPylonGeo = new THREE.BoxGeometry(0.06, 0.28, 0.22);
    this.geometries.push(wingMainGeo, wingPylonGeo);
    const wing = new THREE.Mesh(wingMainGeo, carbonMat);
    wing.position.set(0, 1.07, 1.98);
    wing.rotation.x = 0.08;
    this.bodyGroup.add(wing);

    for (const px of [-0.62, 0.62]) {
      const pylon = new THREE.Mesh(wingPylonGeo, alloyMat);
      pylon.position.set(px, 0.93, 1.98);
      pylon.rotation.x = -0.22;
      this.bodyGroup.add(pylon);
    }

    // 8. Futuristic Cockpit Yoke Steering Control
    const yokeBarGeo = new THREE.BoxGeometry(0.32, 0.045, 0.035);
    const yokeGripGeo = new THREE.BoxGeometry(0.045, 0.16, 0.04);
    this.geometries.push(yokeBarGeo, yokeGripGeo);
    const yokeBar = new THREE.Mesh(yokeBarGeo, carbonMat);
    const yokeL = new THREE.Mesh(yokeGripGeo, this.thrusterMat);
    yokeL.position.set(-0.15, 0.05, 0);
    const yokeR = new THREE.Mesh(yokeGripGeo, this.thrusterMat);
    yokeR.position.set(0.15, 0.05, 0);
    this.steeringWheel.add(yokeBar, yokeL, yokeR);
    this.steeringWheel.position.set(-0.32, 0.9, -0.45);
    this.steeringWheel.rotation.x = -0.35;
    this.bodyGroup.add(this.steeringWheel);

    // 9. 4 Composite Futuristic Turbine Aero Wheels (Stealth Tire + Alloy Disc + Cyan Halo Ring)
    const tireGeo = new THREE.CylinderGeometry(0.37, 0.37, 0.28, 22);
    tireGeo.rotateZ(Math.PI / 2);
    const hubGeo = new THREE.CylinderGeometry(0.24, 0.24, 0.295, 16);
    hubGeo.rotateZ(Math.PI / 2);
    const rimRingGeo = new THREE.TorusGeometry(0.24, 0.025, 8, 20);
    rimRingGeo.rotateY(Math.PI / 2);
    this.geometries.push(tireGeo, hubGeo, rimRingGeo);

    const wheelPositions: Array<{ x: number; y: number; z: number; front: boolean }> = [
      { x: -0.96, y: 0.37, z: -1.36, front: true },
      { x: 0.96, y: 0.37, z: -1.36, front: true },
      { x: -0.96, y: 0.37, z: 1.36, front: false },
      { x: 0.96, y: 0.37, z: 1.36, front: false },
    ];

    for (const wp of wheelPositions) {
      const steerPivot = new THREE.Group();
      steerPivot.position.set(wp.x, wp.y, wp.z);

      const wheelSpinGroup = new THREE.Group();
      const tireMesh = new THREE.Mesh(tireGeo, tireMat);
      tireMesh.castShadow = true;
      const hubMesh = new THREE.Mesh(hubGeo, alloyMat);
      const outerSideX = Math.sign(wp.x) * 0.145;
      const haloRing = new THREE.Mesh(rimRingGeo, this.thrusterMat);
      haloRing.position.x = outerSideX;
      wheelSpinGroup.add(tireMesh, hubMesh, haloRing);

      steerPivot.add(wheelSpinGroup);
      this.root.add(steerPivot);
      this.wheels.push(wheelSpinGroup);
      if (wp.front) {
        this.frontSteerPivots.push(steerPivot);
      }
    }
  }

  public updateVisuals(
    signedSpeedUnitsPerSec: number,
    steerInput: number,
    isBraking: boolean,
    isAccelerating: boolean,
    isReversing: boolean,
    driftIntensity: number,
    sunsetFactor: number,
    hitFlashTimer: number,
    dt: number
  ): void {
    const wheelRadius = 0.37;
    const absSpeed = Math.abs(signedSpeedUnitsPerSec);
    const dAngle = (signedSpeedUnitsPerSec * dt) / wheelRadius;
    for (let i = 0; i < this.wheels.length; i++) {
      this.wheels[i].rotation.x -= dAngle;
    }

    const targetWheelSteer = -steerInput * 0.36;
    for (let i = 0; i < this.frontSteerPivots.length; i++) {
      this.frontSteerPivots[i].rotation.y = THREE.MathUtils.damp(
        this.frontSteerPivots[i].rotation.y,
        targetWheelSteer,
        14,
        dt
      );
    }
    this.steeringWheel.rotation.z = THREE.MathUtils.damp(
      this.steeringWheel.rotation.z,
      -steerInput * 0.65,
      12,
      dt
    );

    const targetPitch = isBraking ? -0.028 : isAccelerating ? 0.02 : isReversing ? -0.016 : 0;
    const driftRollBoost = 1 + driftIntensity * 0.95;
    const targetRoll = steerInput * 0.038 * driftRollBoost * Math.min(1, absSpeed / 16);
    this.bodyGroup.rotation.x = THREE.MathUtils.damp(
      this.bodyGroup.rotation.x,
      targetPitch,
      10,
      dt
    );
    this.bodyGroup.rotation.z = THREE.MathUtils.damp(
      this.bodyGroup.rotation.z,
      targetRoll,
      10,
      dt
    );

    // Thruster glow, brake flare & crisp reverse backup lamps
    const speedRatio = Math.min(1, absSpeed / 45);
    this.thrusterMat.emissiveIntensity =
      1.2 + speedRatio * 1.4 + (isAccelerating ? 0.9 : 0) + driftIntensity * 0.85;
    this.brakeMat.emissiveIntensity = isBraking ? 3.8 : 1.05;
    this.reverseMat.emissiveIntensity = isReversing ? 4.2 : 0.08;
    this.headlightBeamMat.opacity = 0.09 + sunsetFactor * 0.25;

    if (hitFlashTimer > 0) {
      this.bodyGroup.visible = Math.floor(hitFlashTimer * 18) % 2 === 0;
    } else {
      this.bodyGroup.visible = true;
    }
  }

  public dispose(): void {
    this.geometries.forEach((g) => g.dispose());
    this.bodyMaterials.forEach((m) => m.dispose());
    this.textures.forEach((t) => t.dispose());
  }
}

interface DustPuff {
  active: boolean;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  life: number;
  maxLife: number;
  scale: number;
  color: THREE.Color;
}

export class DustSystem3D {
  public mesh: THREE.InstancedMesh;
  private puffs: DustPuff[] = [];
  private dummy = new THREE.Object3D();
  private maxPuffs = 80;
  private cursor = 0;

  constructor() {
    const geo = new THREE.DodecahedronGeometry(0.38, 0);
    const mat = new THREE.MeshStandardMaterial({
      color: '#FFFFFF',
      roughness: 0.95,
      metalness: 0,
      transparent: true,
      opacity: 0.7,
    });
    this.mesh = new THREE.InstancedMesh(geo, mat, this.maxPuffs);
    this.mesh.frustumCulled = false;

    for (let i = 0; i < this.maxPuffs; i++) {
      this.puffs.push({
        active: false,
        pos: new THREE.Vector3(0, -1000, 0),
        vel: new THREE.Vector3(),
        life: 0,
        maxLife: 0.5,
        scale: 0.01,
        color: new THREE.Color('#E2E8F0'),
      });
      this.dummy.position.set(0, -1000, 0);
      this.dummy.scale.setScalar(0.001);
      this.dummy.updateMatrix();
      this.mesh.setMatrixAt(i, this.dummy.matrix);
      this.mesh.setColorAt(i, this.puffs[i].color);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }

  public emit(x: number, y: number, z: number, vx: number, vy: number, vz: number, hexColor: string): void {
    const p = this.puffs[this.cursor];
    this.cursor = (this.cursor + 1) % this.maxPuffs;
    p.active = true;
    p.pos.set(x, y, z);
    p.vel.set(vx, vy, vz);
    p.life = 0;
    p.maxLife = 0.45 + Math.random() * 0.25;
    p.scale = 0.55 + Math.random() * 0.5;
    p.color.set(hexColor);
  }

  public update(dt: number): void {
    let colorDirty = false;
    for (let i = 0; i < this.maxPuffs; i++) {
      const p = this.puffs[i];
      if (!p.active) continue;
      p.life += dt;
      if (p.life >= p.maxLife) {
        p.active = false;
        this.dummy.position.set(0, -1000, 0);
        this.dummy.scale.setScalar(0.001);
        this.dummy.updateMatrix();
        this.mesh.setMatrixAt(i, this.dummy.matrix);
        continue;
      }

      p.pos.addScaledVector(p.vel, dt);
      const t = p.life / p.maxLife;
      const s = p.scale * (1 + t * 1.4) * (1 - t * 0.55);
      this.dummy.position.copy(p.pos);
      this.dummy.scale.setScalar(Math.max(0.01, s));
      this.dummy.rotation.set(t * 2, t * 1.5, 0);
      this.dummy.updateMatrix();
      this.mesh.setMatrixAt(i, this.dummy.matrix);
      this.mesh.setColorAt(i, p.color);
      colorDirty = true;
    }
    this.mesh.instanceMatrix.needsUpdate = true;
    if (colorDirty && this.mesh.instanceColor) {
      this.mesh.instanceColor.needsUpdate = true;
    }
  }

  public dispose(): void {
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }
}
