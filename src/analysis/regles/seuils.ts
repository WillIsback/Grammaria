/**
 * Seuils du cycle de vie des règles (Phase 2).
 *
 * Tous les réglages de l'intervention sur les fautes récurrentes sont ici, et
 * nulle part ailleurs : la logique de transition (`cycle.ts`), le choix de
 * l'intervention (`intervention.ts`), le journal et l'interface les lisent
 * depuis ce module. Ce sont des choix de conception de départ, à ajuster sur
 * des données réelles.
 */
export const SEUILS = {
  /** Observée → signalée : nombre de fautes sur la règle… */
  signalementOccurrences: 3,
  /** … dans cette fenêtre glissante, en jours. */
  signalementFenetreJours: 7,

  /**
   * Signalée → travaillée : la faute revient alors que ce nombre d'astuces a
   * déjà été affiché pour la règle. Une seule : ces fautes viennent plus souvent
   * d'un défaut d'attention que d'une règle inconnue, et relire plusieurs fois
   * la même ligne apporte peu (issue #61). La question active arrive donc tôt.
   */
  astucesAvantTravail: 1,

  /** → Acquise : jours écoulés depuis la dernière faute sur la règle… */
  acquisitionJoursSansFaute: 14,
  /** … pendant lesquels au moins ce nombre de textes a été corrigé… */
  acquisitionTextesMin: 5,
  /**
   * … sur au moins ce nombre de jours distincts. Sans ces deux minimums, une
   * règle deviendrait « acquise » simplement parce que l'application est
   * restée fermée.
   */
  acquisitionJoursActifsMin: 3,
  /**
   * Pour les règles dont on sait reconnaître l'emploi correct (les paires :
   * a / à, on / ont…), l'acquisition ne compte plus les textes corrigés mais
   * ceux où la règle a été employée sans faute : au moins ce nombre, sur
   * `acquisitionJoursActifsMin` jours distincts (issue #60).
   */
  acquisitionEmploisMin: 5,

  /** Budget de friction : règles « travaillées » en même temps, au plus. */
  travailleesMax: 3,
  /**
   * Budget de friction : sollicitations (astuce ou choix) par règle et par
   * jour calendaire. Au-delà, le bouton Copier reste normal.
   */
  sollicitationsParRegleEtParJour: 1,
  /** Confirmations d'un emploi correct après une astuce (#107), par règle et par jour. */
  confirmationsParRegleEtParJour: 1,

  /**
   * Question de révision posée pendant l'attente de la correction (issue #62).
   * Une règle suivie est due quand elle n'a eu ni faute ni sollicitation depuis
   * ce nombre de jours…
   */
  revisionIntervalleJours: 2,
  /** … multiplié par ce facteur à chaque bonne réponse (rappel espacé)… */
  revisionFacteur: 2,
  /** … sans dépasser ce nombre de jours. */
  revisionIntervalleMaxJours: 16,

  /**
   * Règles témoins (#93) : part (en %) des règles tirées « différées » à leur premier
   * signalement, et durée du différé (ni astuce, ni choix, ni révision).
   */
  partDiffereePourcent: 50,
  differeJours: 21,

  /**
   * Longueur maximale d'une forme proposée sur le bouton Copier. Au-delà, le
   * choix ne tient pas sur un bouton : la règle reçoit une astuce à la place.
   */
  choixLongueurMaxForme: 24,
  /** Longueur maximale de l'extrait de phrase affiché de chaque côté de la forme. */
  choixContexteMax: 60,
} as const;

/**
 * Une faute d'attention (#108) repousse-t-elle l'acquisition ? Non par défaut
 * (#107, décision en attente de Will) : elle est comptée, mais la date de
 * dernière faute de la règle ne bouge pas. Mettre `true` pour l'inverser.
 */
export const ATTENTION_REPOUSSE_ACQUISITION: boolean = false;

/** Notion des fautes de frappe (mots mal orthographiés, #86). */
export const REGLE_ORTHOGRAPHE = "ORTHOGRAPHE";

/**
 * Notions tenues hors du cycle de vie, bien que comptées dans la note : les
 * fautes de frappe, les majuscules et « Autre » (décision du 13/12/2026). Ce ne
 * sont pas des règles que l'on peut acquérir, et elles occuperaient en
 * permanence une place de règle « travaillée ».
 */
export const REGLES_HORS_CYCLE: readonly string[] = [REGLE_ORTHOGRAPHE, "MAJUSCULES", "AUTRE"];

/** Forme des seuils ; les tests et les simulations peuvent en fournir d'autres valeurs. */
export type Seuils = { readonly [K in keyof typeof SEUILS]: number };

export const JOUR_MS = 24 * 60 * 60 * 1000;

/**
 * Mode turbo (#123), désactivé par défaut : un « jour » des seuils (signalement,
 * sollicitation par jour, révision, acquisition) dure quelques minutes, pour la
 * démonstration et les tests. Les bilans par période gardent des jours réels.
 */
let dureeJour = JOUR_MS;
/** Active le turbo (`minutesParJour`) ou le coupe (`null`). */
export function activerTurbo(minutesParJour: number | null): void {
  dureeJour = minutesParJour && minutesParJour > 0 ? minutesParJour * 60_000 : JOUR_MS;
}
export const estTurbo = () => dureeJour !== JOUR_MS;
/** Durée d'un « jour » des seuils, en ms. */
export const jourMs = () => dureeJour;
