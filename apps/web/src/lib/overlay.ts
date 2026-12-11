/**
 * Fermeture d'une surface modale à la touche Échap.
 *
 * Ce geste est attendu partout : un voile plein écran qui ne se ferme pas au
 * clavier finit par avaler tous les clics de la table.
 */
import { useEffect, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent } from 'react';

export function useCloseOnEscape(onClose: () => void): void {
  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape') return;
      event.stopPropagation();
      onClose();
    };
    /*
     * En **capture**, comme `Dialog`, `CardMenu`, `TableMenu`, `LookModal` et
     * `ZoneMenu`.
     *
     * Tous ces voisins écoutent `Échap` en capture **et** coupent la
     * propagation. Un écouteur posé ici en bouillonnement ne recevait donc
     * jamais la touche dès que l'un d'eux était monté : la surface restait
     * ouverte, et son voile plein écran avalait ensuite tous les clics — ce que
     * l'en-tête de ce fichier annonce précisément comme le dégât à éviter.
     *
     * Le cas s'est réellement produit sur `ZoneMenu`, où le drapeau avait été
     * retiré par inadvertance : dix étapes saines de `verify-ui` tombaient en
     * cascade, et le coupable a mis une matinée à se désigner.
     */
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onClose]);
}

/**
 * Fermeture d'une surface modale au clic sur son voile — sur le voile seulement.
 *
 * Un `onClick` posé sur le voile ne suffit pas. Le navigateur adresse le
 * `click` à l'ancêtre commun de l'appui et du relâchement : appuyer dans un
 * champ puis relâcher sur le voile — le geste qui sélectionne tout le texte
 * pour l'effacer, quand le glisser déborde la fenêtre — produisait un clic
 * sur le voile, et la fenêtre se fermait sous les doigts avec sa saisie.
 *
 * On ne ferme donc que si l'appui **et** le relâchement ont eu lieu sur le
 * voile lui-même. L'appui est retenu sur l'élément (et non dans une variable
 * de rendu) : un rendu entre les deux, provoqué par la saisie, ne l'efface pas.
 */
const pressedOnBackdrop = new WeakSet<EventTarget>();

export function closeOnBackdrop(onClose: () => void): {
  onPointerDown: (event: ReactPointerEvent<HTMLElement>) => void;
  onClick: (event: ReactMouseEvent<HTMLElement>) => void;
} {
  return {
    onPointerDown: (event) => {
      if (event.target === event.currentTarget) pressedOnBackdrop.add(event.currentTarget);
      else pressedOnBackdrop.delete(event.currentTarget);
    },
    onClick: (event) => {
      const pressed = pressedOnBackdrop.has(event.currentTarget);
      pressedOnBackdrop.delete(event.currentTarget);
      if (pressed && event.target === event.currentTarget) onClose();
    },
  };
}
