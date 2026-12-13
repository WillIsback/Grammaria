/**
 * Règles témoins (#93, bêta 2) : à son premier signalement, une règle est
 * tirée au sort, « travaillée » tout de suite ou « différée ». Une règle
 * différée ne reçoit ni astuce, ni choix, ni révision pendant `differeJours` :
 * la bêta compare ensuite les deux groupes, chez la même personne.
 *
 * Le tirage est un hachage de la graine locale (identifiant du participant) et
 * de la clé de règle : stable d'un lancement à l'autre, sans rien stocker.
 */
import type { RuleState } from "./cycle";
import { jourMs, SEUILS, type Seuils } from "./seuils";

export type Groupe = "travaillee" | "differee";

let actif = false;
/** Active ou coupe le tirage (réglage « Règles témoins », bureau). */
export function activerTemoins(oui: boolean): void {
  actif = oui;
}
export const temoinsActifs = () => actif;

/** FNV-1a 32 bits, ramené dans [0, 1). */
function hacher(texte: string): number {
  let h = 0x811c9dc5;
  for (const octet of new TextEncoder().encode(texte)) h = Math.imul(h ^ octet, 0x01000193);
  return (h >>> 0) / 2 ** 32;
}

/** Groupe tiré pour `ruleKey` avec cette graine. */
export function groupeDe(ruleKey: string, graine: string, seuils: Seuils = SEUILS): Groupe {
  return hacher(`${graine}:${ruleKey}`) < seuils.partDiffereePourcent / 100
    ? "differee"
    : "travaillee";
}

/**
 * Vrai si la règle est en période de différé à `now` : tirage actif, groupe
 * « différée », premier signalement (aucune rechute) depuis moins de
 * `differeJours`.
 */
export function estDifferee(
  state: RuleState,
  graine: string | null,
  now: number,
  seuils: Seuils = SEUILS,
): boolean {
  return (
    actif &&
    graine !== null &&
    state.state === "signalee" &&
    state.relapses === 0 &&
    now - state.stateSince < seuils.differeJours * jourMs() &&
    groupeDe(state.ruleKey, graine, seuils) === "differee"
  );
}
