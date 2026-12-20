export type GameScreenState = 'START' | 'PLAYING' | 'GAMEOVER';

export type BiomeId = 'beach' | 'plains' | 'mountains' | 'desert' | 'sunset';

export type CameraMode = 'chase' | 'hood' | 'cockpit' | 'scenic';

export interface BiomePalette {
  id: BiomeId;
  name: string;
  terrainPrimary: string;
  terrainSecondary: string;
  shoulderColor: string;
  asphaltColor: string;
  curbRed: string;
  curbWhite: string;
  waterColor: string;
  foamColor: string;
  dustColor: string;
  skyTop: string;
  skyHorizon: string;
  fogColor: string;
  sunColor: string;
  sunElevation: number; // degrees above horizon
  windStrength: number;
  cloudDensity: number;
  starVisibility: number;
  fogDensity: number;
}

export interface InputState {
  accelerate: boolean;
  brake: boolean;
  left: boolean;
  right: boolean;
}

export type SaucerState = 'hidden' | 'approaching' | 'pulling' | 'leaving';

export interface HudSnapshot {
  distanceMeters: number;
  speedKmh: number;
  integrity: number;
  fuel: number;
  coins: number;
  biomeName: string;
  biomeId: BiomeId;
  lap: number;
  isOffRoad: boolean;
  isReversing: boolean;
  isDrifting: boolean;
  reverseEnabled: boolean;
  saucerState: SaucerState;
  saucerPullPct: number;
  saucerRepelPct: number;
  saucersEscaped: number;
  saucerRepelledNotice: boolean;
  upcomingCurve: { direction: 'left' | 'right'; timeToBend: number } | null;
  windDirection: number;
}

export interface RunSummary {
  lossReason: 'integrity' | 'fuel' | 'abducted';
  finalDistance: number;
  bestDistance: number;
  isNewBest: boolean;
  topSpeedKmh: number;
  biomesCompleted: number;
  offTrackSeconds: number;
  coinsCollected: number;
  totalCoins: number;
  saucersEscaped: number;
}
