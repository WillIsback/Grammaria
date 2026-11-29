/** Petits calculs partagés par la progression, la mesure et le journal. */

/** Arrondi à `chiffres` décimales (une par défaut). */
export function arrondi(n: number, chiffres = 1): number {
  const p = 10 ** chiffres;
  return Math.round(n * p) / p;
}

/**
 * Première position de `valeurs` (triées) strictement supérieure à `x` ; avec
 * `inclus`, supérieure ou égale à `x`. Recherche binaire.
 */
export function apres(valeurs: readonly number[], x: number, inclus = false): number {
  let bas = 0;
  let haut = valeurs.length;
  while (bas < haut) {
    const milieu = (bas + haut) >>> 1;
    if (inclus ? valeurs[milieu] < x : valeurs[milieu] <= x) bas = milieu + 1;
    else haut = milieu;
  }
  return bas;
}
