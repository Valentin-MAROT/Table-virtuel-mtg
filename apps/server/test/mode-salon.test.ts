/**
 * Changer de mode au salon : l'hôte seul, avant le lancement, et jamais vers un
 * mode trop petit pour les joueurs assis.
 */
import { describe, expect, it } from 'vitest';
import { intentSchema } from '@mtg/shared';
import { IntentError } from '../src/game/errors.js';
import { seatTable } from './fixture.js';

function codeOf(fn: () => void): string | null {
  try {
    fn();
    return null;
  } catch (err) {
    return err instanceof IntentError ? err.code : 'AUTRE';
  }
}

describe('SET_MODE au salon', () => {
  it("l'hôte passe la table en Duel : mode, vie de départ et journal suivent", () => {
    const { room, a, b } = seatTable(2);
    expect(room.state.seats.get('seat_0')!.life).toBe(40);

    room.setMode('seat_0', 'DUEL');

    expect(room.state.mode).toBe('DUEL');
    for (const seat of room.state.seats.values()) expect(seat.life).toBe(20);
    // Tout le monde l'apprend, et le snapshot le porte.
    for (const conn of [a, b]) {
      const events = conn.received.flatMap((m) => (m.t === 'event' ? [m.event] : []));
      expect(events).toContainEqual({ type: 'MODE_CHANGED', mode: 'DUEL' });
      expect(events.filter((e) => e.type === 'LIFE_CHANGED')).toHaveLength(2);
    }
    expect(room.snapshotFor('seat_1').room.mode).toBe('DUEL');
    expect(room.state.log.at(-1)?.text).toBe('La table passe en Duel');
  });

  it("un autre joueur que l'hôte est refusé", () => {
    const { room } = seatTable(2);
    expect(codeOf(() => room.setMode('seat_1', 'DUEL'))).toBe('ERR_NOT_HOST');
    expect(room.state.mode).toBe('COMMANDER');
  });

  it('une fois la partie lancée, le mode ne bouge plus', () => {
    const { room } = seatTable(2);
    room.startGame('seat_0');
    expect(codeOf(() => room.setMode('seat_0', 'DUEL'))).toBe('ERR_GAME_ALREADY_STARTED');
    expect(room.state.mode).toBe('COMMANDER');
  });

  it('un mode trop petit pour les joueurs assis est refusé, sans expulser personne', () => {
    const { room } = seatTable(5, 42, 'TREACHERY');
    expect(codeOf(() => room.setMode('seat_0', 'COMMANDER'))).toBe('ERR_ROOM_FULL');
    expect(room.state.mode).toBe('TREACHERY');
    expect(room.state.seats.size).toBe(5);
  });

  it('après une relance, la table revient au salon et le mode se change à nouveau', () => {
    const { room } = seatTable(4);
    room.startGame('seat_0');
    room.restartGame('seat_0', true);
    room.setMode('seat_0', 'TREACHERY');
    expect(room.state.mode).toBe('TREACHERY');
    expect(() => room.startGame('seat_0')).not.toThrow();
    expect(room.state.treachery?.identities.size).toBe(4);
  });

  it("le schéma n'accepte que les modes proposés", () => {
    expect(intentSchema.safeParse({ type: 'SET_MODE', mode: 'DUEL' }).success).toBe(true);
    expect(intentSchema.safeParse({ type: 'SET_MODE', mode: 'DRAFT' }).success).toBe(false);
  });
});
