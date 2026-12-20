import React, { useCallback, useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import {
  AlertTriangle,
  Camera,
  ChevronDown,
  ChevronUp,
  Coins,
  CornerUpLeft,
  CornerUpRight,
  Fuel,
  Navigation,
  Play,
  RotateCcw,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { Speedometer } from './components/Speedometer';
import { TouchControls } from './components/TouchControls';
import { HorizonAudio } from './game/audio';
import { getLapAtMeters, sampleBiomeAtMeters } from './game/biomes';
import { CarModel3D, DustSystem3D } from './game/car3d';
import { UfoSaucer3D } from './game/ufo3d';
import {
  getCompletedBiomesCount,
  getCycleMaxSpeedKmh,
  ROAD_HALF_WIDTH,
  RoadWorld3D,
  SkyDome,
  UNITS_PER_DISPLAY_METER,
} from './game/world3d';
import {
  CameraMode,
  GameScreenState,
  HudSnapshot,
  InputState,
  RunSummary,
  SaucerState,
} from './game/types';

const BEST_DISTANCE_STORAGE_KEY = 'horizon_drive_best_distance_m';
const TOTAL_COINS_STORAGE_KEY = 'horizon_drive_total_coins';

// Pre-allocated math helpers outside animation loop (zero GC)
const _camTargetPos = new THREE.Vector3();
const _camLookTarget = new THREE.Vector3();
const _sunDir = new THREE.Vector3();
const _forwardVec = new THREE.Vector3();
const _rightVec = new THREE.Vector3();

function loadBestDistance(): number {
  try {
    const raw = localStorage.getItem(BEST_DISTANCE_STORAGE_KEY);
    const parsed = raw ? Number(raw) : 0;
    return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : 0;
  } catch {
    return 0;
  }
}

function saveBestDistance(meters: number): void {
  try {
    localStorage.setItem(BEST_DISTANCE_STORAGE_KEY, String(Math.floor(meters)));
  } catch {
    // Ignore storage errors
  }
}

function loadTotalCoins(): number {
  try {
    const raw = localStorage.getItem(TOTAL_COINS_STORAGE_KEY);
    const parsed = raw ? Number(raw) : 0;
    return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : 0;
  } catch {
    return 0;
  }
}

function saveTotalCoins(coins: number): void {
  try {
    localStorage.setItem(TOTAL_COINS_STORAGE_KEY, String(Math.floor(coins)));
  } catch {
    // Ignore storage errors
  }
}

function detectSoftwareWebGL(): boolean {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return false;
  }
}

const INITIAL_HUD: HudSnapshot = {
  distanceMeters: 0,
  speedKmh: 0,
  integrity: 100,
  fuel: 100,
  coins: 0,
  biomeName: 'Sulfur Basin',
  biomeId: 'beach',
  lap: 1,
  isOffRoad: false,
  isReversing: false,
  isDrifting: false,
  reverseEnabled: true,
  saucerState: 'hidden',
  saucerPullPct: 0,
  saucerRepelPct: 0,
  saucersEscaped: 0,
  saucerRepelledNotice: false,
  upcomingCurve: null,
  windDirection: 0,
};

const CAMERA_MODES: Array<{ id: CameraMode; label: string }> = [
  { id: 'chase', label: 'Chase' },
  { id: 'hood', label: 'Hood' },
  { id: 'cockpit', label: 'Cockpit' },
  { id: 'scenic', label: 'Scenic' },
];

export default function App() {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const audioRef = useRef<HorizonAudio | null>(null);
  const worldRef = useRef<RoadWorld3D | null>(null);

  const [screen, setScreen] = useState<GameScreenState>('START');
  const [muted, setMuted] = useState(false);
  const [cameraMode, setCameraMode] = useState<CameraMode>('chase');
  const [autoCruise, setAutoCruise] = useState(false);
  const [reverseEnabled, setReverseEnabled] = useState(true);
  const [dockCollapsed, setDockCollapsed] = useState(false);
  const [contextLost, setContextLost] = useState(false);

  const [bestDistance, setBestDistance] = useState<number>(() => loadBestDistance());
  const [totalCoins, setTotalCoins] = useState<number>(() => loadTotalCoins());
  const [hud, setHud] = useState<HudSnapshot>(INITIAL_HUD);
  const [summary, setSummary] = useState<RunSummary | null>(null);
  const [activeInputUI, setActiveInputUI] = useState<InputState>({
    accelerate: false,
    brake: false,
    left: false,
    right: false,
  });

  const simRef = useRef({
    screen: 'START' as GameScreenState,
    cameraMode: 'chase' as CameraMode,
    autoCruise: false,
    reverseEnabled: true,
    carS: 0,
    prevCarS: 0,
    maxDistanceS: 0,
    carX: 0,
    carY: 0.025,
    carZ: 0,
    carHeading: 0,
    carPitch: 0,
    carRoll: 0,
    velocityKmh: 0,
    speedKmh: 0,
    steerHoldTime: 0,
    steerHoldDir: 0,
    driftIntensity: 0,
    driftSlipAngle: 0,
    integrity: 100,
    fuel: 100,
    coins: 0,
    wasLowFuel: false,
    topSpeedKmh: 0,
    offTrackSeconds: 0,
    wasOutOfRange: false,
    lastBiomeChimeCount: 0,
    shakeIntensity: 0,
    hitFlashTimer: 0,
    dustTimer: 0,
    hudTimer: 0,
    elapsed: 0,
    saucerState: 'hidden' as SaucerState,
    saucerCooldown: 4.5,
    saucerApproach: 0,
    saucerPull: 0,
    saucerRepel: 0,
    saucerLeaveProgress: 0,
    saucerLeaveSide: 1,
    saucerEntrySide: 1,
    saucersEscaped: 0,
    saucerRepelledTimer: 0,
    saucerX: 0,
    saucerY: 16,
    saucerZ: -20,
    saucerBank: 0,
    saucerPitch: 0,
    saucerYaw: 0,
    camPos: new THREE.Vector3(0, 3.5, 9),
    camLook: new THREE.Vector3(0, 1.0, -12),
    input: {
      accelerate: false,
      brake: false,
      left: false,
      right: false,
    } as InputState,
  });

  const syncInputUI = useCallback(() => {
    setActiveInputUI({ ...simRef.current.input });
  }, []);

  const resetCarToRoad = useCallback(() => {
    const world = worldRef.current;
    if (!world) return;
    const s = simRef.current;
    const sp = world.getRoadSample(s.carS);
    s.carX = sp.x;
    s.carY = world.getSurfaceHeightAt(s.carS, 0, sp) + 0.025;
    s.carZ = sp.z;
    s.carHeading = sp.heading;
    s.carPitch = Math.atan(sp.slope);
    s.carRoll = sp.bank;
    s.velocityKmh = Math.min(Math.max(0, s.velocityKmh), 55);
    s.speedKmh = Math.abs(s.velocityKmh);
    s.steerHoldTime = 0;
    s.steerHoldDir = 0;
    s.driftIntensity = 0;
    s.driftSlipAngle = 0;
    s.wasOutOfRange = false;
    s.saucerPull = Math.max(0, s.saucerPull - 0.3);
  }, []);

  const resetSimulation = useCallback(() => {
    const world = worldRef.current;
    if (world) {
      world.reset(Date.now() % 100000);
    }
    const s = simRef.current;
    s.carS = 0;
    s.prevCarS = 0;
    s.maxDistanceS = 0;
    const sp = world ? world.getRoadSample(0) : { x: 0, y: 0, z: 0, heading: 0, slope: 0, bank: 0 };
    s.carX = sp.x;
    s.carY = (world ? world.getSurfaceHeightAt(0, 0) : sp.y) + 0.025;
    s.carZ = sp.z;
    s.carHeading = sp.heading;
    s.carPitch = Math.atan(sp.slope);
    s.carRoll = sp.bank;
    s.velocityKmh = 0;
    s.speedKmh = 0;
    s.steerHoldTime = 0;
    s.steerHoldDir = 0;
    s.driftIntensity = 0;
    s.driftSlipAngle = 0;
    s.integrity = 100;
    s.fuel = 100;
    s.coins = 0;
    s.wasLowFuel = false;
    s.topSpeedKmh = 0;
    s.offTrackSeconds = 0;
    s.wasOutOfRange = false;
    s.lastBiomeChimeCount = 0;
    s.shakeIntensity = 0;
    s.hitFlashTimer = 0;
    s.dustTimer = 0;
    s.hudTimer = 0;
    s.saucerState = 'hidden';
    s.saucerCooldown = 4.5;
    s.saucerApproach = 0;
    s.saucerPull = 0;
    s.saucerRepel = 0;
    s.saucerLeaveProgress = 0;
    s.saucerLeaveSide = 1;
    s.saucerEntrySide = 1;
    s.saucersEscaped = 0;
    s.saucerRepelledTimer = 0;
    s.saucerX = sp.x;
    s.saucerY = sp.y + 18;
    s.saucerZ = sp.z - 25;
    s.saucerBank = 0;
    s.saucerPitch = 0;
    s.saucerYaw = sp.heading;
    s.camPos.set(sp.x, sp.y + 3.2, sp.z + 8.5);
    s.camLook.set(sp.x, sp.y + 1.1, sp.z - 14);
    s.input = { accelerate: false, brake: false, left: false, right: false };
    syncInputUI();
    setHud({ ...INITIAL_HUD, reverseEnabled: s.reverseEnabled });
  }, [syncInputUI]);

  const startGame = useCallback(() => {
    if (!audioRef.current) {
      audioRef.current = new HorizonAudio();
    }
    audioRef.current.setMuted(muted);
    audioRef.current.start();

    resetSimulation();
    simRef.current.screen = 'PLAYING';
    setSummary(null);
    setScreen('PLAYING');
  }, [muted, resetSimulation]);

  const toggleMute = useCallback(() => {
    setMuted((prev) => {
      const next = !prev;
      audioRef.current?.setMuted(next);
      return next;
    });
  }, []);

  const cycleCamera = useCallback(() => {
    setCameraMode((prev) => {
      const idx = CAMERA_MODES.findIndex((m) => m.id === prev);
      const next = CAMERA_MODES[(idx + 1) % CAMERA_MODES.length].id;
      simRef.current.cameraMode = next;
      return next;
    });
  }, []);

  const selectCamera = useCallback((mode: CameraMode) => {
    simRef.current.cameraMode = mode;
    setCameraMode(mode);
  }, []);

  const toggleAutoCruise = useCallback(() => {
    setAutoCruise((prev) => {
      const next = !prev;
      simRef.current.autoCruise = next;
      return next;
    });
  }, []);

  const toggleReverseEnabled = useCallback(() => {
    setReverseEnabled((prev) => {
      const next = !prev;
      simRef.current.reverseEnabled = next;
      if (!next && simRef.current.velocityKmh < 0) {
        simRef.current.velocityKmh = 0;
        simRef.current.speedKmh = 0;
      }
      setHud((h) => ({ ...h, reverseEnabled: next }));
      return next;
    });
  }, []);

  const handleControlChange = useCallback(
    (key: keyof InputState, active: boolean) => {
      if (simRef.current.input[key] !== active) {
        simRef.current.input[key] = active;
        syncInputUI();
      }
    },
    [syncInputUI]
  );

  // Keyboard bindings (Arrows/WASD with scroll prevention + C/R/M/H/F shortcuts)
  useEffect(() => {
    const mapKey = (code: string): keyof InputState | null => {
      switch (code) {
        case 'ArrowUp':
        case 'KeyW':
          return 'accelerate';
        case 'ArrowDown':
        case 'KeyS':
          return 'brake';
        case 'ArrowLeft':
        case 'KeyA':
          return 'left';
        case 'ArrowRight':
        case 'KeyD':
          return 'right';
        default:
          return null;
      }
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.code === 'ArrowUp' ||
        e.code === 'ArrowDown' ||
        e.code === 'ArrowLeft' ||
        e.code === 'ArrowRight' ||
        e.code === 'Space'
      ) {
        e.preventDefault();
      }

      if (e.code === 'KeyM' && !e.repeat) {
        toggleMute();
        return;
      }
      if (e.code === 'KeyC' && !e.repeat) {
        cycleCamera();
        return;
      }
      if (e.code === 'KeyH' && !e.repeat) {
        setDockCollapsed((v) => !v);
        return;
      }

      if (simRef.current.screen !== 'PLAYING') {
        if ((e.code === 'Enter' || e.code === 'Space') && !e.repeat) {
          startGame();
        }
        return;
      }

      if (e.code === 'KeyR' && !e.repeat) {
        resetCarToRoad();
        return;
      }
      if (e.code === 'KeyF' && !e.repeat) {
        toggleAutoCruise();
        return;
      }
      if (e.code === 'KeyV' && !e.repeat) {
        toggleReverseEnabled();
        return;
      }

      const mapped = mapKey(e.code);
      if (mapped && !simRef.current.input[mapped]) {
        simRef.current.input[mapped] = true;
        syncInputUI();
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      const mapped = mapKey(e.code);
      if (mapped && simRef.current.input[mapped]) {
        simRef.current.input[mapped] = false;
        syncInputUI();
      }
    };

    const onBlur = () => {
      simRef.current.input = { accelerate: false, brake: false, left: false, right: false };
      syncInputUI();
    };

    window.addEventListener('keydown', onKeyDown, { passive: false });
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, [cycleCamera, resetCarToRoad, startGame, syncInputUI, toggleAutoCruise, toggleMute, toggleReverseEnabled]);

  // Isolated Three.js WebGL Lifecycle & Game Loop
  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const isSoftwareGl = detectSoftwareWebGL();
    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      powerPreference: 'high-performance',
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.setSize(container.clientWidth, container.clientHeight);
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    container.appendChild(renderer.domElement);

    const onContextLost = (ev: Event) => {
      ev.preventDefault();
      setContextLost(true);
    };
    const onContextRestored = () => {
      setContextLost(false);
    };
    renderer.domElement.addEventListener('webglcontextlost', onContextLost);
    renderer.domElement.addEventListener('webglcontextrestored', onContextRestored);

    const scene = new THREE.Scene();
    scene.fog = new THREE.FogExp2('#D8A96A', 0.00205);

    const camera = new THREE.PerspectiveCamera(
      62,
      container.clientWidth / Math.max(1, container.clientHeight),
      0.25,
      1800
    );

    // Studio Environment Reflection (RoomEnvironment)
    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const envTex = pmremGenerator.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;
    pmremGenerator.dispose();

    // Outdoor Slow Roads O2 Warm/Cool Atmospheric Lighting Rig
    const hemiLight = new THREE.HemisphereLight('#E7B977', '#4E3E28', 0.94);
    scene.add(hemiLight);

    const sunLight = new THREE.DirectionalLight('#FFEFC2', 1.75);
    sunLight.castShadow = !isSoftwareGl;
    sunLight.shadow.mapSize.width = 1024;
    sunLight.shadow.mapSize.height = 1024;
    sunLight.shadow.camera.near = 2;
    sunLight.shadow.camera.far = 140;
    sunLight.shadow.camera.left = -28;
    sunLight.shadow.camera.right = 28;
    sunLight.shadow.camera.top = 28;
    sunLight.shadow.camera.bottom = -28;
    sunLight.shadow.bias = -0.0005;
    sunLight.shadow.normalBias = 0.02;
    scene.add(sunLight);
    scene.add(sunLight.target);

    // Sky Dome, World, Car & Dust Particles
    const skyDome = new SkyDome();
    scene.add(skyDome.mesh);

    const maxAniso = renderer.capabilities.getMaxAnisotropy();
    const world = new RoadWorld3D(maxAniso);
    worldRef.current = world;
    scene.add(world.group);

    const car = new CarModel3D();
    scene.add(car.root);

    const saucer = new UfoSaucer3D();
    scene.add(saucer.root);

    const dust = new DustSystem3D();
    scene.add(dust.mesh);

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    const onResize = () => {
      if (!container) return;
      const w = container.clientWidth;
      const h = Math.max(1, container.clientHeight);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };
    window.addEventListener('resize', onResize);

    const finishRun = (lossReason: 'integrity' | 'fuel' | 'abducted') => {
      const s = simRef.current;
      s.screen = 'GAMEOVER';
      audioRef.current?.playStallSound();

      const finalDist = Math.floor(s.maxDistanceS / UNITS_PER_DISPLAY_METER);
      const prevBest = loadBestDistance();
      const isNewBest = finalDist > prevBest;
      const newBest = Math.max(prevBest, finalDist);
      if (isNewBest) {
        saveBestDistance(newBest);
        setBestDistance(newBest);
      }

      const nextTotalCoins = loadTotalCoins() + s.coins;
      saveTotalCoins(nextTotalCoins);
      setTotalCoins(nextTotalCoins);

      setSummary({
        lossReason,
        finalDistance: finalDist,
        bestDistance: newBest,
        isNewBest,
        topSpeedKmh: Math.round(s.topSpeedKmh),
        biomesCompleted: getCompletedBiomesCount(finalDist),
        offTrackSeconds: s.offTrackSeconds,
        coinsCollected: s.coins,
        totalCoins: nextTotalCoins,
        saucersEscaped: s.saucersEscaped,
      });
      setScreen('GAMEOVER');
    };

    let frameId = 0;
    let disposed = false;
    let lastTime = performance.now();

    function afterDraw(cb: () => void) {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync ? gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0) : null;
      gl.flush();
      const poll = () => {
        if (disposed) return;
        const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (sync && state === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    }

    const tick = () => {
      if (disposed) return;
      const now = performance.now();
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;

      const s = simRef.current;
      s.elapsed += dt;

      let activeSteerInput = 0;
      let currentSample = world.getRoadSample(s.carS);
      let displayMeters = Math.max(0, s.carS) / UNITS_PER_DISPLAY_METER;

      if (s.screen === 'START') {
        // Serene Slow Roads autopilot cruise behind the start screen
        const cruiseSpeedUnits = 24;
        s.carS += cruiseSpeedUnits * dt;
        world.updateAroundS(s.carS);
        currentSample = world.getRoadSample(s.carS);
        s.carX = currentSample.x;
        s.carY = world.getSurfaceHeightAt(s.carS, 0, currentSample) + 0.025;
        s.carZ = currentSample.z;
        s.carHeading = currentSample.heading;
        s.carPitch = Math.atan(currentSample.slope);
        s.carRoll = currentSample.bank;
        s.velocityKmh = cruiseSpeedUnits * 3.6;
        s.speedKmh = s.velocityKmh;
        displayMeters = Math.max(0, s.carS) / UNITS_PER_DISPLAY_METER;
      } else if (s.screen === 'PLAYING') {
        const maxCycleSpeed = getCycleMaxSpeedKmh(displayMeters);
        const proj = world.projectWorldToRoad(s.carX, s.carZ, s.carS);
        currentSample = proj.sample;
        s.carS = currentSample.s;
        const isOffRoad = Math.abs(proj.lateral) > ROAD_HALF_WIDTH;
        s.wasOutOfRange = isOffRoad;

        // Signed Speed, Braking & Reverse (same Down/S/Brake button brakes, then reverses when Reverse setting is enabled)
        const effectiveMaxSpeed = isOffRoad ? 115 : maxCycleSpeed;
        const maxReverseSpeed = isOffRoad ? -38 : -55;
        const wantsAccel = s.input.accelerate || (s.autoCruise && !s.input.brake);

        if (s.input.brake) {
          if (s.velocityKmh > 0.5) {
            s.velocityKmh = Math.max(0, s.velocityKmh - 210 * dt);
          } else if (s.reverseEnabled) {
            s.velocityKmh = Math.max(maxReverseSpeed, s.velocityKmh - 78 * dt);
          } else {
            s.velocityKmh = 0;
          }
        } else if (wantsAccel) {
          if (s.velocityKmh < 0) {
            s.velocityKmh = Math.min(effectiveMaxSpeed, s.velocityKmh + 225 * dt);
          } else {
            const target = s.autoCruise && !s.input.accelerate ? Math.min(118, effectiveMaxSpeed) : effectiveMaxSpeed;
            const accelRate = s.velocityKmh < 85 ? 72 : 48;
            if (s.velocityKmh < target) {
              s.velocityKmh = Math.min(target, s.velocityKmh + accelRate * dt);
            } else if (s.autoCruise && !s.input.accelerate && s.velocityKmh > target) {
              s.velocityKmh = Math.max(target, s.velocityKmh - 42 * dt);
            }
          }
        } else {
          if (s.velocityKmh > 0) {
            s.velocityKmh = Math.max(0, s.velocityKmh - 24 * dt);
          } else if (s.velocityKmh < 0) {
            s.velocityKmh = Math.min(0, s.velocityKmh + 44 * dt);
          }
        }

        if (isOffRoad && s.velocityKmh > 115) {
          s.velocityKmh = Math.max(115, s.velocityKmh - 75 * dt);
        }

        s.speedKmh = Math.abs(s.velocityKmh);
        const isReversing = s.velocityKmh < -0.5;
        if (s.velocityKmh > s.topSpeedKmh) {
          s.topSpeedKmh = s.velocityKmh;
        }

        const speedUnitsPerSec = s.speedKmh / 3.6;
        const signedSpeedUnits = s.velocityKmh / 3.6;
        const manualSteer = (s.input.right ? 1 : 0) - (s.input.left ? 1 : 0);
        activeSteerInput = manualSteer;

        // Long-press Left/Right steering Drift Engagement
        if (manualSteer !== 0 && s.velocityKmh >= 42) {
          if (manualSteer === s.steerHoldDir) {
            s.steerHoldTime += dt;
          } else {
            s.steerHoldDir = manualSteer;
            s.steerHoldTime = dt;
          }
        } else {
          if (s.driftIntensity > 0.55 && s.velocityKmh >= 42) {
            s.velocityKmh = Math.min(effectiveMaxSpeed, s.velocityKmh + 5.5);
          }
          s.steerHoldDir = 0;
          s.steerHoldTime = 0;
        }

        const targetDrift =
          s.steerHoldTime >= 0.28 && s.velocityKmh >= 42
            ? Math.min(1, (s.steerHoldTime - 0.28) / 0.34)
            : 0;
        s.driftIntensity = THREE.MathUtils.damp(
          s.driftIntensity,
          targetDrift,
          targetDrift > s.driftIntensity ? 6.5 : 8.5,
          dt
        );
        const targetSlip = s.driftIntensity * (s.steerHoldDir || 0) * 0.44;
        s.driftSlipAngle = THREE.MathUtils.damp(s.driftSlipAngle, targetSlip, 7.5, dt);

        if (s.driftIntensity > 0.35 && s.velocityKmh > 60) {
          s.velocityKmh = Math.max(42, s.velocityKmh - s.driftIntensity * 6.5 * dt);
        }

        // Gentle steering assist only when Slow Roads Auto-Cruise is toggled on and no manual steer is pressed
        if (s.autoCruise && manualSteer === 0 && !isReversing) {
          const lookSample = world.getRoadSample(s.carS + 18);
          const angleDiff = Math.atan2(
            Math.sin(lookSample.heading - s.carHeading),
            Math.cos(lookSample.heading - s.carHeading)
          );
          const lateralFix = THREE.MathUtils.clamp(-proj.lateral * 0.08, -0.5, 0.5);
          activeSteerInput = THREE.MathUtils.clamp(angleDiff * 2.4 + lateralFix, -0.85, 0.85);
        }

        // Steering turn rate scaled smoothly by speed, drift bite & reverse direction
        const speedRatio = Math.min(1, s.speedKmh / 75);
        const reverseTurnSign = isReversing ? -1 : 1;
        const driftTurnBoost = 1 + s.driftIntensity * 0.34;
        const turnRate = (0.34 + 0.68 * speedRatio) * (s.speedKmh > 0.8 ? 1.15 : 0) * driftTurnBoost;
        s.carHeading += activeSteerInput * reverseTurnSign * turnRate * dt;

        // Desert crosswind subtle nudge
        const biome = sampleBiomeAtMeters(displayMeters);
        const windDir = Math.sin(s.elapsed * 0.65);
        if (biome.windStrength > 0.05 && s.speedKmh > 15 && !s.autoCruise) {
          s.carHeading += windDir * 0.095 * biome.windStrength * speedRatio * dt;
        }

        // Advance world position along travel heading (incorporating drift slip angle)
        const travelHeading = s.carHeading - s.driftSlipAngle * 0.65;
        s.carX += Math.sin(travelHeading) * signedSpeedUnits * dt;
        s.carZ += -Math.cos(travelHeading) * signedSpeedUnits * dt;

        // Re-project to road for elevation, lateral clamp, and off-track checks
        const postProj = world.projectWorldToRoad(s.carX, s.carZ, s.carS);
        currentSample = postProj.sample;
        s.carS = currentSample.s;
        if (s.carS > s.maxDistanceS) {
          s.maxDistanceS = s.carS;
        }
        displayMeters = Math.max(0, s.maxDistanceS) / UNITS_PER_DISPLAY_METER;

        // Keep car inside sculpted terrain perimeter (±24m lateral)
        const maxLateral = 24;
        const clampedLat = THREE.MathUtils.clamp(postProj.lateral, -maxLateral, maxLateral);
        if (Math.abs(postProj.lateral) > maxLateral) {
          s.carX = currentSample.x + currentSample.rightX * clampedLat;
          s.carZ = currentSample.z + currentSample.rightZ * clampedLat;
          s.carHeading = THREE.MathUtils.lerp(s.carHeading, currentSample.heading, dt * 3.0);
        }

        // Exact road / off-road surface sampling & local terrain slope/roll to prevent underground clipping
        const relHeading = s.carHeading - currentSample.heading;
        const cosRel = Math.cos(relHeading);
        const sinRel = Math.sin(relHeading);
        const hCenter = world.getSurfaceHeightAt(s.carS, clampedLat, currentSample);
        const hFront = world.getSurfaceHeightAt(s.carS + cosRel * 1.9, clampedLat + sinRel * 1.9);
        const hBack = world.getSurfaceHeightAt(s.carS - cosRel * 1.9, clampedLat - sinRel * 1.9);
        const hRight = world.getSurfaceHeightAt(s.carS - sinRel * 1.0, clampedLat + cosRel * 1.0);
        const hLeft = world.getSurfaceHeightAt(s.carS + sinRel * 1.0, clampedLat - cosRel * 1.0);
        const groundY = Math.max(hCenter, (hFront + hBack) * 0.5, (hLeft + hRight) * 0.5);

        const targetPitch = Math.atan2(hFront - hBack, 3.8);
        const targetRoll = Math.atan2(hRight - hLeft, 2.0);
        s.carPitch = THREE.MathUtils.damp(s.carPitch, targetPitch, 18, dt);
        s.carRoll = THREE.MathUtils.damp(s.carRoll, targetRoll, 18, dt);

        world.updateAroundS(s.carS);
        world.updatePickups(s.elapsed);

        // Fuel consumption constraint (gentler drain; plentiful fuel cans every 50m)
        const deltaDisplayMeters = Math.max(0, (s.carS - s.prevCarS) / UNITS_PER_DISPLAY_METER);
        s.prevCarS = Math.max(s.prevCarS, s.carS);
        const throttleBurn = (wantsAccel || isReversing) && s.speedKmh > 2 ? 0.15 * dt : 0;
        s.fuel = Math.max(0, s.fuel - deltaDisplayMeters * 0.34 - throttleBurn);

        if (s.fuel <= 20 && !s.wasLowFuel) {
          s.wasLowFuel = true;
          audioRef.current?.playLowFuelBeep();
        } else if (s.fuel > 25) {
          s.wasLowFuel = false;
        }

        // Collect Fuel Cans & random road Coins
        const picked = world.collectNearbyPickups(s.carX, s.carZ);
        for (let i = 0; i < picked.length; i++) {
          if (picked[i] === 'fuel') {
            s.fuel = Math.min(100, s.fuel + 75);
            audioRef.current?.playRefuelSound();
            for (let k = 0; k < 8; k++) {
              dust.emit(
                s.carX + (Math.random() - 0.5) * 1.2,
                s.carY + 0.9,
                s.carZ + (Math.random() - 0.5) * 1.2,
                (Math.random() - 0.5) * 4,
                2.2 + Math.random() * 2.5,
                (Math.random() - 0.5) * 4,
                '#22C55E'
              );
            }
          } else {
            s.coins += 1;
            audioRef.current?.playCoinSound();
            for (let k = 0; k < 6; k++) {
              dust.emit(
                s.carX + (Math.random() - 0.5) * 1.0,
                s.carY + 0.95,
                s.carZ + (Math.random() - 0.5) * 1.0,
                (Math.random() - 0.5) * 3.5,
                2.0 + Math.random() * 2.2,
                (Math.random() - 0.5) * 3.5,
                '#FACC15'
              );
            }
          }
        }

        // 100m Biome Transition Chime
        const biomeSteps = Math.floor(displayMeters / 100);
        if (biomeSteps > s.lastBiomeChimeCount) {
          s.lastBiomeChimeCount = biomeSteps;
          audioRef.current?.playBiomeChime();
        }

        // High-speed on-road integrity recovery + off-track time tracking (NO off-road integrity drain!)
        const postOffRoad = Math.abs(postProj.lateral) > ROAD_HALF_WIDTH;
        if (postOffRoad) {
          s.offTrackSeconds += dt;
        } else if (s.speedKmh >= 140 && s.integrity < 100) {
          s.integrity = Math.min(100, s.integrity + 2.0 * dt);
        }

        // 3D Space Saucer Enemy Above the Road & Gravitational Pull Mechanics
        if (s.saucerRepelledTimer > 0) {
          s.saucerRepelledTimer = Math.max(0, s.saucerRepelledTimer - dt);
        }

        if (s.saucerState === 'hidden') {
          s.saucerPull = Math.max(0, s.saucerPull - 0.6 * dt);
          if (displayMeters > 12) {
            s.saucerCooldown -= dt;
            if (s.saucerCooldown <= 0) {
              s.saucerState = 'approaching';
              s.saucerApproach = 0;
              s.saucerPull = 0;
              s.saucerRepel = 0;
              s.saucerEntrySide = Math.random() < 0.5 ? -1 : 1;
              s.saucerBank = -s.saucerEntrySide * 0.55;
              s.saucerPitch = -0.45;
              s.saucerYaw = currentSample.heading + s.saucerEntrySide * 0.6;
              audioRef.current?.playSaucerAlert();
            }
          }
        } else if (s.saucerState === 'approaching') {
          s.saucerApproach = Math.min(1, s.saucerApproach + dt / 1.95);
          if (s.saucerApproach > 0.42) {
            s.saucerPull = Math.min(0.22, s.saucerPull + 0.2 * dt);
          }
          if (s.saucerApproach >= 1) {
            s.saucerState = 'pulling';
          }
        } else if (s.saucerState === 'pulling') {
          const onRoadDriving = !postOffRoad && s.speedKmh >= 30;
          if (onRoadDriving) {
            // Driving continuously on the road without going off-road repels the Space Saucer!
            const speedBonus = s.speedKmh >= 115 ? 0.05 : 0;
            s.saucerRepel = Math.min(1, s.saucerRepel + (0.19 + speedBonus) * dt);
            s.saucerPull = Math.max(0, s.saucerPull - 0.28 * dt);
            if (s.saucerRepel >= 1) {
              s.saucerState = 'leaving';
              s.saucerLeaveProgress = 0;
              s.saucerLeaveSide = -s.saucerEntrySide;
              s.saucersEscaped += 1;
              s.saucerRepelledTimer = 2.4;
              audioRef.current?.playSaucerRepelled();
            }
          } else {
            // Leaving the road (or stalling) resets continuous road streak and surges gravitational lift!
            s.saucerRepel = 0;
            const pullRate = postOffRoad ? 0.22 : 0.16;
            s.saucerPull = Math.min(1, s.saucerPull + pullRate * dt);
            s.shakeIntensity = Math.max(s.shakeIntensity, 0.08 + s.saucerPull * 0.16);
          }
        } else if (s.saucerState === 'leaving') {
          s.saucerPull = Math.max(0, s.saucerPull - 0.85 * dt);
          s.saucerLeaveProgress = Math.min(1, s.saucerLeaveProgress + dt / 1.85);
          if (s.saucerLeaveProgress >= 1) {
            s.saucerState = 'hidden';
            s.saucerCooldown = 10 + Math.random() * 5;
          }
        }

        // Apply gravitational upward lift to carY while clamping strictly above the terrain surface
        const liftHeight = Math.pow(s.saucerPull, 1.15) * 7.6;
        const minRideY = groundY + 0.025;
        if (liftHeight <= 0.02) {
          s.carY = Math.max(minRideY, THREE.MathUtils.damp(s.carY, minRideY, 38, dt));
        } else {
          s.carY = Math.max(minRideY, THREE.MathUtils.damp(s.carY, minRideY + liftHeight, 12, dt));
        }

        // Position & bank 3D Space Saucer dynamically (drastic swooping entry into the screen)
        const saucerSample = world.getRoadSample(s.carS + 8.2);
        let saucerTargetBank = 0;
        let saucerTargetPitch = 0;
        let saucerTargetYaw = saucerSample.heading;

        if (s.saucerState === 'approaching') {
          const t = s.saucerApproach;
          const comeIn = 1 - Math.pow(1 - t, 2.7);
          const diveEase = 1 - Math.pow(1 - t, 2.4);

          // Rocket in from +165m down the road, swooping low over the hood around t~0.7 before flaring to hover
          const dipCloser = t > 0.35 ? Math.sin(((t - 0.35) / 0.65) * Math.PI) * 4.8 : 0;
          const sOffset = THREE.MathUtils.lerp(165, 8.2, comeIn) - dipCloser;
          const farSample = world.getRoadSample(s.carS + sOffset);

          // Wide flank cut-in across the sky with slight centerline overshoot snap
          const flankSweep = s.saucerEntrySide * 86 * Math.pow(1 - t, 2.15);
          const crossOvershoot =
            t > 0.3 ? -s.saucerEntrySide * Math.sin(((t - 0.3) / 0.7) * Math.PI) * 9.5 : 0;
          const lat = flankSweep + crossOvershoot + postProj.lateral * 0.45 * comeIn;

          // Steep dive from +68m altitude down to a low +7.4m buzz before settling at +10.6m
          const lowBuzz = t > 0.28 ? Math.sin(((t - 0.28) / 0.72) * Math.PI) * 3.2 : 0;
          const heightAbove = THREE.MathUtils.lerp(68, 10.6, diveEase) - lowBuzz;

          s.saucerX = farSample.x + farSample.rightX * lat;
          s.saucerZ = farSample.z + farSample.rightZ * lat;
          s.saucerY = farSample.y + heightAbove;

          saucerTargetBank =
            -s.saucerEntrySide * Math.sin(Math.PI * Math.pow(t, 0.75)) * 0.74 +
            (t > 0.55 ? s.saucerEntrySide * Math.sin(((t - 0.55) / 0.45) * Math.PI) * 0.28 : 0);
          saucerTargetPitch =
            -0.46 * Math.max(0, 1 - t * 1.85) +
            (t > 0.45 ? 0.34 * Math.sin(((t - 0.45) / 0.55) * Math.PI) : 0);
          saucerTargetYaw = farSample.heading + s.saucerEntrySide * 0.62 * Math.pow(1 - t, 1.4);
        } else if (s.saucerState === 'pulling') {
          // Predatory figure-8 aerial weaving above the road, tightening as pull builds
          const weaveAmp = 4.2 * (1 - s.saucerPull * 0.68);
          const weaveLat = Math.sin(s.elapsed * 1.65) * weaveAmp;
          const stalkOffset = Math.cos(s.elapsed * 1.15) * 2.2 * (1 - s.saucerPull * 0.6);
          const hoverSample = world.getRoadSample(s.carS + 8.2 + stalkOffset);
          const lat = THREE.MathUtils.lerp(postProj.lateral * 0.55, postProj.lateral * 0.92, s.saucerPull) + weaveLat;

          s.saucerX = hoverSample.x + hoverSample.rightX * lat;
          s.saucerZ = hoverSample.z + hoverSample.rightZ * lat;
          s.saucerY = hoverSample.y + 10.6 - s.saucerPull * 1.1 + Math.sin(s.elapsed * 2.4) * 0.42;

          saucerTargetBank = -Math.cos(s.elapsed * 1.65) * 0.28 * (1 - s.saucerPull * 0.55);
          saucerTargetPitch = Math.sin(s.elapsed * 1.15) * 0.14;
          saucerTargetYaw = hoverSample.heading + Math.cos(s.elapsed * 1.65) * 0.15;
        } else if (s.saucerState === 'leaving') {
          const lp = s.saucerLeaveProgress;
          const outEase = lp * lp;
          const awaySample = world.getRoadSample(s.carS + 8.2 + lp * 138);
          const lat = postProj.lateral * 0.45 + s.saucerLeaveSide * outEase * 122;
          s.saucerX = awaySample.x + awaySample.rightX * lat;
          s.saucerZ = awaySample.z + awaySample.rightZ * lat;
          s.saucerY = awaySample.y + 10.6 + outEase * 86;

          saucerTargetBank = s.saucerLeaveSide * Math.min(0.82, lp * 2.4);
          saucerTargetPitch = 0.52 * Math.min(1, lp * 2.1);
          saucerTargetYaw = awaySample.heading - s.saucerLeaveSide * 0.72 * lp;
        }

        s.saucerBank = THREE.MathUtils.damp(s.saucerBank, saucerTargetBank, 9, dt);
        s.saucerPitch = THREE.MathUtils.damp(s.saucerPitch, saucerTargetPitch, 9, dt);
        s.saucerYaw = THREE.MathUtils.damp(s.saucerYaw, saucerTargetYaw, 9, dt);

        // Solid Obstacle Collision Checks (only when near the ground)
        if (s.hitFlashTimer > 0) {
          s.hitFlashTimer = Math.max(0, s.hitFlashTimer - dt);
        }
        if (liftHeight < 1.8) {
          const obstacles = world.getActiveObstacles(s.carX, s.carZ);
          for (let i = 0; i < obstacles.length; i++) {
            const obs = obstacles[i];
            if (obs.hitCooldown > 0) {
              obs.hitCooldown = Math.max(0, obs.hitCooldown - dt);
              continue;
            }
            const dx = s.carX - obs.x;
            const dz = s.carZ - obs.z;
            const hitDist = 1.25 + obs.radius;
            if (dx * dx + dz * dz < hitDist * hitDist) {
              obs.hitCooldown = 0.7;
              s.integrity = Math.max(0, s.integrity - 22);
              s.speedKmh = Math.max(18, s.speedKmh * 0.56);
              s.shakeIntensity = 0.38;
              s.hitFlashTimer = 0.45;
              const pushSign = postProj.lateral >= 0 ? -1 : 1;
              s.carX += currentSample.rightX * pushSign * 2.2;
              s.carZ += currentSample.rightZ * pushSign * 2.2;
              audioRef.current?.playCollisionThud();
              for (let k = 0; k < 10; k++) {
                dust.emit(
                  s.carX + (Math.random() - 0.5) * 1.4,
                  s.carY + 0.6,
                  s.carZ + (Math.random() - 0.5) * 1.4,
                  (Math.random() - 0.5) * 6,
                  2 + Math.random() * 4,
                  (Math.random() - 0.5) * 6,
                  '#FBBF24'
                );
              }
              break;
            }
          }
        }

        // Dust / Drift Tire Smoke / Tractor Beam Particle Emission
        const isHardBraking = s.input.brake && s.velocityKmh > 35 && liftHeight < 0.5;
        const isDriftingNow = s.driftIntensity > 0.25 && liftHeight < 0.5;
        if ((postOffRoad && s.speedKmh > 12 && liftHeight < 0.5) || isHardBraking || isDriftingNow || s.saucerPull > 0.12) {
          s.dustTimer += dt * (s.saucerPull > 0.12 ? 28 : isDriftingNow ? 42 : postOffRoad ? 34 : 24);
          const dustCol = s.saucerPull > 0.12 ? '#67E8F9' : postOffRoad ? biome.dustColor : '#E2E8F0';
          while (s.dustTimer >= 1) {
            s.dustTimer -= 1;
            const side = Math.random() < 0.5 ? -0.9 : 0.9;
            const visualHeading = s.carHeading + s.driftSlipAngle * 0.35;
            const rx = Math.cos(visualHeading) * side - Math.sin(visualHeading) * 1.5;
            const rz = Math.sin(visualHeading) * side + Math.cos(visualHeading) * 1.5;
            dust.emit(
              s.carX + rx,
              s.carY + 0.25,
              s.carZ + rz,
              (Math.random() - 0.5) * (isDriftingNow ? 2.8 : 1.8),
              s.saucerPull > 0.12 ? 2.4 + Math.random() * 2.4 : 0.7 + Math.random() * 1.1,
              (Math.random() - 0.5) * (isDriftingNow ? 2.8 : 1.8),
              dustCol
            );
          }
        }

        s.shakeIntensity = Math.max(0, s.shakeIntensity - dt * 0.9);
        const beamAudioLevel =
          s.saucerState === 'pulling'
            ? 0.25 + s.saucerPull * 0.75
            : s.saucerState === 'approaching'
            ? s.saucerApproach * 0.2
            : 0;
        audioRef.current?.updateTelemetry(
          s.speedKmh,
          postOffRoad && liftHeight < 0.5,
          wantsAccel,
          beamAudioLevel,
          liftHeight < 0.5 ? s.driftIntensity : 0,
          isReversing
        );

        // HUD updates (~20 Hz)
        s.hudTimer += dt;
        const upcomingCurve = world.getUpcomingCurveWarning(s.carS, speedUnitsPerSec);

        if (s.saucerPull >= 1 || s.integrity <= 0 || s.fuel <= 0) {
          const lossReason =
            s.saucerPull >= 1 ? 'abducted' : s.fuel <= 0 ? 'fuel' : 'integrity';
          setHud({
            distanceMeters: Math.floor(displayMeters),
            speedKmh: s.speedKmh,
            integrity: s.integrity,
            fuel: s.fuel,
            coins: s.coins,
            biomeName: biome.current.name,
            biomeId: biome.current.id,
            lap: getLapAtMeters(displayMeters),
            isOffRoad: postOffRoad,
            isReversing,
            isDrifting: isDriftingNow,
            reverseEnabled: s.reverseEnabled,
            saucerState: s.saucerState,
            saucerPullPct: Math.round(s.saucerPull * 100),
            saucerRepelPct: Math.round(s.saucerRepel * 100),
            saucersEscaped: s.saucersEscaped,
            saucerRepelledNotice: s.saucerRepelledTimer > 0,
            upcomingCurve,
            windDirection: biome.windStrength > 0.1 ? windDir : 0,
          });
          finishRun(lossReason);
        } else if (s.hudTimer >= 0.05) {
          s.hudTimer = 0;
          setHud({
            distanceMeters: Math.floor(displayMeters),
            speedKmh: s.speedKmh,
            integrity: s.integrity,
            fuel: s.fuel,
            coins: s.coins,
            biomeName: biome.current.name,
            biomeId: biome.current.id,
            lap: getLapAtMeters(displayMeters),
            isOffRoad: postOffRoad,
            isReversing,
            isDrifting: isDriftingNow,
            reverseEnabled: s.reverseEnabled,
            saucerState: s.saucerState,
            saucerPullPct: Math.round(s.saucerPull * 100),
            saucerRepelPct: Math.round(s.saucerRepel * 100),
            saucersEscaped: s.saucersEscaped,
            saucerRepelledNotice: s.saucerRepelledTimer > 0,
            upcomingCurve,
            windDirection: biome.windStrength > 0.1 ? windDir : 0,
          });
        }
      } else {
        world.updatePickups(s.elapsed);
      }

      // Update Car Transform, Drift Yaw Slip, Zero-G Tilt & Saucer Visuals
      const biome = sampleBiomeAtMeters(displayMeters);
      car.root.position.set(s.carX, s.carY, s.carZ);
      car.root.rotation.order = 'YXZ';
      car.root.rotation.y = -(s.carHeading + s.driftSlipAngle * 0.35);
      const pullWobble = s.saucerPull > 0.05 ? Math.sin(s.elapsed * 5.2) * 0.14 * s.saucerPull : 0;
      const pullPitch = s.saucerPull * 0.16;
      car.root.rotation.x = s.carPitch + pullPitch;
      car.root.rotation.z = s.carRoll + pullWobble;

      const saucerVisible = s.screen === 'PLAYING' && s.saucerState !== 'hidden';
      saucer.root.visible = saucerVisible;
      if (saucerVisible) {
        saucer.root.position.set(s.saucerX, s.saucerY, s.saucerZ);
        const beamStrength =
          s.saucerState === 'pulling'
            ? 0.45 + s.saucerPull * 0.55
            : s.saucerState === 'approaching'
            ? s.saucerApproach * 0.4
            : Math.max(0, 1 - s.saucerLeaveProgress * 2.5) * 0.4;
        const beamLen = Math.max(4, s.saucerY - currentSample.y);
        const isSurging = s.saucerState === 'pulling' && (s.wasOutOfRange || s.speedKmh < 30);
        saucer.updateVisuals(
          s.elapsed,
          dt,
          beamStrength,
          beamLen,
          isSurging,
          s.saucerBank,
          s.saucerPitch,
          s.saucerYaw
        );
      }

      const isReversingVisual = s.screen === 'PLAYING' && s.velocityKmh < -0.5;
      car.updateVisuals(
        s.velocityKmh / 3.6,
        activeSteerInput,
        s.screen === 'PLAYING' && s.input.brake && s.velocityKmh > 0.5,
        s.screen === 'PLAYING' && (s.input.accelerate || s.autoCruise) && !isReversingVisual,
        isReversingVisual,
        s.screen === 'PLAYING' ? s.driftIntensity : 0,
        biome.sunsetFactor,
        s.hitFlashTimer,
        dt
      );
      dust.update(dt);

      // Update Camera Choreography (Chase, Hood, Cockpit, Scenic — framing Space Saucer overhead when active!)
      _forwardVec.set(Math.sin(s.carHeading), 0, -Math.cos(s.carHeading));
      _rightVec.set(Math.cos(s.carHeading), 0, Math.sin(s.carHeading));

      const mode = s.screen === 'START' ? 'chase' : s.cameraMode;
      const saucerCamActive = s.screen === 'PLAYING' && (s.saucerState === 'approaching' || s.saucerState === 'pulling');
      if (mode === 'hood') {
        _camTargetPos
          .copy(car.root.position)
          .addScaledVector(_forwardVec, -0.35)
          .setY(s.carY + 1.28);
        _camLookTarget
          .copy(car.root.position)
          .addScaledVector(_forwardVec, 26)
          .setY(s.carY + currentSample.slope * 26 + (saucerCamActive ? 3.2 : 0.9));
        s.camPos.copy(_camTargetPos);
        s.camLook.lerp(_camLookTarget, Math.min(1, dt * 16));
      } else if (mode === 'cockpit') {
        _camTargetPos
          .copy(car.root.position)
          .addScaledVector(_rightVec, -0.32)
          .addScaledVector(_forwardVec, 0.12)
          .setY(s.carY + 1.15);
        _camLookTarget
          .copy(car.root.position)
          .addScaledVector(_forwardVec, 24)
          .setY(s.carY + currentSample.slope * 24 + (saucerCamActive ? 2.6 : 1.0));
        s.camPos.copy(_camTargetPos);
        s.camLook.lerp(_camLookTarget, Math.min(1, dt * 16));
      } else if (mode === 'scenic') {
        _camTargetPos
          .copy(car.root.position)
          .addScaledVector(_forwardVec, saucerCamActive ? -13.5 : -11.5)
          .addScaledVector(_rightVec, 4.0)
          .setY(s.carY + 4.4);
        _camLookTarget
          .copy(car.root.position)
          .addScaledVector(_forwardVec, 14)
          .setY(s.carY + (saucerCamActive ? 3.6 : 1.0));
        s.camPos.x = THREE.MathUtils.damp(s.camPos.x, _camTargetPos.x, 5.5, dt);
        s.camPos.y = THREE.MathUtils.damp(s.camPos.y, _camTargetPos.y, 5.5, dt);
        s.camPos.z = THREE.MathUtils.damp(s.camPos.z, _camTargetPos.z, 5.5, dt);
        s.camLook.lerp(_camLookTarget, Math.min(1, dt * 8));
      } else {
        // Default Chase Cam (pulls slightly back and tilts slightly up to frame the Space Saucer above you)
        _camTargetPos
          .copy(car.root.position)
          .addScaledVector(_forwardVec, saucerCamActive ? -8.9 : -6.8)
          .setY(s.carY + (saucerCamActive ? 2.3 : 2.75));
        _camLookTarget
          .copy(car.root.position)
          .addScaledVector(_forwardVec, 14)
          .setY(s.carY + (saucerCamActive ? 3.45 + s.saucerPull * 1.1 : 1.05) + currentSample.slope * 10);
        s.camPos.x = THREE.MathUtils.damp(s.camPos.x, _camTargetPos.x, 9, dt);
        s.camPos.y = THREE.MathUtils.damp(s.camPos.y, _camTargetPos.y, 8, dt);
        s.camPos.z = THREE.MathUtils.damp(s.camPos.z, _camTargetPos.z, 9, dt);
        s.camLook.lerp(_camLookTarget, Math.min(1, dt * 12));
      }

      // Ensure camera itself never dips beneath surrounding terrain hills
      if (mode === 'chase' || mode === 'scenic') {
        const camGroundY = world.getGroundHeightAtWorld(s.camPos.x, s.camPos.z, s.carS);
        if (s.camPos.y < camGroundY + 1.45) {
          s.camPos.y = camGroundY + 1.45;
        }
      }

      // Subtle dynamic FOV widening at high speeds + extra vertical headroom when saucer looms overhead
      const targetFov =
        (mode === 'cockpit' ? 68 : 60 + Math.min(14, (s.speedKmh / 180) * 14)) +
        (saucerCamActive ? 6 : 0);
      if (Math.abs(camera.fov - targetFov) > 0.05) {
        camera.fov = THREE.MathUtils.damp(camera.fov, targetFov, 6, dt);
        camera.updateProjectionMatrix();
      }

      camera.position.copy(s.camPos);
      if (s.shakeIntensity > 0.01 && s.screen === 'PLAYING') {
        camera.position.x += (Math.random() - 0.5) * s.shakeIntensity;
        camera.position.y += (Math.random() - 0.5) * s.shakeIntensity;
      }
      camera.lookAt(s.camLook);

      // Update Atmosphere, Sun, Fog & Sky Dome
      const elevRad = THREE.MathUtils.degToRad(biome.sunElevation);
      _sunDir.set(0.32, Math.sin(elevRad), -Math.cos(elevRad)).normalize();

      sunLight.position.copy(car.root.position).addScaledVector(_sunDir, 65);
      sunLight.target.position.copy(car.root.position);
      sunLight.color.copy(biome.sunColor);
      hemiLight.color.copy(biome.skyHorizon);
      hemiLight.groundColor.copy(biome.terrainSecondary);
      const expFog = scene.fog as THREE.FogExp2;
      expFog.color.copy(biome.fogColor);
      expFog.density = biome.fogDensity;

      skyDome.update(
        camera.position,
        biome.skyTop,
        biome.skyHorizon,
        biome.sunColor,
        _sunDir,
        s.elapsed,
        biome.cloudDensity,
        biome.starVisibility
      );

      renderer.render(scene, camera);

      if (isSoftwareGl) {
        afterDraw(tick);
      } else {
        frameId = requestAnimationFrame(tick);
      }
    };

    if (isSoftwareGl) {
      frameId = requestAnimationFrame(tick);
    } else {
      frameId = requestAnimationFrame(tick);
    }

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      window.removeEventListener('resize', onResize);
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
      renderer.domElement.removeEventListener('webglcontextrestored', onContextRestored);

      car.dispose();
      saucer.dispose();
      dust.dispose();
      world.dispose();
      skyDome.dispose();
      envTex.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
      audioRef.current?.stopAll();
    };
  }, []);

  const integrityPct = Math.max(0, Math.min(100, Math.round(hud.integrity)));
  const fuelPct = Math.max(0, Math.min(100, Math.round(hud.fuel)));
  const maxSpeedForLap = getCycleMaxSpeedKmh(hud.distanceMeters);
  const integrityStatus =
    integrityPct <= 25 ? 'Critical' : integrityPct <= 55 ? 'Caution' : 'Stable';
  const integrityBarColor =
    integrityPct <= 25
      ? 'bg-red-500'
      : integrityPct <= 55
      ? 'bg-amber-400'
      : 'bg-emerald-400';
  const fuelStatus = fuelPct <= 20 ? 'Low' : fuelPct <= 45 ? 'Mid' : 'Full';
  const fuelBarColor =
    fuelPct <= 20 ? 'bg-red-500' : fuelPct <= 45 ? 'bg-amber-400' : 'bg-sky-400';

  return (
    <main className="relative w-screen h-dvh bg-slate-950 overflow-hidden select-none">
      {/* Isolated Full-Screen WebGL 3D Viewport */}
      <div ref={mountRef} className="absolute inset-0 w-full h-full" />

      {contextLost && (
        <div className="absolute inset-0 z-50 bg-slate-950/90 flex items-center justify-center p-6 text-center">
          <div className="text-slate-200 text-base font-medium">
            Restoring 3D graphics context...
          </div>
        </div>
      )}

      {/* Subtle Cyan Tractor Beam Vignette when Saucer is Pulling */}
      {screen === 'PLAYING' && hud.saucerState === 'pulling' && hud.saucerPullPct > 5 && (
        <div
          className="pointer-events-none absolute inset-0 z-10"
          style={{
            boxShadow: `inset 0 0 ${42 + hud.saucerPullPct * 0.4}px rgba(34, 211, 238, ${
              0.08 + (hud.saucerPullPct / 100) * 0.18
            })`,
          }}
        />
      )}

      {/* PLAYING HUD OVERLAY */}
      {screen === 'PLAYING' && (
        <div className="pointer-events-none absolute inset-0 z-20 flex flex-col justify-between p-3 sm:p-5">
          {/* Top Row: Left Distance/Biome/Coins/Curve Warning | Right Integrity + Fuel + Mute */}
          <div className="flex items-start justify-between gap-4">
            <div className="flex flex-col items-start gap-2">
              <div className="bg-slate-950/80 border border-white/12 rounded-xl px-4 py-2.5 shadow-lg">
                <div className="flex items-baseline gap-3">
                  <div className="font-telemetry text-2xl sm:text-3xl font-bold leading-none text-white tracking-tight">
                    {hud.distanceMeters.toLocaleString()}m
                  </div>
                  <div className="flex items-center gap-1 text-xs sm:text-sm font-semibold text-amber-300 font-telemetry">
                    <Coins className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                    <span>{hud.coins}</span>
                  </div>
                </div>
                <div className="mt-1 flex items-center gap-1.5 text-xs sm:text-sm font-medium text-slate-300">
                  <span>{hud.biomeName}</span>
                  <span aria-hidden="true" className="text-slate-500">
                    ·
                  </span>
                  <span className="font-telemetry text-amber-300">Lap {hud.lap}</span>
                </div>
              </div>

              {/* 1.5s Curve Warning Sign */}
              {hud.upcomingCurve && (
                <div className="flex items-center gap-2 bg-amber-400 text-slate-950 px-3 py-1.5 rounded-lg font-bold text-xs sm:text-sm shadow-lg">
                  {hud.upcomingCurve.direction === 'left' ? (
                    <CornerUpLeft className="w-4 h-4 shrink-0" />
                  ) : (
                    <CornerUpRight className="w-4 h-4 shrink-0" />
                  )}
                  <span className="whitespace-nowrap">
                    {hud.upcomingCurve.direction === 'left' ? 'Curve Left Ahead' : 'Curve Right Ahead'}
                  </span>
                </div>
              )}
            </div>

            <div className="flex items-start gap-2.5">
              <div className="bg-slate-950/80 border border-white/12 rounded-xl px-3.5 py-2.5 shadow-lg min-w-[165px] sm:min-w-[198px] space-y-2.5">
                {/* Integrity Bar */}
                <div>
                  <div className="flex items-center justify-between text-xs font-semibold text-slate-200 mb-1">
                    <span>Integrity · {integrityStatus}</span>
                    <span className="font-telemetry text-white">{integrityPct}%</span>
                  </div>
                  <div
                    className="w-full h-2 bg-slate-800 rounded-full overflow-hidden"
                    role="progressbar"
                    aria-valuenow={integrityPct}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-label="Car Integrity"
                  >
                    <div
                      className={`h-full transition-[width] duration-100 ${integrityBarColor}`}
                      style={{ width: `${integrityPct}%` }}
                    />
                  </div>
                </div>

                {/* Fuel Bar */}
                <div className="pt-2 border-t border-white/10">
                  <div className="flex items-center justify-between text-xs font-semibold text-slate-200 mb-1">
                    <span className="inline-flex items-center gap-1">
                      <Fuel className={`w-3.5 h-3.5 ${fuelPct <= 20 ? 'text-red-400' : 'text-sky-400'}`} />
                      <span>Fuel · {fuelStatus}</span>
                    </span>
                    <span className="font-telemetry text-white">{fuelPct}%</span>
                  </div>
                  <div
                    className="w-full h-2 bg-slate-800 rounded-full overflow-hidden"
                    role="progressbar"
                    aria-valuenow={fuelPct}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-label="Fuel Level"
                  >
                    <div
                      className={`h-full transition-[width] duration-100 ${fuelBarColor}`}
                      style={{ width: `${fuelPct}%` }}
                    />
                  </div>
                </div>
              </div>

              <button
                type="button"
                onClick={toggleMute}
                aria-label={muted ? 'Unmute audio' : 'Mute audio'}
                title={muted ? 'Unmute (M)' : 'Mute (M)'}
                className="pointer-events-auto h-11 px-3 rounded-xl bg-slate-950/80 border border-white/12 text-slate-100 hover:bg-slate-800/90 transition-colors flex items-center gap-1.5 text-xs font-semibold shadow-lg whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-amber-400"
              >
                {muted ? (
                  <VolumeX className="w-4 h-4 text-red-400" />
                ) : (
                  <Volume2 className="w-4 h-4 text-emerald-400" />
                )}
                <span className="hidden sm:inline">{muted ? 'Muted' : 'Mute'}</span>
              </button>
            </div>
          </div>

          {/* Top-Center Enemy Above You Warning & Tractor Pull / Escape Bars */}
          {(hud.saucerState === 'approaching' || hud.saucerState === 'pulling') && (
            <div className="self-center mt-2 w-full max-w-sm bg-slate-950/85 border border-cyan-400/50 rounded-xl px-4 py-2.5 shadow-2xl">
              <div className="flex items-center justify-between gap-2 text-xs font-bold tracking-wide uppercase text-cyan-300">
                <span className="inline-flex items-center gap-1.5">
                  <AlertTriangle className="w-4 h-4 text-cyan-400 shrink-0" />
                  <span>
                    {hud.isOffRoad
                      ? 'Enemy Saucer Pulling! Return to Road'
                      : 'Enemy Saucer Above · Stay on Road'}
                  </span>
                </span>
                <span className="font-telemetry text-white">{hud.saucerPullPct}%</span>
              </div>

              <div className="mt-2 grid grid-cols-2 gap-3">
                <div>
                  <div className="flex items-center justify-between text-[11px] font-medium text-slate-300 mb-1">
                    <span>Gravity Pull</span>
                    <span className="font-telemetry text-cyan-300">{hud.saucerPullPct}%</span>
                  </div>
                  <div className="w-full h-1.5 bg-slate-800 rounded-full overflow-hidden">
                    <div
                      className={`h-full transition-[width] duration-75 ${
                        hud.saucerPullPct >= 65 ? 'bg-rose-500' : 'bg-cyan-400'
                      }`}
                      style={{ width: `${hud.saucerPullPct}%` }}
                    />
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between text-[11px] font-medium text-slate-300 mb-1">
                    <span>Road Escape</span>
                    <span className="font-telemetry text-emerald-300">{hud.saucerRepelPct}%</span>
                  </div>
                  <div className="w-full h-1.5 bg-slate-800 rounded-full overflow-hidden">
                    <div
                      className="h-full transition-[width] duration-75 bg-emerald-400"
                      style={{ width: `${hud.saucerRepelPct}%` }}
                    />
                  </div>
                </div>
              </div>
            </div>
          )}

          {hud.saucerRepelledNotice && hud.saucerState !== 'pulling' && hud.saucerState !== 'approaching' && (
            <div className="self-center mt-2 bg-emerald-600/90 border border-emerald-200 text-white px-4 py-1.5 rounded-xl shadow-lg text-xs sm:text-sm font-bold tracking-wider uppercase whitespace-nowrap">
              Space Saucer Driven Away!
            </div>
          )}

          {/* Center Conditional Warning: LOW FUEL */}
          {fuelPct <= 20 && (
            <div className="self-center my-auto flex items-center gap-2 bg-amber-500/95 border-2 border-amber-200 text-slate-950 px-4 py-2 rounded-xl shadow-2xl animate-out-of-range">
              <Fuel className="w-5 h-5 shrink-0" />
              <span className="text-sm sm:text-lg font-extrabold tracking-wider uppercase whitespace-nowrap">
                LOW FUEL · GRAB A FUEL CAN AHEAD
              </span>
            </div>
          )}

          {/* Bottom Row: Left Touch Steering | Right Touch Pedals */}
          <div className="flex items-end justify-between gap-4 mt-auto">
            <TouchControls
              activeInput={activeInputUI}
              onControlChange={handleControlChange}
              reverseEnabled={reverseEnabled}
              isReversing={hud.isReversing}
            />
          </div>
        </div>
      )}

      {/* Speedometer anchored above Gas/Brake pedals on bottom-right */}
      {screen === 'PLAYING' && (
        <div className="pointer-events-none absolute right-3 sm:right-5 bottom-[92px] sm:bottom-[104px] z-20">
          <Speedometer
            speedKmh={hud.speedKmh}
            maxSpeedKmh={maxSpeedForLap}
            isReversing={hud.isReversing}
            isDrifting={hud.isDrifting}
          />
        </div>
      )}

      {/* Slow Roads Collapsible Bottom-Center Dock */}
      {screen === 'PLAYING' && (
        <div
          className={`pointer-events-auto absolute left-1/2 -translate-x-1/2 bottom-3 sm:bottom-5 z-30 flex flex-col items-center transition-transform duration-200 ${
            dockCollapsed ? 'translate-y-[calc(100%-26px)]' : 'translate-y-0'
          }`}
        >
          <button
            type="button"
            onClick={() => setDockCollapsed((v) => !v)}
            className="px-3 py-1 rounded-t-lg bg-slate-950/85 border border-b-0 border-white/12 text-[11px] font-medium text-slate-300 hover:text-white flex items-center gap-1 cursor-pointer whitespace-nowrap"
            title="Toggle HUD Dock (H)"
          >
            {dockCollapsed ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
            <span>{dockCollapsed ? 'Show Controls' : 'Hide Controls'}</span>
          </button>

          <div className="hidden md:flex items-center gap-3 bg-slate-950/88 border border-white/12 rounded-xl px-3 py-2 shadow-xl">
            <div className="flex items-center gap-1 pr-2 border-r border-white/10">
              <Camera className="w-3.5 h-3.5 text-slate-400 mr-1" />
              {CAMERA_MODES.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => selectCamera(m.id)}
                  className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    cameraMode === m.id
                      ? 'bg-white text-slate-950'
                      : 'text-slate-300 hover:text-white hover:bg-white/10'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={toggleAutoCruise}
              title="Toggle Auto-Cruise (F)"
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                autoCruise
                  ? 'bg-emerald-500 text-slate-950'
                  : 'text-slate-300 hover:text-white hover:bg-white/10'
              }`}
            >
              <Navigation className="w-3.5 h-3.5" />
              <span>Cruise</span>
            </button>

            <button
              type="button"
              onClick={toggleReverseEnabled}
              title="Toggle Reverse on Brake / S Key (V)"
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                reverseEnabled
                  ? 'bg-sky-500 text-slate-950'
                  : 'text-slate-300 hover:text-white hover:bg-white/10'
              }`}
            >
              <ChevronDown className="w-3.5 h-3.5" />
              <span>Reverse</span>
            </button>

            <button
              type="button"
              onClick={resetCarToRoad}
              title="Recover to Road (R)"
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold text-slate-300 hover:text-white hover:bg-white/10 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reset</span>
            </button>
          </div>

          {/* Compact Mobile Dock */}
          <div className="flex md:hidden items-center gap-2 bg-slate-950/88 border border-white/12 rounded-xl px-2.5 py-1.5 shadow-xl">
            <button
              type="button"
              onClick={cycleCamera}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-semibold text-slate-100 bg-white/10 whitespace-nowrap"
            >
              <Camera className="w-3.5 h-3.5" />
              <span>{CAMERA_MODES.find((m) => m.id === cameraMode)?.label}</span>
            </button>
            <button
              type="button"
              onClick={toggleAutoCruise}
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-semibold whitespace-nowrap ${
                autoCruise ? 'bg-emerald-500 text-slate-950' : 'text-slate-300 bg-white/5'
              }`}
            >
              <Navigation className="w-3.5 h-3.5" />
              <span>Cruise</span>
            </button>
            <button
              type="button"
              onClick={toggleReverseEnabled}
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-semibold whitespace-nowrap ${
                reverseEnabled ? 'bg-sky-500 text-slate-950' : 'text-slate-300 bg-white/5'
              }`}
            >
              <ChevronDown className="w-3.5 h-3.5" />
              <span>Rev</span>
            </button>
          </div>
        </div>
      )}

      {/* START SCREEN */}
      {screen === 'START' && (
        <div className="absolute inset-0 z-30 bg-slate-950/45 flex flex-col items-center justify-center p-6 text-center">
          <div className="max-w-lg w-full bg-slate-950/88 border border-white/14 rounded-2xl p-6 sm:p-8 shadow-2xl">
            <h1 className="text-4xl sm:text-5xl font-extrabold tracking-tight text-white">
              Horizon Drive
            </h1>
            <p className="mt-3 text-base sm:text-lg text-slate-200 font-medium">
              Drive endlessly through cycling scenic routes while staying on the road
            </p>
            <p className="mt-2 text-sm text-slate-400">
              Arrow keys or WASD to steer, drift (hold) &amp; brake/reverse · V Reverse · C Camera · F Cruise · R Recover
            </p>

            <div className="mt-6 pt-5 border-t border-white/10 flex items-center justify-center gap-4 text-sm text-slate-300">
              <div className="flex items-center gap-2">
                <span>Best Distance</span>
                <span aria-hidden="true" className="text-slate-600">
                  ·
                </span>
                <span className="font-telemetry text-lg font-bold text-amber-400">
                  {bestDistance.toLocaleString()}m
                </span>
              </div>
              <span aria-hidden="true" className="text-slate-600">
                /
              </span>
              <div className="flex items-center gap-1.5">
                <Coins className="w-4 h-4 text-amber-400" />
                <span className="font-telemetry text-lg font-bold text-amber-300">
                  {totalCoins.toLocaleString()}
                </span>
              </div>
            </div>

            <div className="mt-6 flex items-center justify-center gap-3">
              <button
                type="button"
                onClick={startGame}
                className="inline-flex items-center justify-center gap-2 px-8 py-3.5 rounded-xl bg-red-600 hover:bg-red-500 active:scale-[0.98] text-white font-bold text-lg shadow-lg transition-all cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-amber-400"
              >
                <Play className="w-5 h-5 fill-current" />
                <span>Start</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* END SCREEN */}
      {screen === 'GAMEOVER' && summary && (
        <div className="absolute inset-0 z-30 bg-slate-950/65 flex flex-col items-center justify-center p-5 text-center">
          <div className="max-w-md w-full bg-slate-950/92 border border-white/14 rounded-2xl p-6 sm:p-7 shadow-2xl">
            <h2 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-red-400 text-balance">
              {summary.lossReason === 'abducted'
                ? 'Captured! Abducted by the Space Saucer.'
                : summary.lossReason === 'fuel'
                ? 'Out of Fuel! Tank Ran Dry.'
                : 'Car Disabled! Too Many Collisions.'}
            </h2>

            <div className="mt-5 pt-4 border-t border-white/10 grid grid-cols-2 gap-x-6 gap-y-4 text-left">
              <div>
                <div className="text-xs text-slate-400">Final Distance</div>
                <div className="font-telemetry text-2xl font-bold text-white mt-0.5">
                  {summary.finalDistance.toLocaleString()}m
                </div>
              </div>

              <div>
                <div className="text-xs text-slate-400 flex items-center justify-between gap-2">
                  <span>Best Distance</span>
                  {summary.isNewBest && (
                    <span className="text-amber-400 font-semibold">New Best</span>
                  )}
                </div>
                <div className="font-telemetry text-2xl font-bold text-amber-400 mt-0.5">
                  {summary.bestDistance.toLocaleString()}m
                </div>
              </div>

              <div>
                <div className="text-xs text-slate-400">Top Speed Reached</div>
                <div className="font-telemetry text-xl font-bold text-slate-100 mt-0.5">
                  {summary.topSpeedKmh} km/h
                </div>
              </div>

              <div>
                <div className="text-xs text-slate-400">Biomes Completed</div>
                <div className="font-telemetry text-xl font-bold text-slate-100 mt-0.5">
                  {summary.biomesCompleted}
                </div>
              </div>

              <div>
                <div className="text-xs text-slate-400">Coins Collected</div>
                <div className="font-telemetry text-xl font-bold text-amber-300 mt-0.5 flex items-center gap-1.5">
                  <Coins className="w-4 h-4 text-amber-400" />
                  <span>{summary.coinsCollected}</span>
                </div>
              </div>

              <div>
                <div className="text-xs text-slate-400">Total Time Off-Track</div>
                <div className="font-telemetry text-xl font-bold text-slate-100 mt-0.5">
                  {summary.offTrackSeconds.toFixed(1)}s
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={startGame}
              className="mt-6 w-full inline-flex items-center justify-center gap-2 px-6 py-3.5 rounded-xl bg-red-600 hover:bg-red-500 active:scale-[0.98] text-white font-bold text-base shadow-lg transition-all cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-amber-400"
            >
              <RotateCcw className="w-5 h-5" />
              <span>Play again</span>
            </button>
          </div>
        </div>
      )}
    </main>
  );
}
