/**
 * Natural and technological risks at a listing (DATA-04), from the Géorisques "rapport de risques"
 * of a position (Ministère de la Transition écologique, BRGM; georisques.gouv.fr API, Licence
 * Ouverte 2.0), asked through the API layer (api.ts). Kept: what is known AT the address (flood
 * zones, groundwater, clay shrink-swell, radon…; for technological risks, the address being
 * concerned: polluted soil, hazardous pipelines, classified sites…). Information only.
 */
import type { LngLat } from './geo';

export const RISKS_URL = 'https://georisques.gouv.fr/api/v1/resultats_rapport_risque';

export const NATURAL_RISKS = [
  'inondation',
  'remonteeNappe',
  'risqueCotier',
  'mouvementTerrain',
  'retraitGonflementArgile',
  'seisme',
  'radon',
  'feuForet',
  'avalanche',
  'reculTraitCote',
  'eruptionVolcanique',
  'cyclone',
] as const;
export const TECH_RISKS = ['pollutionSols', 'icpe', 'canalisationsMatieresDangereuses', 'nucleaire', 'ruptureBarrage', 'risqueMinier'] as const;
export type RiskKind = (typeof NATURAL_RISKS)[number] | (typeof TECH_RISKS)[number];
/** How much: as Géorisques words it ("Risque Existant - important"…); `known`: present, level not given. */
export type RiskLevel = 'high' | 'medium' | 'low' | 'known';

/** Risks at the address, most serious first. */
export type Risk = [kind: RiskKind, level: RiskLevel];

export function risksUrl(point: LngLat): string {
  const url = new URL(RISKS_URL);
  url.searchParams.set('latlon', `${point[0].toFixed(5)},${point[1].toFixed(5)}`);
  return url.toString();
}

/** Cache key of a position (≈ 1 m). */
export const risksKey = (point: LngLat) => `${point[0].toFixed(5)},${point[1].toFixed(5)}`;

const asRecord = (v: unknown): Record<string, unknown> | undefined =>
  typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : undefined;

const normalize = (text: string) =>
  text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '');

/** Level from Géorisques' status at the address; null: not there, or not known there. */
export function riskLevel(status: unknown): RiskLevel | null {
  if (typeof status !== 'string') return null;
  const s = normalize(status);
  if (s.includes('non connu') || s.includes('non concerne') || s.includes('inexistant')) return null;
  if (!s.includes('existant') && !s.includes('concerne')) return null;
  if (/important|fort|eleve/.test(s)) return 'high';
  if (/moyen|modere/.test(s)) return 'medium';
  if (/faible/.test(s)) return 'low';
  return 'known';
}

const ORDER: Record<RiskLevel, number> = { high: 0, medium: 1, known: 2, low: 3 };

/** The risks known at the address in a Géorisques report. */
export function parseRisks(json: unknown): Risk[] {
  const report = asRecord(json);
  const natural = asRecord(report?.risquesNaturels);
  const tech = asRecord(report?.risquesTechnologiques);
  if (!natural && !tech) throw new Error('unexpected Géorisques answer');
  const risks: Risk[] = [];
  for (const [table, kinds] of [
    [natural, NATURAL_RISKS],
    [tech, TECH_RISKS],
  ] as const) {
    for (const kind of kinds) {
      const entry = asRecord(table?.[kind]);
      if (entry?.present !== true) continue;
      const level = riskLevel(entry.libelleStatutAdresse);
      if (level) risks.push([kind, level]);
    }
  }
  return risks.sort((a, b) => ORDER[a[1]] - ORDER[b[1]]);
}

const LEVELS: readonly RiskLevel[] = ['high', 'medium', 'low', 'known'];
const KINDS: readonly string[] = [...NATURAL_RISKS, ...TECH_RISKS];

/** Checks cached risks (storage may hold anything). */
export function sanitizeRisks(input: unknown): Risk[] {
  return Array.isArray(input) ? input.filter((r): r is Risk => Array.isArray(r) && KINDS.includes(r[0]) && LEVELS.includes(r[1])) : [];
}

export const isTechRisk = (kind: RiskKind) => (TECH_RISKS as readonly string[]).includes(kind);

/** Answer of the background: the risks at the position ([]: none known), or `unavailable`. */
export type RisksLookup = { status: 'found'; risks: Risk[] } | { status: 'unavailable' };
