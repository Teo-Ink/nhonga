import { describe, expect, it } from 'vitest';
import { km, nearestProvince } from './nearby';

describe('Perto de mim (GROW-05)', () => {
  it('measures distance', () => {
    // Maputo to Beira is roughly 725 km as the crow flies.
    expect(km([-25.9692, 32.5732], [-19.8436, 34.8389])).toBeGreaterThan(700);
    expect(km([-25.9692, 32.5732], [-19.8436, 34.8389])).toBeLessThan(750);
  });

  it('finds the province of places across the country', () => {
    expect(nearestProvince(-16.16, 33.6)).toBe('TET'); // Tete city
    expect(nearestProvince(-19.83, 34.85)).toBe('SOF'); // Beira
    expect(nearestProvince(-25.965, 32.58)).toBe('MPM'); // Maputo, Baixa
    expect(nearestProvince(-25.95, 32.45)).toBe('MPT'); // Matola
    expect(nearestProvince(-15.12, 39.27)).toBe('NAM'); // Nampula
    expect(nearestProvince(-12.97, 40.52)).toBe('CDL'); // Pemba
  });

  it('says nothing for a place far from Mozambique', () => {
    expect(nearestProvince(38.72, -9.14)).toBeNull(); // Lisbon
  });
});
