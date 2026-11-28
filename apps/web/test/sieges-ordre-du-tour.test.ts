/**
 * Les panneaux se suivent dans l'ordre du tour, et le mien reste en bas.
 *
 * Le serveur passe le tour par `seatIndex` croissant (`END_TURN`). La
 * disposition partagée range les cases en lecture : à quatre, l'ordre de
 * lecture fait un Z, et le joueur suivant tombait en diagonale. La disposition
 * affichée suit désormais le tour de table horaire depuis la case du bas à
 * droite : le joueur suivant est assis à ma gauche.
 */
import { describe, expect, it } from 'vitest';
import { clockwiseRing, rotateToBottom, type Cell } from '../src/lib/seatView.js';

/** Copie de `layout` (Table.tsx) : deux rangées, rangée incomplète centrée. */
function layout(count: number): Cell[] {
  const cols = count <= 2 ? 1 : count <= 4 ? 2 : count <= 6 ? 3 : 4;
  const rows = Math.ceil(count / cols);
  const positions: Cell[] = [];
  for (let row = 0; row < rows; row++) {
    const size = Math.min(cols, count - row * cols);
    const start = (cols - size) / 2;
    for (let i = 0; i < size; i++) positions.push({ col: start + i, row });
  }
  return positions;
}

const BL = { col: 0, row: 1 };
const BR = { col: 1, row: 1 };
const TL = { col: 0, row: 0 };
const TR = { col: 1, row: 0 };

describe('disposition affichée dans l’ordre du tour', () => {
  it('le tour de table horaire part du haut à gauche et revient par le bas', () => {
    const positions = layout(4); // TL, TR, BL, BR
    expect(clockwiseRing(positions).map((i) => positions[i])).toEqual([TL, TR, BR, BL]);
  });

  it('à quatre, je suis en bas à droite et le suivant juste à ma gauche', () => {
    const positions = layout(4);
    for (let mine = 0; mine < 4; mine++) {
      const view = rotateToBottom(positions, mine);
      expect(view[mine]).toEqual(BR);
      expect(view[(mine + 1) % 4]).toEqual(BL);
      expect(view[(mine + 2) % 4]).toEqual(TL);
      expect(view[(mine + 3) % 4]).toEqual(TR);
    }
  });

  it('à cinq, le suivant est à ma gauche puis le tour monte', () => {
    const positions = layout(5); // haut : 0, 1, 2 ; bas : 0.5, 1.5
    const view = rotateToBottom(positions, 0);
    expect(view[0]).toEqual({ col: 1.5, row: 1 });
    expect(view[1]).toEqual({ col: 0.5, row: 1 });
    expect(view[2]).toEqual({ col: 0, row: 0 });
    expect(view[3]).toEqual({ col: 1, row: 0 });
    expect(view[4]).toEqual({ col: 2, row: 0 });
  });

  it('à trois, le tour monte à gauche puis redescend', () => {
    const positions = layout(3); // haut : 0 et 1, bas : 0.5
    const view = rotateToBottom(positions, 2);
    expect(view[2]).toEqual({ col: 0.5, row: 1 });
    expect(view[0]).toEqual(TL);
    expect(view[1]).toEqual(TR);
  });

  it('à deux, je suis en bas et l’adversaire en face', () => {
    const positions = layout(2);
    expect(rotateToBottom(positions, 0)).toEqual([{ col: 0, row: 1 }, { col: 0, row: 0 }]);
    expect(rotateToBottom(positions, 1)).toEqual([{ col: 0, row: 0 }, { col: 0, row: 1 }]);
  });

  it('jusqu’à huit, chaque case sert une fois et la mienne est en bas à droite', () => {
    for (let n = 1; n <= 8; n++) {
      const positions = layout(n);
      for (let mine = 0; mine < n; mine++) {
        const view = rotateToBottom(positions, mine);
        const key = (c: Cell): string => `${c.col}:${c.row}`;
        expect(new Set(view.map(key))).toEqual(new Set(positions.map(key)));
        const lastRow = Math.max(...positions.map((p) => p.row));
        const rightmost = Math.max(...positions.filter((p) => p.row === lastRow).map((p) => p.col));
        expect(view[mine]).toEqual({ col: rightmost, row: lastRow });
      }
    }
  });

  it('sans siège, rien ne bouge', () => {
    const positions = layout(4);
    expect(rotateToBottom(positions, -1)).toBe(positions);
  });
});
