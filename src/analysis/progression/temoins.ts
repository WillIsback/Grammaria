/**
 * Mesure des règles témoins (#93, #95) : pour chaque règle du cycle, le taux
 * de fautes avant son premier signalement et pendant la fenêtre du différé
 * (`differeJours` après). Les règles travaillées reçoivent leurs interventions
 * dans cette fenêtre, les règles différées n'en reçoivent aucune : la bêta 2
 * compare l'évolution des deux groupes.
 */
import { apres } from "../nombres";
import { jourMs, REGLES_HORS_CYCLE, SEUILS, type Seuils } from "../regles/seuils";
import type { EntreeMesure } from "./mesure";

export interface VolumeTemoin {
  textes: number;
  mots: number;
  fautes: number;
}

export interface MesureTemoin {
  ruleKey: string;
  /** Premier signalement : début de la fenêtre. */
  signalement: number;
  /** De la première faute au signalement compris. */
  avant: VolumeTemoin;
  /** Après le signalement, pendant `differeJours`. */
  fenetre: VolumeTemoin;
}

export function mesurerTemoins(entree: EntreeMesure, seuils: Seuils = SEUILS): MesureTemoin[] {
  const textes = [...entree.texts].sort((a, b) => a.at - b.at);
  const dates = textes.map((t) => t.at);
  const cumul = [0];
  for (const t of textes) cumul.push(cumul[cumul.length - 1] + t.words);
  const signalements = new Map<string, number>();
  for (const e of entree.events) {
    if (e.type === "signalee" && !REGLES_HORS_CYCLE.includes(e.ruleKey)) {
      signalements.set(e.ruleKey, Math.min(signalements.get(e.ruleKey) ?? e.at, e.at));
    }
  }
  const fautes = (ruleKey: string) =>
    entree.faults
      .filter((f) => f.ruleKey === ruleKey)
      .map((f) => f.at)
      .sort((a, b) => a - b);
  /** Textes, mots et fautes de l'intervalle ]debut, fin] (debut inclus si `inclus`). */
  const volume = (f: number[], debut: number, fin: number, inclus = false): VolumeTemoin => {
    const i = apres(dates, debut, inclus);
    const j = apres(dates, fin);
    return {
      textes: Math.max(0, j - i),
      mots: j > i ? cumul[j] - cumul[i] : 0,
      fautes: Math.max(0, apres(f, fin) - apres(f, debut, inclus)),
    };
  };
  return [...signalements]
    .map(([ruleKey, signalement]) => {
      const f = fautes(ruleKey);
      const fin = signalement + seuils.differeJours * jourMs();
      return {
        ruleKey,
        signalement,
        avant: volume(f, Math.min(f[0] ?? signalement, signalement), signalement, true),
        fenetre: volume(f, signalement, fin),
      };
    })
    .sort((a, b) => a.signalement - b.signalement || (a.ruleKey < b.ruleKey ? -1 : 1));
}
