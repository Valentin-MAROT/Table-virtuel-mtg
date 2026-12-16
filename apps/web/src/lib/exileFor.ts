/**
 * Exiler le dessus d'une bibliothèque **pour un autre** (*Gonti, Night
 * Minister*, *Etali*…).
 *
 * Deux gestes, et le serveur n'en admet pas d'autre : prendre le dessus d'un
 * adversaire pour soi, ou exiler le sien pour un adversaire. Dans les deux cas
 * la carte arrive dans l'exil du bénéficiaire, qui la contrôle et peut la
 * jouer ; face cachée, il est seul à la connaître.
 *
 * Le menu de bibliothèque offre les cas courants en un clic ; ce dialogue sert
 * le reste — choisir le joueur, le nombre, la face — et c'est aussi le chemin
 * du panneau des zones, sans clic droit (`CLAUDE.md`, jeu au doigt).
 */
import type { Intent, SeatId, SeatSummary } from '@mtg/shared';
import { openDialog } from '../components/Dialog.js';
import type { BoundT } from './i18n/index.js';

type Send = (intent: Intent) => unknown;

/** Prendre le dessus de la bibliothèque de `victim`, pour soi. */
export function askTakeTop(send: Send, t: BoundT, victim: SeatSummary): void {
  void openDialog({
    title: t('exileFor.titleTake', { name: victim.displayName }),
    description: t('exileFor.descriptionTake', { name: victim.displayName }),
    submitLabel: t('exileFor.submit'),
    memory: 'exile-for-take',
    fields: [
      faceField(t),
      { name: 'count', label: t('exileFor.count'), numeric: true, initial: '1', quick: quickCounts },
    ],
  }).then((result) => {
    const count = countOf(result?.values['count']);
    if (!result || count === null) return;
    send({
      type: 'EXILE_TOP',
      count,
      library: victim.id,
      ...(result.values['face'] === 'down' ? { faceDown: true } : {}),
    });
  });
}

/** Exiler le dessus de sa propre bibliothèque pour un autre joueur. */
export function askGiveTop(send: Send, t: BoundT, others: SeatSummary[]): void {
  if (others.length === 0) return;
  void openDialog({
    title: t('exileFor.title'),
    description: t('exileFor.description'),
    submitLabel: t('exileFor.submit'),
    memory: 'exile-for-give',
    fields: [
      {
        name: 'seat',
        label: t('exileFor.player'),
        options: others.map((seat) => ({ value: seat.id, label: seat.displayName })),
        initial: others[0]!.id,
      },
      faceField(t),
      { name: 'count', label: t('exileFor.count'), numeric: true, initial: '1', quick: quickCounts },
    ],
  }).then((result) => {
    const count = countOf(result?.values['count']);
    const forSeat = result?.values['seat'] as SeatId | undefined;
    if (!result || count === null || !forSeat || !others.some((s) => s.id === forSeat)) return;
    send({
      type: 'EXILE_TOP',
      count,
      forSeat,
      ...(result.values['face'] === 'down' ? { faceDown: true } : {}),
    });
  });
}

const quickCounts = [1, 2, 3, 4].map((n) => ({ label: String(n), value: String(n) }));

function faceField(t: BoundT) {
  return {
    name: 'face',
    label: t('exileFor.face'),
    options: [
      { value: 'down', label: t('exileFor.faceDown') },
      { value: 'up', label: t('exileFor.faceUp') },
    ],
    initial: 'down',
  };
}

function countOf(raw: string | undefined): number | null {
  const n = Number.parseInt(raw ?? '', 10);
  return Number.isFinite(n) && n >= 1 && n <= 200 ? n : null;
}
