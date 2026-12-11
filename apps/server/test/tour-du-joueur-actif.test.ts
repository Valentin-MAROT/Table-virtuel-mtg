/**
 * Le tour appartient au joueur actif, et la pièce se dit en français.
 *
 * Retours de partie du 2026-12-11 : un joueur pouvait passer le tour d'un
 * autre (bouton, menu, raccourci E), et le journal annonçait « HEADS » ou
 * « TAILS ».
 */
import { describe, expect, it } from 'vitest';
import type { ServerMessage } from '@mtg/shared';
import { getZone } from '../src/game/state.js';
import { twoSeatTable, type Table } from './fixture.js';

const rejet = (m: ServerMessage[]): string | undefined => {
  const last = m.at(-1);
  return last?.t === 'reject' ? last.code : undefined;
};

/** Démarre la partie et rend (actif, autre) selon le siège tiré au sort. */
function demarrer(t: Table): { actif: Table['a']; autre: Table['a'] } {
  t.room.startGame('seat_0');
  return t.room.state.activeSeat === 'seat_0' ? { actif: t.a, autre: t.b } : { actif: t.b, autre: t.a };
}

describe('le tour du joueur actif', () => {
  it('un autre joueur ne passe pas le tour à sa place', async () => {
    const t = twoSeatTable();
    const { autre } = demarrer(t);
    const avant = t.room.state.activeSeat;
    await t.room.handleIntent(autre, 'e1', { type: 'END_TURN' });
    expect(rejet(autre.received)).toBe('ERR_NOT_YOURS');
    expect(t.room.state.activeSeat).toBe(avant);
    expect(t.room.state.turnNumber).toBe(1);
  });

  it('le joueur actif passe son tour', async () => {
    const t = twoSeatTable();
    const { actif, autre } = demarrer(t);
    await t.room.handleIntent(actif, 'e1', { type: 'END_TURN' });
    expect(t.room.state.activeSeat).toBe(autre.seatId);
    expect(t.room.state.turnNumber).toBe(2);
  });

  it('un autre joueur ne change pas l’étape du tour', async () => {
    const t = twoSeatTable();
    const { autre } = demarrer(t);
    await t.room.handleIntent(autre, 'p1', { type: 'SET_PHASE', phase: 'COMBAT' });
    expect(rejet(autre.received)).toBe('ERR_NOT_YOURS');
    expect(t.room.state.phase).toBe('UNTAP');
  });

  it('si le joueur actif a concédé, la table peut passer à la suite', async () => {
    const t = twoSeatTable();
    const { actif, autre } = demarrer(t);
    t.room.state.seats.get(actif.seatId!)!.conceded = true;
    await t.room.handleIntent(autre, 'e1', { type: 'END_TURN' });
    expect(t.room.state.activeSeat).toBe(autre.seatId);
  });

  it('si le joueur actif est déconnecté, la table peut passer à la suite', async () => {
    const t = twoSeatTable();
    const { actif, autre } = demarrer(t);
    t.room.state.seats.get(actif.seatId!)!.connected = false;
    await t.room.handleIntent(autre, 'e1', { type: 'END_TURN' });
    expect(t.room.state.activeSeat).toBe(autre.seatId);
  });
});

describe('pile ou face', () => {
  it('le journal dit « pile » ou « face », jamais HEADS ou TAILS', async () => {
    const t = twoSeatTable();
    demarrer(t);
    await t.room.handleIntent(t.a, 'c1', { type: 'FLIP_COIN', count: 8 });
    const texte = t.room.state.log.at(-1)?.text ?? '';
    expect(texte).toMatch(/^Alice a lancé une pièce : (pile|face)(, (pile|face)){7}$/);
    expect(texte).not.toMatch(/HEADS|TAILS/);
  });
});

describe('chacun ne touche que ses compteurs', () => {
  it('on ne change pas les points de vie d’un autre', async () => {
    const t = twoSeatTable();
    demarrer(t);
    const avant = t.room.state.seats.get('seat_1')!.life;
    await t.room.handleIntent(t.a, 'l1', { type: 'ADJUST_LIFE', seat: 'seat_1', delta: -3 });
    expect(rejet(t.a.received)).toBe('ERR_NOT_YOURS');
    expect(t.room.state.seats.get('seat_1')!.life).toBe(avant);
  });

  it('on change les siens', async () => {
    const t = twoSeatTable();
    demarrer(t);
    const avant = t.room.state.seats.get('seat_0')!.life;
    await t.room.handleIntent(t.a, 'l1', { type: 'ADJUST_LIFE', seat: 'seat_0', delta: -3 });
    expect(t.room.state.seats.get('seat_0')!.life).toBe(avant - 3);
  });

  it('on ne pose pas de compteur de joueur chez un autre', async () => {
    const t = twoSeatTable();
    demarrer(t);
    await t.room.handleIntent(t.a, 'c1', { type: 'SET_PLAYER_COUNTER', seat: 'seat_1', kind: 'poison', value: 3 });
    expect(rejet(t.a.received)).toBe('ERR_NOT_YOURS');
    expect(t.room.state.seats.get('seat_1')!.playerCounters.has('poison')).toBe(false);
  });

  it('prendre le monarque le retire à l’ancien détenteur', async () => {
    const t = twoSeatTable();
    demarrer(t);
    await t.room.handleIntent(t.a, 'm1', { type: 'SET_PLAYER_COUNTER', seat: 'seat_0', kind: 'monarch', value: 1 });
    await t.room.handleIntent(t.b, 'm2', { type: 'SET_PLAYER_COUNTER', seat: 'seat_1', kind: 'monarch', value: 1 });
    expect(t.room.state.seats.get('seat_0')!.playerCounters.has('monarch')).toBe(false);
    expect(t.room.state.seats.get('seat_1')!.playerCounters.get('monarch')).toBe(1);
  });

  it('on ne pose pas de marqueur sur la carte d’un autre', async () => {
    const t = twoSeatTable();
    demarrer(t);
    const id = getZone(t.room.state, { seat: 'seat_1', kind: 'HAND' })[0]!;
    await t.room.handleIntent(t.b, 'p', { type: 'MOVE_CARD', cardId: id, to: { seat: 'seat_1', kind: 'BATTLEFIELD' }, x: 5, y: 5 });
    await t.room.handleIntent(t.a, 'c', { type: 'ADD_COUNTER', targetId: id, kind: '+1/+1', delta: 1 });
    expect(rejet(t.a.received)).toBe('ERR_NOT_YOURS');
    await t.room.handleIntent(t.a, 'r', { type: 'SET_ROTATION', cardId: id, rotation: 180 });
    expect(rejet(t.a.received)).toBe('ERR_NOT_YOURS');
    expect(t.room.state.objects.get(id)!.counters).toEqual([]);
  });

  it('on ne dégage pas les permanents d’un autre', async () => {
    const t = twoSeatTable();
    demarrer(t);
    await t.room.handleIntent(t.a, 'u', { type: 'UNTAP_ALL', seat: 'seat_1' });
    expect(rejet(t.a.received)).toBe('ERR_NOT_YOURS');
  });
});
