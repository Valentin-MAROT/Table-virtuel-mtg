/**
 * La feuille d'une carte, au doigt.
 *
 * À la souris, une carte se lit au survol (`CardPreview`) et s'actionne au clic
 * droit (`CardMenu`, flottant sous le curseur). Au doigt, aucun des deux
 * n'existe : on touche la carte, et la feuille ouvre **les deux à la fois** —
 * l'illustration en grand, à lire, et la liste des actions, à toucher.
 *
 * Elle se pose sur le **côté droit**, pas en bas : la table se joue en paysage,
 * où la hauteur est la dimension rare. Une feuille montante couvrirait la moitié
 * d'un écran de 390 px ; posée sur le côté, elle prend la hauteur entière, que
 * la carte occupe justement bien (une carte est plus haute que large).
 *
 * Les entrées sont celles du menu, rendues ici en grand : rien n'est dupliqué,
 * chaque action reste écrite une seule fois dans `CardMenu`.
 */
import { Fragment, useState } from 'react';
import type { CardView } from '@mtg/shared';
import { CARD_HEIGHT, CARD_WIDTH, cardMeta, isDoubleFaced, scryfallImage } from '../lib/cards.js';
import { localizedCard } from '../lib/cardLocalization.js';
import { resolveCardImage } from '../lib/i18n/index.js';
import { useForceLocalizedPrinting, useLanguage } from '../store/prefs.js';
import { menuJustOpenedByTouch } from './DragLayer.js';

export interface SheetEntry {
  label: string;
  run?: () => void;
  danger?: boolean;
  separatorBefore?: boolean;
  submenu?: SheetEntry[];
}

/** Une ligne de feuille : 44 px de haut, la cible minimale d'un doigt. */
const SHEET_ENTRY =
  'flex min-h-11 w-full items-center justify-between gap-2 px-4 py-2 text-left text-sm font-medium transition-colors active:bg-slate-700/80';

export function CardSheet({
  card,
  title,
  badge,
  onClose,
  children,
}: {
  card: CardView;
  title: string;
  badge?: React.ReactNode;
  onClose: () => void;
  children: React.ReactNode;
}): React.ReactElement {
  return (
    <>
      <div
        className="fixed inset-0 z-40 bg-slate-950/60"
        data-test="card-sheet-backdrop"
        onClick={() => menuJustOpenedByTouch() || onClose()}
        onContextMenu={(event) => event.preventDefault()}
      />
      <div
        className="card-sheet pointer-events-none fixed inset-y-0 right-0 z-50 flex items-stretch gap-3"
        data-test="card-menu"
        data-sheet="true"
        style={{
          paddingTop: 'max(0.75rem, env(safe-area-inset-top))',
          paddingBottom: 'max(0.75rem, env(safe-area-inset-bottom))',
          paddingRight: 'max(0.75rem, env(safe-area-inset-right))',
        }}
        onClickCapture={(event) => {
          // Le clic émis au lever du doigt qui a ouvert la feuille ne doit
          // déclencher aucune entrée : il appartient au geste d'ouverture.
          if (!menuJustOpenedByTouch()) return;
          event.stopPropagation();
          event.preventDefault();
        }}
      >
        <SheetImage card={card} title={title} />
        <div className="pointer-events-auto flex w-64 shrink-0 flex-col overflow-hidden rounded-xl border border-slate-700/80 bg-slate-900/95 shadow-2xl shadow-black/80">
          <div className="flex items-center gap-2 border-b border-slate-800 py-1 pl-4 pr-1">
            <p className="min-w-0 flex-1 truncate text-sm font-semibold text-slate-100">{title}</p>
            {badge}
            <button
              aria-label="Fermer"
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-lg text-slate-300 active:bg-slate-800"
              data-test="card-sheet-close"
              onClick={onClose}
              type="button"
            >
              ✕
            </button>
          </div>
          <div className="scrollbar-thin min-h-0 flex-1 overflow-y-auto overscroll-contain py-1">{children}</div>
        </div>
      </div>
    </>
  );
}

/**
 * Les entrées, en accordéon.
 *
 * Le menu flottant ouvre ses tiroirs **à côté** de lui ; dans une feuille déjà
 * collée au bord, il n'y a pas d'à-côté. Un tiroir se déplie donc sous sa
 * catégorie, et un second toucher le replie.
 */
export function SheetEntries({ entries }: { entries: SheetEntry[] }): React.ReactElement {
  const [open, setOpen] = useState<string | null>(null);
  return (
    <>
      {entries.map((entry) => (
        <Fragment key={entry.label}>
          <button
            aria-expanded={entry.submenu ? open === entry.label : undefined}
            className={`${SHEET_ENTRY} ${
              entry.danger ? 'text-rose-300' : 'text-slate-100'
            } ${entry.separatorBefore ? 'mt-1 border-t border-slate-800/80' : ''} ${
              open === entry.label ? 'bg-slate-800/90' : ''
            }`}
            data-test="card-sheet-entry"
            onClick={() =>
              entry.submenu ? setOpen((current) => (current === entry.label ? null : entry.label)) : entry.run?.()
            }
            type="button"
          >
            <span className="min-w-0 flex-1">{entry.label}</span>
            {entry.submenu && (
              <span
                aria-hidden
                className={`shrink-0 text-slate-400 transition-transform ${open === entry.label ? 'rotate-90' : ''}`}
              >
                ›
              </span>
            )}
          </button>
          {entry.submenu && open === entry.label && (
            <div className="border-l-2 border-slate-700 bg-slate-950/50 ml-4" data-test="card-submenu">
              {entry.submenu.map((sub) => (
                <button
                  key={sub.label}
                  className={`${SHEET_ENTRY} ${sub.danger ? 'text-rose-300' : 'text-slate-200'}`}
                  data-test="card-sheet-entry"
                  onClick={() => sub.run?.()}
                  type="button"
                >
                  {sub.label}
                </button>
              ))}
            </div>
          )}
        </Fragment>
      ))}
    </>
  );
}

/**
 * L'illustration, à la hauteur de l'écran.
 *
 * Même source que l'aperçu au survol (`CardPreview`) : impression localisée si
 * elle existe, sinon l'image anglaise de Scryfall. Une carte dont l'identité
 * nous est cachée ne montre rien — la feuille garde ses actions, qui ne
 * révèlent rien.
 *
 * Une carte double face s'y retourne d'un toucher : au survol, on montrait les
 * deux faces côte à côte, ce qu'une feuille déjà large n'a pas la place de faire.
 */
function SheetImage({ card, title }: { card: CardView; title: string }): React.ReactElement | null {
  const language = useLanguage();
  const forceLocalizedPrinting = useForceLocalizedPrinting();
  const [otherFace, setOtherFace] = useState(false);
  if (card.faceDown !== false) return null;

  const meta = cardMeta(card.scryfallId);
  const twoFaces = isDoubleFaced(meta);
  const shownFace = (card.flipped && twoFaces ? 1 : 0) ^ (otherFace && twoFaces ? 1 : 0);
  const src =
    resolveCardImage({
      card: meta ?? { scryfallId: card.scryfallId },
      localized: localizedCard(card.scryfallId, language),
      language,
      face: shownFace,
      allowSubstitute: forceLocalizedPrinting,
    }).url ?? scryfallImage(card.scryfallId, 'large', shownFace === 0 ? 'front' : 'back');

  return (
    <div className="pointer-events-auto flex min-w-0 flex-col items-center justify-center gap-2">
      <img
        alt={title}
        className="min-h-0 rounded-[4.75%/3.5%] shadow-2xl shadow-black/90 ring-1 ring-white/20"
        data-test="card-sheet-image"
        draggable={false}
        src={src}
        style={{
          // La hauteur de l'écran, plafonnée : au-delà de 520 px une carte
          // n'apprend plus rien, elle masque seulement la table.
          height: `min(calc(100dvh - 1.5rem - ${twoFaces ? '3.25rem' : '0px'}), 520px)`,
          aspectRatio: `${CARD_WIDTH} / ${CARD_HEIGHT}`,
          maxWidth: '45vw',
          objectFit: 'contain',
        }}
      />
      {twoFaces && (
        <button
          className="min-h-11 rounded-lg border border-slate-700 bg-slate-900/90 px-4 text-sm text-slate-200 active:bg-slate-800"
          data-test="card-sheet-flip"
          onClick={() => setOtherFace((v) => !v)}
          type="button"
        >
          Voir l’autre face
        </button>
      )}
    </div>
  );
}
