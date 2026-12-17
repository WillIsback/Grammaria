export type CorrectionMode = "formel" | "semi-formel" | "informel" | "technical";

export interface CorrectionSettings {
  mode: CorrectionMode;
  fixGrammar: boolean;
  fixSpelling: boolean;
  fixSyntax: boolean;
  fixStyle: boolean;
  /**
   * Poser une question de révision pendant que le modèle écrit (issue #62).
   * Activé par défaut : seul `false` la coupe.
   */
  revisionQuestion?: boolean;
  /** Mode turbo (#123), application de bureau : un « jour » des seuils dure une minute. */
  turbo?: boolean;
  /** Règles témoins (#93), bureau : tirage travaillée / différée. Seul `false` le coupe. */
  temoins?: boolean;
}

export interface CorrectionStats {
  processingTime: number;
  modificationCount: number;
}

// Détections du correcteur grammatical (format LanguageTool)
export interface LTMatch {
  message: string;
  shortMessage: string;
  offset: number;
  length: number;
  replacements: { value: string }[];
  rule: {
    id: string;
    description?: string;
    issueType?: string;
    category?: { id: string; name: string };
    /** Notion pédagogique de la règle (#86), donnée par le moteur (#110). */
    notion?: string;
  };
}

/** Accord vérifié par le moteur, juste ou faux (#110) : position seule, jamais le texte. */
export interface Occasion {
  notion: string;
  offset: number;
  length: number;
  ok: boolean;
}

export interface LTResponse {
  matches: LTMatch[];
  /** Occasions d'emploi, quand elles sont demandées au moteur (#110). */
  occasions?: Occasion[];
}

// LLM types (migrés depuis api.ts)
export interface ModelInfo {
  id: string;
  object: string;
  created: number;
  owned_by: string;
}

export interface CorrectionEntry {
  avant: string;
  apres: string;
  regle: string;
}

export interface StreamCallbacks {
  /** Appelé à chaque fragment reçu, avec le texte accumulé. */
  onText?: (text: string) => void;
}

export interface LlmResult {
  text: string;
  duration: number;
}

/** Bilan des sept derniers jours renvoyé par le journal. */
export interface WeekSummary {
  texts: number;
  words: number;
  faults: number;
  score: number | null;
}
