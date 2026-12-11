/**
 * Le voile d'une fenêtre ne la ferme que sur un clic qui y commence et y finit.
 *
 * Retour de partie du 2026-12-11 : appuyer dans un champ et relâcher hors de
 * la fenêtre (pour sélectionner tout le texte et l'effacer) la fermait. Le
 * navigateur adresse ce `click` à l'ancêtre commun, c'est-à-dire au voile.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { closeOnBackdrop } from '../src/lib/overlay.js';

type Handlers = ReturnType<typeof closeOnBackdrop>;
const ev = (target: object, currentTarget: object) =>
  ({ target, currentTarget }) as unknown as Parameters<Handlers['onClick']>[0];

function voile(): { h: Handlers; fermetures: () => number; voile: object; champ: object } {
  let n = 0;
  return { h: closeOnBackdrop(() => (n += 1)), fermetures: () => n, voile: {}, champ: {} };
}

describe('closeOnBackdrop', () => {
  it('appuyer puis relâcher sur le voile ferme', () => {
    const v = voile();
    v.h.onPointerDown(ev(v.voile, v.voile) as never);
    v.h.onClick(ev(v.voile, v.voile));
    expect(v.fermetures()).toBe(1);
  });

  it('appuyer dans un champ puis relâcher sur le voile ne ferme pas', () => {
    const v = voile();
    v.h.onPointerDown(ev(v.champ, v.voile) as never);
    // Le clic est adressé à l'ancêtre commun : le voile.
    v.h.onClick(ev(v.voile, v.voile));
    expect(v.fermetures()).toBe(0);
  });

  it('un appui dont le panneau coupe la propagation ne compte pas comme un appui sur le voile', () => {
    const v = voile();
    // Aucun `pointerdown` ne parvient au voile.
    v.h.onClick(ev(v.voile, v.voile));
    expect(v.fermetures()).toBe(0);
  });

  it('un rendu entre l’appui et le relâchement ne perd pas l’appui', () => {
    const v = voile();
    v.h.onPointerDown(ev(v.voile, v.voile) as never);
    // Nouveau rendu : nouvel objet de gestionnaires, même élément.
    let n = 0;
    const apres = closeOnBackdrop(() => (n += 1));
    apres.onClick(ev(v.voile, v.voile));
    expect(n).toBe(1);
  });
});

describe('les fenêtres passent par closeOnBackdrop', () => {
  it('aucun voile sombre ne se ferme sur un simple onClick', () => {
    const dir = new URL('../src/components/', import.meta.url);
    const fautifs: string[] = [];
    for (const nom of readdirSync(dir)) {
      if (!nom.endsWith('.tsx')) continue;
      const src = readFileSync(new URL(nom, dir), 'utf8');
      // Un voile sombre plein écran, puis un `onClick` dans les lignes qui suivent.
      for (const m of src.matchAll(/fixed inset-0[^"]*bg-black[^>]*?>/gs)) {
        if (/onClick=\{/.test(m[0])) fautifs.push(nom);
      }
    }
    expect(fautifs).toEqual([]);
  });
});
