/**
 * Une partie sauvegardée puis relue est **la même partie**.
 *
 * Le critère n'est pas « les champs sont là » mais ce que voit chaque joueur :
 * pour chaque siège — et pour le spectateur —, le snapshot de la room relue est
 * identique à celui de la room d'origine, cartes cachées comprises. C'est la
 * seule égalité qui compte : un champ oublié se verrait ici, en général sous la
 * forme d'une carte révélée ou d'une connaissance perdue.
 */
import { describe, expect, it } from 'vitest';
import type { Intent, ObjectId } from '@mtg/shared';
import { Room, SEQ_JUMP_ON_REVIVE } from '../src/game/room.js';
import { SAVE_FORMAT, SaveFormatError, decodeRoom, encodeRoom } from '../src/game/persist.js';
import { getZone } from '../src/game/state.js';
import { seededRandom } from '../src/game/random.js';
import type { ReplaySink } from '../src/replay/recorder.js';
import type { ReplayFrame } from '../src/replay/types.js';
import { deck, fakeConnection, seatTable, type FakeConnection } from './fixture.js';
import { gunzipSync, gzipSync } from 'node:zlib';

/** Ce que voit chaque siège, sauf la présence : personne n'est connecté à une room relue. */
function views(room: Room): unknown[] {
  const ids = [...room.state.seats.keys(), null];
  return ids.map((seat) => {
    const snapshot = room.snapshotFor(seat);
    // `seq` saute à la relecture, exprès (`SEQ_JUMP_ON_REVIVE`).
    return { ...snapshot, seq: 0, seats: snapshot.seats.map((s) => ({ ...s, connected: false })) };
  });
}

function capture(room: Room): Buffer | null {
  let payload: Buffer | null = null;
  (room as unknown as { hooks: { saveState: unknown } }).hooks.saveState = (_r: string, _s: number, p: Buffer) => {
    payload = p;
  };
  room.saveNow();
  return payload;
}

/** Une suite d'actions qui touche à tout ce qui se cache : main, bibliothèque, révélations. */
function play(room: Room, conns: FakeConnection[], steps: number, seed: number): void {
  const rng = seededRandom(seed);
  for (let i = 0; i < steps; i++) {
    const conn = conns[rng.below(conns.length)]!;
    const seat = conn.seatId!;
    const other = seat === 'seat_0' ? 'seat_1' : 'seat_0';
    const hand = getZone(room.state, { seat, kind: 'HAND' });
    const field = getZone(room.state, { seat, kind: 'BATTLEFIELD' });
    const look = [...room.state.pendingLooks.values()].find((l) => l.seat === seat);
    const candidates: Intent[] = look
      ? [{ type: 'RESOLVE_LOOK', lookId: look.id, top: look.cardIds, bottom: [] }]
      : [
          { type: 'DRAW', count: 1 },
          { type: 'MILL', count: 1 },
          { type: 'EXILE_TOP', count: 1, faceDown: true },
          { type: 'LOOK', zone: { seat, kind: 'LIBRARY' }, count: 2, mode: 'SCRY' },
          { type: 'REVEAL_HAND', toSeats: [other] },
          { type: 'UNREVEAL_HAND' },
          { type: 'REVEAL_TOP', toSeats: [other] },
          { type: 'ADJUST_LIFE', seat: other, delta: -2 },
          { type: 'SET_PLAYER_COUNTER', seat, kind: 'poison', value: rng.below(5) },
          { type: 'ADD_LABEL', text: 'note', x: rng.below(100), y: rng.below(100) },
          { type: 'END_TURN' },
        ];
    if (hand[0]) {
      candidates.push({
        type: 'MOVE_CARD',
        cardId: hand[0] as ObjectId,
        to: { seat, kind: 'BATTLEFIELD' },
        x: rng.below(500),
        y: rng.below(300),
        faceDown: rng.below(3) === 0,
      });
    }
    if (field[0]) candidates.push({ type: 'TAP', cardIds: [field[0] as ObjectId], tapped: true });
    void room.handleIntent(conn, `c${i}`, candidates[rng.below(candidates.length)]!);
  }
}

function revive(room: Room, payload: Buffer, hooks = {}): Room {
  return Room.revive(room.state.roomId, room.state.code, room.state.mode, payload, seededRandom(7), hooks);
}

describe('persistance des parties en cours', () => {
  it('chaque siège voit exactement la même table après relecture, à chaque étape', () => {
    const { room, seats } = seatTable(3);
    room.startGame('seat_0');
    for (let round = 0; round < 8; round++) {
      play(room, seats, 25, round + 1);
      const payload = capture(room)!;
      expect(views(revive(room, payload))).toEqual(views(room));
    }
  });

  it('la sauvegarde garde ce que le replay ne garde pas : jetons de siège, connaissances accordées', () => {
    const { room, seats } = seatTable(2);
    room.startGame('seat_0');
    play(room, seats, 60, 3);
    const copy = revive(room, capture(room)!);
    for (const [id, seat] of room.state.seats) {
      const back = copy.state.seats.get(id)!;
      expect(back.seatToken).toBe(seat.seatToken);
      expect(back.handRevealedGranted).toEqual(seat.handRevealedGranted);
      expect(back.topRevealedGranted).toEqual(seat.topRevealedGranted);
      expect(back.connected).toBe(false);
    }
    for (const [id, obj] of room.state.objects) {
      expect(copy.state.objects.get(id)!.knownTo).toEqual(obj.knownTo);
      expect(copy.state.objects.get(id)!.card).toEqual(obj.card);
    }
    expect(copy.state.zones).toEqual(room.state.zones);
    expect(copy.state.seq).toBe(room.state.seq + SEQ_JUMP_ON_REVIVE);
  });

  it('un joueur reprend son siège avec son jeton et la partie continue', () => {
    const { room, a, seats } = seatTable(2);
    room.startGame('seat_0');
    play(room, seats, 30, 5);
    const token = room.state.seats.get('seat_0')!.seatToken;
    const copy = revive(room, capture(room)!);

    const back = fakeConnection('retour');
    copy.addConnection(back);
    expect(copy.resumeSeat(back, token)?.id).toBe('seat_0');
    expect(copy.state.seats.get('seat_0')!.connected).toBe(true);
    // Ni le client resté à la sauvegarde, ni celui qui a reçu des events
    // perdus avec l'ancien processus, ne reçoivent un delta : seulement un
    // snapshot, la seule réponse vraie après une relecture.
    const saved = room.state.seq;
    expect(a.lastSeq).toBeLessThanOrEqual(saved);
    for (const since of [a.lastSeq, saved, saved + 1, saved + 500]) {
      expect(copy.deltaFor('seat_0', since)).toBeNull();
    }

    const before = getZone(copy.state, { seat: 'seat_0', kind: 'HAND' }).length;
    const look = [...copy.state.pendingLooks.values()].find((l) => l.seat === 'seat_0');
    if (look) void copy.handleIntent(back, 'r0', { type: 'RESOLVE_LOOK', lookId: look.id, top: look.cardIds, bottom: [] });
    void copy.handleIntent(back, 'r1', { type: 'DRAW', count: 1 });
    expect(getZone(copy.state, { seat: 'seat_0', kind: 'HAND' }).length).toBe(before + 1);
  });

  it('le replay reprend au pas sauvegardé, dans le même enregistrement', () => {
    const frames: ReplayFrame[] = [];
    const resumed: Array<{ startSeq: number; upTo: number }> = [];
    let opened = 0;
    const sink: ReplaySink = {
      open: () => {
        opened += 1;
      },
      append: (_r, _s, f) => frames.push(...f),
      close: () => undefined,
      resume: (_r, startSeq, upTo) => resumed.push({ startSeq, upTo }),
    };
    const room = new Room('room-1', 'TEST01', 'COMMANDER', seededRandom(1), { replaySink: sink });
    const conns = [fakeConnection('a'), fakeConnection('b')];
    conns.forEach((c, i) => {
      room.addConnection(c);
      room.sitDown(c, i, `J${i}`, null);
      const names = Array.from({ length: 20 }, (_, n) => `Carte ${n} J${i}`);
      room.loadDeck(`seat_${i}`, deck(`Deck ${i}`, names, `Chef ${i}`), null);
    });
    room.startGame('seat_0');
    play(room, conns, 20, 9);
    const payload = capture(room)!;
    const savedSeq = room.state.seq;
    // Tout ce qui précède la sauvegarde est parti vers la base.
    expect(frames.at(-1)?.seq).toBe(room.replayStats!.lastSeq);

    const copy = revive(room, payload, { replaySink: sink });
    expect(opened).toBe(1);
    expect(resumed).toHaveLength(1);
    expect(resumed[0]!.upTo).toBe(room.replayStats!.lastSeq);
    expect(copy.replayStats).toEqual(room.replayStats);

    const back = fakeConnection('retour');
    copy.addConnection(back);
    copy.resumeSeat(back, room.state.seats.get('seat_0')!.seatToken);
    copy.saveNow();
    const after = copy.replayStats!;
    expect(after.lastSeq).toBeGreaterThan(savedSeq);
    expect(after.eventCount).toBeGreaterThan(room.replayStats!.eventCount);
  });

  it('une sauvegarde d’un autre format n’est pas relue', () => {
    const { room } = seatTable(2);
    room.startGame('seat_0');
    const raw = JSON.parse(gunzipSync(capture(room)!).toString('utf8')) as { format: number };
    raw.format = SAVE_FORMAT + 1;
    expect(() => decodeRoom(gzipSync(JSON.stringify(raw)))).toThrow(SaveFormatError);
    expect(() => decodeRoom(Buffer.from('pas du gzip'))).toThrow();
  });

  it('une table close ne se sauvegarde pas : elle efface sa sauvegarde', () => {
    const dropped: string[] = [];
    const saved: string[] = [];
    const { room } = seatTable(2);
    Object.assign((room as unknown as { hooks: object }).hooks, {
      saveState: (id: string) => saved.push(id),
      dropState: (id: string) => dropped.push(id),
    });
    room.startGame('seat_0');
    room.close('Alice');
    expect(dropped).toEqual(['room-1']);
    expect(saved).toEqual([]);
    room.dispose();
  });

  /*
   * **Garde du format.** Si cette liste change, la forme de l'état a changé :
   * une sauvegarde écrite par la version précédente ne se relirait pas
   * correctement. Incrémenter `SAVE_FORMAT` (persist.ts), puis mettre la liste
   * à jour ici.
   */
  it('la forme de l’état est celle du format en service', () => {
    const { room } = seatTable(2);
    room.startGame('seat_0');
    const seat = room.state.seats.get('seat_0')!;
    const obj = room.state.objects.values().next().value!;
    const shape = {
      format: SAVE_FORMAT,
      state: Object.keys(room.state).sort(),
      seat: Object.keys(seat).sort(),
      object: Object.keys(obj).sort(),
    };
    expect(shape).toMatchInlineSnapshot(`
      {
        "format": 1,
        "object": [
          "card",
          "controller",
          "counters",
          "faceDown",
          "flipped",
          "id",
          "isFoil",
          "kind",
          "knownTo",
          "origin",
          "owner",
          "rotation",
          "sortIndex",
          "tapped",
          "x",
          "y",
          "zone",
        ],
        "seat": [
          "cardBackUrl",
          "color",
          "commanderDamage",
          "commanderTax",
          "conceded",
          "connected",
          "deckName",
          "deckSnapshotId",
          "disconnectedAt",
          "displayName",
          "handRevealedGranted",
          "handRevealedTo",
          "id",
          "joinedAtSeq",
          "life",
          "playerCounters",
          "playmatUrl",
          "seatIndex",
          "seatToken",
          "topRevealedGranted",
          "topRevealedId",
          "topRevealedPublishedTo",
          "topRevealedTo",
          "userId",
        ],
        "state": [
          "activeSeat",
          "arrows",
          "closed",
          "code",
          "createdAt",
          "hostSeat",
          "labels",
          "lastActivityAt",
          "log",
          "mode",
          "objects",
          "pendingLooks",
          "phase",
          "roomId",
          "seats",
          "seq",
          "status",
          "turnNumber",
          "zones",
        ],
      }
    `);
    expect(encodeRoom(room.state, null).length).toBeGreaterThan(0);
  });
});
