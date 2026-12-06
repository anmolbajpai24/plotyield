import type { InputProvenance, RoadFrontage, Tolerance } from '../contracts/engine';
import type { LngLatPair } from './plotInput';
import type { RawTrafficFeatures } from './traffic';

/** One shortlisted site from public/data/candidates.json (built by scripts/data/build_candidates.py). */
export interface Candidate {
  id: string;
  label: string;
  score: number;
  subzone: string;
  osm: string;
  ring: LngLatPair[];
  tolerance: Tolerance;
  provenance: InputProvenance;
  roads: RoadFrontage[];
  notes: string[];
  /** Evidence about structures standing on the plot today, and whether 2008 BMA buildings there are hidden. */
  onSite: { hideBma2008: boolean; checkedAt: string; statement: string };
  /** Contract v2 trafficFeatures with lng/lat points; convert with trafficToFrame once the plot frame is set. */
  traffic: RawTrafficFeatures;
  /** An OSM newer-buildings file exists for this candidate (public/data/context/osm_buildings_<id>.geojson). */
  osmContext: boolean;
}

export async function loadCandidates(signal?: AbortSignal): Promise<Candidate[]> {
  const res = await fetch(`${import.meta.env.BASE_URL}data/candidates.json`, { signal });
  if (!res.ok) throw new Error(`candidates.json: HTTP ${res.status}`);
  const json = (await res.json()) as { candidates: Candidate[] };
  return json.candidates;
}
