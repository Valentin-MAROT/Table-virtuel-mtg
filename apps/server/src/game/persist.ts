/**
 * Sauvegarde d'une partie en cours, pour qu'elle survive à un redémarrage.
 *
 * **Tout l'état, sans liste de champs.** `GameState` est fait d'objets simples,
 * de `Map` et de `Set` : l'encodage marque les deux derniers et les restitue à
 * la relecture, quel que soit leur emplacement. Un champ ajouté demain à un
 * siège ou à un objet est donc sauvegardé sans que personne ait à y penser —
 * c'est l'erreur qu'une sérialisation champ par champ (`replay/dump.ts`, qui a
 * ses propres raisons de trier) finit toujours par commettre.
 *
 * **Ce qui ne survit pas, volontairement** : le tampon de resynchronisation (les
 * clients reçoivent un snapshot complet à leur retour, cf. `deltaFor`), la pile
 * d'annulation (dix secondes de validité), les curseurs. Rien de tout cela ne
 * fait partie de la partie.
 *
 * **Le format est versionné.** On redémarre surtout pour déployer, donc juste
 * après un changement de code : une sauvegarde écrite par une version dont la
 * forme d'état diffère n'est pas relue — la table repart vide, comme avant que
 * la persistance existe, plutôt qu'à moitié restaurée. Changer la forme de
 * `GameState`, `SeatState` ou `GameObjectState` impose donc d'incrémenter
 * `SAVE_FORMAT` ; `test/persistance.test.ts` le rappelle.
 */
import { gunzipSync, gzipSync } from 'node:zlib';
import type { ObjectId } from '@mtg/shared';
import type { CardData, GameState } from './state.js';

export const SAVE_FORMAT = 1;

/** Avancement de l'enregistrement du replay, pour le reprendre au même pas. */
export interface ReplayProgress {
  startSeq: number;
  eventCount: number;
  bytes: number;
  truncated: boolean;
  lastSeq: number;
}

interface SavedRoom {
  format: number;
  /** Données de carte, une fois par carte distincte. */
  cards: CardData[];
  /** L'état, chaque `obj.card` remplacé par son rang dans `cards`. */
  state: unknown;
  replay: ReplayProgress | null;
}

const MAP = '$map';
const SET = '$set';

function replacer(_key: string, value: unknown): unknown {
  if (value instanceof Map) return { [MAP]: [...value.entries()] };
  if (value instanceof Set) return { [SET]: [...value] };
  return value;
}

function reviver(_key: string, value: unknown): unknown {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    const keys = Object.keys(value);
    if (keys.length === 1 && keys[0] === MAP) return new Map((value as Record<string, never>)[MAP]);
    if (keys.length === 1 && keys[0] === SET) return new Set((value as Record<string, never>)[SET]);
  }
  return value;
}

/** Encode l'état d'une room, compressé, prêt pour la base. */
export function encodeRoom(state: GameState, replay: ReplayProgress | null): Buffer {
  const cards: CardData[] = [];
  const index = new Map<string, number>();
  const objects = new Map<ObjectId, unknown>();
  for (const [id, obj] of state.objects) {
    const key = JSON.stringify(obj.card);
    let at = index.get(key);
    if (at === undefined) {
      at = cards.length;
      cards.push(obj.card);
      index.set(key, at);
    }
    objects.set(id, { ...obj, card: at });
  }
  const saved: SavedRoom = { format: SAVE_FORMAT, cards, state: { ...state, objects }, replay };
  return gzipSync(JSON.stringify(saved, replacer));
}

export class SaveFormatError extends Error {}

/**
 * L'inverse. Lève `SaveFormatError` si la sauvegarde n'est pas relisible par
 * cette version : l'appelant repart alors d'une table vide.
 */
export function decodeRoom(payload: Buffer): { state: GameState; replay: ReplayProgress | null } {
  const saved = JSON.parse(gunzipSync(payload).toString('utf8'), reviver) as SavedRoom;
  if (saved.format !== SAVE_FORMAT) {
    throw new SaveFormatError(`format ${saved.format}, attendu ${SAVE_FORMAT}`);
  }
  const state = saved.state as GameState;
  if (!(state.objects instanceof Map) || !(state.seats instanceof Map) || !(state.zones instanceof Map)) {
    throw new SaveFormatError('état incomplet');
  }
  for (const obj of state.objects.values()) {
    const at = obj.card as unknown as number;
    const card = saved.cards[at];
    if (!card) throw new SaveFormatError(`carte ${String(at)} absente`);
    obj.card = card;
  }

  /*
   * Personne n'est connecté à une room qu'on vient de relire : les sockets
   * sont morts avec l'ancien processus. Chaque siège reprend comme après une
   * coupure ordinaire — `resumeSeat` le rendra présent à son retour, et les
   * consultations en cours s'abandonneront au délai habituel s'il ne revient
   * pas (`sweepLooks` compte depuis `disconnectedAt`).
   */
  const now = Date.now();
  for (const seat of state.seats.values()) {
    seat.connected = false;
    seat.disconnectedAt = now;
  }
  state.lastActivityAt = now;
  return { state, replay: saved.replay };
}
