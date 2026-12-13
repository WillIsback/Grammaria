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
 * Notions employées correctement dans le texte (clés de règle). Aujourd'hui
 * les paires (`reglesEmployees`) ; les occasions du moteur (#110) s'y
 * ajouteront ici, sans changer l'appel. Sans le texte d'origine, rien.
 */
export function emploisDuTexte(
  analysis: Pick<Analysis, "corrections">,
  original: string | undefined,
): string[] {
  return original === undefined ? [] : reglesEmployees(original, analysis.corrections);
}

/** Vrai si la faute porte sur une notion employée correctement ailleurs dans le texte. */
export function estAttention(faute: { ruleKey: string }, emplois: readonly string[]): boolean {
  return emplois.includes(faute.ruleKey);
}
