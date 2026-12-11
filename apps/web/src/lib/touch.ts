/**
 * Le mode tactile : ce qui change quand la table se joue au doigt.
 *
 * **On le décide d'après le pointeur, pas d'après la largeur.** Une tablette de
 * 1366 px est tactile et n'a pas de souris ; un portable de 1280 px a une
 * souris. La largeur ne dit rien du geste disponible, `(pointer: coarse)` dit
 * exactement cela : le pointeur principal est un doigt, sans survol ni clic
 * droit. Un ordinateur à écran tactile garde sa souris comme pointeur principal
 * et reste donc en mode bureau — le doigt y marche quand même, puisque tout
 * passe par les événements pointeur.
 *
 * **Le format compact**, lui, dépend de la taille : un téléphone tenu en
 * paysage fait 360 à 430 px de haut. C'est là qu'on resserre la barre du haut,
 * qu'on réduit la main et qu'on cadre un plateau à la fois.
 */
import { useEffect, useState } from 'react';

const COARSE = '(pointer: coarse)';

/** En deçà de ce petit côté, l'écran est celui d'un téléphone. */
export const COMPACT_SHORT_SIDE = 600;

export function isTouchUi(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia(COARSE).matches
    : false;
}

/** Téléphone : tactile, et petit côté sous `COMPACT_SHORT_SIDE`. */
export function isCompactViewport(width: number, height: number, touch = isTouchUi()): boolean {
  return touch && Math.min(width, height) < COMPACT_SHORT_SIDE;
}

/** Le mode tactile, suivi : il change si l'on branche une souris à une tablette. */
export function useTouchUi(): boolean {
  const [touch, setTouch] = useState(isTouchUi);
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return;
    const query = window.matchMedia(COARSE);
    const onChange = (): void => setTouch(query.matches);
    query.addEventListener('change', onChange);
    return () => query.removeEventListener('change', onChange);
  }, []);
  return touch;
}

/** Taille de fenêtre et formats qui en découlent, suivis au redimensionnement. */
export function useViewportMode(): {
  width: number;
  height: number;
  touch: boolean;
  compact: boolean;
  portrait: boolean;
} {
  const touch = useTouchUi();
  const [size, setSize] = useState(() => ({
    width: typeof window === 'undefined' ? 1600 : window.innerWidth,
    height: typeof window === 'undefined' ? 900 : window.innerHeight,
  }));
  useEffect(() => {
    const onResize = (): void => setSize({ width: window.innerWidth, height: window.innerHeight });
    window.addEventListener('resize', onResize);
    // Le changement d'orientation ne déclenche pas toujours `resize` à temps
    // sur iOS : on écoute aussi l'événement dédié.
    window.addEventListener('orientationchange', onResize);
    return () => {
      window.removeEventListener('resize', onResize);
      window.removeEventListener('orientationchange', onResize);
    };
  }, []);
  return {
    ...size,
    touch,
    compact: isCompactViewport(size.width, size.height, touch),
    portrait: size.height > size.width,
  };
}

/*
 * Le dernier pointeur utilisé.
 *
 * Un même écran peut recevoir doigt et souris ; ce qui compte pour un geste,
 * c'est l'outil qui vient de le faire. On l'écoute en **capture sur la
 * fenêtre**, avant React : les gestionnaires de la table le lisent déjà juste.
 * `pointerover` compte aussi, parce que le survol d'une carte part avant son
 * `pointerdown`, et que c'est lui qu'on veut éteindre au doigt.
 */
let lastPointerType: string | null = null;

export function lastPointerWasTouch(): boolean {
  return lastPointerType === 'touch';
}

/** Au doigt, un appui ne devient un glissement qu'au-delà de cette distance. */
export const TOUCH_DRAG_THRESHOLD = 10;

/** Durée d'un appui long au doigt. Le même seuil que celui des cartes. */
export const LONG_PRESS_MS = 500;
/** Un doigt qui glisse au-delà n'appuie plus : il fait défiler ou déplace. */
const LONG_PRESS_SLOP = TOUCH_DRAG_THRESHOLD;

let suppressClickUntil = 0;
let installed = false;

/**
 * Installe le suivi du pointeur et l'appui long générique.
 *
 * **L'appui long remplace le clic droit**, partout où le clic droit ouvre un
 * menu : piles, fond de table, pastilles. Les cartes ont déjà le leur
 * (`startCardDrag`), qui sait le distinguer d'un glisser-déposer ; on ne s'en
 * mêle donc pas ici.
 *
 * Pourquoi un `contextmenu` **synthétique** plutôt que celui du navigateur :
 * Chrome sur Android en émet un à l'appui long, Safari sur iOS jamais. Se fier
 * au premier aurait donné une table qui marche sur un téléphone sur deux. On
 * avale donc celui du navigateur quand il vient d'un doigt, et l'on émet le
 * nôtre partout, au même seuil. Les gestionnaires existants n'y voient qu'un
 * clic droit ordinaire.
 */
export function installTouchTracking(): () => void {
  if (installed || typeof window === 'undefined') return () => undefined;
  installed = true;

  let timer: number | null = null;
  let origin: { x: number; y: number; id: number } | null = null;
  let touching = 0;

  const cancel = (): void => {
    if (timer !== null) window.clearTimeout(timer);
    timer = null;
    origin = null;
  };

  const onOver = (event: PointerEvent): void => {
    lastPointerType = event.pointerType;
  };

  const onDown = (event: PointerEvent): void => {
    lastPointerType = event.pointerType;
    if (event.pointerType !== 'touch') return;
    touching += 1;
    // Deux doigts : c'est un pincement, pas un appui long.
    if (touching > 1) return cancel();
    const target = event.target as HTMLElement | null;
    if (!target) return;
    // Les cartes ont leur propre appui long ; les champs de saisie gardent le
    // menu du système (coller une liste de deck, par exemple).
    if (target.closest('[data-card], input, textarea, select, [contenteditable="true"]')) return;
    cancel();
    origin = { x: event.clientX, y: event.clientY, id: event.pointerId };
    const { clientX, clientY } = event;
    timer = window.setTimeout(() => {
      timer = null;
      origin = null;
      // Le relâchement qui suit n'est pas un clic : il activerait le bouton
      // sous le doigt, ou refermerait le menu qu'on vient d'ouvrir.
      suppressClickUntil = Number.POSITIVE_INFINITY;
      target.dispatchEvent(
        new MouseEvent('contextmenu', {
          bubbles: true,
          cancelable: true,
          clientX,
          clientY,
          button: 2,
          buttons: 2,
          view: window,
        }),
      );
    }, LONG_PRESS_MS);
  };

  const onMove = (event: PointerEvent): void => {
    if (!origin || event.pointerId !== origin.id) return;
    if (Math.hypot(event.clientX - origin.x, event.clientY - origin.y) > LONG_PRESS_SLOP) cancel();
  };

  const onUp = (event: PointerEvent): void => {
    if (event.pointerType !== 'touch') return;
    touching = Math.max(0, touching - 1);
    cancel();
    if (suppressClickUntil === Number.POSITIVE_INFINITY) suppressClickUntil = Date.now() + 400;
  };

  const onClick = (event: MouseEvent): void => {
    if (Date.now() >= suppressClickUntil) return;
    suppressClickUntil = 0;
    event.preventDefault();
    event.stopPropagation();
  };

  const onNativeMenu = (event: MouseEvent): void => {
    // Le nôtre est synthétique (`isTrusted` faux) et doit passer. Celui du
    // navigateur, émis par un doigt, est avalé : sans quoi Android ouvrirait
    // deux fois le même menu.
    if (!event.isTrusted) return;
    const fromTouch =
      (event as PointerEvent).pointerType === 'touch' || (touching > 0 && lastPointerType === 'touch');
    if (!fromTouch) return;
    const target = event.target as HTMLElement | null;
    if (target?.closest('input, textarea, [contenteditable="true"]')) return;
    event.preventDefault();
    event.stopPropagation();
  };

  window.addEventListener('pointerover', onOver, { capture: true, passive: true });
  window.addEventListener('pointerdown', onDown, { capture: true, passive: true });
  window.addEventListener('pointermove', onMove, { capture: true, passive: true });
  window.addEventListener('pointerup', onUp, { capture: true, passive: true });
  window.addEventListener('pointercancel', onUp, { capture: true, passive: true });
  window.addEventListener('click', onClick, { capture: true });
  window.addEventListener('contextmenu', onNativeMenu, { capture: true });

  return () => {
    installed = false;
    cancel();
    window.removeEventListener('pointerover', onOver, { capture: true });
    window.removeEventListener('pointerdown', onDown, { capture: true });
    window.removeEventListener('pointermove', onMove, { capture: true });
    window.removeEventListener('pointerup', onUp, { capture: true });
    window.removeEventListener('pointercancel', onUp, { capture: true });
    window.removeEventListener('click', onClick, { capture: true });
    window.removeEventListener('contextmenu', onNativeMenu, { capture: true });
  };
}

/*
 * Plein écran.
 *
 * En paysage, la barre d'adresse d'un navigateur mobile prend jusqu'à un quart
 * de la hauteur. L'API n'existe pas partout — Safari sur iPhone ne l'offre
 * qu'aux vidéos —, et le bouton ne s'affiche donc que si elle est là. Sur iOS,
 * le recours est l'application installée (écran d'accueil), qui s'ouvre sans
 * barre.
 */
export function fullscreenAvailable(): boolean {
  return typeof document !== 'undefined' && !!document.documentElement.requestFullscreen && document.fullscreenEnabled;
}

export async function toggleFullscreen(): Promise<void> {
  if (document.fullscreenElement) {
    await document.exitFullscreen().catch(() => undefined);
    return;
  }
  await document.documentElement.requestFullscreen({ navigationUI: 'hide' }).catch(() => undefined);
  // Verrouiller le paysage n'est permis qu'en plein écran, et pas partout :
  // un refus n'est pas une erreur, la table s'affiche alors comme tenue.
  const orientation = screen.orientation as ScreenOrientation & {
    lock?: (o: string) => Promise<void>;
  };
  await orientation.lock?.('landscape').catch(() => undefined);
}

export function useFullscreen(): boolean {
  const [on, setOn] = useState(() => typeof document !== 'undefined' && !!document.fullscreenElement);
  useEffect(() => {
    const onChange = (): void => setOn(!!document.fullscreenElement);
    document.addEventListener('fullscreenchange', onChange);
    return () => document.removeEventListener('fullscreenchange', onChange);
  }, []);
  return on;
}
