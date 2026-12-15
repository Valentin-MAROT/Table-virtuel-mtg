/**
 * Une relance ramène la table au salon (`GAME_ENDED` `RESTART`, store/game.ts).
 *
 * Le serveur annonçait la relance comme une clôture par l'hôte (`HOST`), et
 * le client affichait « Table close » au lieu du salon de la partie suivante.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import type { ServerMessage } from '@mtg/shared';
import { handleMessage, useGame } from '../src/store/game.js';

function apply(message: ServerMessage): void {
  handleMessage(message, useGame.setState, useGame.getState);
}

const ended = (seq: number, reason: 'CONCEDE' | 'HOST' | 'RESTART', winners: string[] = []) =>
  ({
    t: 'event',
    seq,
    at: 1_000 + seq,
    actor: 'seat_0',
    event: { type: 'GAME_ENDED', reason, winners },
  }) as ServerMessage;

describe('nouvelle partie', () => {
  beforeEach(() => {
    useGame.setState({
      seq: 0,
      log: [],
      mySeat: 'seat_0',
      gameOver: null,
      room: { status: 'PLAYING', closed: false, hostSeat: 'seat_0' } as never,
    });
  });

  it('une relance après une fin de partie revient au salon, table ouverte, écran de fin refermé', () => {
    apply(ended(1, 'CONCEDE', ['seat_0']));
    expect(useGame.getState().gameOver).not.toBeNull();
    apply(ended(2, 'RESTART'));
    const state = useGame.getState();
    expect(state.gameOver).toBeNull();
    expect(state.room?.status).toBe('LOBBY');
    expect(state.room?.closed).toBe(false);
    expect(state.turn.turnNumber).toBe(0);
  });

  it('une clôture par l’hôte reste une table close', () => {
    apply(ended(1, 'HOST'));
    expect(useGame.getState().room?.closed).toBe(true);
  });
});
