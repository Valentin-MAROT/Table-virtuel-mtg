/**
 * Exiler pour un autre, et regarder la bibliothèque d'un autre.
 *
 * Retour de partie du 2026-12-16 : *Gonti, Night Minister* ne se jouait pas.
 * La victime pouvait exiler le dessus de sa bibliothèque face cachée, mais la
 * carte restait chez elle — sous son contrôle, connue d'elle — et le joueur de
 * Gonti ne pouvait ni la regarder ni la jouer.
 *
 * - *Gonti, Night Minister* : le dessus de la bibliothèque de la victime,
 *   exilé face cachée, que seul le joueur de Gonti regarde et peut jouer.
 * - *Etali, Primal Storm* : la même chose face visible.
 * - *Thief of Sanity*, *Gonti, Lord of Luxury* : regarder les N cartes du
 *   dessus d'un adversaire, en exiler une face cachée pour soi, le reste au
 *   cimetière ou dessous.
 * - *Praetor's Grasp*, *Bribery* : fouiller la bibliothèque d'un adversaire.
 */
import { describe, expect, it } from 'vitest';
import type { Intent } from '@mtg/shared';
import { getZone } from '../src/game/state.js';
import { seatTable, twoSeatTable, type FakeConnection, type Table } from './fixture.js';
import { auditInvariants } from './invariants.js';

const ALICE = 'seat_0';
const BOB = 'seat_1';

function lastReject(conn: FakeConnection): string | undefined {
  const last = conn.received.at(-1);
  return last?.t === 'reject' ? last.code : undefined;
}

async function act(t: Table, conn: FakeConnection, intent: Intent): Promise<void> {
  conn.received.length = 0;
  await t.room.handleIntent(conn, `c${Math.random()}`, intent);
}

function library(t: Table, seat: string): string[] {
  return getZone(t.room.state, { seat, kind: 'LIBRARY' });
}

function lastLog(t: Table): string {
  return t.room.state.log.at(-1)?.text ?? '';
}

describe('exiler le dessus pour un autre (Gonti, Night Minister)', () => {
  it('Alice prend le dessus de Bob face cachée : chez elle, à elle seule', async () => {
    const t = twoSeatTable();
    t.room.startGame(ALICE);
    const top = library(t, BOB)[0]!;
    const before = library(t, BOB).length;
    const scryfallId = t.room.state.objects.get(top)!.card.scryfallId;
    t.b.frames.length = 0;

    await act(t, t.a, { type: 'EXILE_TOP', count: 1, faceDown: true, library: BOB });

    const obj = t.room.state.objects.get(top)!;
    expect(obj.zone).toEqual({ seat: ALICE, kind: 'EXILE' });
    expect(obj.owner).toBe(BOB);
    expect(obj.controller).toBe(ALICE);
    expect(obj.faceDown).toBe(true);
    expect([...obj.knownTo]).toEqual([ALICE]);
    expect(library(t, BOB)).toHaveLength(before - 1);
    // Bob ne reçoit rien de l'identité ; Alice la lit dans son snapshot.
    expect(t.b.frames.join('\n')).not.toContain(scryfallId);
    expect(t.room.snapshotFor(BOB).cards.find((c) => c.id === top)).toMatchObject({ faceDown: true });
    expect(t.room.snapshotFor(ALICE).cards.find((c) => c.id === top)).toMatchObject({ scryfallId });
    expect(lastLog(t)).toBe('Alice a exilé 1 carte(s) face cachée du dessus de la bibliothèque de Bob');
    auditInvariants(t.room.state);
  });

  it('Alice la joue : elle la met sur son champ de bataille et la retourne', async () => {
    const t = twoSeatTable();
    t.room.startGame(ALICE);
    const top = library(t, BOB)[0]!;
    await act(t, t.a, { type: 'EXILE_TOP', count: 1, faceDown: true, library: BOB });

    await act(t, t.a, { type: 'MOVE_CARD', cardId: top, to: { seat: ALICE, kind: 'BATTLEFIELD' }, faceDown: false, x: 10, y: 10 });
    expect(lastReject(t.a)).toBeUndefined();
    const obj = t.room.state.objects.get(top)!;
    expect(obj.zone).toEqual({ seat: ALICE, kind: 'BATTLEFIELD' });
    expect(obj.faceDown).toBe(false);
    expect(obj.knownTo.has(BOB)).toBe(true);
    // Le propriétaire ne change pas : c'est chez Bob qu'elle retournera.
    expect(obj.owner).toBe(BOB);
    auditInvariants(t.room.state);
  });

  it('Bob ne regarde pas la carte que Gonti lui a prise ; Alice, oui', async () => {
    const t = twoSeatTable();
    t.room.startGame(ALICE);
    const top = library(t, BOB)[0]!;
    await act(t, t.a, { type: 'EXILE_TOP', count: 1, faceDown: true, library: BOB });

    await act(t, t.b, { type: 'PEEK_FACE_DOWN', cardId: top });
    expect(lastReject(t.b)).toBe('ERR_NOT_YOURS');
    expect(t.room.state.objects.get(top)!.knownTo.has(BOB)).toBe(false);

    await act(t, t.a, { type: 'PEEK_FACE_DOWN', cardId: top });
    expect(lastReject(t.a)).toBeUndefined();
  });

  it('Bob exile lui-même son dessus pour Alice, sans l’apprendre', async () => {
    const t = twoSeatTable();
    t.room.startGame(ALICE);
    const top = library(t, BOB)[0]!;

    await act(t, t.b, { type: 'EXILE_TOP', count: 1, faceDown: true, forSeat: ALICE });

    const obj = t.room.state.objects.get(top)!;
    expect(obj.zone).toEqual({ seat: ALICE, kind: 'EXILE' });
    expect(obj.controller).toBe(ALICE);
    expect([...obj.knownTo]).toEqual([ALICE]);
    expect(lastLog(t)).toBe('Bob a exilé 1 carte(s) face cachée du dessus de sa bibliothèque pour Alice');
    auditInvariants(t.room.state);
  });

  it('face visible (Etali) : la table entière la voit, et elle est nommée', async () => {
    const t = twoSeatTable();
    t.room.startGame(ALICE);
    const top = library(t, BOB)[0]!;
    const name = t.room.state.objects.get(top)!.card.name;

    await act(t, t.a, { type: 'EXILE_TOP', count: 1, library: BOB });

    const obj = t.room.state.objects.get(top)!;
    expect(obj.zone).toEqual({ seat: ALICE, kind: 'EXILE' });
    expect(obj.faceDown).toBe(false);
    expect(obj.knownTo.has(BOB)).toBe(true);
    expect(lastLog(t)).toBe(`Alice a exilé ${name} du dessus de la bibliothèque de Bob`);
  });

  it('on n’exile pas la bibliothèque d’un autre pour un troisième', async () => {
    const t = seatTable(3);
    t.room.startGame(ALICE);
    const before = library(t, BOB).length;

    await act(t, t.a, { type: 'EXILE_TOP', count: 1, faceDown: true, library: BOB, forSeat: 'seat_2' });

    expect(lastReject(t.a)).toBe('ERR_NOT_YOURS');
    expect(library(t, BOB)).toHaveLength(before);
  });

  it('un siège inconnu est refusé', async () => {
    const t = twoSeatTable();
    t.room.startGame(ALICE);
    await act(t, t.a, { type: 'EXILE_TOP', count: 1, library: 'seat_7' });
    expect(lastReject(t.a)).toBe('ERR_NOT_SEATED');
  });

  it('l’exil face cachée de sa propre bibliothèque reste connu de son propriétaire', async () => {
    const t = twoSeatTable();
    t.room.startGame(ALICE);
    const top = library(t, ALICE)[0]!;
    await act(t, t.a, { type: 'EXILE_TOP', count: 1, faceDown: true });
    const obj = t.room.state.objects.get(top)!;
    expect(obj.zone).toEqual({ seat: ALICE, kind: 'EXILE' });
    expect([...obj.knownTo]).toEqual([ALICE]);
    expect(lastLog(t)).toBe('Alice a exilé 1 carte(s) du dessus face cachée');
  });

  it('la bibliothèque d’un autre en consultation ne se vole pas', async () => {
    const t = twoSeatTable();
    t.room.startGame(ALICE);
    await act(t, t.b, { type: 'LOOK', zone: { seat: BOB, kind: 'LIBRARY' }, count: 2, mode: 'SCRY' });
    await act(t, t.a, { type: 'EXILE_TOP', count: 1, faceDown: true, library: BOB });
    expect(lastReject(t.a)).toBe('ERR_LOOK_PENDING');
  });
});

describe('regarder la bibliothèque d’un autre (Thief of Sanity, Praetor’s Grasp)', () => {
  it('Alice regarde les 3 du dessus de Bob : Bob ne les reçoit pas', async () => {
    const t = twoSeatTable();
    t.room.startGame(ALICE);
    const three = library(t, BOB).slice(0, 3);
    const ids = three.map((id) => t.room.state.objects.get(id)!.card.scryfallId);
    t.b.frames.length = 0;

    await act(t, t.a, { type: 'LOOK', zone: { seat: BOB, kind: 'LIBRARY' }, count: 3, mode: 'PEEK' });

    expect(lastReject(t.a)).toBeUndefined();
    const look = [...t.room.state.pendingLooks.values()][0]!;
    expect(look.cardIds).toEqual(three);
    for (const id of ids) expect(t.b.frames.join('\n')).not.toContain(id);
    expect(lastLog(t)).toBe('Alice regarde les 3 cartes du dessus de la bibliothèque de Bob');
  });

  it('une face cachée pour soi, le reste au cimetière de Bob (Thief of Sanity)', async () => {
    const t = twoSeatTable();
    t.room.startGame(ALICE);
    await act(t, t.a, { type: 'LOOK', zone: { seat: BOB, kind: 'LIBRARY' }, count: 3, mode: 'PEEK' });
    const look = [...t.room.state.pendingLooks.values()][0]!;
    const [kept, ...rest] = look.cardIds as [string, ...string[]];

    await act(t, t.a, {
      type: 'RESOLVE_LOOK',
      lookId: look.id,
      top: [],
      bottom: [],
      toExile: [kept],
      toGraveyard: rest,
      exileFaceDown: true,
    });

    expect(lastReject(t.a)).toBeUndefined();
    const exiled = t.room.state.objects.get(kept)!;
    expect(exiled.zone).toEqual({ seat: ALICE, kind: 'EXILE' });
    expect(exiled.controller).toBe(ALICE);
    expect(exiled.faceDown).toBe(true);
    expect([...exiled.knownTo]).toEqual([ALICE]);
    for (const id of rest) {
      expect(t.room.state.objects.get(id)!.zone).toEqual({ seat: BOB, kind: 'GRAVEYARD' });
    }
    expect(lastLog(t)).toContain('Alice a terminé sa consultation de la bibliothèque de Bob');
    auditInvariants(t.room.state);
  });

  it('le reste dessous (Gonti, Lord of Luxury) n’est plus connu de personne', async () => {
    const t = twoSeatTable();
    t.room.startGame(ALICE);
    await act(t, t.a, { type: 'LOOK', zone: { seat: BOB, kind: 'LIBRARY' }, count: 4, mode: 'PEEK' });
    const look = [...t.room.state.pendingLooks.values()][0]!;
    const [kept, ...rest] = look.cardIds as [string, ...string[]];

    await act(t, t.a, { type: 'RESOLVE_LOOK', lookId: look.id, top: [], bottom: rest, toExile: [kept], exileFaceDown: true });

    const lib = library(t, BOB);
    expect(lib.slice(-3)).toEqual(rest);
    for (const id of rest) expect(t.room.state.objects.get(id)!.knownTo.size).toBe(0);
    auditInvariants(t.room.state);
  });

  it('la main et la réserve sont refusées pour la carte d’un autre', async () => {
    const t = twoSeatTable();
    t.room.startGame(ALICE);
    await act(t, t.a, { type: 'LOOK', zone: { seat: BOB, kind: 'LIBRARY' }, count: 1, mode: 'PEEK' });
    const look = [...t.room.state.pendingLooks.values()][0]!;

    await act(t, t.a, { type: 'RESOLVE_LOOK', lookId: look.id, top: [], bottom: [], toHand: [look.cardIds[0]!] });

    expect(lastReject(t.a)).toBe('ERR_BAD_ZONE');
    expect(t.room.state.pendingLooks.size).toBe(1);
  });

  it('fouiller la bibliothèque de Bob et en mettre une en jeu chez soi (Bribery)', async () => {
    const t = twoSeatTable();
    t.room.startGame(ALICE);
    await act(t, t.a, { type: 'LOOK', zone: { seat: BOB, kind: 'LIBRARY' }, count: 'ALL', mode: 'SEARCH' });
    const look = [...t.room.state.pendingLooks.values()][0]!;
    const chosen = look.cardIds[5]!;
    expect(lastLog(t)).toBe('Alice fouille la bibliothèque de Bob');

    await act(t, t.a, { type: 'RESOLVE_LOOK', lookId: look.id, top: [], bottom: [], toBattlefield: [chosen], shuffleAfter: true });

    const obj = t.room.state.objects.get(chosen)!;
    expect(obj.zone).toEqual({ seat: ALICE, kind: 'BATTLEFIELD' });
    expect(obj.controller).toBe(ALICE);
    expect(obj.owner).toBe(BOB);
    expect(lastLog(t)).toContain('bibliothèque mélangée');
    auditInvariants(t.room.state);
  });

  it('regard et surveillance restent réservés à sa propre bibliothèque', async () => {
    const t = twoSeatTable();
    t.room.startGame(ALICE);
    for (const mode of ['SCRY', 'SURVEIL', 'REVEAL'] as const) {
      await act(t, t.a, { type: 'LOOK', zone: { seat: BOB, kind: 'LIBRARY' }, count: 1, mode });
      expect(lastReject(t.a)).toBe('ERR_NOT_YOURS');
    }
    await act(t, t.a, { type: 'LOOK', zone: { seat: BOB, kind: 'HAND' }, count: 1, mode: 'PEEK' });
    expect(lastReject(t.a)).toBe('ERR_NOT_YOURS');
  });

  it('pendant qu’Alice regarde, Bob ne pioche ni ne consulte sa bibliothèque', async () => {
    const t = twoSeatTable();
    t.room.startGame(ALICE);
    await act(t, t.a, { type: 'LOOK', zone: { seat: BOB, kind: 'LIBRARY' }, count: 2, mode: 'PEEK' });

    await act(t, t.b, { type: 'DRAW', count: 1 });
    expect(lastReject(t.b)).toBe('ERR_LOOK_PENDING');
    await act(t, t.b, { type: 'LOOK', zone: { seat: BOB, kind: 'LIBRARY' }, count: 1, mode: 'SCRY' });
    expect(lastReject(t.b)).toBe('ERR_LOOK_PENDING');
  });

  it('si Bob quitte la table, la consultation d’Alice se ferme', async () => {
    const t = twoSeatTable();
    t.room.startGame(ALICE);
    await act(t, t.a, { type: 'LOOK', zone: { seat: BOB, kind: 'LIBRARY' }, count: 2, mode: 'PEEK' });
    const look = [...t.room.state.pendingLooks.values()][0]!;
    t.a.received.length = 0;

    t.room.standUp(t.b, { force: true });

    expect(t.room.state.pendingLooks.size).toBe(0);
    const closed = JSON.stringify(t.a.received);
    expect(closed).toContain('LOOK_RESOLVED');
    expect(closed).toContain(look.id);
    auditInvariants(t.room.state);
  });
});
