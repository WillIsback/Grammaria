import { type Statement } from "./journal.driver.ts";
import { type Fiche, ficheDe, libelleSansFiche } from "./src/analysis/fiches.ts";
import {
  appliquerEvenement,
  type EtatCycle,
  type RuleContext,
  type RuleEvent,
  type RuleState,
  type Transition,
  type TransitionType,
} from "./src/analysis/regles/cycle.ts";
import { type Intervention, type Reussite } from "./src/analysis/regles/intervention.ts";
import { jourMs, SEUILS } from "./src/analysis/regles/seuils.ts";

/** Une règle telle que l'expose `GET /api/rules`. */
export interface RuleView extends RuleState {
  /** Nom lisible : titre de la fiche, sinon libellé fixe de la règle, catégorie ou clé. */
  label: string;
  categoryName: string;
  /** Fiche de règle (titre, astuce) quand la règle en possède une. */
  fiche: Fiche | null;
  /**
   * Textes où la règle a été employée correctement depuis sa dernière faute
   * (issue #60) ; null quand on ne sait pas reconnaître ses emplois.
   */
  correctUses: number | null;
}

/** Type d'une ligne de l'historique : transition du cycle ou sollicitation. */
export type RuleHistoryType =
  | TransitionType
  | "astuce"
  | "choix"
  | "reponse_juste"
  | "reponse_fausse"
  /** La règle a été employée correctement dans un texte (issue #60). */
  | "emploi"
  /** Question de révision posée pendant l'attente, et sa réponse (issue #62). */
  | "revision"
  | "revision_juste"
  | "revision_fausse"
  /** Réponses aux événements (#107), en texte libre dans `rule_events.type`. */
  | "explication"
  | "rappel"
  | "confirmation"
  | "attention";

/** Une ligne datée de l'historique d'une règle (`GET /api/rules/events`). */
export interface RuleHistoryEntry {
  id: number;
  ruleKey: string;
  at: number;
  type: RuleHistoryType;
  /** États avant et après, pour les transitions ; null sinon. */
  from: EtatCycle | null;
  to: EtatCycle | null;
}

/** Ce que le serveur demande d'afficher près du bouton Copier pour un texte. */
export interface Suivi {
  intervention: Intervention | null;
  reussites: Reussite[];
}

export interface FollowOptions {
  /**
   * Texte d'origine, pour proposer les deux formes sur la phrase de l'utilisateur.
   * Utilisé pendant la requête seulement : rien n'en est journalisé (l'événement
   * « choix » ne garde que la règle et la date).
   */
  original?: string;
  /**
   * Texte corrigé, pour situer le mot à masquer pendant le choix (issue #59).
   * Comme `original`, il ne sert que pendant la requête : rien n'en est journalisé.
   */
  corrected?: string;
  /** Tirage de l'ordre des deux formes ; injectable pour les tests. */
  random?: () => number;
  /**
   * Une question de révision a déjà été posée pendant l'attente de ce texte :
   * il ne reçoit ni astuce ni choix (une seule sollicitation par texte, issue #62).
   */
  sansIntervention?: boolean;
}

/**
 * Champs de `RuleState`, dans l'ordre des colonnes de `rule_states` : la
 * colonne est le nom du champ en snake_case (`tipsShown` → `tips_shown`).
 */
export const CHAMPS_ETAT = [
  "ruleKey",
  "state",
  "stateSince",
  "occurrences",
  "firstFaultAt",
  "lastFaultAt",
  "tipsShown",
  "choicesShown",
  "choicesCorrect",
  "choicesWrong",
  "lastSolicitedAt",
  "solicitationsThatDay",
  "acquiredAt",
  "relapses",
] as const satisfies readonly (keyof RuleState)[];

const colonne = (champ: string) => champ.replace(/[A-Z]/g, (m) => `_${m.toLowerCase()}`);
/** Colonnes de `rule_states` lues sous le nom des champs de `RuleState`. */
export const SELECT_ETAT = CHAMPS_ETAT.map((c) => `${colonne(c)} AS ${c}`).join(", ");
export const COLONNES_ETAT = CHAMPS_ETAT.map(colonne).join(", ");
export const SQL_SAUVER = `INSERT OR REPLACE INTO rule_states (${COLONNES_ETAT})
  VALUES (${CHAMPS_ETAT.map(() => "?").join(", ")})`;
export const SQL_JOURNALISER = `INSERT INTO rule_events (rule_key, created_at, type, from_state, to_state)
  VALUES (?, ?, ?, ?, ?)`;
/** Règles qui peuvent devenir « acquises » : celles dont on attend l'usage. */
export const EN_ATTENTE_D_USAGE = "state IN ('signalee', 'travaillee') AND last_fault_at <= ?";
/** Types d'événements qui closent un choix à deux formes. */
export const TYPES_CHOIX = "('choix', 'reponse_juste', 'reponse_fausse')";
/** Libellé fixe de la règle d'une faute lue (`rule_labels`) ; null s'il est inconnu. */
export const SELECT_LIBELLE =
  "(SELECT label FROM rule_labels WHERE rule_labels.rule_key = faults.rule_key)";
/** Colonnes d'une `DerniereFaute`, lues dans `faults`. */
export const SELECT_DERNIERE = `rule_key AS ruleKey, ${SELECT_LIBELLE} AS label, category_name AS categoryName`;
export type DerniereFaute = { ruleKey: string } & LibelleConnu;

/** Tables de la Phase 2, une instruction par entrée. Idempotent. */
export const SCHEMA_REGLES: readonly string[] = [
  `CREATE TABLE IF NOT EXISTS rule_states (
    rule_key TEXT NOT NULL PRIMARY KEY,
    state TEXT NOT NULL,
    state_since INTEGER NOT NULL,
    occurrences INTEGER NOT NULL,
    first_fault_at INTEGER NOT NULL,
    last_fault_at INTEGER NOT NULL,
    tips_shown INTEGER NOT NULL DEFAULT 0,
    choices_shown INTEGER NOT NULL DEFAULT 0,
    choices_correct INTEGER NOT NULL DEFAULT 0,
    choices_wrong INTEGER NOT NULL DEFAULT 0,
    last_solicited_at INTEGER,
    solicitations_that_day INTEGER NOT NULL DEFAULT 0,
    acquired_at INTEGER,
    relapses INTEGER NOT NULL DEFAULT 0
  )`,
  `CREATE TABLE IF NOT EXISTS rule_events (
    id INTEGER PRIMARY KEY,
    rule_key TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    type TEXT NOT NULL,
    from_state TEXT,
    to_state TEXT
  )`,
  "CREATE INDEX IF NOT EXISTS idx_rule_events_rule ON rule_events(rule_key, created_at)",
  "CREATE INDEX IF NOT EXISTS idx_rule_events_created ON rule_events(created_at)",
];

export const PURGE_REGLES: readonly Statement[] = [
  { sql: "DELETE FROM rule_events" },
  { sql: "DELETE FROM rule_states" },
];

export const placeholders = (n: number) => Array(n).fill("?").join(", ");

/** Ordre de `ORDER BY` de SQLite sur du texte (octets UTF-8). */
const encodeur = new TextEncoder();
function comparerBinaire(a: string, b: string): number {
  const x = encodeur.encode(a);
  const y = encodeur.encode(b);
  const n = Math.min(x.length, y.length);
  for (let i = 0; i < n; i++) if (x[i] !== y[i]) return x[i] - y[i];
  return x.length - y.length;
}

/** Libellé fixe d'une règle et catégorie de sa dernière faute (`rule_labels`, `faults`). */
export type LibelleConnu = { label: string | null; categoryName: string };

/** Nom d'une règle : titre de sa fiche, sinon son libellé fixe, sa catégorie ou sa clé. */
export function libelleRegle(ruleKey: string, connu: LibelleConnu | null | undefined): string {
  return ficheDe(ruleKey)?.titre ?? libelleSansFiche(ruleKey, connu);
}

/** Libellé d'une règle à partir de sa dernière faute journalisée. */
export function libelle(
  ruleKey: string,
  derniere: LibelleConnu | null | undefined,
): { label: string; categoryName: string } {
  return { label: libelleRegle(ruleKey, derniere), categoryName: derniere?.categoryName ?? "" };
}

/** Un événement de l'historique en attente d'écriture. */
export interface EvenementEnAttente {
  ruleKey: string;
  at: number;
  type: RuleHistoryType;
  from: EtatCycle | null;
  to: EtatCycle | null;
}

/**
 * État des règles en mémoire pendant un calcul : l'instantané lu, plus les
 * changements en attente. Rien n'est écrit tant que `statements()` n'est pas
 * passé au pilote dans un lot.
 */
export class EtatsEnMemoire {
  private readonly etats = new Map<string, RuleState>();
  private readonly modifiees = new Set<string>();
  readonly evenements: EvenementEnAttente[] = [];

  constructor(etats: Iterable<RuleState>) {
    for (const etat of etats) this.etats.set(etat.ruleKey, etat);
  }

  get(ruleKey: string): RuleState | null {
    return this.etats.get(ruleKey) ?? null;
  }

  /** Applique un événement, garde l'état et ses transitions. */
  apply(
    ruleKey: string,
    event: RuleEvent,
    context: RuleContext,
    now: number,
    known?: RuleState,
  ): { state: RuleState; transitions: Transition[] } | null {
    const avant = known ?? this.get(ruleKey);
    const result = appliquerEvenement(ruleKey, avant, event, context, now);
    if (!result) return null;
    if (result.state !== avant) {
      this.etats.set(ruleKey, result.state);
      this.modifiees.add(ruleKey);
    }
    for (const t of result.transitions) this.log(t.ruleKey, t.at, t.type, t.from, t.to);
    return result;
  }

  /** Ajoute un événement ; renvoie son rang parmi les événements en attente. */
  log(
    ruleKey: string,
    at: number,
    type: RuleHistoryType,
    from: EtatCycle | null = null,
    to: EtatCycle | null = null,
  ): number {
    return this.evenements.push({ ruleKey, at, type, from, to }) - 1;
  }

  /** Applique une faute ; `previousFaultTimes` : fautes déjà journalisées sur la règle. */
  applyFault(
    ruleKey: string,
    count: number,
    now: number,
    previousFaultTimes: number[],
    attention = false,
  ): RuleState {
    let otherWorkedRules = 0;
    for (const s of this.etats.values()) {
      if (s.state === "travaillee" && s.ruleKey !== ruleKey) otherWorkedRules++;
    }
    const result = this.apply(
      ruleKey,
      { type: "faute", count, attention },
      { previousFaultTimes, otherWorkedRules },
      now,
    );
    // Une faute crée toujours l'état : le résultat n'est jamais null ici.
    return (result as { state: RuleState }).state;
  }

  /**
   * Règles « signalées » ou « travaillées » devenues « acquises » à `now`.
   * `textes` donne les dates des textes corrigés après une date (texte courant
   * compris) ; il peut en donner davantage, la logique filtre elle-même.
   */
  checkAcquisitions(
    now: number,
    textes: (depuis: number) => number[],
    emplois?: (ruleKey: string) => number[],
  ): string[] {
    const limite = now - SEUILS.acquisitionJoursSansFaute * jourMs();
    const states = [...this.etats.values()]
      .filter(
        (s) => (s.state === "signalee" || s.state === "travaillee") && s.lastFaultAt <= limite,
      )
      .sort((a, b) => comparerBinaire(a.ruleKey, b.ruleKey));
    if (states.length === 0) return [];
    const texts = textes(Math.min(...states.map((s) => s.lastFaultAt)));
    const acquises: string[] = [];
    for (const state of states) {
      const result = this.apply(
        state.ruleKey,
        { type: "usage" },
        { textTimesSinceLastFault: texts, correctUseTimes: emplois?.(state.ruleKey) },
        now,
        state,
      );
      if (result?.state.state === "acquise") acquises.push(state.ruleKey);
    }
    return acquises;
  }

  /**
   * Instructions du lot : les états modifiés, puis les événements dans
   * l'ordre. L'événement de rang `i` est l'instruction `nombreEtats + i`.
   */
  statements(): { statements: Statement[]; nombreEtats: number } {
    const statements: Statement[] = [];
    for (const ruleKey of this.modifiees) {
      const s = this.etats.get(ruleKey) as RuleState;
      statements.push({ sql: SQL_SAUVER, params: CHAMPS_ETAT.map((c) => s[c]) });
    }
    const nombreEtats = statements.length;
    for (const e of this.evenements) {
      statements.push({ sql: SQL_JOURNALISER, params: [e.ruleKey, e.at, e.type, e.from, e.to] });
    }
    return { statements, nombreEtats };
  }
}

/** Ajoute `valeur` à la liste rangée sous `cle`, en la créant au besoin. */
export function ajouter<K, V>(listes: Map<K, V[]>, cle: K, valeur: V): void {
  const liste = listes.get(cle);
  if (liste) liste.push(valeur);
  else listes.set(cle, [valeur]);
}
