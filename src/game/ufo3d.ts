import * as THREE from 'three';

export class UfoSaucer3D {
  public root = new THREE.Group();
  private hullTiltGroup = new THREE.Group();
  private hullSpinGroup = new THREE.Group();
  private beamGroup = new THREE.Group();
  private beamOuterMesh: THREE.Mesh;
  private beamInnerMesh: THREE.Mesh;
  private beamOuterMat: THREE.MeshBasicMaterial;
  private beamInnerMat: THREE.MeshBasicMaterial;
  private ringMat: THREE.MeshBasicMaterial;
  private rimLightMat: THREE.MeshStandardMaterial;
  private coreMat: THREE.MeshStandardMaterial;
  private gravityRings: THREE.Mesh[] = [];
  private geometries: THREE.BufferGeometry[] = [];
  private materials: THREE.Material[] = [];

  constructor() {
    this.hullTiltGroup.rotation.order = 'YXZ';
    this.beamGroup.rotation.order = 'YXZ';

    // Materials with distinct PBR roughness/metalness contrast
    const hullMat = new THREE.MeshPhysicalMaterial({
      color: '#64748B',
      metalness: 0.88,
      roughness: 0.22,
      clearcoat: 0.65,
      clearcoatRoughness: 0.14,
    });
    const darkArmorMat = new THREE.MeshStandardMaterial({
      color: '#1E293B',
      metalness: 0.48,
      roughness: 0.56,
    });
    const gunmetalMat = new THREE.MeshStandardMaterial({
      color: '#334155',
      metalness: 0.82,
      roughness: 0.34,
    });
    const canopyMat = new THREE.MeshPhysicalMaterial({
      color: '#164E63',
      emissive: '#083344',
      emissiveIntensity: 0.2,
      roughness: 0.08,
      metalness: 0.12,
      clearcoat: 1.0,
      clearcoatRoughness: 0.06,
      transparent: true,
      opacity: 0.78,
      depthWrite: false,
    });
    const innerBridgeMat = new THREE.MeshStandardMaterial({
      color: '#0F172A',
      emissive: '#0E7490',
      emissiveIntensity: 0.32,
      metalness: 0.55,
      roughness: 0.42,
    });
    this.rimLightMat = new THREE.MeshStandardMaterial({
      color: '#67E8F9',
      emissive: '#0891B2',
      emissiveIntensity: 0.75,
      roughness: 0.24,
      metalness: 0.15,
    });
    this.coreMat = new THREE.MeshStandardMaterial({
      color: '#67E8F9',
      emissive: '#0891B2',
      emissiveIntensity: 0.85,
      roughness: 0.2,
      metalness: 0.1,
    });
    this.materials.push(
      hullMat,
      darkArmorMat,
      gunmetalMat,
      canopyMat,
      innerBridgeMat,
      this.rimLightMat,
      this.coreMat
    );

    // 1. Primary sculpted multi-bevel saucer fuselage (~9.4m span)
    const hullProfile = [
      new THREE.Vector2(0.01, -0.78),
      new THREE.Vector2(1.42, -0.72),
      new THREE.Vector2(1.75, -0.54),
      new THREE.Vector2(3.15, -0.32),
      new THREE.Vector2(4.48, -0.09),
      new THREE.Vector2(4.72, 0.0),
      new THREE.Vector2(4.36, 0.12),
      new THREE.Vector2(3.45, 0.28),
      new THREE.Vector2(2.45, 0.48),
      new THREE.Vector2(1.92, 0.62),
      new THREE.Vector2(0.01, 0.68),
    ];
    const hullGeo = new THREE.LatheGeometry(hullProfile, 40);
    hullGeo.computeVertexNormals();
    this.geometries.push(hullGeo);

    const hullMesh = new THREE.Mesh(hullGeo, hullMat);
    hullMesh.castShadow = true;
    this.hullTiltGroup.add(hullMesh);

    // 2. Recessed dark carbon-composite upper cowling & panel collar
    const upperCowlGeo = new THREE.TorusGeometry(2.38, 0.13, 10, 36);
    upperCowlGeo.rotateX(Math.PI / 2);
    const midSeamGeo = new THREE.TorusGeometry(3.48, 0.08, 8, 40);
    midSeamGeo.rotateX(Math.PI / 2);
    this.geometries.push(upperCowlGeo, midSeamGeo);

    const upperCowlMesh = new THREE.Mesh(upperCowlGeo, darkArmorMat);
    upperCowlMesh.position.y = 0.46;
    const midSeamMesh = new THREE.Mesh(midSeamGeo, darkArmorMat);
    midSeamMesh.position.y = 0.24;
    this.hullTiltGroup.add(upperCowlMesh, midSeamMesh);

    // 3. Smoked optical bridge canopy + sculpted dark command core inside
    const innerBridgeGeo = new THREE.CylinderGeometry(1.18, 1.44, 0.36, 20);
    const innerConsoleGeo = new THREE.TorusGeometry(0.92, 0.07, 8, 24);
    innerConsoleGeo.rotateX(Math.PI / 2);
    const domeGeo = new THREE.SphereGeometry(1.78, 32, 16, 0, Math.PI * 2, 0, Math.PI * 0.48);
    this.geometries.push(innerBridgeGeo, innerConsoleGeo, domeGeo);

    const innerBridge = new THREE.Mesh(innerBridgeGeo, innerBridgeMat);
    innerBridge.position.y = 0.64;
    const innerConsole = new THREE.Mesh(innerConsoleGeo, this.rimLightMat);
    innerConsole.position.y = 0.84;

    const domeMesh = new THREE.Mesh(domeGeo, canopyMat);
    domeMesh.position.y = 0.46;
    domeMesh.scale.set(1, 0.72, 1);
    domeMesh.renderOrder = 2;
    this.hullTiltGroup.add(innerBridge, innerConsole, domeMesh);

    // 4. Swept fuselage strakes & twin rear-flank stabilizer fins (gives crisp forward direction during steep banks)
    const finShape = new THREE.Shape();
    finShape.moveTo(0, 0);
    finShape.lineTo(1.65, -0.18);
    finShape.lineTo(2.15, 0.42);
    finShape.lineTo(0.82, 0.56);
    finShape.closePath();

    const finGeo = new THREE.ExtrudeGeometry(finShape, {
      depth: 0.11,
      bevelEnabled: true,
      bevelThickness: 0.03,
      bevelSize: 0.03,
      bevelSegments: 2,
    });
    finGeo.center();
    this.geometries.push(finGeo);

    for (const side of [-1, 1]) {
      const fin = new THREE.Mesh(finGeo, darkArmorMat);
      fin.position.set(side * 2.85, 0.36, 1.85);
      fin.rotation.y = Math.PI / 2 - side * 0.32;
      fin.rotation.x = side * 0.24;
      this.hullTiltGroup.add(fin);
    }

    // Dorsal forward-swept sensor spine + forward brow intake louver
    const spineGeo = new THREE.BoxGeometry(0.42, 0.24, 2.35);
    const intakeGeo = new THREE.BoxGeometry(1.55, 0.16, 0.55);
    this.geometries.push(spineGeo, intakeGeo);

    const dorsalSpine = new THREE.Mesh(spineGeo, gunmetalMat);
    dorsalSpine.position.set(0, 0.62, 1.75);
    dorsalSpine.rotation.x = -0.14;

    const frontIntake = new THREE.Mesh(intakeGeo, darkArmorMat);
    frontIntake.position.set(0, 0.22, -3.55);
    frontIntake.rotation.x = 0.18;
    this.hullTiltGroup.add(dorsalSpine, frontIntake);

    // 5. Spinning outer propulsion shroud ring, 6 radial strakes & 12 recessed rim thrusters
    const shroudGeo = new THREE.TorusGeometry(4.56, 0.15, 10, 40);
    shroudGeo.rotateX(Math.PI / 2);
    const portGeo = new THREE.CylinderGeometry(0.16, 0.2, 0.16, 10);
    portGeo.rotateZ(Math.PI / 2);
    const ribGeo = new THREE.BoxGeometry(1.85, 0.12, 0.24);
    this.geometries.push(shroudGeo, portGeo, ribGeo);

    const shroudMesh = new THREE.Mesh(shroudGeo, gunmetalMat);
    shroudMesh.position.y = -0.02;
    this.hullSpinGroup.add(shroudMesh);

    const podCount = 12;
    for (let i = 0; i < podCount; i++) {
      const ang = (i / podCount) * Math.PI * 2;
      const port = new THREE.Mesh(portGeo, this.rimLightMat);
      port.position.set(Math.cos(ang) * 4.58, -0.01, Math.sin(ang) * 4.58);
      port.rotation.y = -ang;
      this.hullSpinGroup.add(port);
    }

    const ribCount = 6;
    for (let i = 0; i < ribCount; i++) {
      const ang = (i / ribCount) * Math.PI * 2;
      const rib = new THREE.Mesh(ribGeo, darkArmorMat);
      rib.position.set(Math.cos(ang) * 2.55, -0.52, Math.sin(ang) * 2.55);
      rib.rotation.y = -ang;
      rib.rotation.z = 0.12;
      this.hullSpinGroup.add(rib);
    }

    // 6. Underside Armored Gravity Emitter Ring, Focus Lens & Core
    const emitterGeo = new THREE.TorusGeometry(1.42, 0.16, 10, 32);
    emitterGeo.rotateX(Math.PI / 2);
    const innerEmitterGeo = new THREE.TorusGeometry(0.86, 0.08, 8, 24);
    innerEmitterGeo.rotateX(Math.PI / 2);
    const coreGeo = new THREE.CylinderGeometry(1.22, 0.96, 0.18, 28);
    this.geometries.push(emitterGeo, innerEmitterGeo, coreGeo);

    const emitterMesh = new THREE.Mesh(emitterGeo, darkArmorMat);
    emitterMesh.position.y = -0.7;
    const innerEmitterMesh = new THREE.Mesh(innerEmitterGeo, gunmetalMat);
    innerEmitterMesh.position.y = -0.76;
    const coreMesh = new THREE.Mesh(coreGeo, this.coreMat);
    coreMesh.position.y = -0.72;
    this.hullSpinGroup.add(emitterMesh, innerEmitterMesh, coreMesh);

    this.hullTiltGroup.add(this.hullSpinGroup);
    this.root.add(this.hullTiltGroup);

    // 7. Subtle Translucent Gravitational Tractor Beam Cone + Rising Rings (non-blinding)
    const beamOuterGeo = new THREE.CylinderGeometry(0.92, 2.95, 1, 24, 1, true);
    beamOuterGeo.translate(0, -0.5, 0);
    const beamInnerGeo = new THREE.CylinderGeometry(0.38, 1.2, 1, 20, 1, true);
    beamInnerGeo.translate(0, -0.5, 0);
    this.geometries.push(beamOuterGeo, beamInnerGeo);

    this.beamOuterMat = new THREE.MeshBasicMaterial({
      color: '#06B6D4',
      transparent: true,
      opacity: 0.055,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.beamInnerMat = new THREE.MeshBasicMaterial({
      color: '#67E8F9',
      transparent: true,
      opacity: 0.075,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.materials.push(this.beamOuterMat, this.beamInnerMat);

    this.beamOuterMesh = new THREE.Mesh(beamOuterGeo, this.beamOuterMat);
    this.beamInnerMesh = new THREE.Mesh(beamInnerGeo, this.beamInnerMat);
    this.beamGroup.position.y = -0.74;
    this.beamGroup.add(this.beamOuterMesh, this.beamInnerMesh);
    this.root.add(this.beamGroup);

    const ringGeo = new THREE.TorusGeometry(1.0, 0.042, 8, 28);
    ringGeo.rotateX(Math.PI / 2);
    this.geometries.push(ringGeo);

    this.ringMat = new THREE.MeshBasicMaterial({
      color: '#22D3EE',
      transparent: true,
      opacity: 0.2,
      depthWrite: false,
    });
    this.materials.push(this.ringMat);

    for (let i = 0; i < 3; i++) {
      const ring = new THREE.Mesh(ringGeo, this.ringMat);
      this.gravityRings.push(ring);
      this.beamGroup.add(ring);
    }

    this.root.visible = false;
  }

  public updateVisuals(
    elapsed: number,
    dt: number,
    beamStrength: number, // 0..1
    beamLength: number,
    isSurging: boolean,
    bank = 0,
    pitch = 0,
    yaw = 0
  ): void {
    // Bank, pitch, and align fuselage dynamically along flight trajectory
    this.hullTiltGroup.rotation.y = -yaw;
    this.hullTiltGroup.rotation.x = pitch + Math.cos(elapsed * 1.9) * 0.025;
    this.hullTiltGroup.rotation.z = bank + Math.sin(elapsed * 2.4) * 0.03;

    // Outer propulsion shroud spins smoothly relative to the banked fuselage
    this.hullSpinGroup.rotation.y += dt * (1.4 + beamStrength * 2.4);

    // Keep tractor beam aimed steadily downward toward the car with subtle inertia sway
    this.beamGroup.rotation.y = -yaw;
    this.beamGroup.rotation.x = pitch * 0.16;
    this.beamGroup.rotation.z = bank * 0.16;

    const pulse = 0.8 + 0.2 * Math.sin(elapsed * (isSurging ? 12 : 5));
    const beamColor = isSurging ? '#0284C7' : '#0891B2';
    const surgeRimColor = isSurging ? '#F43F5E' : '#06B6D4';
    this.rimLightMat.emissive.set(surgeRimColor);
    this.rimLightMat.emissiveIntensity = (0.65 + beamStrength * 0.7) * pulse;
    this.coreMat.emissive.set(beamColor);
    this.coreMat.emissiveIntensity = (0.6 + beamStrength * 0.8) * pulse;

    const showBeam = beamStrength > 0.04;
    this.beamGroup.visible = showBeam;
    if (showBeam) {
      const safeLen = Math.max(4, beamLength);
      this.beamOuterMesh.scale.set(1, safeLen, 1);
      this.beamInnerMesh.scale.set(1, safeLen, 1);
      this.beamOuterMat.opacity = (0.022 + beamStrength * 0.052) * pulse;
      this.beamInnerMat.opacity = (0.032 + beamStrength * 0.068) * pulse;
      this.ringMat.opacity = (0.09 + beamStrength * 0.17) * pulse;

      for (let i = 0; i < this.gravityRings.length; i++) {
        const ring = this.gravityRings[i];
        const phase = (elapsed * (0.75 + beamStrength * 0.9) + i / this.gravityRings.length) % 1;
        const yPos = -safeLen * (1 - phase);
        const radiusScale = 2.4 - phase * 1.45;
        ring.position.y = yPos;
        ring.scale.set(radiusScale, 1, radiusScale);
      }
    }
  }

  public dispose(): void {
    this.geometries.forEach((g) => g.dispose());
    this.materials.forEach((m) => m.dispose());
  }
}

