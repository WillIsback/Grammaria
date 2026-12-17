/**
 * Question de révision posée pendant que le modèle écrit (issue #62).
 *
 * Sans elle, rien ne se passe tant que la faute n'est pas refaite : aucun
 * rappel espacé. Le temps d'attente de la correction est libre ; y poser une
 * question ne retarde pas la copie.
 *
 * Le journal ne garde aucun texte : la question ne peut pas reprendre une
 * phrase de l'utilisateur. Elle porte donc sur une phrase d'exemple à trou,
 * écrite ici pour chaque fiche de type paire, pour le futur ou conditionnel
 * (issue #73) et pour les règles du moteur qui ont une fiche (issue #74). Chaque phrase est
 * vérifiée par le moteur et l'analyse de Grammaria (tests-bun/revision.moteur.test.ts, #111).
 * Les occasions du moteur (#110) ne servent qu'à compter les emplois d'une notion :
 * leur position n'entre jamais dans une question.
 *
 * Logique pure : les états des règles, le nombre de bonnes réponses et
 * l'heure donnent la question, ou null si aucune règle n'est due.
 */
import { ficheDe } from "../fiches";
import { peutSolliciter, type RuleState } from "./cycle";
import type { FormeChoix, InterventionChoix } from "./intervention";
import { jourMs, SEUILS, type Seuils } from "./seuils";

/** Phrase à trou : `avant` + forme + `apres`. */
export interface ExempleRevision {
  avant: string;
  apres: string;
  bonne: string;
  mauvaise: string;
}

const ex = (avant: string, apres: string, bonne: string, mauvaise: string): ExempleRevision => ({
  avant,
  apres,
  bonne,
  mauvaise,
});

/** Phrases d'exemple par fiche. Des phrases de travail, courtes. */
export const EXEMPLES_REVISION: Record<string, readonly ExempleRevision[]> = {
  "PAIRE:a/à": [
    ex("Elle habite ", " Lyon depuis deux ans.", "à", "a"),
    ex("Il ", " terminé le rapport hier.", "a", "à"),
  ],
  "PAIRE:ou/où": [
    ex("Dis-moi ", " tu ranges les clés.", "où", "ou"),
    ex("Tu préfères le train ", " la voiture ?", "ou", "où"),
  ],
  "PAIRE:et/est": [
    ex("Le dossier ", " prêt depuis ce matin.", "est", "et"),
    ex("J'ai relu le contrat ", " ses annexes.", "et", "est"),
  ],
  "PAIRE:on/ont": [
    ex("Les clients ", " confirmé leur venue.", "ont", "on"),
    ex("Demain, ", " se retrouve à neuf heures.", "on", "ont"),
  ],
  "PAIRE:son/sont": [
    ex("Les factures ", " parties ce matin.", "sont", "son"),
    ex("Elle a oublié ", " badge au bureau.", "son", "sont"),
  ],
  "PAIRE:ces/ses": [
    ex("Il a rangé ", " affaires avant de partir.", "ses", "ces"),
    ex("Regarde ", " nuages, il va pleuvoir.", "ces", "ses"),
  ],
  "PAIRE:ce/se": [
    ex("Elle ", " lève tôt tous les jours.", "se", "ce"),
    ex("J'ai lu ", " document hier soir.", "ce", "se"),
  ],
  "PAIRE:c'est/s'est": [
    ex("Il ", " trompé de salle.", "s'est", "c'est"),
    ex("Je crois que ", " une bonne idée.", "c'est", "s'est"),
  ],
  "PAIRE:la/là": [
    ex("Pose le colis ", ", près de la porte.", "là", "la"),
    ex("Je ", " rappelle dans une heure.", "la", "là"),
  ],
  "PAIRE:sa/ça": [
    ex("Elle a prévenu ", " responsable.", "sa", "ça"),
    ex("Ne t'inquiète pas, ", " arrive à tout le monde.", "ça", "sa"),
  ],
  "PAIRE:peu/peut/peux": [
    ex("Il reste ", " de temps avant la réunion.", "peu", "peut"),
    ex("Elle ", " venir dès lundi.", "peut", "peu"),
  ],
  "PAIRE:quelle/qu'elle": [
    ex("Je crois ", " a déjà envoyé le devis.", "qu'elle", "quelle"),
    ex("Dites-moi ", " heure vous conviendrait.", "quelle", "qu'elle"),
  ],
  "PAIRE:quand/quant/qu'en": [
    ex("Prévenez-moi ", " le colis arrivera.", "quand", "quant"),
    ex("Pour le planning, c'est d'accord ; ", " au budget, il reste à valider.", "quant", "quand"),
    ex("Demandez-lui ce ", " pense la direction.", "qu'en", "quand"),
  ],
  "PAIRE:ni/n'y": [
    ex("Il ", " a plus de place dans la salle.", "n'y", "ni"),
    ex("Je n'ai reçu ", " le devis ni la facture.", "ni", "n'y"),
  ],
  "PAIRE:si/s'y": [
    ex("Elle ", " rend chaque lundi.", "s'y", "si"),
    ex("Dites-moi ", " la date vous convient.", "si", "s'y"),
  ],
  "PAIRE:mais/mes/met": [
    ex("J'ai relu le contrat, ", " il manque une signature.", "mais", "mes"),
    ex("Je vous transmets ", " coordonnées.", "mes", "mais"),
    ex("Il ", " toujours le client en copie.", "met", "mais"),
  ],
  "PAIRE:près/prêt": [
    ex("Le dossier est ", " pour la signature.", "prêt", "près"),
    ex("Nos bureaux sont tout ", " de la gare.", "près", "prêt"),
  ],
  "PAIRE:leur/leurs": [
    ex("Je ", " ai transmis le compte rendu.", "leur", "leurs"),
    ex("Les candidats ont envoyé ", " dossiers complets.", "leurs", "leur"),
  ],
  "TERMINAISON:er/é": [
    ex("Je vais ", " le devis demain.", "envoyer", "envoyé"),
    ex("Nous avons ", " la date de la réunion.", "changé", "changer"),
    ex("Merci de ", " le formulaire.", "compléter", "complété"),
    ex("J'ai ", " le client ce matin.", "appelé", "appeler"),
    ex("Vous ", " trop vite.", "parlez", "parler"),
  ],
  "TERMINAISON:rai/rais": [
    ex("Dès que j'aurai les chiffres, je vous ", ".", "appellerai", "appellerais"),
    ex("Si j'avais le temps, je ", " volontiers.", "viendrais", "viendrai"),
    ex("Je ", " savoir si la réunion est maintenue.", "voudrais", "voudrai"),
  ],

  // Notions du moteur (issues #74 et #86).
  ACCORD_SUJET_VERBE: [
    ex("Les chiffres du trimestre ", " meilleurs que prévu.", "sont", "est"),
    ex("Le directeur et son adjoint ", " absents lundi.", "seront", "sera"),
    ex("Les rues ", " calmes.", "étaient", "était"),
    ex("Je vous ", " le compte rendu demain.", "transmets", "transmet"),
    ex("Ils ", " la réunion à jeudi.", "reportent", "reporte"),
    ex("Tu ", " le dossier avant midi.", "envoies", "envoie"),
  ],
  GROUPE_NOMINAL: [
    ex("Nous avons reçu plusieurs ", " ce matin.", "réclamations", "réclamation"),
    ex("Merci pour tous ces ", ".", "conseils", "conseil"),
    ex("Une mise à jour ", ".", "gratuite", "gratuit"),
    ex("Les trois mois ", ".", "prochains", "prochain"),
  ],
  PARTICIPE_AVOIR: [
    ex("Les documents que vous m'avez ", " sont complets.", "envoyés", "envoyé"),
    ex("La salle que nous avons ", " est au deuxième étage.", "réservée", "réservé"),
  ],
  NEGATION: [
    ex("Nous ", " pas encore reçu la facture.", "n'avons", "avons"),
    ex("", " pas compris votre question.", "Je n'ai", "J'ai"),
  ],
  PARTICIPE_ETRE: [
    ex("La salle est ", " pour jeudi.", "réservée", "réservé"),
    ex("Les clients sont ", " hier soir.", "arrivés", "arrivé"),
  ],
  VERBE_CONJUGUE: [
    ex("Je vous ", " le contrat signé.", "envoie", "envoi"),
    ex("Je l'", ".", "abandonne", "abandon"),
  ],
  ACCORD_TOUT: [
    ex("", " l'équipe sera présente.", "Toute", "Tout"),
    ex("", " les dossiers sont prêts.", "Tous", "Tout"),
  ],
};

/** Les deux formes d'une question, dans un ordre tiré par `random` (valeur dans [0, 1[). */
export function deuxFormes(
  bonne: string,
  mauvaise: string,
  random: () => number,
): [FormeChoix, FormeChoix] {
  const juste: FormeChoix = { texte: bonne, correcte: true };
  const fausse: FormeChoix = { texte: mauvaise, correcte: false };
  return random() < 0.5 ? [juste, fausse] : [fausse, juste];
}

/** Première phrase d'exemple de la règle, complète ; null sans exemple (#107). */
export function phraseExemple(ruleKey: string): string | null {
  const e = EXEMPLES_REVISION[ruleKey]?.[0];
  return e ? `${e.avant}${e.bonne}${e.apres}` : null;
}

/**
 * Question choisie par la logique pure, avant que le journal lui donne son
 * identifiant : les mêmes champs que le choix à deux formes, sur une phrase d'exemple.
 */
export type RevisionProposee = Pick<
  InterventionChoix,
  "ruleKey" | "titre" | "explication" | "avant" | "apres" | "formes"
>;

/** Question de révision telle que l'envoie le serveur. */
export interface QuestionRevision extends RevisionProposee {
  /** Identifiant de cette question (événement « revision ») ; la réponse s'y rattache. */
  reviewId: number;
}

/**
 * Jours à attendre avant la prochaine révision d'une règle, selon le nombre de
 * bonnes réponses données depuis sa dernière faute : l'intervalle grandit à
 * chaque réussite (rappel espacé), jusqu'à un plafond.
 */
export function intervalleRevisionJours(justes: number, seuils: Seuils = SEUILS): number {
  const intervalle = seuils.revisionIntervalleJours * seuils.revisionFacteur ** Math.max(0, justes);
  return Math.min(intervalle, seuils.revisionIntervalleMaxJours);
}

/**
 * Choisit la question de révision à poser à `now`, ou null. Une règle est due
 * si elle est signalée ou travaillée, possède des phrases d'exemple, n'a pas
 * encore été sollicitée ce jour-là, et n'a eu ni faute ni sollicitation depuis
 * son intervalle. `justes(ruleKey)` : bonnes réponses aux révisions depuis la
 * dernière faute. `random` tire la phrase et l'ordre des deux formes.
 */
export function choisirRevision(
  states: readonly RuleState[],
  justes: (ruleKey: string) => number,
  now: number,
  random: () => number = Math.random,
  seuils: Seuils = SEUILS,
): RevisionProposee | null {
  const reference = (s: RuleState) => Math.max(s.lastFaultAt, s.lastSolicitedAt ?? 0);
  const dues = states
    .filter((s) => s.state === "signalee" || s.state === "travaillee")
    .filter((s) => (EXEMPLES_REVISION[s.ruleKey]?.length ?? 0) > 0 && ficheDe(s.ruleKey))
    .filter((s) => peutSolliciter(s, now, seuils))
    .filter(
      (s) => now - reference(s) >= intervalleRevisionJours(justes(s.ruleKey), seuils) * jourMs(),
    )
    .sort((a, b) => reference(a) - reference(b) || a.ruleKey.localeCompare(b.ruleKey));
  return dues[0] ? questionSur(dues[0].ruleKey, random) : null;
}

/** Question sur une phrase d'exemple de la règle, ou null sans fiche ni exemple. */
export function questionSur(ruleKey: string, random: () => number): RevisionProposee | null {
  const exemples = EXEMPLES_REVISION[ruleKey] ?? [];
  const fiche = ficheDe(ruleKey);
  if (!fiche || exemples.length === 0) return null;
  const exemple = exemples[Math.min(Math.floor(random() * exemples.length), exemples.length - 1)];
  return {
    ruleKey,
    titre: fiche.titre,
    explication: fiche.astuce,
    avant: exemple.avant,
    apres: exemple.apres,
    formes: deuxFormes(exemple.bonne, exemple.mauvaise, random),
  };
}
