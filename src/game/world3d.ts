import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import {
  BIOME_METERS,
  CYCLE_METERS,
  getBiomeIndexAtMeters,
  getLapAtMeters,
  sampleBiomeAtMeters,
} from './biomes';
import { fbm2D, ridgeNoise2D } from './noise';

export const ROAD_WIDTH = 9.0;
export const ROAD_HALF_WIDTH = ROAD_WIDTH / 2; // 4.5m
export const UNITS_PER_DISPLAY_METER = 2.8;
const SPLINE_STEP = 10; // 10 world units per spline node
const CHUNK_STEPS = 12; // 120 world units per chunk
const CHUNK_LEN = SPLINE_STEP * CHUNK_STEPS;
const TERRAIN_ROWS = CHUNK_STEPS * 2; // 24 rows (5m spacing) matching roadRows
const TERRAIN_OFFSETS = [
  -420, -290, -195, -125, -78, -44, -24, -15, -9, -4.4,
  4.4, 9, 15, 24, 44, 78, 125, 195, 290, 420,
];
const CHUNKS_AHEAD = 11;
const CHUNKS_BEHIND = 2;

export interface RoadNode {
  s: number;
  x: number;
  y: number;
  z: number;
  heading: number; // radians; 0 = -Z
  curvature: number; // dHeading / ds
  slope: number; // dy / ds
  bank: number; // radians roll
}

export interface RoadSample {
  s: number;
  x: number;
  y: number;
  z: number;
  heading: number;
  curvature: number;
  slope: number;
  bank: number;
  forwardX: number;
  forwardZ: number;
  rightX: number;
  rightZ: number;
}

export interface WorldObstacle {
  x: number;
  y: number;
  z: number;
  radius: number;
  hitCooldown: number;
}

export interface WorldPickup {
  id: number;
  kind: 'fuel' | 'coin';
  s: number;
  x: number;
  y: number;
  z: number;
  baseY: number;
  collected: boolean;
  mesh: THREE.Group;
}

interface CurvePlanSegment {
  startS: number;
  endS: number;
  peakCurvature: number;
  direction: 'left' | 'right' | 'straight';
}

interface TerrainChunk {
  chunkIndex: number;
  startS: number;
  endS: number;
  group: THREE.Group;
  obstacles: WorldObstacle[];
  pickups: WorldPickup[];
  disposables: THREE.BufferGeometry[];
}

// Deterministic Off-World impact crater height contribution
function craterField(wx: number, wz: number): number {
  const cellSize = 115;
  const cx = Math.floor(wx / cellSize);
  const cz = Math.floor(wz / cellSize);
  let delta = 0;

  for (let ox = -1; ox <= 1; ox++) {
    for (let oz = -1; oz <= 1; oz++) {
      const gx = cx + ox;
      const gz = cz + oz;
      const h1 = Math.abs(Math.sin(gx * 127.1 + gz * 311.7) * 43758.5453) % 1;
      if (h1 > 0.52) continue;

      const h2 = Math.abs(Math.sin(gx * 269.5 + gz * 183.3) * 43758.5453) % 1;
      const h3 = Math.abs(Math.sin(gx * 419.2 + gz * 371.9) * 43758.5453) % 1;

      const centerX = (gx + 0.22 + h2 * 0.56) * cellSize;
      const centerZ = (gz + 0.22 + h3 * 0.56) * cellSize;
      const radius = 16 + h1 * 48;
      const dx = wx - centerX;
      const dz = wz - centerZ;
      const d = Math.sqrt(dx * dx + dz * dz);

      if (d < radius * 1.42) {
        const u = d / radius;
        const depth = 3.2 + h1 * 5.8;
        if (u < 1.0) {
          // Smooth parabolic bowl + subtle raised lip near rim
          const bowl = (1 - u * u);
          const rim = Math.exp(-Math.pow((u - 0.94) * 5.5, 2)) * 0.34;
          delta += (-bowl * 0.85 + rim) * depth;
        } else {
          // Outer ejecta skirt tapering into surrounding terrain
          const rim = Math.exp(-Math.pow((u - 0.94) * 4.5, 2)) * 0.34;
          delta += rim * depth;
        }
      }
    }
  }
  return delta;
}

function createRoadTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;

  // Weathered Off-World basalt-mineral tarmac tuned to blend naturally into surrounding dust
  ctx.fillStyle = '#33363C';
  ctx.fillRect(0, 0, 512, 512);

  // Subtle mineral surface grain
  for (let i = 0; i < 8200; i++) {
    const x = Math.random() * 512;
    const y = Math.random() * 512;
    const v = 38 + Math.floor(Math.random() * 28);
    ctx.fillStyle = `rgb(${v + 2},${v + 2},${v + 4})`;
    ctx.fillRect(x, y, 2, 2);
  }

  // Soft worn tire polish bands
  const trackGradL = ctx.createLinearGradient(126, 0, 218, 0);
  trackGradL.addColorStop(0, 'rgba(20, 22, 27, 0)');
  trackGradL.addColorStop(0.5, 'rgba(20, 22, 27, 0.24)');
  trackGradL.addColorStop(1, 'rgba(20, 22, 27, 0)');
  ctx.fillStyle = trackGradL;
  ctx.fillRect(126, 0, 92, 512);

  const trackGradR = ctx.createLinearGradient(294, 0, 386, 0);
  trackGradR.addColorStop(0, 'rgba(20, 22, 27, 0)');
  trackGradR.addColorStop(0.5, 'rgba(20, 22, 27, 0.24)');
  trackGradR.addColorStop(1, 'rgba(20, 22, 27, 0)');
  ctx.fillStyle = trackGradR;
  ctx.fillRect(294, 0, 92, 512);

  // Dusty shoulder feathering near outer edges (further blended in shader to biome shoulderColor)
  const edgeGradL = ctx.createLinearGradient(0, 0, 52, 0);
  edgeGradL.addColorStop(0, 'rgba(128, 112, 86, 0.65)');
  edgeGradL.addColorStop(0.55, 'rgba(92, 80, 64, 0.25)');
  edgeGradL.addColorStop(1, 'rgba(51, 54, 60, 0)');
  ctx.fillStyle = edgeGradL;
  ctx.fillRect(0, 0, 52, 512);

  const edgeGradR = ctx.createLinearGradient(460, 0, 512, 0);
  edgeGradR.addColorStop(0, 'rgba(51, 54, 60, 0)');
  edgeGradR.addColorStop(0.45, 'rgba(92, 80, 64, 0.25)');
  edgeGradR.addColorStop(1, 'rgba(128, 112, 86, 0.65)');
  ctx.fillStyle = edgeGradR;
  ctx.fillRect(460, 0, 52, 512);

  // Clean weathered cream-white outer boundary lines tucked inside the dusty shoulder taper
  ctx.fillStyle = 'rgba(232, 224, 204, 0.56)';
  ctx.fillRect(54, 0, 5, 512);
  ctx.fillRect(453, 0, 5, 512);

  // Subtle weathered Slow Roads dashed center line
  ctx.fillStyle = 'rgba(232, 218, 185, 0.68)';
  ctx.fillRect(253, 38, 6, 178);
  ctx.fillRect(253, 294, 6, 178);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = maxAnisotropy;
  tex.needsUpdate = true;
  return tex;
}

export class SkyDome {
  public mesh: THREE.Mesh;
  private material: THREE.ShaderMaterial;

  constructor() {
    const geo = new THREE.SphereGeometry(1450, 36, 24);
    this.material = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: {
        uTopColor: { value: new THREE.Color('#5E4C3E') },
        uHorizonColor: { value: new THREE.Color('#E7B977') },
        uSunColor: { value: new THREE.Color('#FFEFC2') },
        uSunDir: { value: new THREE.Vector3(0.32, 0.28, -0.9).normalize() },
        uTime: { value: 0 },
        uCloudDensity: { value: 0.65 },
        uStarVisibility: { value: 0.1 },
      },
      vertexShader: `
        varying vec3 vWorldDir;
        void main() {
          vWorldDir = normalize(position);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform vec3 uTopColor;
        uniform vec3 uHorizonColor;
        uniform vec3 uSunColor;
        uniform vec3 uSunDir;
        uniform float uTime;
        uniform float uCloudDensity;
        uniform float uStarVisibility;
        varying vec3 vWorldDir;

        float hash21(vec2 p) {
          p = fract(p * vec2(123.34, 456.21));
          p += dot(p, p + 45.32);
          return fract(p.x * p.y);
        }

        float noise2(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          vec2 u = f * f * (3.0 - 2.0 * f);
          return mix(
            mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x),
            mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x),
            u.y
          );
        }

        float fbm(vec2 p) {
          float v = 0.0;
          float a = 0.5;
          for (int i = 0; i < 4; i++) {
            v += a * noise2(p);
            p *= 2.04;
            a *= 0.5;
          }
          return v;
        }

        void main() {
          vec3 dir = normalize(vWorldDir);
          float h = clamp(dir.y, 0.0, 1.0);
          vec3 sky = mix(uHorizonColor, uTopColor, pow(h, 0.48));

          // Warm low-altitude atmospheric haze band
          float horizonBand = exp(-abs(dir.y) * 11.5);
          sky = mix(sky, uHorizonColor * 1.06, horizonBand * 0.65);

          // Procedural drifting Off-World cloud & sulfur haze bands
          if (dir.y > 0.01) {
            vec2 cloudUv = dir.xz / (dir.y + 0.24) * 1.35 + vec2(uTime * 0.008, uTime * 0.004);
            float n = fbm(cloudUv);
            float wisps = smoothstep(0.42, 0.82, n) * smoothstep(0.01, 0.26, dir.y) * smoothstep(0.95, 0.2, dir.y);
            vec3 cloudCol = mix(uHorizonColor, uSunColor, 0.38);
            sky = mix(sky, cloudCol, wisps * uCloudDensity * 0.48);
          }

          // Distant Off-World crescent moon / planet in upper-left sky
          vec3 moonDir = normalize(vec3(-0.46, 0.32, -0.83));
          float moonDot = dot(dir, moonDir);
          float moonMask = smoothstep(0.9968, 0.9974, moonDot);
          if (moonMask > 0.001) {
            vec3 upRef = vec3(0.0, 1.0, 0.0);
            vec3 mRight = normalize(cross(upRef, moonDir));
            vec3 mUp = cross(moonDir, mRight);
            vec2 mLocal = vec2(dot(dir - moonDir, mRight), dot(dir - moonDir, mUp)) / 0.075;
            float zComp = sqrt(max(0.0, 1.0 - dot(mLocal, mLocal)));
            vec3 mNorm = normalize(mRight * mLocal.x + mUp * mLocal.y - moonDir * zComp);
            float phase = smoothstep(-0.15, 0.55, dot(mNorm, normalize(uSunDir)));
            vec3 moonCol = mix(uTopColor * 0.85, uSunColor * 0.95, phase);
            sky = mix(sky, moonCol, moonMask * 0.72);
          }

          // Subtle twilight stars in upper sky
          if (uStarVisibility > 0.02 && dir.y > 0.12) {
            vec2 starCell = floor(dir.xz / (dir.y + 0.15) * 190.0);
            float sVal = hash21(starCell);
            if (sVal > 0.9945) {
              float twinkle = 0.65 + 0.35 * sin(uTime * 1.8 + sVal * 90.0);
              float starFade = smoothstep(0.12, 0.48, dir.y) * uStarVisibility;
              sky += vec3(0.95, 0.92, 0.88) * starFade * twinkle * 0.7;
            }
          }

          // Solar atmospheric scatter & luminous sun disc
          float sunDot = max(dot(dir, normalize(uSunDir)), 0.0);
          float wideGlow = pow(sunDot, 5.0) * 0.24;
          float halo = pow(sunDot, 22.0) * 0.34;
          float disc = smoothstep(0.9972, 0.9988, sunDot) * 1.15;
          vec3 col = sky + uSunColor * (wideGlow + halo + disc);

          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });
    this.mesh = new THREE.Mesh(geo, this.material);
    this.mesh.frustumCulled = false;
  }

  public update(
    cameraPos: THREE.Vector3,
    topColor: THREE.Color,
    horizonColor: THREE.Color,
    sunColor: THREE.Color,
    sunDir: THREE.Vector3,
    elapsed: number,
    cloudDensity: number,
    starVisibility: number
  ): void {
    this.mesh.position.copy(cameraPos);
    this.material.uniforms.uTopColor.value.copy(topColor);
    this.material.uniforms.uHorizonColor.value.copy(horizonColor);
    this.material.uniforms.uSunColor.value.copy(sunColor);
    this.material.uniforms.uSunDir.value.copy(sunDir).normalize();
    this.material.uniforms.uTime.value = elapsed;
    this.material.uniforms.uCloudDensity.value = cloudDensity;
    this.material.uniforms.uStarVisibility.value = starVisibility;
  }

  public dispose(): void {
    this.mesh.geometry.dispose();
    this.material.dispose();
  }
}

export class RoadWorld3D {
  public group = new THREE.Group();

  private nodes: RoadNode[] = [];
  private baseNodeIndex = 0;
  private curvePlans: CurvePlanSegment[] = [];
  private plannedUntilS = 0;
  private plannedHeading = 0;
  private lastCurveDir: 'left' | 'right' = 'right';
  private rngState = 202607;

  private chunks = new Map<number, TerrainChunk>();
  private roadTexture: THREE.CanvasTexture;
  private roadMaterial: THREE.MeshStandardMaterial;
  private roadShaderShoulder = new THREE.Color('#B79660');
  private terrainMaterial: THREE.MeshStandardMaterial;
  private terrainShaderHorizon = new THREE.Color('#E7B977');
  private propTrunkMat: THREE.MeshStandardMaterial;
  private propFoliageMat: THREE.MeshStandardMaterial;
  private propSignMat: THREE.MeshStandardMaterial;

  // Reusable bottom-centered composite Off-World & Slow Roads infrastructure geometries
  private protoRockBoulder: THREE.BufferGeometry;
  private protoRockSpire: THREE.BufferGeometry;
  private protoScrubTuft: THREE.BufferGeometry;
  private protoRelayPylon: THREE.BufferGeometry;
  private protoGuardPost: THREE.BufferGeometry;
  private protoGuardRail: THREE.BufferGeometry;
  private protoBollardPost: THREE.BufferGeometry;
  private protoBollardReflector: THREE.BufferGeometry;
  private protoSignPost: THREE.BufferGeometry;
  private protoSignBoard: THREE.BufferGeometry;

  // Shared 3D pickup geometries & materials (Fuel Can & Gold Coin)
  private nextPickupId = 1;
  private fuelBodyGeo: THREE.BufferGeometry;
  private fuelHandleGeo: THREE.BufferGeometry;
  private fuelSpoutGeo: THREE.BufferGeometry;
  private fuelStripeGeo: THREE.BufferGeometry;
  private fuelRingGeo: THREE.BufferGeometry;
  private fuelBodyMat: THREE.MeshStandardMaterial;
  private fuelAccentMat: THREE.MeshStandardMaterial;
  private fuelRingMat: THREE.MeshBasicMaterial;

  private coinDiscGeo: THREE.BufferGeometry;
  private coinRimGeo: THREE.BufferGeometry;
  private coinEmblemGeo: THREE.BufferGeometry;
  private coinMat: THREE.MeshStandardMaterial;
  private coinInnerMat: THREE.MeshStandardMaterial;

  constructor(maxAnisotropy: number) {
    this.roadTexture = createRoadTexture(maxAnisotropy);
    this.roadMaterial = new THREE.MeshStandardMaterial({
      map: this.roadTexture,
      roughness: 0.88,
      metalness: 0.02,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    const roadShoulderUniform = { value: this.roadShaderShoulder };
    const roadHorizonUniform = { value: this.terrainShaderHorizon };
    this.roadMaterial.onBeforeCompile = (shader) => {
      shader.uniforms.uRoadShoulder = roadShoulderUniform;
      shader.uniforms.uHorizonRim = roadHorizonUniform;
      shader.vertexShader =
        `
        varying vec3 vRoadWorldPos;
        varying vec2 vRoadUv;
        ` +
        shader.vertexShader.replace(
          '#include <worldpos_vertex>',
          `
          #include <worldpos_vertex>
          vRoadWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
          vRoadUv = uv;
          `
        );
      shader.fragmentShader =
        `
        uniform vec3 uRoadShoulder;
        uniform vec3 uHorizonRim;
        varying vec3 vRoadWorldPos;
        varying vec2 vRoadUv;
        float roadHash(vec2 p) {
          p = fract(p * vec2(127.1, 311.7));
          p += dot(p, p + 34.12);
          return fract(p.x * p.y);
        }
        float roadNoise(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          vec2 u = f * f * (3.0 - 2.0 * f);
          return mix(
            mix(roadHash(i), roadHash(i + vec2(1.0, 0.0)), u.x),
            mix(roadHash(i + vec2(0.0, 1.0)), roadHash(i + vec2(1.0, 1.0)), u.x),
            u.y
          );
        }
        ` +
        shader.fragmentShader
          .replace(
            '#include <map_fragment>',
            `
            #include <map_fragment>
            float roadRegolith = roadNoise(vRoadWorldPos.xz * 0.35) * 0.65 + roadNoise(vRoadWorldPos.xz * 1.45) * 0.35;
            float roadEdgeDist = min(vRoadUv.x, 1.0 - vRoadUv.x);
            float roadDustWobble = (roadNoise(vRoadWorldPos.xz * 0.68) - 0.5) * 0.055;
            float roadEdgeBlend = 1.0 - smoothstep(0.015, 0.19, roadEdgeDist + roadDustWobble);
            vec3 roadTerrainMatch = uRoadShoulder * (0.91 + roadRegolith * 0.18);
            float roadSurfaceDust = smoothstep(0.45, 0.88, roadNoise(vRoadWorldPos.xz * 0.18)) * 0.22;
            diffuseColor.rgb = mix(diffuseColor.rgb, roadTerrainMatch, roadSurfaceDust);
            diffuseColor.rgb = mix(diffuseColor.rgb, roadTerrainMatch, roadEdgeBlend);
            `
          )
          .replace(
            '#include <roughnessmap_fragment>',
            `
            #include <roughnessmap_fragment>
            roughnessFactor = mix(roughnessFactor, 0.92, roadEdgeBlend);
            `
          )
          .replace(
            '#include <dithering_fragment>',
            `
            vec3 srRoadViewDir = normalize(vViewPosition);
            float srRoadFresnel = pow(1.0 - clamp(abs(dot(normalize(vNormal), srRoadViewDir)), 0.0, 1.0), 3.2);
            gl_FragColor.rgb = mix(gl_FragColor.rgb, uHorizonRim, srRoadFresnel * 0.15);
            #include <dithering_fragment>
            `
          );
    };

    // Slow Roads 2.0 smooth terrain shader with world regolith grain + subtle grazing horizon fresnel
    this.terrainMaterial = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.92,
      metalness: 0.04,
      flatShading: false,
    });
    const horizonUniform = { value: this.terrainShaderHorizon };
    this.terrainMaterial.onBeforeCompile = (shader) => {
      shader.uniforms.uHorizonRim = horizonUniform;
      shader.vertexShader =
        `varying vec3 vTerrainWorldPos;\n` +
        shader.vertexShader.replace(
          '#include <worldpos_vertex>',
          `
          #include <worldpos_vertex>
          vTerrainWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
          `
        );
      shader.fragmentShader =
        `
        uniform vec3 uHorizonRim;
        varying vec3 vTerrainWorldPos;
        float terrainHash(vec2 p) {
          p = fract(p * vec2(127.1, 311.7));
          p += dot(p, p + 34.12);
          return fract(p.x * p.y);
        }
        float terrainNoise(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          vec2 u = f * f * (3.0 - 2.0 * f);
          return mix(
            mix(terrainHash(i), terrainHash(i + vec2(1.0, 0.0)), u.x),
            mix(terrainHash(i + vec2(0.0, 1.0)), terrainHash(i + vec2(1.0, 1.0)), u.x),
            u.y
          );
        }
        ` +
        shader.fragmentShader.replace(
          '#include <color_fragment>',
          `
          #include <color_fragment>
          float regolith = terrainNoise(vTerrainWorldPos.xz * 0.35) * 0.65 + terrainNoise(vTerrainWorldPos.xz * 1.45) * 0.35;
          diffuseColor.rgb *= (0.91 + regolith * 0.18);
          `
        ).replace(
          '#include <dithering_fragment>',
          `
          vec3 srViewDir = normalize(vViewPosition);
          float srFresnel = pow(1.0 - clamp(abs(dot(normalize(vNormal), srViewDir)), 0.0, 1.0), 3.2);
          gl_FragColor.rgb = mix(gl_FragColor.rgb, uHorizonRim, srFresnel * 0.15);
          #include <dithering_fragment>
          `
        );
    };

    this.propTrunkMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.86,
      metalness: 0.1,
      flatShading: true,
    });

    this.propFoliageMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.9,
      metalness: 0.04,
      flatShading: true,
    });

    this.propSignMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.35,
      metalness: 0.3,
    });

    // Build reusable bottom-centered composite Off-World & Slow Roads infrastructure geometries
    this.protoRockBoulder = this.buildBoulderProto();
    this.protoRockSpire = this.buildRockSpireProto();
    this.protoScrubTuft = this.buildMineralScrubProto();
    this.protoRelayPylon = this.buildRelayPylonProto();
    this.protoGuardPost = this.buildGuardPostProto();
    this.protoGuardRail = this.buildGuardRailProto();
    this.protoBollardPost = this.buildCylinderProto(0.06, 0.075, 0.92, 6, 0.46);
    this.protoBollardReflector = this.buildBollardReflectorProto();
    this.protoSignPost = this.buildCylinderProto(0.06, 0.07, 2.2, 6, 1.1);
    this.protoSignBoard = this.buildSignBoardProto();

    // Shared composite Fuel Can parts (bright & unmistakable on the Off-World road)
    this.fuelBodyGeo = new THREE.BoxGeometry(0.92, 1.04, 0.52);
    this.fuelHandleGeo = new THREE.BoxGeometry(0.46, 0.16, 0.18);
    this.fuelSpoutGeo = new THREE.CylinderGeometry(0.08, 0.11, 0.34, 8);
    this.fuelStripeGeo = new THREE.BoxGeometry(0.95, 0.24, 0.55);
    this.fuelRingGeo = new THREE.RingGeometry(1.1, 1.85, 24);
    this.fuelRingGeo.rotateX(-Math.PI / 2);

    this.fuelBodyMat = new THREE.MeshStandardMaterial({
      color: '#EF4444',
      emissive: '#DC2626',
      emissiveIntensity: 0.55,
      roughness: 0.28,
      metalness: 0.15,
    });
    this.fuelAccentMat = new THREE.MeshStandardMaterial({
      color: '#FACC15',
      emissive: '#F59E0B',
      emissiveIntensity: 0.55,
      roughness: 0.22,
      metalness: 0.25,
    });
    this.fuelRingMat = new THREE.MeshBasicMaterial({
      color: '#22C55E',
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide,
      depthWrite: false,
    });

    // Shared composite Gold Coin parts
    this.coinDiscGeo = new THREE.CylinderGeometry(0.62, 0.62, 0.14, 20);
    this.coinDiscGeo.rotateX(Math.PI / 2);
    this.coinRimGeo = new THREE.TorusGeometry(0.6, 0.075, 8, 20);
    this.coinEmblemGeo = new THREE.BoxGeometry(0.24, 0.54, 0.18);

    this.coinMat = new THREE.MeshStandardMaterial({
      color: '#FBBF24',
      emissive: '#D97706',
      emissiveIntensity: 0.42,
      roughness: 0.18,
      metalness: 0.9,
    });
    this.coinInnerMat = new THREE.MeshStandardMaterial({
      color: '#FEF08A',
      emissive: '#F59E0B',
      emissiveIntensity: 0.5,
      roughness: 0.22,
      metalness: 0.85,
    });

    this.reset(202607);
  }

  private normalizePropGeo(geo: THREE.BufferGeometry): THREE.BufferGeometry {
    const out = geo.index ? geo.toNonIndexed() : geo;
    if (out !== geo) geo.dispose();
    if (out.attributes.uv) out.deleteAttribute('uv');
    if (!out.attributes.normal) out.computeVertexNormals();
    return out;
  }

  private mergePropParts(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
    const normalized = parts.map((p) => this.normalizePropGeo(p));
    const merged = mergeGeometries(normalized, false);
    normalized.forEach((p) => p.dispose());
    if (!merged) {
      return new THREE.BufferGeometry();
    }
    return merged;
  }

  private buildCylinderProto(
    rTop: number,
    rBot: number,
    h: number,
    seg: number,
    yOffset: number
  ): THREE.BufferGeometry {
    const g = new THREE.CylinderGeometry(rTop, rBot, h, seg);
    g.translate(0, yOffset, 0);
    return this.normalizePropGeo(g);
  }

  private buildBoulderProto(): THREE.BufferGeometry {
    const parts: THREE.BufferGeometry[] = [];
    const main = new THREE.DodecahedronGeometry(1.3, 0);
    main.scale(1.35, 0.72, 1.1);
    main.translate(0, 0.58, 0);
    parts.push(main);

    const side = new THREE.DodecahedronGeometry(0.78, 0);
    side.scale(1.1, 0.65, 0.9);
    side.translate(0.95, 0.36, 0.45);
    parts.push(side);
    return this.mergePropParts(parts);
  }

  private buildRockSpireProto(): THREE.BufferGeometry {
    const parts: THREE.BufferGeometry[] = [];
    const main = new THREE.ConeGeometry(1.65, 5.4, 6);
    main.scale(1.1, 1, 0.85);
    main.translate(0, 2.65, 0);
    parts.push(main);

    const buttress = new THREE.ConeGeometry(1.15, 3.2, 5);
    buttress.rotateZ(0.18);
    buttress.translate(-0.9, 1.55, 0.4);
    parts.push(buttress);
    return this.mergePropParts(parts);
  }

  private buildMineralScrubProto(): THREE.BufferGeometry {
    const parts: THREE.BufferGeometry[] = [];
    for (let i = 0; i < 3; i++) {
      const shard = new THREE.DodecahedronGeometry(0.55 - i * 0.08, 0);
      shard.scale(1.2, 0.45, 0.95);
      shard.rotateY(i * 2.1);
      shard.translate(Math.cos(i * 2.1) * 0.45, 0.2, Math.sin(i * 2.1) * 0.45);
      parts.push(shard);
    }
    return this.mergePropParts(parts);
  }

  private buildRelayPylonProto(): THREE.BufferGeometry {
    const parts: THREE.BufferGeometry[] = [];
    const mast = new THREE.CylinderGeometry(0.11, 0.24, 9.2, 6);
    mast.translate(0, 4.6, 0);
    parts.push(mast);

    const crossArm = new THREE.BoxGeometry(1.6, 0.14, 0.14);
    crossArm.translate(0, 8.2, 0);
    parts.push(crossArm);

    const base = new THREE.CylinderGeometry(0.55, 0.72, 0.65, 6);
    base.translate(0, 0.32, 0);
    parts.push(base);
    return this.mergePropParts(parts);
  }

  private buildGuardPostProto(): THREE.BufferGeometry {
    const post = new THREE.BoxGeometry(0.14, 0.78, 0.14);
    post.translate(0, 0.39, 0);
    return this.normalizePropGeo(post);
  }

  private buildGuardRailProto(): THREE.BufferGeometry {
    const rail = new THREE.BoxGeometry(0.09, 0.22, SPLINE_STEP + 0.45);
    rail.translate(0, 0.66, 0);
    return this.normalizePropGeo(rail);
  }

  private buildBollardReflectorProto(): THREE.BufferGeometry {
    const cap = new THREE.BoxGeometry(0.14, 0.14, 0.16);
    cap.translate(0, 0.82, 0);
    return this.normalizePropGeo(cap);
  }

  private buildSignBoardProto(): THREE.BufferGeometry {
    const b = new THREE.BoxGeometry(0.95, 0.95, 0.08);
    b.rotateZ(Math.PI / 4);
    b.translate(0, 2.15, 0);
    return this.normalizePropGeo(b);
  }

  public reset(seed = Date.now() % 100000): void {
    for (const chunk of this.chunks.values()) {
      this.disposeChunk(chunk);
    }
    this.chunks.clear();

    this.nodes = [];
    this.baseNodeIndex = 0;
    this.curvePlans = [];
    this.plannedUntilS = 0;
    this.plannedHeading = 0;
    this.lastCurveDir = 'right';
    this.rngState = seed || 202607;

    // Seed spline starting slightly behind s=0 so chase cam has road behind it
    const startNode: RoadNode = {
      s: -CHUNK_LEN,
      x: 0,
      y: 0,
      z: CHUNK_LEN,
      heading: 0,
      curvature: 0,
      slope: 0,
      bank: 0,
    };
    this.nodes.push(startNode);
    this.baseNodeIndex = -CHUNK_STEPS;

    // Straight gentle opening (first 70 units)
    this.curvePlans.push({
      startS: -CHUNK_LEN,
      endS: 70,
      peakCurvature: 0,
      direction: 'straight',
    });
    this.plannedUntilS = 70;

    this.updateAroundS(0);
  }

  private rand(): number {
    this.rngState = (this.rngState * 1664525 + 1013904223) >>> 0;
    return this.rngState / 4294967296;
  }

  private ensureCurvePlanAhead(targetS: number): void {
    while (this.plannedUntilS < targetS) {
      const displayMeters = Math.max(0, this.plannedUntilS) / UNITS_PER_DISPLAY_METER;
      const biomeIdx = getBiomeIndexAtMeters(displayMeters);
      const lapIdx = Math.floor(displayMeters / CYCLE_METERS);
      const cycleScale = 1 + Math.min(0.45, lapIdx * 0.08);

      const straightProb = biomeIdx === 0 ? 0.34 : biomeIdx === 2 ? 0.2 : 0.26;
      if (this.rand() < straightProb) {
        const len = 75 + this.rand() * 75;
        this.curvePlans.push({
          startS: this.plannedUntilS,
          endS: this.plannedUntilS + len,
          peakCurvature: 0,
          direction: 'straight',
        });
        this.plannedUntilS += len;
        continue;
      }

      // Bias curves back toward forward heading (-Z) so the highway never loops back onto itself
      let dir: 'left' | 'right';
      if (this.plannedHeading > 0.32) {
        dir = 'left';
      } else if (this.plannedHeading < -0.32) {
        dir = 'right';
      } else {
        const switchDir = this.rand() < (biomeIdx === 1 ? 0.78 : 0.65);
        dir = switchDir
          ? this.lastCurveDir === 'left'
            ? 'right'
            : 'left'
          : this.lastCurveDir;
      }
      this.lastCurveDir = dir;

      let baseCurv = 0.0075;
      let baseLen = 145;

      if (biomeIdx === 0) {
        baseCurv = 0.0055 + this.rand() * 0.004;
        baseLen = 150 + this.rand() * 75;
      } else if (biomeIdx === 1) {
        baseCurv = 0.007 + this.rand() * 0.0045;
        baseLen = 135 + this.rand() * 70;
      } else if (biomeIdx === 2) {
        baseCurv = 0.0095 + this.rand() * 0.0045;
        baseLen = 105 + this.rand() * 55;
      } else if (biomeIdx === 3) {
        baseCurv = 0.0085 + this.rand() * 0.0045;
        baseLen = 110 + this.rand() * 60;
      } else {
        baseCurv = 0.0078 + this.rand() * 0.0045;
        baseLen = 130 + this.rand() * 65;
      }

      const scaledCurv = Math.min(0.0145, baseCurv * cycleScale);
      const signed = dir === 'right' ? scaledCurv : -scaledCurv;
      this.plannedHeading = THREE.MathUtils.clamp(
        this.plannedHeading + signed * baseLen * (2 / Math.PI),
        -0.86,
        0.86
      );

      this.curvePlans.push({
        startS: this.plannedUntilS,
        endS: this.plannedUntilS + baseLen,
        peakCurvature: signed,
        direction: dir,
      });
      this.plannedUntilS += baseLen;
    }
  }

  private getPlannedCurvatureAt(s: number): number {
    for (let i = 0; i < this.curvePlans.length; i++) {
      const seg = this.curvePlans[i];
      if (s >= seg.startS && s <= seg.endS) {
        if (seg.direction === 'straight') return 0;
        const u = (s - seg.startS) / (seg.endS - seg.startS);
        return seg.peakCurvature * Math.sin(Math.PI * u);
      }
    }
    return 0;
  }

  private getRoadElevationAt(s: number): number {
    if (s <= 40) return 0;
    const blendIn = Math.min(1, (s - 40) / 80);
    const meters = s / UNITS_PER_DISPLAY_METER;
    const biomeIdx = getBiomeIndexAtMeters(meters);

    // Sweeping Slow Roads rolling terrain undulations with clear forward road visibility
    const gentleRoll = Math.sin(s * 0.0044) * 3.8 + Math.cos(s * 0.002) * 5.2;
    const mountainFactor = biomeIdx === 2 ? 1.35 : biomeIdx === 0 || biomeIdx === 4 ? 0.8 : 1.05;
    const h = gentleRoll * mountainFactor + fbm2D(s * 0.0024, 1.7, 505, 2) * 3.8 * mountainFactor;
    return h * blendIn;
  }

  private ensureNodesAhead(targetS: number): void {
    this.ensureCurvePlanAhead(targetS + 300);
    while (this.nodes[this.nodes.length - 1].s < targetS) {
      const prev = this.nodes[this.nodes.length - 1];
      const nextS = prev.s + SPLINE_STEP;
      const midS = prev.s + SPLINE_STEP * 0.5;
      let curv = this.getPlannedCurvatureAt(midS);
      let nextHeading = prev.heading + curv * SPLINE_STEP;
      if (nextHeading > 0.86) {
        nextHeading = 0.86;
        curv = (nextHeading - prev.heading) / SPLINE_STEP;
      } else if (nextHeading < -0.86) {
        nextHeading = -0.86;
        curv = (nextHeading - prev.heading) / SPLINE_STEP;
      }
      const midHeading = (prev.heading + nextHeading) * 0.5;

      const nextX = prev.x + Math.sin(midHeading) * SPLINE_STEP;
      const nextZ = prev.z - Math.cos(midHeading) * SPLINE_STEP;
      const nextY = this.getRoadElevationAt(nextS);
      const slope = (nextY - prev.y) / SPLINE_STEP;
      const bank = THREE.MathUtils.clamp(-curv * 4.8, -0.09, 0.09);

      this.nodes.push({
        s: nextS,
        x: nextX,
        y: nextY,
        z: nextZ,
        heading: nextHeading,
        curvature: curv,
        slope,
        bank,
      });
    }
  }

  public getRoadSample(s: number): RoadSample {
    this.ensureNodesAhead(s + SPLINE_STEP * 4);
    const localFloat = (s - this.nodes[0].s) / SPLINE_STEP;
    const idx = Math.max(0, Math.min(this.nodes.length - 2, Math.floor(localFloat)));
    const t = Math.max(0, Math.min(1, localFloat - idx));

    const a = this.nodes[idx];
    const b = this.nodes[idx + 1];

    const x = THREE.MathUtils.lerp(a.x, b.x, t);
    const y = THREE.MathUtils.lerp(a.y, b.y, t);
    const z = THREE.MathUtils.lerp(a.z, b.z, t);
    const heading = THREE.MathUtils.lerp(a.heading, b.heading, t);
    const curvature = THREE.MathUtils.lerp(a.curvature, b.curvature, t);
    const slope = THREE.MathUtils.lerp(a.slope, b.slope, t);
    const bank = THREE.MathUtils.lerp(a.bank, b.bank, t);

    const forwardX = Math.sin(heading);
    const forwardZ = -Math.cos(heading);
    const rightX = Math.cos(heading);
    const rightZ = Math.sin(heading);

    return {
      s,
      x,
      y,
      z,
      heading,
      curvature,
      slope,
      bank,
      forwardX,
      forwardZ,
      rightX,
      rightZ,
    };
  }

  public projectWorldToRoad(wx: number, wz: number, hintS: number): { sample: RoadSample; lateral: number } {
    let s = Math.max(0, hintS);
    for (let iter = 0; iter < 3; iter++) {
      const sp = this.getRoadSample(s);
      const dx = wx - sp.x;
      const dz = wz - sp.z;
      const along = dx * sp.forwardX + dz * sp.forwardZ;
      s = Math.max(0, s + along);
    }
    const sample = this.getRoadSample(s);
    const dx = wx - sample.x;
    const dz = wz - sample.z;
    const lateral = dx * sample.rightX + dz * sample.rightZ;
    return { sample, lateral };
  }

  private computeTerrainHeight(
    u: number,
    sp: RoadSample,
    wx: number,
    wz: number,
    biomeIdx: number
  ): { wy: number; hillDelta: number } {
    const absU = Math.abs(u);
    const clampedBankY =
      Math.sin(sp.bank) * THREE.MathUtils.clamp(u, -ROAD_HALF_WIDTH, ROAD_HALF_WIDTH);

    if (absU <= 4.5) {
      return { wy: sp.y + clampedBankY - 0.03, hillDelta: 0 };
    }

    // Keep the entire ±26m drivable zone gentle & unobstructed; mountains & craters rise outside >28m
    const shoulderBlend = THREE.MathUtils.smoothstep(absU, 4.5, 22.0);
    const mountainBlend = THREE.MathUtils.smoothstep(absU, 26.0, 72.0);

    const macroNoise = fbm2D(wx * 0.009, wz * 0.009, 701, 3);
    const mesoNoise = fbm2D(wx * 0.028, wz * 0.028, 911, 2);
    const gentleShoulder = (macroNoise * 1.15 + mesoNoise * 0.65) * shoulderBlend;
    const craters = craterField(wx, wz) * THREE.MathUtils.smoothstep(absU, 28, 60);
    let mountainDelta = 0;

    if (biomeIdx === 0) {
      mountainDelta =
        macroNoise * 15 +
        mesoNoise * 3.0 +
        craters * 0.85 +
        Math.max(0, absU - 65) * 0.06;
    } else if (biomeIdx === 1) {
      mountainDelta =
        macroNoise * 20 +
        mesoNoise * 3.6 +
        craters * 1.0 +
        Math.max(0, absU - 45) * 0.1;
    } else if (biomeIdx === 2) {
      const ridge = ridgeNoise2D(wx * 0.015, wz * 0.015, 303);
      mountainDelta =
        ridge * 44 * THREE.MathUtils.smoothstep(absU, 28, 115) +
        macroNoise * 13 +
        craters * 0.65;
    } else if (biomeIdx === 3) {
      const rawMesa = fbm2D(wx * 0.015, wz * 0.015, 409, 3);
      const terraced = Math.round(rawMesa * 4.0) / 4.0;
      mountainDelta =
        terraced * 30 * THREE.MathUtils.smoothstep(absU, 28, 95) +
        mesoNoise * 2.8 +
        craters * 0.7;
    } else {
      const ridge = ridgeNoise2D(wx * 0.012, wz * 0.012, 617);
      mountainDelta =
        macroNoise * 13 +
        ridge * 26 * THREE.MathUtils.smoothstep(absU, 50, 195) +
        craters * 1.0;
    }

    const hillDelta = gentleShoulder + mountainDelta * mountainBlend;
    const wy =
      sp.y +
      clampedBankY * (1 - shoulderBlend * 0.65) -
      0.03 * (1 - shoulderBlend) +
      hillDelta;
    return { wy, hillDelta };
  }

  private getNearestRoadClearance(
    sCenter: number,
    wx: number,
    wz: number
  ): { minDist: number; nearestRoadY: number } {
    let minDistSq = Infinity;
    let nearestRoadY = 0;
    const minS = sCenter - 260;
    const maxS = sCenter + 260;

    for (let i = 0; i < this.nodes.length - 1; i++) {
      const a = this.nodes[i];
      if (a.s < minS) continue;
      if (a.s > maxS) break;
      const b = this.nodes[i + 1];
      const segDx = b.x - a.x;
      const segDz = b.z - a.z;
      const segLenSq = segDx * segDx + segDz * segDz || 1;
      const t = THREE.MathUtils.clamp(((wx - a.x) * segDx + (wz - a.z) * segDz) / segLenSq, 0, 1);
      const px = a.x + segDx * t;
      const pz = a.z + segDz * t;
      const dx = wx - px;
      const dz = wz - pz;
      const dSq = dx * dx + dz * dz;
      if (dSq < minDistSq) {
        minDistSq = dSq;
        nearestRoadY = THREE.MathUtils.lerp(a.y, b.y, t);
      }
    }

    return { minDist: Math.sqrt(minDistSq), nearestRoadY };
  }

  private getMeshColumnHeightAtRow(sRow: number, colIdx: number, biomeIdx: number): number {
    const sp = this.getRoadSample(sRow);
    const u = TERRAIN_OFFSETS[colIdx];
    const wx = sp.x + sp.rightX * u;
    const wz = sp.z + sp.rightZ * u;
    let { wy } = this.computeTerrainHeight(u, sp, wx, wz, biomeIdx);
    if (Math.abs(u) > 4.5) {
      const { minDist, nearestRoadY } = this.getNearestRoadClearance(sRow, wx, wz);
      if (minDist < 28) {
        const t = THREE.MathUtils.smoothstep(minDist, 5.5, 28);
        const maxClearY = nearestRoadY - 0.04 + t * 2.2;
        const minClearY = nearestRoadY - 0.04 - t * 0.85;
        wy = THREE.MathUtils.clamp(wy, minClearY, maxClearY);
      }
    }
    return wy;
  }

  public getSurfaceHeightAt(s: number, lateral: number, spOverride?: RoadSample): number {
    const sp = spOverride ?? this.getRoadSample(s);
    if (Math.abs(lateral) <= ROAD_HALF_WIDTH) {
      return sp.y + Math.sin(sp.bank) * lateral + 0.025;
    }

    // Match the terrain ribbon's exact 5m longitudinal rows & column vertices
    const rowStep = CHUNK_LEN / TERRAIN_ROWS; // 5 units
    const s0 = Math.floor(s / rowStep) * rowStep;
    const s1 = s0 + rowStep;
    const rowAlpha = THREE.MathUtils.clamp((s - s0) / rowStep, 0, 1);

    const biomeIdx0 = getBiomeIndexAtMeters(Math.max(0, s0) / UNITS_PER_DISPLAY_METER);
    const biomeIdx1 = getBiomeIndexAtMeters(Math.max(0, s1) / UNITS_PER_DISPLAY_METER);

    const clampedLat = THREE.MathUtils.clamp(
      lateral,
      TERRAIN_OFFSETS[0],
      TERRAIN_OFFSETS[TERRAIN_OFFSETS.length - 1]
    );
    let colIdx = 0;
    for (let i = 0; i < TERRAIN_OFFSETS.length - 2; i++) {
      if (clampedLat >= TERRAIN_OFFSETS[i + 1]) {
        colIdx = i + 1;
      } else {
        break;
      }
    }
    const u0 = TERRAIN_OFFSETS[colIdx];
    const u1 = TERRAIN_OFFSETS[colIdx + 1];
    const colAlpha = u1 === u0 ? 0 : (clampedLat - u0) / (u1 - u0);

    const h00 = this.getMeshColumnHeightAtRow(s0, colIdx, biomeIdx0);
    const h01 = this.getMeshColumnHeightAtRow(s0, colIdx + 1, biomeIdx0);
    const h10 = this.getMeshColumnHeightAtRow(s1, colIdx, biomeIdx1);
    const h11 = this.getMeshColumnHeightAtRow(s1, colIdx + 1, biomeIdx1);

    // Exact quad interpolation matching triangles (a, b, d) and (a, d, cIdx)
    const bilinear = THREE.MathUtils.lerp(
      THREE.MathUtils.lerp(h00, h01, colAlpha),
      THREE.MathUtils.lerp(h10, h11, colAlpha),
      rowAlpha
    );
    const triY =
      colAlpha >= rowAlpha
        ? h00 + colAlpha * (h01 - h00) + rowAlpha * (h11 - h01)
        : h00 + rowAlpha * (h10 - h00) + colAlpha * (h11 - h10);

    // Never sit under either triangle edge or the road sample
    const roadSurfaceApprox = sp.y + Math.sin(sp.bank) * THREE.MathUtils.clamp(lateral, -ROAD_HALF_WIDTH, ROAD_HALF_WIDTH) + 0.025;
    return Math.max(bilinear, triY, Math.abs(lateral) <= 5.5 ? roadSurfaceApprox : -Infinity);
  }

  public getGroundHeightAtWorld(wx: number, wz: number, hintS: number): number {
    const proj = this.projectWorldToRoad(wx, wz, hintS);
    return this.getSurfaceHeightAt(proj.sample.s, proj.lateral, proj.sample);
  }

  public getUpcomingCurveWarning(
    carS: number,
    speedUnitsPerSec: number
  ): { direction: 'left' | 'right'; timeToBend: number } | null {
    if (speedUnitsPerSec < 8) return null;
    const lookahead = speedUnitsPerSec * 1.65;
    for (let i = 0; i < this.curvePlans.length; i++) {
      const seg = this.curvePlans[i];
      if (seg.direction === 'straight' || Math.abs(seg.peakCurvature) < 0.008) continue;
      const tightenS = seg.startS + (seg.endS - seg.startS) * 0.2;
      const dist = tightenS - carS;
      if (dist > 6 && dist <= lookahead) {
        const timeToBend = dist / speedUnitsPerSec;
        if (timeToBend <= 1.55) {
          return { direction: seg.direction, timeToBend };
        }
      }
    }
    return null;
  }

  public updateAroundS(carS: number): void {
    const currentChunk = Math.floor(carS / CHUNK_LEN);
    const minChunk = Math.max(-1, currentChunk - CHUNKS_BEHIND);
    const maxChunk = currentChunk + CHUNKS_AHEAD;

    // Generate needed chunks ahead
    this.ensureNodesAhead((maxChunk + 2) * CHUNK_LEN);
    for (let ci = minChunk; ci <= maxChunk; ci++) {
      if (!this.chunks.has(ci)) {
        const chunk = this.buildChunk(ci);
        this.chunks.set(ci, chunk);
        this.group.add(chunk.group);
      }
    }

    // Remove far-behind chunks
    for (const [ci, chunk] of this.chunks.entries()) {
      if (ci < minChunk) {
        this.disposeChunk(chunk);
        this.chunks.delete(ci);
      }
    }

    // Sync terrain & road edge blending uniforms with current biome palette
    const biome = sampleBiomeAtMeters(Math.max(0, carS) / UNITS_PER_DISPLAY_METER);
    this.terrainShaderHorizon.copy(biome.skyHorizon);
    this.roadShaderShoulder.copy(biome.shoulderColor);
  }

  public getActiveObstacles(carX: number, carZ: number): WorldObstacle[] {
    const result: WorldObstacle[] = [];
    for (const chunk of this.chunks.values()) {
      for (let i = 0; i < chunk.obstacles.length; i++) {
        const o = chunk.obstacles[i];
        const dx = o.x - carX;
        const dz = o.z - carZ;
        if (dx * dx + dz * dz < 900) {
          result.push(o);
        }
      }
    }
    return result;
  }

  public updatePickups(elapsed: number): void {
    for (const chunk of this.chunks.values()) {
      for (let i = 0; i < chunk.pickups.length; i++) {
        const p = chunk.pickups[i];
        if (p.collected) continue;
        p.mesh.rotation.y = elapsed * (p.kind === 'coin' ? 2.8 : 1.6) + p.id * 0.7;
        p.mesh.position.y = p.baseY + Math.sin(elapsed * 3.2 + p.id) * 0.16;
      }
    }
  }

  public collectNearbyPickups(carX: number, carZ: number): Array<'fuel' | 'coin'> {
    const collected: Array<'fuel' | 'coin'> = [];
    for (const chunk of this.chunks.values()) {
      for (let i = 0; i < chunk.pickups.length; i++) {
        const p = chunk.pickups[i];
        if (p.collected) continue;
        const dx = carX - p.x;
        const dz = carZ - p.z;
        const hitR = p.kind === 'fuel' ? 4.5 : 2.55;
        if (dx * dx + dz * dz <= hitR * hitR) {
          p.collected = true;
          p.mesh.visible = false;
          collected.push(p.kind);
        }
      }
    }
    return collected;
  }

  private createFuelCanMesh(wx: number, wy: number, wz: number): THREE.Group {
    const g = new THREE.Group();
    const body = new THREE.Mesh(this.fuelBodyGeo, this.fuelBodyMat);
    body.castShadow = true;
    const stripe = new THREE.Mesh(this.fuelStripeGeo, this.fuelAccentMat);
    stripe.position.y = -0.04;
    const handle = new THREE.Mesh(this.fuelHandleGeo, this.fuelBodyMat);
    handle.position.set(-0.14, 0.58, 0);
    const spout = new THREE.Mesh(this.fuelSpoutGeo, this.fuelAccentMat);
    spout.position.set(0.28, 0.62, 0);
    spout.rotation.z = -0.42;
    const ring = new THREE.Mesh(this.fuelRingGeo, this.fuelRingMat);
    ring.position.y = -0.68;

    g.add(body, stripe, handle, spout, ring);
    g.scale.setScalar(1.38);
    g.position.set(wx, wy, wz);
    return g;
  }

  private createCoinMesh(wx: number, wy: number, wz: number): THREE.Group {
    const g = new THREE.Group();
    const disc = new THREE.Mesh(this.coinDiscGeo, this.coinMat);
    disc.castShadow = true;
    const rim = new THREE.Mesh(this.coinRimGeo, this.coinInnerMat);
    const emblem = new THREE.Mesh(this.coinEmblemGeo, this.coinInnerMat);
    g.add(disc, rim, emblem);
    g.position.set(wx, wy, wz);
    return g;
  }

  private buildChunk(chunkIndex: number): TerrainChunk {
    const startS = chunkIndex * CHUNK_LEN;
    const endS = startS + CHUNK_LEN;
    const group = new THREE.Group();
    const obstacles: WorldObstacle[] = [];
    const pickups: WorldPickup[] = [];
    const disposables: THREE.BufferGeometry[] = [];

    // 1. Road Ribbon Geometry
    const roadRows = TERRAIN_ROWS;
    const roadVerts = new Float32Array((roadRows + 1) * 2 * 3);
    const roadUvs = new Float32Array((roadRows + 1) * 2 * 2);
    const roadIndices: number[] = [];

    for (let r = 0; r <= roadRows; r++) {
      const s = startS + (r / roadRows) * CHUNK_LEN;
      const sp = this.getRoadSample(s);
      const bankOffset = Math.sin(sp.bank) * ROAD_HALF_WIDTH;

      const lx = sp.x - sp.rightX * ROAD_HALF_WIDTH;
      const ly = sp.y - bankOffset + 0.025;
      const lz = sp.z - sp.rightZ * ROAD_HALF_WIDTH;

      const rx = sp.x + sp.rightX * ROAD_HALF_WIDTH;
      const ry = sp.y + bankOffset + 0.025;
      const rz = sp.z + sp.rightZ * ROAD_HALF_WIDTH;

      const vIdx = r * 2;
      roadVerts[vIdx * 3] = lx;
      roadVerts[vIdx * 3 + 1] = ly;
      roadVerts[vIdx * 3 + 2] = lz;

      roadVerts[(vIdx + 1) * 3] = rx;
      roadVerts[(vIdx + 1) * 3 + 1] = ry;
      roadVerts[(vIdx + 1) * 3 + 2] = rz;

      const vCoord = s / 16;
      roadUvs[vIdx * 2] = 0;
      roadUvs[vIdx * 2 + 1] = vCoord;
      roadUvs[(vIdx + 1) * 2] = 1;
      roadUvs[(vIdx + 1) * 2 + 1] = vCoord;

      if (r < roadRows) {
        const a = vIdx;
        const b = vIdx + 1;
        const c = vIdx + 2;
        const d = vIdx + 3;
        roadIndices.push(a, b, d, a, d, c);
      }
    }

    const roadGeo = new THREE.BufferGeometry();
    roadGeo.setAttribute('position', new THREE.BufferAttribute(roadVerts, 3));
    roadGeo.setAttribute('uv', new THREE.BufferAttribute(roadUvs, 2));
    roadGeo.setIndex(roadIndices);
    roadGeo.computeVertexNormals();
    disposables.push(roadGeo);

    const roadMesh = new THREE.Mesh(roadGeo, this.roadMaterial);
    roadMesh.receiveShadow = true;
    roadMesh.renderOrder = 2;
    group.add(roadMesh);

    // Ensure spline nodes span well past this chunk for accurate road-corridor clearance
    this.ensureNodesAhead(endS + 280);

    // 2. Expansive Slow Roads Off-World Terrain Ribbon (±420m horizon sweep + craters + ridges)
    const cols = TERRAIN_OFFSETS.length;
    const tRows = TERRAIN_ROWS;
    const tVerts = new Float32Array((tRows + 1) * cols * 3);
    const tColors = new Float32Array((tRows + 1) * cols * 3);
    const tIndices: number[] = [];

    const tmpColor = new THREE.Color();
    const frostColor = new THREE.Color('#D8D4CC');

    for (let r = 0; r <= tRows; r++) {
      const s = startS + (r / tRows) * CHUNK_LEN;
      const sp = this.getRoadSample(s);
      const displayMeters = Math.max(0, s) / UNITS_PER_DISPLAY_METER;
      const biome = sampleBiomeAtMeters(displayMeters);
      const biomeIdx = getBiomeIndexAtMeters(displayMeters);

      for (let c = 0; c < cols; c++) {
        const u = TERRAIN_OFFSETS[c];
        const absU = Math.abs(u);
        const wx = sp.x + sp.rightX * u;
        const wz = sp.z + sp.rightZ * u;

        let { wy, hillDelta } = this.computeTerrainHeight(u, sp, wx, wz, biomeIdx);
        if (absU > 4.5) {
          const { minDist, nearestRoadY } = this.getNearestRoadClearance(s, wx, wz);
          if (minDist < 28) {
            const t = THREE.MathUtils.smoothstep(minDist, 5.5, 28);
            const maxClearY = nearestRoadY - 0.04 + t * 2.2;
            const minClearY = nearestRoadY - 0.04 - t * 0.85;
            wy = THREE.MathUtils.clamp(wy, minClearY, maxClearY);
          }
        }

        const idx = r * cols + c;
        tVerts[idx * 3] = wx;
        tVerts[idx * 3 + 1] = wy;
        tVerts[idx * 3 + 2] = wz;

        // Smooth Off-World elevation & crater shading
        if (absU <= 10.0) {
          tmpColor.copy(biome.shoulderColor);
        } else {
          const shadeMix = THREE.MathUtils.clamp((hillDelta + 10) / 34, 0, 1);
          tmpColor.copy(biome.terrainSecondary).lerp(biome.terrainPrimary, shadeMix * 0.85);
          if (absU < 16.0) {
            const shoulderBlend = THREE.MathUtils.smoothstep(absU, 10.0, 16.0);
            const targetCol = tmpColor.clone();
            tmpColor.copy(biome.shoulderColor).lerp(targetCol, shoulderBlend);
          }
          if (biomeIdx === 2 && wy - sp.y > 18) {
            const frostAmt = THREE.MathUtils.smoothstep(wy - sp.y, 18, 34);
            tmpColor.lerp(frostColor, frostAmt * 0.62);
          }
        }

        tColors[idx * 3] = tmpColor.r;
        tColors[idx * 3 + 1] = tmpColor.g;
        tColors[idx * 3 + 2] = tmpColor.b;

        if (r < tRows && c < cols - 1) {
          const a = idx;
          const b = idx + 1;
          const cIdx = idx + cols;
          const d = idx + cols + 1;
          tIndices.push(a, b, d, a, d, cIdx);
        }
      }
    }

    const terrainGeo = new THREE.BufferGeometry();
    terrainGeo.setAttribute('position', new THREE.BufferAttribute(tVerts, 3));
    terrainGeo.setAttribute('color', new THREE.BufferAttribute(tColors, 3));
    terrainGeo.setIndex(tIndices);
    terrainGeo.computeVertexNormals();
    disposables.push(terrainGeo);

    const terrainMesh = new THREE.Mesh(terrainGeo, this.terrainMaterial);
    terrainMesh.receiveShadow = true;
    terrainMesh.renderOrder = 1;
    group.add(terrainMesh);

    // 3. Slow Roads Roadside Guardrails, Reflector Bollards & Off-World Geological Scenery
    const trunkGeos: THREE.BufferGeometry[] = [];
    const foliageGeos: THREE.BufferGeometry[] = [];
    const signGeos: THREE.BufferGeometry[] = [];

    const pushColoredGeo = (
      target: THREE.BufferGeometry[],
      proto: THREE.BufferGeometry,
      wx: number,
      wy: number,
      wz: number,
      rotY: number,
      scale: number,
      hex: string
    ) => {
      const g = proto.clone();
      g.scale(scale, scale, scale);
      g.rotateY(rotY);
      g.translate(wx, wy, wz);
      const count = g.attributes.position.count;
      const col = new THREE.Color(hex);
      const arr = new Float32Array(count * 3);
      for (let i = 0; i < count; i++) {
        arr[i * 3] = col.r;
        arr[i * 3 + 1] = col.g;
        arr[i * 3 + 2] = col.b;
      }
      g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
      target.push(g);
    };

    // Continuous Slow Roads guardrails along curved segments
    for (let step = 0; step < CHUNK_STEPS; step++) {
      const s = startS + step * SPLINE_STEP + SPLINE_STEP * 0.5;
      if (s < 20) continue;
      const sp = this.getRoadSample(s);
      if (Math.abs(sp.curvature) >= 0.0055) {
        for (const side of [-1, 1] as const) {
          // Guardrail mostly on outside of bend (plus both sides on sharp mountain bends)
          const isOutside = (sp.curvature > 0 && side === -1) || (sp.curvature < 0 && side === 1);
          if (!isOutside && Math.abs(sp.curvature) < 0.011) continue;

          const u = side * 5.25;
          const wx = sp.x + sp.rightX * u;
          const wz = sp.z + sp.rightZ * u;
          const wy = this.getSurfaceHeightAt(s, u, sp) - 0.04;

          pushColoredGeo(trunkGeos, this.protoGuardRail, wx, wy, wz, -sp.heading, 1, '#9CA3AF');
          pushColoredGeo(trunkGeos, this.protoGuardPost, wx, wy, wz, -sp.heading, 1, '#4B5563');
        }
      }
    }

    // Roadside reflector bollards, rocks, spires, and distant relay pylons
    for (let step = 0; step < CHUNK_STEPS; step += 2) {
      const s = startS + step * SPLINE_STEP + 4;
      if (s < 18) continue;
      const sp = this.getRoadSample(s);
      const displayMeters = s / UNITS_PER_DISPLAY_METER;
      const biomeIdx = getBiomeIndexAtMeters(displayMeters);
      const lap = getLapAtMeters(displayMeters);

      for (const side of [-1, 1] as const) {
        // Minimalist Slow Roads guide bollards along straighter shoulders
        if (step % 4 === 0 && Math.abs(sp.curvature) < 0.0055) {
          const u = side * 5.35;
          const wx = sp.x + sp.rightX * u;
          const wz = sp.z + sp.rightZ * u;
          const wy = this.getSurfaceHeightAt(s, u, sp) - 0.05;
          pushColoredGeo(trunkGeos, this.protoBollardPost, wx, wy, wz, -sp.heading, 1, '#374151');
          pushColoredGeo(signGeos, this.protoBollardReflector, wx, wy, wz, -sp.heading, 1, '#F59E0B');
          obstacles.push({ x: wx, y: wy, z: wz, radius: 0.42, hitCooldown: 0 });
        }

        // Geological boulders, stratified spires, dry mineral clusters & sparse distant pylons
        const hash = Math.abs(Math.sin(s * 12.9898 + side * 78.233) * 43758.5453) % 1;
        if (hash < 0.72) {
          const closeShoulder = hash < Math.min(0.24, 0.1 + (lap - 1) * 0.04);
          const dist = closeShoulder ? 6.2 + hash * 4.8 : 9.5 + hash * 34.0;
          const u = side * dist;
          const wx = sp.x + sp.rightX * u;
          const wz = sp.z + sp.rightZ * u;
          const wy = this.getSurfaceHeightAt(s, u, sp) - 0.12;
          const sc = 0.8 + hash * 0.65;
          const rotY = hash * Math.PI * 2;

          const boulderHex =
            biomeIdx === 0
              ? '#6A563B'
              : biomeIdx === 1
              ? '#5A5041'
              : biomeIdx === 2
              ? '#4B505B'
              : biomeIdx === 3
              ? '#8F4327'
              : '#373049';
          const spireHex =
            biomeIdx === 0
              ? '#57452F'
              : biomeIdx === 1
              ? '#4A4134'
              : biomeIdx === 2
              ? '#3D424D'
              : biomeIdx === 3
              ? '#78341C'
              : '#2D273D';
          const scrubHex =
            biomeIdx === 0
              ? '#8C744A'
              : biomeIdx === 1
              ? '#6E6346'
              : biomeIdx === 2
              ? '#5A5F69'
              : biomeIdx === 3
              ? '#A35131'
              : '#463D59';

          if (dist > 22 && hash > 0.64) {
            // Rare minimalist atmospheric relay / meteorological pylon
            pushColoredGeo(trunkGeos, this.protoRelayPylon, wx, wy, wz, rotY, 1.0, '#475569');
          } else if (dist > 13 && hash > 0.38) {
            // Stratified Off-World rock spire / outcrop
            pushColoredGeo(foliageGeos, this.protoRockSpire, wx, wy, wz, rotY, sc * 1.15, spireHex);
          } else if (hash < 0.32) {
            // Low mineral rock cluster near shoulder
            pushColoredGeo(foliageGeos, this.protoScrubTuft, wx, wy, wz, rotY, sc, scrubHex);
            if (dist < 14) obstacles.push({ x: wx, y: wy, z: wz, radius: 0.72 * sc, hitCooldown: 0 });
          } else {
            // Faceted basalt/ochre boulder
            pushColoredGeo(trunkGeos, this.protoRockBoulder, wx, wy, wz, rotY, sc * 0.95, boulderHex);
            if (dist < 14) obstacles.push({ x: wx, y: wy, z: wz, radius: 0.92 * sc, hitCooldown: 0 });
          }
        }
      }

      // Curve warning signs planted on shoulder before bends
      if (Math.abs(sp.curvature) < 0.004) {
        const ahead = this.getRoadSample(s + 38);
        if (Math.abs(ahead.curvature) >= 0.009 && step % 4 === 0) {
          const dirSign = ahead.curvature > 0 ? 1 : -1;
          const u = dirSign * 5.75;
          const wx = sp.x + sp.rightX * u;
          const wz = sp.z + sp.rightZ * u;
          const wy = this.getSurfaceHeightAt(s, u, sp) - 0.05;
          pushColoredGeo(trunkGeos, this.protoSignPost, wx, wy, wz, -sp.heading, 1, '#374151');
          pushColoredGeo(signGeos, this.protoSignBoard, wx, wy, wz, -sp.heading, 1, '#F59E0B');
        }
      }
    }

    if (trunkGeos.length > 0) {
      const mergedTrunks = mergeGeometries(trunkGeos, false);
      trunkGeos.forEach((g) => g.dispose());
      if (mergedTrunks) {
        disposables.push(mergedTrunks);
        const mesh = new THREE.Mesh(mergedTrunks, this.propTrunkMat);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        group.add(mesh);
      }
    }

    if (foliageGeos.length > 0) {
      const mergedFoliage = mergeGeometries(foliageGeos, false);
      foliageGeos.forEach((g) => g.dispose());
      if (mergedFoliage) {
        disposables.push(mergedFoliage);
        const mesh = new THREE.Mesh(mergedFoliage, this.propFoliageMat);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        group.add(mesh);
      }
    }

    if (signGeos.length > 0) {
      const mergedSigns = mergeGeometries(signGeos, false);
      signGeos.forEach((g) => g.dispose());
      if (mergedSigns) {
        disposables.push(mergedSigns);
        const mesh = new THREE.Mesh(mergedSigns, this.propSignMat);
        group.add(mesh);
      }
    }

    // 4. Frequent Fuel Cans (every 50m, incl. every 100m) & Random Coins along the middle of the road
    const fuelPositionsS: number[] = [];
    const fuelIntervalS = 50 * UNITS_PER_DISPLAY_METER; // 140 world units = 50 display meters
    if (endS > 0) {
      const firstFuelK = Math.max(1, Math.ceil(startS / fuelIntervalS));
      for (let k = firstFuelK; k * fuelIntervalS < endS; k++) {
        const fs = k * fuelIntervalS;
        fuelPositionsS.push(fs);
        const sp = this.getRoadSample(fs);
        const latHash = Math.sin(k * 43.17 + 7.2);
        const lateral = latHash * 0.65;
        const wx = sp.x + sp.rightX * lateral;
        const wz = sp.z + sp.rightZ * lateral;
        const wy = sp.y + Math.sin(sp.bank) * lateral + 1.05;
        const mesh = this.createFuelCanMesh(wx, wy, wz);
        group.add(mesh);
        pickups.push({
          id: this.nextPickupId++,
          kind: 'fuel',
          s: fs,
          x: wx,
          y: wy,
          z: wz,
          baseY: wy,
          collected: false,
          mesh,
        });
      }
    }

    // Random coin rewards down the middle of the road (avoiding overlap with fuel cans)
    if (startS >= 0) {
      for (let slot = 0; slot < 4; slot++) {
        const slotS = startS + 16 + slot * 28;
        const coinChance = Math.abs(Math.sin(slotS * 0.413 + chunkIndex * 1.93)) % 1;
        if (coinChance > 0.42) continue;

        const jitterS = Math.sin(slotS * 1.7) * 6;
        const cs = slotS + jitterS;
        if (cs < 22 || cs >= endS) continue;
        if (fuelPositionsS.some((fs) => Math.abs(fs - cs) < 12)) continue;

        const sp = this.getRoadSample(cs);
        const lateral = Math.sin(cs * 0.77) * 0.85;
        const wx = sp.x + sp.rightX * lateral;
        const wz = sp.z + sp.rightZ * lateral;
        const wy = sp.y + Math.sin(sp.bank) * lateral + 0.92;
        const mesh = this.createCoinMesh(wx, wy, wz);
        group.add(mesh);
        pickups.push({
          id: this.nextPickupId++,
          kind: 'coin',
          s: cs,
          x: wx,
          y: wy,
          z: wz,
          baseY: wy,
          collected: false,
          mesh,
        });
      }
    }

    return {
      chunkIndex,
      startS,
      endS,
      group,
      obstacles,
      pickups,
      disposables,
    };
  }

  private disposeChunk(chunk: TerrainChunk): void {
    this.group.remove(chunk.group);
    chunk.disposables.forEach((g) => g.dispose());
  }

  public dispose(): void {
    for (const chunk of this.chunks.values()) {
      this.disposeChunk(chunk);
    }
    this.chunks.clear();

    this.protoRockBoulder.dispose();
    this.protoRockSpire.dispose();
    this.protoScrubTuft.dispose();
    this.protoRelayPylon.dispose();
    this.protoGuardPost.dispose();
    this.protoGuardRail.dispose();
    this.protoBollardPost.dispose();
    this.protoBollardReflector.dispose();
    this.protoSignPost.dispose();
    this.protoSignBoard.dispose();

    this.fuelBodyGeo.dispose();
    this.fuelHandleGeo.dispose();
    this.fuelSpoutGeo.dispose();
    this.fuelStripeGeo.dispose();
    this.fuelRingGeo.dispose();
    this.fuelBodyMat.dispose();
    this.fuelAccentMat.dispose();
    this.fuelRingMat.dispose();

    this.coinDiscGeo.dispose();
    this.coinRimGeo.dispose();
    this.coinEmblemGeo.dispose();
    this.coinMat.dispose();
    this.coinInnerMat.dispose();

    this.roadTexture.dispose();
    this.roadMaterial.dispose();
    this.terrainMaterial.dispose();
    this.propTrunkMat.dispose();
    this.propFoliageMat.dispose();
    this.propSignMat.dispose();
  }
}

export function getCycleOffRoadDrainPerSec(displayMeters: number): number {
  const lapIdx = Math.floor(Math.max(0, displayMeters) / CYCLE_METERS);
  return 15 + lapIdx * 2;
}

export function getCycleMaxSpeedKmh(displayMeters: number): number {
  const lapIdx = Math.floor(Math.max(0, displayMeters) / CYCLE_METERS);
  return Math.min(220, 180 + lapIdx * 8);
}

export function getCompletedBiomesCount(displayMeters: number): number {
  return Math.floor(Math.max(0, displayMeters) / BIOME_METERS);
}
