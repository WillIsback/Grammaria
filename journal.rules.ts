import type { AnswerResult } from "./api/deps.ts";
import { estConflit, type JournalDriver, type Query, type Statement } from "./journal.driver.ts";
import type { Analysis } from "./src/analysis/analyze.ts";
import { ficheDe, libelleSansFiche } from "./src/analysis/fiches.ts";
import { entreDansLeCycle, jourLocal, type RuleState } from "./src/analysis/regles/cycle.ts";
import {
  type Candidat,
  choisirIntervention,
  type Intervention,
  type Reussite,
} from "./src/analysis/regles/intervention.ts";
import { jourMs, SEUILS } from "./src/analysis/regles/seuils.ts";
import { detecteEmplois } from "./src/analysis/regles/emplois.ts";
import { emploisDuTexte, estAttention } from "./src/analysis/regles/attention.ts";
import { choisirRevision, type QuestionRevision } from "./src/analysis/regles/revision.ts";
import { estDifferee } from "./src/analysis/regles/temoins.ts";
import {
  ajouter,
  CHAMPS_ETAT,
  COLONNES_ETAT,
  type DerniereFaute,
  EN_ATTENTE_D_USAGE,
  EtatsEnMemoire,
  type EvenementEnAttente,
  type FollowOptions,
  libelle,
  placeholders,
  type RuleHistoryEntry,
  type RuleView,
  SELECT_DERNIERE,
  SELECT_ETAT,
  SQL_JOURNALISER,
  type Suivi,
  TYPES_CHOIX,
} from "./journal.rules.etats.ts";

/** Candidat du texte courant, avant la mise à jour de son état. */
type CandidatTexte = Candidat & { count: number };

/** Règles fautives du texte qui entrent dans le cycle, dans l'ordre du texte. */
function candidatsDuTexte(analysis: Analysis): Map<string, CandidatTexte> {
  // Seules les fautes classées et comptées dans la note entrent dans le cycle.
  const candidats = new Map<string, CandidatTexte>();
  for (const correction of analysis.corrections) {
    for (const fault of correction.faults) {
      if (!entreDansLeCycle(fault)) continue;
      let candidat = candidats.get(fault.ruleKey);
      if (!candidat) {
        const fiche = ficheDe(fault.ruleKey) ?? correction.fiche;
        candidat = {
          // remplacé par l'état à jour après la faute
          state: undefined as unknown as RuleState,
          titre: fiche?.titre ?? libelleSansFiche(fault.ruleKey, fault),
          astuce: fiche?.astuce ?? null,
          passages: [],
          count: 0,
        };
        candidats.set(fault.ruleKey, candidat);
      }
      candidat.count++;
      candidat.passages.push({
        start: correction.start,
        end: correction.end,
        avant: correction.avant,
        apres: correction.apres,
      });
    }
  }
  return candidats;
}

/** Instantané nécessaire au suivi d'un texte (voir `requetesSuivi`). */
export interface InstantaneSuivi {
  /** États des règles du texte et de toutes les règles signalées ou travaillées. */
  etats: RuleState[];
  /** Fautes comptées récentes des règles du texte (fenêtre du signalement). */
  fautesRecentes: { ruleKey: string; at: number }[];
  /** Dates des textes depuis la plus ancienne dernière faute des règles en attente d'usage. */
  textes: { at: number }[];
  /** Dernière faute de chaque règle en attente d'usage, pour son libellé. */
  dernieresFautes: DerniereFaute[];
  /** Emplois corrects journalisés des règles en attente d'usage (issue #60). */
  emplois: { ruleKey: string; at: number }[];
  /** Confirmations des dernières 24 h (#107) ; absent : aucune. */
  confirmations?: { ruleKey: string; at: number }[];
  /** Graine du tirage des règles témoins (#93), null si absente. */
  graine: string | null;
}

/** Graine du tirage des règles témoins : l'identifiant du participant. */
const REQUETE_GRAINE: Query = { sql: "SELECT id FROM beta_participant LIMIT 1" };
const lireGraine = (lignes: unknown[]) => (lignes as { id: string }[])[0]?.id ?? null;

/**
 * Requêtes de l'instantané du suivi d'un texte à `now`, à lire dans un
 * `readMany` (dans cet ordre, à la suite d'autres requêtes au besoin). Rien
 * n'y dépend de la taille de l'historique au-delà des fenêtres utiles.
 */
export function requetesSuivi(analysis: Analysis, now: number): Query[] {
  const cles = [...candidatsDuTexte(analysis).keys()];
  const limite = now - SEUILS.acquisitionJoursSansFaute * jourMs();
  const dansLeTexte = cles.length ? `rule_key IN (${placeholders(cles.length)}) OR ` : "";
  return [
    {
      sql: `SELECT ${SELECT_ETAT} FROM rule_states
            WHERE ${dansLeTexte}state IN ('signalee', 'travaillee')`,
      params: cles,
    },
    {
      sql: cles.length
        ? `SELECT rule_key AS ruleKey, created_at AS at FROM faults
           WHERE rule_key IN (${placeholders(cles.length)}) AND counted = 1 AND attention = 0
             AND created_at > ?
           ORDER BY id`
        : "SELECT rule_key AS ruleKey, created_at AS at FROM faults WHERE 0",
      params: cles.length ? [...cles, now - SEUILS.signalementFenetreJours * jourMs()] : [],
    },
    {
      sql: `SELECT created_at AS at FROM texts
            WHERE created_at > (SELECT MIN(last_fault_at) FROM rule_states WHERE ${EN_ATTENTE_D_USAGE})
              AND created_at <= ?
            ORDER BY created_at, id`,
      params: [limite, now],
    },
    {
      sql: `SELECT ${SELECT_DERNIERE} FROM faults
            WHERE id IN (SELECT MAX(id) FROM faults
                         WHERE rule_key IN (SELECT rule_key FROM rule_states WHERE ${EN_ATTENTE_D_USAGE})
                         GROUP BY rule_key)`,
      params: [limite],
    },
    {
      sql: `SELECT rule_key AS ruleKey, created_at AS at FROM rule_events
            WHERE type = 'emploi'
              AND rule_key IN (SELECT rule_key FROM rule_states WHERE ${EN_ATTENTE_D_USAGE})
            ORDER BY created_at, id`,
      params: [limite],
    },
    {
      sql: `SELECT rule_key AS ruleKey, created_at AS at FROM rule_events
            WHERE type = 'confirmation' AND created_at > ?`,
      params: [now - jourMs()],
    },
    REQUETE_GRAINE,
  ];
}

export function lireInstantaneSuivi(lignes: unknown[][]): InstantaneSuivi {
  const [etats, fautesRecentes, textes, dernieresFautes, emplois, confirmations, graine = []] =
    lignes;
  const instantane = { etats, fautesRecentes, textes, dernieresFautes, emplois, confirmations };
  return { ...instantane, graine: lireGraine(graine) } as InstantaneSuivi;
}

/** Résultat pur du suivi d'un texte : ce qu'il faut écrire et ce qu'il faut afficher. */
export interface PlanSuivi {
  suivi: Suivi;
  statements: Statement[];
  /** Rang, dans `statements`, de l'événement « choix » ou « rappel » (son id identifie l'intervention). */
  indexChoix: number | null;
  /** Événements en attente, dans l'ordre d'écriture. */
  evenements: EvenementEnAttente[];
}

/**
 * Suivi d'un texte journalisé à `now` : calcul pur sur l'instantané et les
 * changements en attente (fautes du texte, transitions, acquisitions,
 * intervention). Le texte et ses fautes sont écrits par l'appelant, avant
 * les instructions renvoyées, dans le même lot.
 */
export function planifierSuivi(
  analysis: Analysis,
  instantane: InstantaneSuivi,
  now: number,
  options: FollowOptions = {},
): PlanSuivi {
  const candidats = candidatsDuTexte(analysis);
  const etats = new EtatsEnMemoire(instantane.etats);
  const emploisTexte = emploisDuTexte(analysis, options.original);

  const recentes = new Map<string, number[]>();
  for (const f of instantane.fautesRecentes) {
    ajouter(recentes, f.ruleKey, f.at);
  }
  for (const [ruleKey, candidat] of candidats) {
    const attention = estAttention({ ruleKey }, emploisTexte);
    const acquise = etats.get(ruleKey)?.state === "acquise";
    const avant = recentes.get(ruleKey) ?? [];
    candidat.state = etats.applyFault(ruleKey, candidat.count, now, avant, attention);
    if (acquise && candidat.state.state !== "acquise") candidat.evenement = "rechute";
    else if (attention) candidat.evenement = "attention";
  }

  // Le texte courant compte parmi les textes de l'usage.
  const textes = [...instantane.textes.map((t) => t.at), now];

  // Emplois corrects (issue #60) : une règle suivie, employée sans faute dans ce
  // texte, reçoit un événement daté « emploi » (ni mot ni phrase). Sans le
  // texte d'origine, on ne sait rien des emplois : le critère reste celui des textes.
  let emploisDe: ((ruleKey: string) => number[]) | undefined;
  const confirmables: Candidat[] = [];
  const confirmees = (instantane.confirmations ?? []).filter(
    (c) => jourLocal(c.at) === jourLocal(now),
  );
  if (options.original !== undefined) {
    const emplois = new Map<string, number[]>();
    for (const e of instantane.emplois ?? []) {
      ajouter(emplois, e.ruleKey, e.at);
    }
    for (const ruleKey of emploisTexte) {
      if (candidats.has(ruleKey)) continue;
      const etat = etats.get(ruleKey)?.state;
      if (etat !== "signalee" && etat !== "travaillee") continue;
      etats.log(ruleKey, now, "emploi");
      ajouter(emplois, ruleKey, now);
      // Emploi correct après une astuce : confirmation, bornée par jour (#107).
      const state = etats.get(ruleKey)!;
      const deja = confirmees.filter((c) => c.ruleKey === ruleKey).length;
      if (state.tipsShown > 0 && deja < SEUILS.confirmationsParRegleEtParJour) {
        const titre = ficheDe(ruleKey)?.titre ?? ruleKey;
        confirmables.push({ state, titre, astuce: null, passages: [], evenement: "emploi" });
      }
    }
    emploisDe = (ruleKey) => emplois.get(ruleKey) ?? [];
  }
  const acquises = etats.checkAcquisitions(now, () => textes, emploisDe);

  // Libellé : la dernière faute journalisée sur la règle, texte courant compris.
  const dernieres = new Map(instantane.dernieresFautes.map((f) => [f.ruleKey, f]));
  for (const correction of analysis.corrections) {
    for (const f of correction.faults) dernieres.set(f.ruleKey, f);
  }
  const reussites: Reussite[] = acquises.map((ruleKey) => ({
    ruleKey,
    titre: libelle(ruleKey, dernieres.get(ruleKey)).label,
  }));

  const proposee = options.sansIntervention
    ? null
    : choisirIntervention(
        // Règles différées (témoins) : aucune intervention ; une règle acquise : sa réussite.
        [
          ...candidats.values(),
          ...confirmables.filter((c) => !acquises.includes(c.state.ruleKey)),
        ].filter((c) => !estDifferee(c.state, instantane.graine, now)),
        options.original ?? "",
        now,
        options.random,
        undefined,
        options.corrected,
      );

  let intervention: Intervention | null = null;
  let rangChoix: number | null = null;
  if (proposee) {
    // Journalisée comme les autres sollicitations ; la confirmation ne consomme pas le budget.
    const type = proposee.type === "rappel_acquise" ? "rappel" : proposee.type;
    if (type !== "confirmation" && type !== "explication") {
      etats.apply(proposee.ruleKey, { type }, {}, now);
    }
    const rang = etats.log(proposee.ruleKey, now, type);
    // L'identifiant du choix ou de la question du rappel est l'id de son événement.
    if (type === "choix" || (proposee.type === "rappel_acquise" && proposee.question))
      rangChoix = rang;
    intervention = proposee;
  }
  const { statements, nombreEtats } = etats.statements();
  return {
    suivi: { intervention, reussites },
    statements,
    indexChoix: rangChoix === null ? null : nombreEtats + rangChoix,
    evenements: etats.evenements,
  };
}

/**
 * État des règles dans la base du journal : une ligne par règle
 * (`rule_states`) et l'historique daté des transitions et des sollicitations
 * (`rule_events`). Toute la logique est dans `src/analysis/regles/` et dans
 * les fonctions pures ci-dessus ; cette classe ne fait que lire et écrire par
 * le pilote.
 */
export class RuleStore {
  constructor(private driver: JournalDriver) {}

  /**
   * Enregistre la réponse à un choix à deux formes précis, une seule fois.
   * « unknown » : aucun choix ne porte cet identifiant. « conflict » : le choix
   * a déjà reçu sa réponse, ou un choix plus récent l'a remplacé pour la règle.
   */
  async answer(choiceId: number, correct: boolean, now: number): Promise<AnswerResult> {
    const [[choix], [{ n }], [state]] = (await this.driver.readMany([
      {
        sql: "SELECT rule_key AS ruleKey FROM rule_events WHERE id = ? AND type = 'choix'",
        params: [choiceId],
      },
      // Les événements d'une règle se suivent : un choix est en attente tant
      // qu'aucun autre choix ni aucune réponse ne le suit.
      {
        sql: `SELECT COUNT(*) AS n FROM rule_events
              WHERE rule_key = (SELECT rule_key FROM rule_events WHERE id = ?1 AND type = 'choix')
                AND id > ?1 AND type IN ${TYPES_CHOIX}`,
        params: [choiceId],
      },
      {
        sql: `SELECT ${SELECT_ETAT} FROM rule_states
              WHERE rule_key = (SELECT rule_key FROM rule_events WHERE id = ? AND type = 'choix')`,
        params: [choiceId],
      },
    ])) as [{ ruleKey: string }[], { n: number }[], RuleState[]];
    if (!choix) return "unknown";
    if (n > 0 || !state) return "conflict";

    const etats = new EtatsEnMemoire([state]);
    etats.apply(choix.ruleKey, { type: "reponse", correct }, {}, now, state);
    etats.log(choix.ruleKey, now, correct ? "reponse_juste" : "reponse_fausse");
    // Mauvaise réponse : l'écran affiche l'explication de la fiche (#107).
    if (!correct) etats.log(choix.ruleKey, now, "explication");
    const { statements, nombreEtats } = etats.statements();
    // Garde : l'état n'est écrit que si le choix est toujours en attente ; sinon
    // `expectChanges` annule le lot entier (réponse concurrente).
    const garde = `SELECT ${placeholders(CHAMPS_ETAT.length)} WHERE NOT EXISTS (
      SELECT 1 FROM rule_events WHERE rule_key = ? AND id > ? AND type IN ${TYPES_CHOIX})`;
    const gardees = statements.map((st, i) =>
      i < nombreEtats
        ? {
            sql: `INSERT OR REPLACE INTO rule_states (${COLONNES_ETAT}) ${garde}`,
            params: [...(st.params ?? []), choix.ruleKey, choiceId],
            expectChanges: 1,
          }
        : st,
    );
    try {
      await this.driver.batch(gardees);
    } catch (error) {
      // `expectChanges` non respecté (« Conflit : », même erreur pour les deux
      // pilotes) : le choix a reçu sa réponse ou a été remplacé entre-temps.
      if (estConflit(error)) return "conflict";
      throw error;
    }
    return "recorded";
  }

  /**
   * Question de révision à poser à `now` (issue #62), ou null si aucune règle
   * n'est due. La question est journalisée (événement « revision ») et compte
   * comme la sollicitation du jour pour la règle. Elle porte sur une phrase
   * d'exemple : rien du texte de l'utilisateur n'est lu ni écrit.
   */
  async revision(
    now: number,
    random: () => number = Math.random,
  ): Promise<QuestionRevision | null> {
    const [states, justes, graine] = (await this.driver.readMany([
      { sql: `SELECT ${SELECT_ETAT} FROM rule_states WHERE state IN ('signalee', 'travaillee')` },
      {
        sql: `SELECT e.rule_key AS ruleKey, COUNT(*) AS n FROM rule_events e
              JOIN rule_states s ON s.rule_key = e.rule_key
              WHERE e.type = 'revision_juste' AND e.created_at > s.last_fault_at
              GROUP BY e.rule_key`,
      },
      REQUETE_GRAINE,
    ])) as [RuleState[], { ruleKey: string; n: number }[], unknown[]];
    const parRegle = new Map(justes.map((j) => [j.ruleKey, j.n]));
    const suivies = states.filter((s) => !estDifferee(s, lireGraine(graine), now));
    const proposee = choisirRevision(suivies, (k) => parRegle.get(k) ?? 0, now, random);
    if (!proposee) return null;

    const etats = new EtatsEnMemoire(states);
    etats.apply(proposee.ruleKey, { type: "revision" }, {}, now);
    const rang = etats.log(proposee.ruleKey, now, "revision");
    const { statements, nombreEtats } = etats.statements();
    const resultats = await this.driver.batch(statements);
    return { ...proposee, reviewId: Number(resultats[nombreEtats + rang].lastInsertRowid) };
  }

  /**
   * Enregistre la réponse à une question de révision précise, une seule fois.
   * « unknown » : aucune question ne porte cet identifiant. « conflict » : elle
   * a déjà reçu sa réponse.
   */
  async answerRevision(reviewId: number, correct: boolean, now: number): Promise<AnswerResult> {
    const [[question], [{ n }]] = (await this.driver.readMany([
      {
        sql: "SELECT rule_key AS ruleKey FROM rule_events WHERE id = ? AND type IN ('revision', 'rappel')",
        params: [reviewId],
      },
      {
        sql: `SELECT COUNT(*) AS n FROM rule_events
              WHERE rule_key = (SELECT rule_key FROM rule_events
                                WHERE id = ?1 AND type IN ('revision', 'rappel'))
                AND id > ?1 AND type IN ('revision', 'rappel', 'revision_juste', 'revision_fausse')`,
        params: [reviewId],
      },
    ])) as [{ ruleKey: string }[], { n: number }[]];
    if (!question) return "unknown";
    if (n > 0) return "conflict";
    await this.driver.batch([
      {
        sql: SQL_JOURNALISER,
        params: [question.ruleKey, now, correct ? "revision_juste" : "revision_fausse", null, null],
      },
    ]);
    return "recorded";
  }

  /** Toutes les règles suivies, de la plus récemment fautive à la plus ancienne. */
  async list(): Promise<RuleView[]> {
    return vueReglesLues(await this.driver.readMany(REQUETES_LISTE));
  }

  /** Historique daté, du plus récent au plus ancien ; toutes les règles sans `ruleKey`. */
  async events(options: { limit?: number; ruleKey?: string } = {}): Promise<RuleHistoryEntry[]> {
    const limit = Math.min(Math.max(Math.trunc(options.limit ?? 200), 1), 1000);
    return this.driver.read<RuleHistoryEntry>(
      `SELECT id, rule_key AS ruleKey, created_at AS at, type,
              from_state AS "from", to_state AS "to"
       FROM rule_events WHERE (?1 IS NULL OR rule_key = ?1) ORDER BY id DESC LIMIT ?2`,
      [options.ruleKey || null, limit],
    );
  }
}

/** Lectures de la liste des règles : états et dernière faute de chaque règle. */
export const REQUETES_LISTE: readonly Query[] = [
  { sql: `SELECT ${SELECT_ETAT} FROM rule_states ORDER BY last_fault_at DESC, rule_key` },
  {
    sql: `SELECT ${SELECT_DERNIERE} FROM faults
          WHERE id IN (SELECT MAX(id) FROM faults
                       WHERE rule_key IN (SELECT rule_key FROM rule_states) GROUP BY rule_key)`,
  },
  {
    sql: `SELECT e.rule_key AS ruleKey, COUNT(*) AS n FROM rule_events e
          JOIN rule_states s ON s.rule_key = e.rule_key
          WHERE e.type = 'emploi' AND e.created_at > s.last_fault_at
          GROUP BY e.rule_key`,
  },
];

/** `vueRegles` sur les lignes de `REQUETES_LISTE`, dans l'ordre des requêtes. */
export function vueReglesLues(lignes: unknown[][]): RuleView[] {
  const [states, dernieres, emplois] = lignes;
  return vueRegles(
    states as RuleState[],
    dernieres as DerniereFaute[],
    emplois as { ruleKey: string; n: number }[],
  );
}

function vueRegles(
  states: RuleState[],
  dernieres: DerniereFaute[],
  emplois: { ruleKey: string; n: number }[] = [],
): RuleView[] {
  const parRegle = new Map(dernieres.map((f) => [f.ruleKey, f]));
  const emploisParRegle = new Map(emplois.map((e) => [e.ruleKey, e.n]));
  return states.map((state) => ({
    ...state,
    ...libelle(state.ruleKey, parRegle.get(state.ruleKey)),
    fiche: ficheDe(state.ruleKey),
    correctUses: detecteEmplois(state.ruleKey) ? (emploisParRegle.get(state.ruleKey) ?? 0) : null,
  }));
}
