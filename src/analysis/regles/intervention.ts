/**
 * Intervention à afficher près du bouton Copier pour un texte corrigé.
 *
 * Logique pure, décidée côté serveur : chaque événement du texte appelle sa
 * réponse (table `REPONSES`, #107) ; on en retient au plus une, selon
 * `PRIORITE`, dans le respect du budget de friction. Rien n'est demandé avant
 * Copier : le choix à deux formes copie lui aussi.
 */
import type { AnalyzedCorrection } from "../analyze";
import { diffHunks } from "../diff";
import { type EtatCycle, peutSolliciter, type RuleState } from "./cycle";
import { deuxFormes, phraseExemple, type QuestionRevision, questionSur } from "./revision";
import { SEUILS, type Seuils } from "./seuils";

export interface FormeChoix {
  texte: string;
  correcte: boolean;
}

/** Une ligne d'astuce près du bouton Copier (règle « signalée »). */
export interface InterventionAstuce {
  type: "astuce";
  ruleKey: string;
  titre: string;
  texte: string;
  /**
   * Position de la forme corrigée dans le texte corrigé (fin exclue) : l'écran
   * la surligne, pour situer l'erreur que l'astuce explique. Absente si elle
   * n'a pas pu être située.
   */
  position?: { start: number; end: number };
}

/** Le bouton Copier remplacé par deux formes (règle « travaillée »). */
export interface InterventionChoix {
  type: "choix";
  /**
   * Identifiant de ce choix précis (événement « choix » de l'historique),
   * attribué par le journal ; la réponse de l'utilisateur s'y rattache.
   */
  choiceId: number;
  ruleKey: string;
  titre: string;
  /** Affichée quand la mauvaise forme est cliquée, avec `exemple` s'il existe. */
  explication: string;
  exemple?: string;
  /** Extrait de la phrase de l'utilisateur avant et après la forme. */
  avant: string;
  apres: string;
  /** Les deux formes, déjà dans l'ordre d'affichage (aléatoire). */
  formes: [FormeChoix, FormeChoix];
  /**
   * Position de la bonne forme dans le texte corrigé (fin exclue) : l'écran la
   * masque tant que le choix attend une réponse, sinon la réponse se lirait
   * dans le résultat affiché (issue #59). Absente si elle n'a pas pu être
   * située ; rien n'est alors masqué.
   */
  masque?: { start: number; end: number };
}

type Regle = { ruleKey: string; titre: string };
/** Mauvaise réponse au choix (#107) : la règle de la fiche et son exemple. */
export type InterventionExplication = Regle & { type: "explication"; texte: string } & {
  exemple?: string;
  bonne: string;
  fautive: string;
};
/** Rechute : « Vous l'aviez acquise » et une question de révision (null sans exemple). */
export type InterventionRappel = Regle & { type: "rappel_acquise"; texte: string } & {
  question: QuestionRevision | null;
};
/** Faute d'attention (#108) : rappel bref de la forme, sans fiche ni choix. */
export type InterventionAttention = Regle & { type: "attention"; fautive: string } & {
  corrigee: string;
  position?: { start: number; end: number };
};
/** Emploi correct après une astuce : confirmation brève, sans badge. */
export type InterventionConfirmation = Regle & { type: "confirmation" };

export type Intervention =
  | InterventionAstuce
  | InterventionChoix
  | InterventionExplication
  | InterventionRappel
  | InterventionAttention
  | InterventionConfirmation;
type TypeIntervention = Intervention["type"];

/** Ce qui arrive à une notion : son état, ou l'un des événements de #107. */
export type Evenement = EtatCycle | "reponse_fausse" | "rechute" | "emploi" | "attention";

/** Réponse à chaque événement ; null : on observe. */
export const REPONSES: Record<Evenement, TypeIntervention | null> = {
  observee: null,
  signalee: "astuce",
  travaillee: "choix",
  acquise: null,
  reponse_fausse: "explication",
  rechute: "rappel_acquise",
  emploi: "confirmation",
  attention: "attention",
};

/** Priorité entre les réponses d'un même texte : la première l'emporte. */
export const PRIORITE: readonly TypeIntervention[] = [
  "rappel_acquise",
  "choix",
  "astuce",
  "attention",
  "confirmation",
];

/** Règle devenue « acquise » avec ce texte : message de réussite. */
export type Reussite = Regle;

/** Passage corrigé sur lequel porte l'intervention. */
export type PassageCorrige = Pick<AnalyzedCorrection, "start" | "end" | "avant" | "apres">;

/** Règle fautive dans le texte courant, état à jour après la faute. */
export interface Candidat {
  state: RuleState;
  titre: string;
  /** Astuce de la fiche de règle, quand elle existe. */
  astuce: string | null;
  /** Passages du texte fautifs sur cette règle, dans l'ordre du texte. */
  passages: PassageCorrige[];
  /** Événement du texte, quand ce n'est pas l'état de la règle (#107). */
  evenement?: "rechute" | "attention" | "emploi";
}

const estFrontiere = (ch: string) => ch === "." || ch === "!" || ch === "?" || ch === "\n";
const compacter = (s: string) => s.replace(/\s+/g, " ");

function couperDebut(texte: string, max: number): string {
  if (texte.length <= max) return texte;
  const coupe = texte.slice(texte.length - max);
  const espace = coupe.indexOf(" ");
  return `… ${espace >= 0 && espace < coupe.length - 1 ? coupe.slice(espace + 1) : coupe}`;
}

function couperFin(texte: string, max: number): string {
  if (texte.length <= max) return texte;
  const coupe = texte.slice(0, max);
  const espace = coupe.lastIndexOf(" ");
  return `${espace > 0 ? coupe.slice(0, espace) : coupe} …`;
}

/**
 * Position, dans le texte corrigé, de la forme `forme` qui remplace le passage
 * `[debut, fin[` du texte d'origine. Null si le passage n'a pas été corrigé en
 * cette forme. Les corrections précédentes décalent le texte : la position est
 * recalculée à partir de la comparaison mot à mot des deux textes.
 */
export function positionDansCorrige(
  original: string,
  corrected: string,
  debut: number,
  fin: number,
  forme: string,
): { start: number; end: number } | null {
  if (!forme) return null;
  let decalage = 0;
  for (const hunk of diffHunks(original, corrected)) {
    if (hunk.end <= debut) {
      decalage += hunk.after.length - hunk.before.length;
      continue;
    }
    if (hunk.start >= fin) break;
    const index = hunk.after.indexOf(forme);
    if (index < 0) return null;
    const start = hunk.start + decalage + index;
    const end = start + forme.length;
    return corrected.slice(start, end) === forme ? { start, end } : null;
  }
  return null;
}

/** Bornes du passage fautif dans le texte d'origine, sans ses blancs. */
function bornes(passage: PassageCorrige): { debut: number; fin: number } {
  const { avant } = passage;
  return {
    debut: passage.start + (avant.length - avant.trimStart().length),
    fin: passage.end - (avant.length - avant.trimEnd().length),
  };
}

/** Position de la forme corrigée du passage dans le texte corrigé, ou null. */
function situer(original: string, corrected: string, passage: PassageCorrige) {
  const { debut, fin } = bornes(passage);
  return positionDansCorrige(original, corrected, debut, fin, passage.apres.trim());
}

/**
 * Construit le choix à deux formes sur la phrase de l'utilisateur, ou null si
 * le passage ne s'y prête pas (ajout ou suppression pure, forme trop longue).
 * `random` (valeur dans [0, 1[) tire l'ordre des deux formes.
 */
export function construireChoix(
  original: string,
  passage: PassageCorrige,
  random: () => number = Math.random,
  seuils: Seuils = SEUILS,
  corrected?: string,
): Pick<InterventionChoix, "avant" | "apres" | "formes" | "masque"> | null {
  const fautive = passage.avant.trim();
  const corrigee = passage.apres.trim();
  if (!fautive || !corrigee || fautive === corrigee) return null;
  if (fautive.includes("\n") || corrigee.includes("\n")) return null;
  if (Math.max(fautive.length, corrigee.length) > seuils.choixLongueurMaxForme) return null;

  const { debut, fin } = bornes(passage);
  if (original.slice(debut, fin) !== fautive) return null;

  let debutPhrase = debut;
  while (debutPhrase > 0 && !estFrontiere(original[debutPhrase - 1])) debutPhrase--;
  let finPhrase = fin;
  while (finPhrase < original.length && !estFrontiere(original[finPhrase])) finPhrase++;
  if (finPhrase < original.length && original[finPhrase] !== "\n") finPhrase++;

  const avant = couperDebut(
    compacter(original.slice(debutPhrase, debut)).trimStart(),
    seuils.choixContexteMax,
  );
  const apres = couperFin(
    compacter(original.slice(fin, finPhrase)).trimEnd(),
    seuils.choixContexteMax,
  );
  const formes = deuxFormes(corrigee, fautive, random);
  const masque = corrected === undefined ? null : situer(original, corrected, passage);
  return masque ? { avant, apres, formes, masque } : { avant, apres, formes };
}

/** Astuce d'une règle sans fiche : la correction faite sur le texte lui-même. */
function astuceParDefaut(passage: PassageCorrige | undefined): string {
  const fautive = passage?.avant.trim();
  const corrigee = passage?.apres.trim();
  if (fautive && corrigee) {
    return `Vous avez écrit « ${fautive} » ; la forme correcte ici est « ${corrigee} ».`;
  }
  return "Cette faute revient souvent dans vos textes : relisez ce passage avant d'envoyer.";
}

/** Réponse `type` pour le candidat `c`, ou null si elle ne se construit pas. */
function proposer(
  type: TypeIntervention,
  c: Candidat,
  original: string,
  random: () => number,
  seuils: Seuils,
  corrected?: string,
): Intervention | null {
  const base = { ruleKey: c.state.ruleKey, titre: c.titre };
  const passage = c.passages[0];
  const texte = c.astuce ?? astuceParDefaut(passage);
  const position = corrected !== undefined && passage ? situer(original, corrected, passage) : null;
  switch (type) {
    case "choix":
      for (const p of c.passages) {
        const choix = construireChoix(original, p, random, seuils, corrected);
        const exemple = phraseExemple(c.state.ruleKey);
        const explication = c.astuce ?? astuceParDefaut(p);
        if (choix)
          return { type, choiceId: 0, ...base, explication, ...choix, ...(exemple && { exemple }) };
      }
      // Passage qui ne se prête pas au choix : une simple astuce.
      return proposer("astuce", c, original, random, seuils, corrected);
    case "astuce":
      return { type, ...base, texte, ...(position && { position }) };
    case "rappel_acquise": {
      const question = questionSur(c.state.ruleKey, random);
      return { type, ...base, texte, question: question && { ...question, reviewId: 0 } };
    }
    case "attention": {
      const [fautive, corrigee] = [passage?.avant.trim(), passage?.apres.trim()];
      if (!fautive || !corrigee) return null;
      return { type, ...base, fautive, corrigee, ...(position && { position }) };
    }
    default:
      return type === "confirmation" ? { type, ...base } : null;
  }
}

/**
 * Choisit l'intervention du texte : au plus une, la réponse de plus haute
 * `PRIORITE`. Entre deux réponses de même type, une règle travaillée d'abord,
 * puis celle sollicitée il y a le plus longtemps, puis la plus fréquente.
 * Les identifiants (`choiceId`, `reviewId`) valent 0 : voir `identifier`.
 */
export function choisirIntervention(
  candidats: Candidat[],
  original: string,
  now: number,
  random: () => number = Math.random,
  seuils: Seuils = SEUILS,
  corrected?: string,
): Intervention | null {
  const rang = (c: Candidat) => (c.state.state === "travaillee" ? 0 : 1);
  const proposees = candidats
    .filter((c) => c.state.state !== "observee" && peutSolliciter(c.state, now, seuils))
    .flatMap((c) => {
      const type = REPONSES[c.evenement ?? c.state.state];
      const i = type && proposer(type, c, original, random, seuils, corrected);
      return i ? [{ c, i }] : [];
    })
    .sort(
      ({ c: a, i: x }, { c: b, i: y }) =>
        PRIORITE.indexOf(x.type) - PRIORITE.indexOf(y.type) ||
        rang(a) - rang(b) ||
        (a.state.lastSolicitedAt ?? 0) - (b.state.lastSolicitedAt ?? 0) ||
        b.state.occurrences - a.state.occurrences ||
        a.state.ruleKey.localeCompare(b.state.ruleKey),
    );
  return proposees[0]?.i ?? null;
}

/** Donne à l'intervention l'id de son événement : celui du choix ou du rappel. */
export function identifier(intervention: Intervention, id: number): Intervention {
  if (intervention.type === "choix") return { ...intervention, choiceId: id };
  if (intervention.type === "rappel_acquise" && intervention.question) {
    return { ...intervention, question: { ...intervention.question, reviewId: id } };
  }
  return intervention;
}

/** Explication d'une mauvaise réponse au choix : la règle de la fiche et son exemple. */
export function expliquer(choix: InterventionChoix, forme: FormeChoix): InterventionExplication {
  const bonne = choix.formes.find((f) => f.correcte)?.texte ?? "";
  const { ruleKey, titre, explication: texte, exemple } = choix;
  const fautive = forme.texte;
  return {
    type: "explication",
    ruleKey,
    titre,
    texte,
    bonne,
    fautive,
    ...(exemple && { exemple }),
  };
}
