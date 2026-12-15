import { OFFERED_MODES, TREACHERY_MIN_SEATS, seatCap, type OfferedMode } from '@mtg/shared';
import { useGame } from '../store/game.js';
import { useT } from '../lib/i18n/index.js';
import { treacheryCanStart } from './TreacheryPanel.js';

/** Noms de format : en anglais dans les deux langues, comme à l'accueil. */
const MODE_LABELS: Record<OfferedMode, string> = {
  COMMANDER: 'Commander',
  DUEL: 'Duel',
  TREACHERY: 'Treachery',
};

/**
 * Le bandeau du salon, une fois assis : le mode, ce qu'on attend, son deck et
 * le lancement.
 *
 * **Il dit qui décide.** Le serveur réserve `START_GAME` et `SET_MODE` à
 * l'hôte ; offrir ces boutons à tout le monde, c'était promettre un clic que le
 * serveur refusait. L'hôte voit donc le choix du mode et « Lancer la partie » ;
 * les autres voient le mode retenu et le nom de celui qui lancera.
 */
export function LobbyBar({ onOpenPreGame }: { onOpenPreGame: () => void }): React.ReactElement | null {
  const t = useT();
  const room = useGame((s) => s.room);
  const seats = useGame((s) => s.seats);
  const mySeat = useGame((s) => s.mySeat);
  const send = useGame((s) => s.send);
  if (!room) return null;

  const isHost = room.hostSeat != null && room.hostSeat === mySeat;
  const hostName = seats.find((seat) => seat.id === room.hostSeat)?.displayName ?? null;
  /** Les sièges qui n'ont pas encore de deck : lancer la partie leur est dû. */
  const waitingForDecks = seats.filter((seat) => !seat.deckName).map((seat) => seat.displayName);
  /**
   * Treachery ne distribue des identités qu'à partir de quatre joueurs : en
   * deçà le serveur refuse de lancer, et l'on dit combien il en manque.
   */
  const missingPlayers =
    room.mode === 'TREACHERY' && !treacheryCanStart(seats.length)
      ? Math.max(0, TREACHERY_MIN_SEATS - seats.length)
      : 0;
  const ready = waitingForDecks.length === 0 && missingPlayers === 0;

  /*
   * Ce qu'on attend, dans l'ordre où il faut le régler : les decks (le serveur
   * refuse de lancer sans), puis le nombre de joueurs, puis l'hôte.
   */
  const waiting =
    waitingForDecks.length > 0
      ? t('lobby.waitingDecks', { names: waitingForDecks.join(', ') })
      : missingPlayers > 0
        ? t('treachery.lobbyNeed', { count: missingPlayers })
        : isHost
          ? t('lobby.readyHost')
          : hostName
            ? t('lobby.readyGuest', { name: hostName })
            : t('lobby.readyGuestNoName');

  const modeName = (MODE_LABELS as Record<string, string>)[room.mode] ?? room.mode;

  return (
    <div
      className="pointer-events-auto mx-auto mb-2 flex w-fit max-w-[calc(100vw-1rem)] flex-wrap items-center gap-x-4 gap-y-2 rounded border border-edge bg-panel px-4 py-2 text-sm"
      data-test="lobby-bar"
    >
      {/* Le mode : un choix pour l'hôte, une information pour les autres. */}
      <div className="flex items-center gap-2">
        <span className="text-xs uppercase tracking-wider text-slate-500">{t('lobby.mode')}</span>
        {isHost ? (
          <div aria-label={t('lobby.mode')} className="flex overflow-hidden rounded border border-edge" role="group">
            {OFFERED_MODES.map((mode) => {
              const active = room.mode === mode;
              const cap = seatCap(mode);
              // Un mode trop petit pour les joueurs assis est refusé par le
              // serveur : on le grise en disant pourquoi.
              const tooMany = seats.length > cap;
              return (
                <button
                  aria-pressed={active}
                  className={`px-2.5 py-1 text-xs font-medium disabled:cursor-not-allowed disabled:text-slate-600 ${
                    active ? 'bg-sky-700 text-white' : 'text-slate-300 hover:bg-slate-800'
                  }`}
                  data-test={`lobby-mode-${mode}`}
                  disabled={tooMany && !active}
                  key={mode}
                  onClick={() => {
                    if (!active) send({ type: 'SET_MODE', mode });
                  }}
                  title={tooMany && !active ? t('lobby.modeTooMany', { mode: MODE_LABELS[mode], cap }) : undefined}
                  type="button"
                >
                  {MODE_LABELS[mode]}
                </button>
              );
            })}
          </div>
        ) : (
          <span className="font-medium text-slate-200" data-test="lobby-mode" title={t('lobby.modeHostOnly')}>
            {modeName}
          </span>
        )}
      </div>

      <span className="text-slate-400" data-test="lobby-waiting">
        {waiting}
      </span>

      <div className="flex items-center gap-2">
        {/*
          Le dernier moment où le deck se compose : une fois lancé, il n'y a
          plus ni changement de liste ni sideboard. Le bouton est donc ici, à
          côté de celui qui ferme cette porte.
        */}
        <button
          className="rounded border border-edge px-3 py-1 text-slate-200 hover:border-slate-500"
          data-test="open-pregame"
          onClick={onOpenPreGame}
          type="button"
        >
          {t('lobby.myDeck')}
        </button>
        {isHost && (
          /*
            Le serveur refuse `START_GAME` tant qu'un siège n'a pas de deck
            (`ERR_GAME_NOT_STARTED`) : le chargement d'une liste est asynchrone,
            et l'hôte cliquait pendant que le deck du voisin se résolvait encore.
          */
          <button
            className="rounded bg-sky-600 px-3 py-1 font-medium text-white hover:bg-sky-500 disabled:cursor-not-allowed disabled:bg-slate-700 disabled:text-slate-400"
            data-test="start-game"
            disabled={!ready}
            onClick={() => send({ type: 'START_GAME' })}
            type="button"
          >
            {t('lobby.start')}
          </button>
        )}
      </div>
    </div>
  );
}
