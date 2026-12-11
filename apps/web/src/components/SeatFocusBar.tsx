/**
 * Un plateau à la fois.
 *
 * Sur un téléphone, la table entière ne se lit pas : à deux joueurs une carte
 * y fait une quinzaine de pixels, à quatre moins de dix. On regarde donc un
 * siège à la fois — le sien, ou celui de l'adversaire qu'on choisit — et la
 * table entière reste à un toucher, pour voir d'un coup d'œil où en est tout le
 * monde.
 *
 * Chaque pastille porte la couleur du siège, son nom et ses points de vie :
 * c'est ce qu'on veut savoir d'un adversaire **avant** d'aller regarder son
 * plateau.
 */
import { useState } from 'react';
import { useGame } from '../store/game.js';
import { focusTable } from './Table.js';
import { isCompactViewport } from '../lib/touch.js';

export function SeatFocusBar({ orientation }: { orientation: 'column' | 'row' }): React.ReactElement | null {
  const seats = useGame((s) => s.seats);
  const mySeat = useGame((s) => s.mySeat);
  const activeSeat = useGame((s) => s.turn.activeSeat);
  // Le cadrage d'ouverture est le sien en format compact, la table ailleurs
  // (voir `Table`) : la pastille allumée part du même endroit.
  const [current, setCurrent] = useState<string>(() =>
    isCompactViewport(window.innerWidth, window.innerHeight) ? (mySeat ?? 'all') : 'all',
  );
  if (!mySeat) return null;

  const ordered = [...seats].sort((a, b) => {
    if (a.id === mySeat) return -1;
    if (b.id === mySeat) return 1;
    return a.seatIndex - b.seatIndex;
  });

  const go = (target: string): void => {
    setCurrent(target);
    focusTable(target === 'all' ? 'all' : { seat: target });
  };

  const base =
    'flex min-h-11 items-center gap-1.5 rounded-lg border px-2 text-left text-xs font-medium shadow-sm backdrop-blur transition-colors active:scale-95';
  const tone = (on: boolean): string =>
    on
      ? 'border-sky-500/70 bg-sky-950/90 text-white'
      : 'border-slate-700 bg-slate-900/85 text-slate-200';

  return (
    <div
      className={`pointer-events-auto flex gap-1.5 ${orientation === 'column' ? 'flex-col' : 'flex-row flex-wrap'}`}
      data-test="seat-focus"
    >
      {ordered.map((seat) => {
        const me = seat.id === mySeat;
        return (
          <button
            key={seat.id}
            aria-pressed={current === seat.id}
            className={`${base} ${tone(current === seat.id)} ${orientation === 'column' ? 'w-full' : ''}`}
            data-seat={seat.id}
            data-test="seat-focus-seat"
            onClick={() => go(seat.id)}
            title={me ? 'Voir mon plateau' : `Voir le plateau de ${seat.displayName}`}
            type="button"
          >
            <span
              aria-hidden
              className={`h-6 w-1 shrink-0 rounded-full ${seat.id === activeSeat ? 'ring-2 ring-emerald-400/80' : ''}`}
              style={{ background: seat.color }}
            />
            <span className="flex min-w-0 flex-col leading-tight">
              <span className="truncate">{me ? 'Moi' : seat.displayName}</span>
              <span className="tabular-nums text-[0.7rem] text-slate-400">{seat.life} PV</span>
            </span>
          </button>
        );
      })}
      {ordered.length > 1 && (
        <button
          aria-pressed={current === 'all'}
          className={`${base} ${tone(current === 'all')} justify-center ${orientation === 'column' ? 'w-full' : ''}`}
          data-test="seat-focus-all"
          onClick={() => go('all')}
          title="Voir toute la table"
          type="button"
        >
          Table
        </button>
      )}
    </div>
  );
}
