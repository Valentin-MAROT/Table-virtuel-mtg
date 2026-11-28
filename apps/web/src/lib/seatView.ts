/**
 * « Je suis toujours en bas » — sans casser le repère commun.
 *
 * La disposition des sièges est une **fonction pure du `seatIndex`** : tous les
 * clients placent le siège 0 au même endroit. C'est cet invariant qui rend les
 * coordonnées de `CURSOR` interprétables (protocole §6.7) — un monde qui
 * tournerait avec le siège local afficherait le curseur d'autrui sur le panneau
 * d'un tiers. Nous l'avons déjà payé une fois.
 *
 * On garde donc **deux** dispositions, et une traduction entre elles :
 *
 *  - la disposition **partagée**, inchangée, celle dont parlent tous les
 *    messages échangés ;
 *  - la disposition **affichée**, qui n'est qu'une réattribution des mêmes
 *    cases, choisie pour que notre siège occupe celle du bas.
 *
 * Les cases sont identiques — même taille, mêmes positions — seule
 * l'attribution change. La traduction est donc une **translation par case**,
 * exacte et réversible, et non une rotation de pixels : les cartes restent
 * droites, les textes lisibles, et un panneau d'adversaire n'est jamais à
 * l'envers.
 *
 * Ce qui doit être traduit est exactement ce qui traverse le réseau en
 * coordonnées de monde : les curseurs, et la position des étiquettes
 * flottantes. Tout le reste — cartes, dépôts — est déjà **relatif au panneau**
 * et traverse la réattribution sans y penser.
 */
import { GAP, PANEL_HEIGHT, PANEL_WIDTH } from '../components/SeatPanel.js';

export interface Cell {
  col: number;
  row: number;
}

export interface Point {
  x: number;
  y: number;
}

/**
 * Les cases dans l'ordre du tour de table, sens des aiguilles d'une montre.
 *
 * La disposition partagée (`layout` dans `Table`) range les cases ligne par
 * ligne, en lecture. Ce n'est pas un tour de table : à quatre, l'ordre de
 * lecture fait un Z, et le joueur suivant serait en diagonale. On parcourt
 * donc la rangée du haut de gauche à droite, puis les rangées suivantes en
 * remontant de droite à gauche — c'est le sens horaire vu d'au-dessus, celui
 * d'une partie qui passe à gauche : assis en bas, face à la table, mon voisin
 * de gauche est à gauche de l'écran.
 *
 * Rend des indices dans `positions`.
 */
export function clockwiseRing(positions: Cell[]): number[] {
  const rows = [...new Set(positions.map((p) => p.row))].sort((a, b) => a - b);
  const inRow = (row: number, dir: 1 | -1): number[] =>
    positions
      .map((_, i) => i)
      .filter((i) => positions[i]!.row === row)
      .sort((a, b) => dir * (positions[a]!.col - positions[b]!.col));
  // Le haut de gauche à droite, puis du bas vers le haut, de droite à gauche.
  return [
    ...inRow(rows[0]!, 1),
    ...rows.slice(1).reverse().flatMap((row) => inRow(row, -1)),
  ];
}

/**
 * Réattribue les cases pour que le siège `mine` prenne celle du bas, et que
 * les autres suivent **dans l'ordre du tour**.
 *
 * `positions[i]` est la case du i-ième siège par `seatIndex` croissant, qui est
 * aussi l'ordre dans lequel le serveur passe le tour (`END_TURN`). On pose
 * notre siège en bas, puis le siège suivant dans la case suivante du tour de
 * table horaire (`clockwiseRing`), et ainsi de suite : le joueur qui joue après
 * moi est assis à ma gauche, sur la rangée du bas quand elle a la place. Le tour se lit
 * en suivant la table des yeux, quel que soit celui qui commence.
 *
 * Les cases restent celles du repère partagé, seule l'attribution change :
 * `toView` et `toShared` traduisent toujours case par case.
 *
 * `mine < 0` (aucun siège) : rien ne bouge.
 */
export function rotateToBottom(positions: Cell[], mine: number): Cell[] {
  const n = positions.length;
  if (n === 0 || mine < 0 || mine >= n) return positions;

  // La case du bas : celle de la dernière rangée, la plus à droite. Le tour
  // horaire parcourt le bas de droite à gauche : le joueur suivant est donc
  // assis juste à ma gauche, sur la même rangée, comme à une vraie table.
  // À deux et trois sièges, c'est la seule case d'en bas.
  const lastRow = Math.max(...positions.map((p) => p.row));
  let bottom = -1;
  for (let i = 0; i < n; i++) {
    const cell = positions[i]!;
    if (cell.row !== lastRow) continue;
    if (bottom < 0 || cell.col > positions[bottom]!.col) bottom = i;
  }

  const ring = clockwiseRing(positions);
  const start = ring.indexOf(bottom);
  return positions.map((_, i) => positions[ring[(start + i - mine + n * 2) % n]!]!);
}

/** Origine d'une case, en pixels de monde. */
function originOf(cell: Cell): Point {
  return { x: cell.col * (PANEL_WIDTH + GAP), y: cell.row * (PANEL_HEIGHT + GAP) };
}

/**
 * La case à laquelle appartient un point.
 *
 * On prend la plus proche par le centre plutôt que celle qui le contient : un
 * point tombé dans l'écart entre deux panneaux n'appartient à aucune case, et
 * il faut quand même le traduire. La fonction est ainsi **totale** — elle rend
 * toujours une réponse — ce qui évite d'avoir à traiter un cas « nulle part »
 * dans chaque appelant.
 */
function nearestCell(point: Point, cells: Cell[]): number {
  let best = 0;
  let bestDistance = Infinity;
  for (let i = 0; i < cells.length; i++) {
    const origin = originOf(cells[i]!);
    const dx = point.x - (origin.x + PANEL_WIDTH / 2);
    const dy = point.y - (origin.y + PANEL_HEIGHT / 2);
    const distance = dx * dx + dy * dy;
    if (distance < bestDistance) {
      bestDistance = distance;
      best = i;
    }
  }
  return best;
}

/**
 * Traduit un point d'une disposition vers l'autre.
 *
 * Les deux tableaux sont indexés de la même façon — par rang du siège — donc
 * `from[i]` et `to[i]` sont les deux cases d'un même siège. Le décalage d'un
 * point est celui de la case à laquelle il appartient.
 */
function translate(point: Point, from: Cell[], to: Cell[]): Point {
  if (from.length === 0 || from.length !== to.length) return point;
  const index = nearestCell(point, from);
  const a = originOf(from[index]!);
  const b = originOf(to[index]!);
  return { x: point.x + (b.x - a.x), y: point.y + (b.y - a.y) };
}

/** Repère partagé → repère affiché. Pour poser ce qu'on reçoit des autres. */
export function toView(point: Point, shared: Cell[], view: Cell[]): Point {
  return translate(point, shared, view);
}

/** Repère affiché → repère partagé. Pour dire aux autres où l'on pointe. */
export function toShared(point: Point, shared: Cell[], view: Cell[]): Point {
  return translate(point, view, shared);
}
