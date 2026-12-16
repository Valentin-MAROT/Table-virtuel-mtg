/**
 * Destinations d'une consultation de bibliothèque, selon le mode.
 *
 * Sans React ni store : ce que `LookModal` offre sous chaque carte se teste
 * seul (`test/destinations-consultation.test.ts`).
 */
import type { LookMode } from '@mtg/shared';

/** Valeurs du protocole (`RESOLVE_LOOK`) : elles ne changent jamais. */
export type Bucket = 'top' | 'bottom' | 'hand' | 'graveyard' | 'exile' | 'battlefield' | 'sideboard';

/**
 * Les destinations offertes **sous chaque carte**, selon ce qu'on consulte.
 *
 * Un scry ne demande qu'une chose : dessus ou dessous. Les boutons étaient
 * pourtant « Main » et « Champ » quel que soit le mode — ceux d'une fouille —
 * et « Dessous », le geste même du scry, dormait dans le menu « … ». Chaque
 * mode montre donc ses vraies destinations ; les autres restent dans le menu.
 */
export function quickBuckets(mode: LookMode | undefined, foreign = false): Bucket[] {
  /*
   * **La bibliothèque d'un autre** (*Thief of Sanity*, *Praetor's Grasp*) : la
   * carte retenue part dans **son** exil à soi, pour être jouée — la main est
   * celle du propriétaire et le serveur la refuse. Le reste repart dessous ou
   * dessus ; une fouille peut aussi mettre en jeu chez soi (*Bribery*).
   */
  if (foreign) return mode === 'SEARCH' ? ['exile', 'battlefield'] : ['top', 'bottom', 'exile'];
  switch (mode) {
    case 'SCRY':
      return ['top', 'bottom'];
    case 'SURVEIL':
      return ['top', 'graveyard'];
    case 'PEEK':
      return ['top', 'bottom', 'hand'];
    default:
      return ['hand', 'battlefield'];
  }
}

/** Le geste principal du mode : double-clic et flèche bas l'appliquent. */
export function primaryBucket(mode: LookMode | undefined, foreign = false): Bucket {
  if (mode === 'SCRY' || mode === 'PEEK') return 'bottom';
  if (foreign) return 'exile';
  if (mode === 'SURVEIL') return 'graveyard';
  return 'hand';
}


/**
 * Destinations interdites pour la carte d'un autre : la main et la réserve
 * sont des zones cachées de leur propriétaire (`RESOLVE_LOOK` les refuse).
 */
export function allowedForForeign(bucket: Bucket): boolean {
  return bucket !== 'hand' && bucket !== 'sideboard';
}
