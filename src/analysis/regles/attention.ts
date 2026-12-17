/**
 * Faute d'attention ou règle ignorée (issue #108).
 *
 * Une faute est « d'attention » quand le même texte contient au moins un
 * emploi correct de la même notion : la personne sait éviter la faute. Elle
 * reste comptée dans la note et le taux de fautes ; seul le cycle
 * pédagogique l'écarte (ni signalement, ni travail, ni rechute).
 *
 * Logique pure, sans mémoire : le journal n'en garde qu'un booléen par faute.
 */
import type { Analysis } from "../analyze";
import { reglesEmployees } from "./emplois";

/**
 * Notions employées correctement dans le texte (clés de règle) : les paires
 * (`reglesEmployees`, pas sans le texte d'origine) et les occasions justes du
 * moteur (#110, retenues par `analyze`). Clés triées.
 */
export function emploisDuTexte(
  analysis: Pick<Analysis, "corrections" | "emploisMoteur">,
  original: string | undefined,
): string[] {
  const paires = original === undefined ? [] : reglesEmployees(original, analysis.corrections);
  return [...new Set([...paires, ...(analysis.emploisMoteur ?? [])])].sort();
}

/** Vrai si la faute porte sur une notion employée correctement ailleurs dans le texte. */
export function estAttention(faute: { ruleKey: string }, emplois: readonly string[]): boolean {
  return emplois.includes(faute.ruleKey);
}
