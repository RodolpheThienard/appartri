/**
 * ETRS89-LAEA Europe (EPSG:3035) ↔ longitude / latitude, on the GRS80 ellipsoid (Snyder,
 * "Map Projections: A Working Manual", 1987, Lambert Azimuthal Equal-Area, ellipsoidal form).
 * Used to read the INSEE 200 m grid (scripts/build-density.mjs).
 */
const A = 6378137;
const E2 = 0.0066943800229;
const E = Math.sqrt(E2);
const PHI0 = (52 * Math.PI) / 180;
const LAMBDA0 = (10 * Math.PI) / 180;
const FE = 4321000;
const FN = 3210000;

const q = (phi) => {
  const s = Math.sin(phi);
  return (1 - E2) * (s / (1 - E2 * s * s) - (1 / (2 * E)) * Math.log((1 - E * s) / (1 + E * s)));
};
const QP = q(Math.PI / 2);
const BETA0 = Math.asin(q(PHI0) / QP);
const RQ = A * Math.sqrt(QP / 2);
const D = (A * Math.cos(PHI0)) / (Math.sqrt(1 - E2 * Math.sin(PHI0) ** 2) * RQ * Math.cos(BETA0));

/** [lng, lat] in degrees → [easting, northing] in meters. */
export function toLaea(lng, lat) {
  const phi = (lat * Math.PI) / 180;
  const lambda = (lng * Math.PI) / 180;
  const beta = Math.asin(q(phi) / QP);
  const b = RQ * Math.sqrt(2 / (1 + Math.sin(BETA0) * Math.sin(beta) + Math.cos(BETA0) * Math.cos(beta) * Math.cos(lambda - LAMBDA0)));
  const x = b * D * Math.cos(beta) * Math.sin(lambda - LAMBDA0);
  const y = (b / D) * (Math.cos(BETA0) * Math.sin(beta) - Math.sin(BETA0) * Math.cos(beta) * Math.cos(lambda - LAMBDA0));
  return [FE + x, FN + y];
}

/** [easting, northing] in meters → [lng, lat] in degrees. */
export function fromLaea(easting, northing) {
  const x = easting - FE;
  const y = northing - FN;
  const rho = Math.hypot(x / D, D * y);
  if (rho === 0) return [(LAMBDA0 * 180) / Math.PI, (PHI0 * 180) / Math.PI];
  const c = 2 * Math.asin(rho / (2 * RQ));
  const beta = Math.asin(Math.cos(c) * Math.sin(BETA0) + (D * y * Math.sin(c) * Math.cos(BETA0)) / rho);
  const lambda = LAMBDA0 + Math.atan2(x * Math.sin(c), D * rho * Math.cos(BETA0) * Math.cos(c) - D * D * y * Math.sin(BETA0) * Math.sin(c));
  const phi =
    beta +
    (E2 / 3 + (31 * E2 ** 2) / 180 + (517 * E2 ** 3) / 5040) * Math.sin(2 * beta) +
    ((23 * E2 ** 2) / 360 + (251 * E2 ** 3) / 3780) * Math.sin(4 * beta) +
    ((761 * E2 ** 3) / 45360) * Math.sin(6 * beta);
  return [(lambda * 180) / Math.PI, (phi * 180) / Math.PI];
}
