/**
 * Un clic hors de la consultation la met de côté, il ne la conclut pas.
 *
 * Demande du 2026-12-11 : cliquer à côté pendant une recherche dans la
 * bibliothèque validait la consultation telle quelle (`RESOLVE_LOOK`). Le clic
 * doit seulement la masquer, pour regarder la table et sa main, et un bouton
 * doit permettre de la reprendre. La suite n'a pas de DOM : on vérifie la
 * source, et la recette navigateur vérifie le geste.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { fr } from '../src/lib/i18n/catalog.fr.js';
import { en } from '../src/lib/i18n/catalog.en.js';

const src = readFileSync(new URL('../src/components/LookModal.tsx', import.meta.url), 'utf8');

describe('consultation mise de côté', () => {
  it('le voile met de côté au lieu de résoudre', () => {
    expect(src).toContain('closeOnBackdrop(setAside)');
    expect(src).not.toMatch(/closeOnBackdrop\(\(\) => resolve/);
  });

  it('mettre de côté n’envoie rien au serveur', () => {
    const corps = /const setAside = \(\): void => \{([\s\S]*?)\n  \};/.exec(src)?.[1] ?? '';
    expect(corps).toContain('setHidden(true)');
    expect(corps).not.toMatch(/send\(|resolve\(/);
  });

  it('le bouton de reprise existe et ne fait que rouvrir', () => {
    expect(src).toContain('data-test="look-resume"');
    expect(src).toContain('onClick={() => setHidden(false)}');
  });

  it('les libellés existent dans les deux langues', () => {
    for (const k of ['consult.resume', 'consult.resumeHint'] as const) {
      expect(fr[k]).toBeTruthy();
      expect(en[k]).toBeTruthy();
      expect(en[k]).not.toBe(fr[k]);
    }
  });
});
