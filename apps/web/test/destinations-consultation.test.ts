/**
 * Destinations offertes sous chaque carte d'une consultation (`lib/lookBuckets.ts`).
 *
 * Scry : chaque carte reste dessus ou part dessous. Surveil : dessus ou
 * cimetière. Le regard n'a pas de règle propre ; dessus,
 * dessous ou en main en sont les issues courantes. La fouille garde ses
 * destinations de tuteur.
 */
import { describe, expect, it } from 'vitest';
import { allowedForForeign, primaryBucket, quickBuckets } from '../src/lib/lookBuckets.js';

describe('boutons sous la carte', () => {
  it('scry : dessus ou dessous, rien d’autre en premier plan', () => {
    expect(quickBuckets('SCRY')).toEqual(['top', 'bottom']);
  });

  it('surveil : dessus ou cimetière', () => {
    expect(quickBuckets('SURVEIL')).toEqual(['top', 'graveyard']);
  });

  it('regard : dessus, dessous ou en main', () => {
    expect(quickBuckets('PEEK')).toEqual(['top', 'bottom', 'hand']);
  });

  it('fouille et révélation gardent main et champ', () => {
    expect(quickBuckets('SEARCH')).toEqual(['hand', 'battlefield']);
    expect(quickBuckets('REVEAL')).toEqual(['hand', 'battlefield']);
  });
});

describe('geste principal (double-clic, flèche bas)', () => {
  it('envoie dessous au scry et au regard, au cimetière au surveil', () => {
    expect(primaryBucket('SCRY')).toBe('bottom');
    expect(primaryBucket('PEEK')).toBe('bottom');
    expect(primaryBucket('SURVEIL')).toBe('graveyard');
  });

  it('prend en main pendant une fouille, comme avant', () => {
    expect(primaryBucket('SEARCH')).toBe('hand');
  });
});

describe('bibliothèque d’un autre (Thief of Sanity, Praetor’s Grasp)', () => {
  it('regard : dessus, dessous ou dans son propre exil — jamais en main', () => {
    expect(quickBuckets('PEEK', true)).toEqual(['top', 'bottom', 'exile']);
    expect(primaryBucket('PEEK', true)).toBe('bottom');
  });

  it('fouille : exil ou champ de bataille chez soi, et l’exil en geste principal', () => {
    expect(quickBuckets('SEARCH', true)).toEqual(['exile', 'battlefield']);
    expect(primaryBucket('SEARCH', true)).toBe('exile');
  });

  it('main et réserve sont écartées', () => {
    expect(allowedForForeign('hand')).toBe(false);
    expect(allowedForForeign('sideboard')).toBe(false);
    expect(allowedForForeign('exile')).toBe(true);
    expect(allowedForForeign('graveyard')).toBe(true);
  });
});
