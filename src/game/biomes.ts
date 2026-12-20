import * as THREE from 'three';
import { BiomeId, BiomePalette } from './types';

// Slow Roads (#O2 Off-World) atmospheric zones cycling seamlessly every 100m
export const BIOMES: BiomePalette[] = [
  {
    id: 'beach',
    name: 'Sulfur Basin',
    terrainPrimary: '#8C7046',
    terrainSecondary: '#4E3E28',
    shoulderColor: '#725D3D',
    asphaltColor: '#2B2E33',
    curbRed: '#7A6547',
    curbWhite: '#E5DEC9',
    waterColor: '#5B4932',
    foamColor: '#D6B37C',
    dustColor: '#C9A56B',
    skyTop: '#5E4C3E',
    skyHorizon: '#E7B977',
    fogColor: '#D8A96A',
    sunColor: '#FFEFC2',
    sunElevation: 16,
    windStrength: 0.15,
    cloudDensity: 0.68,
    starVisibility: 0.08,
    fogDensity: 0.00205,
  },
  {
    id: 'plains',
    name: 'Ochre Highlands',
    terrainPrimary: '#78694C',
    terrainSecondary: '#433A2B',
    shoulderColor: '#665942',
    asphaltColor: '#2A2D32',
    curbRed: '#6B5E4A',
    curbWhite: '#E2DCCB',
    waterColor: '#4B4232',
    foamColor: '#D1BC94',
    dustColor: '#BDA882',
    skyTop: '#475361',
    skyHorizon: '#DEC398',
    fogColor: '#CEB289',
    sunColor: '#FFF2CF',
    sunElevation: 22,
    windStrength: 0.1,
    cloudDensity: 0.56,
    starVisibility: 0.12,
    fogDensity: 0.00185,
  },
  {
    id: 'mountains',
    name: 'Caldera Pass',
    terrainPrimary: '#5D616B',
    terrainSecondary: '#343842',
    shoulderColor: '#4B4F59',
    asphaltColor: '#23272E',
    curbRed: '#525763',
    curbWhite: '#DCE1EA',
    waterColor: '#3B404B',
    foamColor: '#C9B9AA',
    dustColor: '#A6ACB8',
    skyTop: '#2B3749',
    skyHorizon: '#C7B6A7',
    fogColor: '#B5A69A',
    sunColor: '#FFE8CC',
    sunElevation: 14,
    windStrength: 0.25,
    cloudDensity: 0.45,
    starVisibility: 0.28,
    fogDensity: 0.00195,
  },
  {
    id: 'desert',
    name: 'Iron Regolith',
    terrainPrimary: '#B35D37',
    terrainSecondary: '#66301B',
    shoulderColor: '#8D492C',
    asphaltColor: '#2E2927',
    curbRed: '#9A5233',
    curbWhite: '#F2D8B8',
    waterColor: '#69321C',
    foamColor: '#E59D6D',
    dustColor: '#E29463',
    skyTop: '#54342D',
    skyHorizon: '#E59969',
    fogColor: '#D4885D',
    sunColor: '#FFD7A6',
    sunElevation: 18,
    windStrength: 1.0,
    cloudDensity: 0.42,
    starVisibility: 0.14,
    fogDensity: 0.0021,
  },
  {
    id: 'sunset',
    name: 'Twilight Rim',
    terrainPrimary: '#3D344F',
    terrainSecondary: '#201B2E',
    shoulderColor: '#493F5E',
    asphaltColor: '#1E202B',
    curbRed: '#554A6B',
    curbWhite: '#F5C4A1',
    waterColor: '#29223A',
    foamColor: '#E07A5F',
    dustColor: '#8E7AA8',
    skyTop: '#131224',
    skyHorizon: '#DC785E',
    fogColor: '#8A4B5C',
    sunColor: '#FF9E64',
    sunElevation: 6,
    windStrength: 0.2,
    cloudDensity: 0.34,
    starVisibility: 0.85,
    fogDensity: 0.00215,
  },
];

export const CYCLE_METERS = 500;
export const BIOME_METERS = 100;
const TRANSITION_METERS = 24;

const _c1 = new THREE.Color();
const _c2 = new THREE.Color();

export function lerpThreeColor(hexA: string, hexB: string, t: number, out: THREE.Color): THREE.Color {
  _c1.set(hexA);
  _c2.set(hexB);
  return out.copy(_c1).lerp(_c2, Math.max(0, Math.min(1, t)));
}

export interface SampledBiome3D {
  current: BiomePalette;
  next: BiomePalette;
  blend: number;
  index: number;
  lap: number;
  terrainPrimary: THREE.Color;
  terrainSecondary: THREE.Color;
  shoulderColor: THREE.Color;
  waterColor: THREE.Color;
  skyTop: THREE.Color;
  skyHorizon: THREE.Color;
  fogColor: THREE.Color;
  sunColor: THREE.Color;
  sunElevation: number;
  windStrength: number;
  cloudDensity: number;
  starVisibility: number;
  fogDensity: number;
  sunsetFactor: number;
  dustColor: string;
}

export function getBiomeIndexAtMeters(meters: number): number {
  const cyclePos = ((meters % CYCLE_METERS) + CYCLE_METERS) % CYCLE_METERS;
  return Math.floor(cyclePos / BIOME_METERS) % BIOMES.length;
}

export function getLapAtMeters(meters: number): number {
  return Math.floor(Math.max(0, meters) / CYCLE_METERS) + 1;
}

export function sampleBiomeAtMeters(meters: number): SampledBiome3D {
  const safeMeters = Math.max(0, meters);
  const lap = getLapAtMeters(safeMeters);
  const cyclePos = safeMeters % CYCLE_METERS;
  const idx = Math.floor(cyclePos / BIOME_METERS) % BIOMES.length;
  const nextIdx = (idx + 1) % BIOMES.length;

  const current = BIOMES[idx];
  const next = BIOMES[nextIdx];
  const localMeters = cyclePos % BIOME_METERS;

  let blend = 0;
  if (localMeters > BIOME_METERS - TRANSITION_METERS) {
    const raw = (localMeters - (BIOME_METERS - TRANSITION_METERS)) / TRANSITION_METERS;
    blend = raw * raw * (3 - 2 * raw);
  }

  const sunsetFactor =
    (current.id === 'sunset' ? 1 - blend : 0) + (next.id === 'sunset' ? blend : 0);

  return {
    current,
    next,
    blend,
    index: idx,
    lap,
    terrainPrimary: lerpThreeColor(current.terrainPrimary, next.terrainPrimary, blend, new THREE.Color()),
    terrainSecondary: lerpThreeColor(current.terrainSecondary, next.terrainSecondary, blend, new THREE.Color()),
    shoulderColor: lerpThreeColor(current.shoulderColor, next.shoulderColor, blend, new THREE.Color()),
    waterColor: lerpThreeColor(current.waterColor, next.waterColor, blend, new THREE.Color()),
    skyTop: lerpThreeColor(current.skyTop, next.skyTop, blend, new THREE.Color()),
    skyHorizon: lerpThreeColor(current.skyHorizon, next.skyHorizon, blend, new THREE.Color()),
    fogColor: lerpThreeColor(current.fogColor, next.fogColor, blend, new THREE.Color()),
    sunColor: lerpThreeColor(current.sunColor, next.sunColor, blend, new THREE.Color()),
    sunElevation: current.sunElevation * (1 - blend) + next.sunElevation * blend,
    windStrength: current.windStrength * (1 - blend) + next.windStrength * blend,
    cloudDensity: current.cloudDensity * (1 - blend) + next.cloudDensity * blend,
    starVisibility: current.starVisibility * (1 - blend) + next.starVisibility * blend,
    fogDensity: current.fogDensity * (1 - blend) + next.fogDensity * blend,
    sunsetFactor,
    dustColor: blend > 0.5 ? next.dustColor : current.dustColor,
  };
}

export function getBiomeBadgeId(meters: number): BiomeId {
  return BIOMES[getBiomeIndexAtMeters(meters)].id;
}
