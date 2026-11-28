/**
 * Stockage des parties sauvegardées (`GameRoomState`), en différé.
 *
 * **Une seule écriture en vol par table, et seule la dernière compte.** Une
 * sauvegarde part au plus toutes les deux secondes ; si la base est lente, la
 * suivante attend la précédente, et une troisième arrivée entre-temps remplace
 * la deuxième au lieu de s'empiler. L'ordre est donc garanti — une sauvegarde
 * ancienne n'écrase jamais une récente — et la file ne grossit jamais.
 *
 * Les échecs sont avalés, comme ceux du journal et du replay : une base
 * indisponible fait perdre la reprise après redémarrage, jamais la partie.
 */
import { prisma } from '../db.js';
import { SAVE_FORMAT } from './persist.js';

type Op = { kind: 'SAVE'; seq: number; payload: Buffer } | { kind: 'DROP' };

const writers = new Map<string, Promise<void>>();
const latest = new Map<string, Op>();

let warn: (msg: string) => void = (msg) => console.error(msg);

/** Branche le journal du serveur (Fastify) à la place de la console. */
export function setSavedRoomsLogger(log: (msg: string) => void): void {
  warn = log;
}

async function apply(roomId: string, op: Op): Promise<void> {
  if (op.kind === 'DROP') {
    await prisma.gameRoomState.deleteMany({ where: { roomId } });
    return;
  }
  const data = { format: SAVE_FORMAT, seq: op.seq, payload: new Uint8Array(op.payload) };
  await prisma.gameRoomState.upsert({ where: { roomId }, create: { roomId, ...data }, update: data });
}

function schedule(roomId: string, op: Op): void {
  latest.set(roomId, op);
  if (writers.has(roomId)) return;
  const run = (async () => {
    // La boucle et le retrait de `writers` se décident dans le même tour
    // synchrone : une opération déposée pendant la dernière écriture est donc
    // toujours vue, soit par cette boucle, soit par un nouvel écrivain.
    for (let next = latest.get(roomId); next; next = latest.get(roomId)) {
      latest.delete(roomId);
      try {
        await apply(roomId, next);
      } catch (err) {
        warn(`Sauvegarde de la table ${roomId} en échec : ${(err as Error).message}`);
      }
    }
    writers.delete(roomId);
  })();
  writers.set(roomId, run);
}

export function saveRoomState(roomId: string, seq: number, payload: Buffer): void {
  schedule(roomId, { kind: 'SAVE', seq, payload });
}

export function dropRoomState(roomId: string): void {
  schedule(roomId, { kind: 'DROP' });
}

/** Attend la fin des écritures en cours. Appelé à l'arrêt du serveur. */
export async function drainStateWrites(): Promise<void> {
  while (writers.size > 0) await Promise.all([...writers.values()]);
}

/** La sauvegarde d'une table, si elle est au format du code en service. */
export async function loadRoomState(roomId: string): Promise<Buffer | null> {
  const row = await prisma.gameRoomState.findUnique({ where: { roomId } });
  if (!row) return null;
  if (row.format !== SAVE_FORMAT) {
    warn(`Table ${roomId} : sauvegarde au format ${row.format}, attendu ${SAVE_FORMAT} ; elle repart vide.`);
    dropRoomState(roomId);
    return null;
  }
  return Buffer.from(row.payload);
}

/**
 * Les sauvegardes que personne n'est revenu chercher.
 *
 * Le pendant, pour les tables qu'aucun processus ne tient en mémoire, de la
 * libération d'une room vide après `maxAgeMs` d'inactivité : la sauvegarde est
 * effacée et la table close. Rend les codes des tables closes.
 */
export async function closeStaleSavedRooms(
  maxAgeMs: number,
  isLive: (roomCode: string) => boolean,
): Promise<string[]> {
  const cutoff = new Date(Date.now() - maxAgeMs);
  const stale = await prisma.gameRoomState.findMany({
    where: { updatedAt: { lt: cutoff } },
    select: { roomId: true, room: { select: { code: true } } },
    take: 50,
  });
  const closed: string[] = [];
  for (const row of stale) {
    if (isLive(row.room.code)) continue;
    await prisma.gameRoomState.deleteMany({ where: { roomId: row.roomId } }).catch(() => undefined);
    await prisma.gameRoom
      .updateMany({ where: { id: row.roomId, status: { not: 'ENDED' } }, data: { status: 'ENDED', endedAt: new Date() } })
      .catch(() => undefined);
    closed.push(row.room.code);
  }
  return closed;
}
