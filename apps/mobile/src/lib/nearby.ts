// "Perto de mim" (GROW-05): the province a phone's location falls in.
//
// Districts carry no coordinates, so this compares the position with a few
// well-known towns in each province (the capital first) and takes the
// nearest. Near a border it can pick the neighbour; the seller or buyer sees
// the province chosen and can change it.

type Point = readonly [lat: number, lng: number];

export const PROVINCE_TOWNS: Readonly<Record<string, readonly Point[]>> = {
  MPM: [[-25.9692, 32.5732]], // Maputo
  MPT: [
    [-25.9622, 32.4589], // Matola
    [-25.4, 32.8], // Manhiça
    [-26.04, 32.33], // Boane
    [-25.98, 32.02], // Namaacha
  ],
  GAZ: [
    [-25.0519, 33.6442], // Xai-Xai
    [-24.53, 32.98], // Chókwè
    [-24.69, 33.53], // Chibuto
    [-23.92, 31.95], // Massingir
  ],
  INH: [
    [-23.865, 35.3833], // Inhambane
    [-23.86, 35.35], // Maxixe
    [-21.99, 35.32], // Vilankulo
  ],
  SOF: [
    [-19.8436, 34.8389], // Beira
    [-19.61, 34.74], // Dondo
    [-18.68, 34.07], // Gorongosa
    [-17.83, 35.33], // Caia
  ],
  MAN: [
    [-19.1164, 33.4833], // Chimoio
    [-18.94, 32.87], // Manica
    [-18.06, 33.18], // Catandica
  ],
  TET: [
    [-16.1564, 33.5867], // Tete
    [-16.12, 33.73], // Moatize
    [-15.61, 32.77], // Songo
    [-14.71, 34.36], // Ulónguè
  ],
  ZAM: [
    [-17.8786, 36.8883], // Quelimane
    [-16.84, 36.99], // Mocuba
    [-15.46, 36.98], // Gurué
    [-16.1, 35.77], // Milange
  ],
  NAM: [
    [-15.1165, 39.2666], // Nampula
    [-14.54, 40.67], // Nacala
    [-16.23, 39.91], // Angoche
  ],
  CDL: [
    [-12.974, 40.5178], // Pemba
    [-13.13, 39.0], // Montepuez
    [-11.35, 40.35], // Mocímboa da Praia
  ],
  NIA: [
    [-13.3128, 35.2406], // Lichinga
    [-14.8, 36.54], // Cuamba
  ],
};

/** Great-circle distance in km. */
export function km(a: Point, b: Point): number {
  const rad = Math.PI / 180;
  const dLat = (b[0] - a[0]) * rad;
  const dLng = (b[1] - a[1]) * rad;
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(a[0] * rad) * Math.cos(b[0] * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
}

/**
 * The province code for a position, or null when it is far from Mozambique
 * (more than 250 km from every town: a visitor abroad, or a bad reading).
 */
export function nearestProvince(lat: number, lng: number): string | null {
  let best: string | null = null;
  let bestKm = Infinity;
  for (const [code, towns] of Object.entries(PROVINCE_TOWNS)) {
    for (const t of towns) {
      const d = km([lat, lng], t);
      if (d < bestKm) {
        bestKm = d;
        best = code;
      }
    }
  }
  return bestKm <= 250 ? best : null;
}
