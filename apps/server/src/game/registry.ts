/**
 * Registre des rooms vivantes de ce processus.
 *
 * L'état de partie vit en mémoire ; la base ne sert qu'à retrouver la room, à
 * journaliser et à figer les decks. Un déploiement multi-instances exigerait de
 * router une room vers un processus unique (affinité par code de room).
 */
import { GAME_MODES, type GameMode, type LogEntry } from '@mtg/shared';
import { prisma } from '../db.js';
import { Room, type RoomHooks } from './room.js';
import { closeAbandonedReplays, prismaReplaySink } from '../replay/store.js';
import { closeStaleSavedRooms, dropRoomState, loadRoomState, saveRoomState } from './saved-rooms.js';
import { reportPrintingToDeck } from '../decks/printing-sync.js';
import type { CardData } from './state.js';

const rooms = new Map<string, Room>();
/** Au-delà, une room sans activité est libérée. */
const ROOM_IDLE_MS = 6 * 60 * 60 * 1000;

async function persistLog(roomId: string, entries: LogEntry[]): Promise<void> {
  await prisma.gameLog
    .createMany({
      data: entries.map((e) => ({
        roomId,
        seq: e.seq,
        type: 'LOG',
        payload: { text: e.text, cardIds: e.cardIds, actor: e.actor, turn: e.turn ?? null } as never,
      })),
      skipDuplicates: true,
    })
    .catch(() => undefined);
}

async function lookupCard(scryfallId: string): Promise<CardData | null> {
  const card = await prisma.card.findUnique({ where: { scryfallId } });
  if (!card) return null;
  return {
    scryfallId: card.scryfallId,
    name: card.name,
    setCode: card.setCode,
    collectorNumber: card.collectorNumber,
    typeLine: card.typeLine,
    manaCost: card.manaCost,
    colorIdentity: card.colorIdentity,
    layout: card.layout,
    imageUris: card.imageUris,
    faces: card.faces,
  };
}

/**
 * Ramène un mode enregistré vers un mode encore proposé.
 *
 * Planechase a été retiré du produit, mais sa valeur reste dans l'enum Prisma :
 * la supprimer casserait les parties déjà en base. Une table ouverte à l'époque
 * repart donc en Commander plutôt que de faire échouer son chargement.
 */
function supportedMode(mode: string): GameMode {
  return (GAME_MODES as readonly string[]).includes(mode) ? (mode as GameMode) : 'COMMANDER';
}

/**
 * Les chargements en cours, par code de table.
 *
 * **Deux demandes simultanées pour une table pas encore chargée ne doivent
 * jamais en fabriquer deux.** `getRoom` regardait la mémoire, ne trouvait rien,
 * puis attendait la base : une seconde demande arrivée pendant cette attente ne
 * trouvait rien non plus, et chacune créait sa `Room` — la seconde écrasant la
 * première dans le registre. Le joueur connecté à la première s'asseyait donc
 * dans une table que plus personne ne pouvait rejoindre : son lien d'invitation
 * menait à l'autre, vide, et lui-même la perdait au premier rechargement
 * (« personne encore », son siège disparu). Le cas se produit à l'ouverture
 * d'une table neuve, quand la page interroge `/api/rooms/:code` au moment où
 * son socket se connecte. On partage donc la promesse du premier chargement.
 */
const loading = new Map<string, Promise<Room | null>>();

export async function getRoom(code: string): Promise<Room | null> {
  const existing = rooms.get(code);
  if (existing) return existing;

  const pending = loading.get(code);
  if (pending) return pending;

  const load = loadRoom(code).finally(() => loading.delete(code));
  loading.set(code, load);
  return load;
}

async function loadRoom(code: string): Promise<Room | null> {
  const record = await prisma.gameRoom.findUnique({ where: { code } });
  if (!record) return null;
  // Une autre voie a pu poser la table pendant l'attente : elle fait foi.
  const arrived = rooms.get(code);
  if (arrived) return arrived;

  const hooks: RoomHooks = {
    persistLog: (roomId, entries) => void persistLog(roomId, entries),
    lookupCard,
    replaySink: prismaReplaySink,
    // Le choix d'impression fait en partie survit à la partie : il redescend
    // sur le deck du compte. Sans attente ni exception qui remonte.
    syncDeckPrinting: reportPrintingToDeck,
    saveState: saveRoomState,
    dropState: dropRoomState,
  };
  const mode = supportedMode(record.gameMode);

  /*
   * **Une partie interrompue par un redémarrage reprend où elle en était.**
   * Les joueurs se reconnectent seuls : leur client présente son jeton de
   * siège et reçoit un snapshot complet (`deltaFor` ne peut rien rejouer d'un
   * processus mort). Une sauvegarde illisible — format d'une autre version,
   * données abîmées — n'est pas une panne : la table repart vide, comme
   * avant que la persistance existe.
   */
  let room: Room | null = null;
  if (record.status !== 'ENDED') {
    const saved = await loadRoomState(record.id).catch(() => null);
    if (saved) {
      try {
        room = Room.revive(record.id, record.code, mode, saved, undefined, hooks);
      } catch (err) {
        console.error(`Table ${code} : sauvegarde illisible (${(err as Error).message}) ; elle repart vide.`);
        dropRoomState(record.id);
      }
    }
  } else {
    dropRoomState(record.id);
  }
  // Une autre voie a pu poser la table pendant la lecture de la sauvegarde.
  const raced = rooms.get(code);
  if (raced) return raced;

  room ??= new Room(record.id, record.code, mode, undefined, hooks);
  // Une table close ne se rouvre pas en la rechargeant depuis la base : sans
  // cela, il suffisait de recharger la page pour ressusciter une room close et
  // s'y rasseoir comme si de rien n'était.
  if (record.status === 'ENDED') {
    room.state.status = 'ENDED';
    room.state.closed = true;
  }
  rooms.set(code, room);
  return room;
}

/**
 * Sauvegarde toutes les tables vivantes et attend que la base l'ait reçu.
 * Appelé à l'arrêt du serveur, avant de fermer les sockets.
 */
export function saveAllRooms(): number {
  for (const room of rooms.values()) room.saveNow();
  return rooms.size;
}

/**
 * La room vivante, si elle l'est — sans jamais la ressusciter.
 *
 * `getRoom` charge depuis la base : l'appeler pour lister « mes tables »
 * réveillerait toutes les rooms endormies d'un coup, alors qu'on ne veut que
 * regarder celles qui tournent encore.
 */
export function peekRoom(code: string): Room | undefined {
  return rooms.get(code);
}

export function forgetRoom(code: string): void {
  rooms.delete(code);
}

/** Entretien périodique : consultations abandonnées, rooms oubliées. */
export function sweepRooms(log: { info: (msg: string) => void }): void {
  for (const [code, room] of rooms) {
    room.sweepLooks();
    if (room.isEmpty && room.idleMs > ROOM_IDLE_MS) {
      rooms.delete(code);
      room.dispose();
      dropRoomState(room.state.roomId);
      log.info(`Room ${code} libérée après inactivité.`);
      /*
       * **Une table abandonnée passe à `ENDED` — et son replay se referme avec
       * elle.**
       *
       * C'est l'autre chemin vers `ENDED`, à côté de l'hôte qui clôt. Sans
       * l'appel ci-dessous, une partie quittée sans `GAME_ENDED` gardait un
       * enregistrement ouvert pour toujours, donc illisible pour toujours :
       * ses joueurs n'auraient jamais eu de replay. Et l'inverse ne peut pas
       * se produire — `isEmpty` veut dire « plus aucun socket », donc plus
       * personne assis à qui le replay livrerait la partie en cours.
       */
      room.abandonReplay('TIMEOUT');
      void prisma.gameRoom
        .update({ where: { code }, data: { status: 'ENDED', endedAt: new Date() } })
        .catch(() => undefined);
    }
  }

  /*
   * Le même ménage, pour les tables qu'aucun processus ne tient plus en
   * mémoire — typiquement celles qu'un redémarrage du serveur a emportées en
   * pleine partie. Personne ne viendra jamais émettre leur `GAME_ENDED`.
   */
  //
  // Les sauvegardes d'abord : une table qu'un redémarrage a interrompue et dont
  // la sauvegarde est encore fraîche n'est pas abandonnée — ses joueurs peuvent
  // revenir, et son replay doit rester ouvert pour eux (`closeAbandonedReplays`
  // l'épargne tant que la sauvegarde existe). Passé le délai, la sauvegarde
  // part, la table est close, et le replay suit au même passage.
  void (async () => {
    await closeStaleSavedRooms(ROOM_IDLE_MS, (code) => rooms.has(code));
    await closeAbandonedReplays(ROOM_IDLE_MS, (code) => rooms.has(code));
  })().catch(() => undefined);
}

export function liveRoomCount(): number {
  return rooms.size;
}
