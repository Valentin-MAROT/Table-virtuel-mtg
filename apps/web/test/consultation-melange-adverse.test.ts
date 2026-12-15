/**
 * Le mélange d'une bibliothèque ne ferme que la consultation de cette
 * bibliothèque (`ZONE_SHUFFLED`, store/game.ts).
 *
 * Le client effaçait `pendingLook` à chaque mélange, quel que soit le joueur :
 * un adversaire qui allait chercher un terrain ou validait une fouille fermait
 * le scry en cours des autres, alors que le serveur le gardait ouvert et ses
 * cartes verrouillées.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import type { PublicCardView, ServerMessage } from '@mtg/shared';
import { handleMessage, useGame } from '../src/store/game.js';

function apply(message: ServerMessage): void {
  handleMessage(message, useGame.setState, useGame.getState);
}

const myLibraryCard = {
  id: 'c1',
  zone: { seat: 'seat_0', kind: 'LIBRARY' },
} as unknown as PublicCardView;

const shuffled = (seq: number, seat: string) =>
  ({
    t: 'event',
    seq,
    at: 1_000 + seq,
    actor: seat,
    event: { type: 'ZONE_SHUFFLED', zone: { seat, kind: 'LIBRARY' }, count: 40 },
  }) as ServerMessage;

describe('un mélange et la consultation en cours', () => {
  beforeEach(() => {
    useGame.setState({
      seq: 0,
      log: [],
      mySeat: 'seat_0',
      cards: new Map(),
      zoneCounts: new Map(),
      pendingLook: { lookId: 'look-1', mode: 'SCRY', cards: [myLibraryCard] },
    });
  });

  it('le mélange de la bibliothèque d’un autre joueur laisse mon scry ouvert', () => {
    apply(shuffled(1, 'seat_1'));
    expect(useGame.getState().pendingLook?.lookId).toBe('look-1');
  });

  it('le mélange de ma propre bibliothèque ferme ma consultation, dont les cartes changent d’identité', () => {
    apply(shuffled(1, 'seat_0'));
    expect(useGame.getState().pendingLook).toBeNull();
  });
});
