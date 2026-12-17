/**
 * Emplois corrects d'une règle (issue #60).
 *
 * « Quatorze jours sans faute » peut vouloir dire que la règle est maîtrisée,
 * ou qu'elle n'a pas servi. Pour les confusions de type paire (a / à,
 * on / ont…), on sait reconnaître un emploi correct : une forme de la paire
 * présente dans le texte d'origine et laissée intacte par la correction.
 *
 * Pour l'accord sujet-verbe, le moteur donne lui-même ses occasions (#110).
 *
 * Logique pure, sans mémoire : le journal n'en garde qu'un événement daté par
 * règle (« la règle a été employée correctement dans un texte »), jamais le
 * mot ni la phrase.
 */
import type { Occasion } from "../../types";
import { MOT } from "../diff";
import { PREFIXE_PAIRE, paireDuMot } from "../fiches";

/** Notions dont le moteur donne les occasions d'emploi, justes ou fausses (#110). */
const NOTIONS_A_OCCASIONS = new Set(["ACCORD_SUJET_VERBE"]);

/** Vrai si l'on sait reconnaître les emplois corrects de la règle. */
export function detecteEmplois(ruleKey: string): boolean {
  return ruleKey.startsWith(PREFIXE_PAIRE) || NOTIONS_A_OCCASIONS.has(ruleKey);
}

type Passage = { start: number; end: number };
const touche = (passages: readonly Passage[], debut: number, fin: number) =>
  passages.some((p) => p.start < fin && p.end > debut);

/**
 * Notions employées correctement selon les occasions du moteur (#110) : une
 * occasion juste, hors des passages modifiés par la correction. Seule la
 * position sert ; une occasion forgée (notion inconnue, champs mal typés) est
 * écartée. Clés triées.
 */
export function notionsEmployees(
  occasions: readonly Occasion[] = [],
  modifies: readonly Passage[],
) {
  const justes = occasions.filter(
    (o) =>
      o?.ok === true &&
      NOTIONS_A_OCCASIONS.has(o.notion) &&
      Number.isInteger(o.offset) &&
      Number.isInteger(o.length) &&
      !touche(modifies, o.offset, o.offset + o.length),
  );
  return [...new Set(justes.map((o) => o.notion))].sort();
}

// Un mot, apostrophes et traits d'union internes compris : « c'est » est une
// forme de paire, « qu'on » et « sont-ils » n'en sont pas.
const MOT_RE = new RegExp(MOT, "gu");

/**
 * Règles de type paire employées correctement dans `original` : au moins une
 * de leurs formes y figure hors des passages modifiés par la correction
 * (`modifies`, positions dans le texte d'origine, fin exclue). Clés triées.
 */
export function reglesEmployees(original: string, modifies: readonly Passage[]): string[] {
  const regles = new Set<string>();
  for (const m of original.matchAll(MOT_RE)) {
    const cle = paireDuMot(m[0]);
    if (!cle || regles.has(cle)) continue;
    const debut = m.index;
    const fin = debut + m[0].length;
    if (touche(modifies, debut, fin)) continue;
    regles.add(cle);
  }
  return [...regles].sort();
}
