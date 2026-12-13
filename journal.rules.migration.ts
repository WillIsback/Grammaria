import { type Query, type Statement } from "./journal.driver.ts";
import { apres } from "./src/analysis/nombres.ts";
import { entreDansLeCycle, type RuleState } from "./src/analysis/regles/cycle.ts";
import { jourMs, SEUILS } from "./src/analysis/regles/seuils.ts";
import { REGLES_PAR_MOT } from "./src/analysis/analyze.ts";
import { ACCORD_RULE_KEY } from "./src/analysis/accord.ts";
import { libelleNotion, notionDe } from "./src/analysis/notions.ts";
import {
  ajouter,
  CHAMPS_ETAT,
  EtatsEnMemoire,
  type EvenementEnAttente,
  SELECT_ETAT,
  SQL_SAUVER,
} from "./journal.rules.etats.ts";

/** Lectures de la migration v0.2.0 → état des règles. */
export const REQUETES_REJEU: readonly Query[] = [
  { sql: "SELECT COUNT(*) AS n FROM rule_states" },
  { sql: "SELECT id, created_at AS at FROM texts ORDER BY created_at, id" },
  {
    sql: `SELECT text_id AS textId, rule_key AS ruleKey, created_at AS at, id FROM faults
          WHERE counted = 1 ORDER BY id`,
  },
];

/**
 * Migration d'une base v0.2.0 : reconstruit l'état des règles, s'il n'en
 * existe aucun, en rejouant le journal texte par texte, dans l'ordre
 * chronologique et avec les dates d'origine : les fautes du texte, puis
 * l'usage (acquisition). Une règle acquise depuis longtemps l'est donc dès
 * la migration, à sa date historique, sans message de réussite au premier
 * texte corrigé ensuite. Calcul pur sur les lignes de `REQUETES_REJEU` ; les
 * tables `texts` et `faults` ne sont jamais modifiées.
 */
export function planifierRejeu(lignes: unknown[][]): {
  statements: Statement[];
  evenements: EvenementEnAttente[];
} {
  const [[{ n }], texts, faults] = lignes as [
    { n: number }[],
    { id: number; at: number }[],
    { textId: number; ruleKey: string; at: number; id: number }[],
  ];
  if (n > 0) return { statements: [], evenements: [] };

  // Fautes de chaque texte, par règle, dans l'ordre de leur première faute.
  const parTexte = new Map<number, Map<string, number>>();
  // Fautes de chaque règle, triées par date, pour la fenêtre du signalement.
  const parRegle = new Map<string, { at: number; textId: number }[]>();
  for (const f of faults) {
    let regles = parTexte.get(f.textId);
    if (!regles) parTexte.set(f.textId, (regles = new Map()));
    regles.set(f.ruleKey, (regles.get(f.ruleKey) ?? 0) + 1);
    ajouter(parRegle, f.ruleKey, f);
  }
  const datesParRegle = new Map<string, number[]>();
  for (const [ruleKey, liste] of parRegle) {
    liste.sort((a, b) => a.at - b.at);
    datesParRegle.set(
      ruleKey,
      liste.map((f) => f.at),
    );
  }
  const datesTextes = texts.map((t) => t.at); // triées

  const etats = new EtatsEnMemoire([]);
  for (const text of texts) {
    for (const [ruleKey, count] of parTexte.get(text.id) ?? []) {
      if (!entreDansLeCycle({ ruleKey, counted: true })) continue;
      // Fautes des textes d'identifiant inférieur, dans la fenêtre (la logique
      // ne retient que celles datées au plus tard du texte).
      const liste = parRegle.get(ruleKey) ?? [];
      const dates = datesParRegle.get(ruleKey) ?? [];
      const previous: number[] = [];
      const debut = text.at - SEUILS.signalementFenetreJours * jourMs();
      for (let i = apres(dates, debut); i < liste.length && liste[i].at <= text.at; i++) {
        if (liste[i].textId < text.id) previous.push(liste[i].at);
      }
      etats.applyFault(ruleKey, count, text.at, previous);
    }
    etats.checkAcquisitions(text.at, (depuis) =>
      datesTextes.slice(apres(datesTextes, depuis), apres(datesTextes, text.at)),
    );
  }
  return { statements: etats.statements().statements, evenements: etats.evenements };
}

/** Motif `LIKE … ESCAPE '\'` des identifiants par mot d'une règle de `REGLES_PAR_MOT`. */
export const motifParMot = (ruleKey: string) => `${ruleKey.replaceAll("_", "\\_")}\\_%`;

/**
 * États des règles de `REGLES_PAR_MOT` (identifiants par mot et règle
 * d'origine), à fusionner par la migration v3 (`fusionnerEtats`).
 */
export function requeteEtatsParMot(): Query {
  const cles = Object.keys(REGLES_PAR_MOT);
  return {
    sql: `SELECT ${SELECT_ETAT} FROM rule_states
          WHERE ${cles.map(() => "rule_key = ? OR rule_key LIKE ? ESCAPE '\\'").join(" OR ")}`,
    params: cles.flatMap((cle) => [cle, motifParMot(cle)]),
  };
}

/**
 * Fusionne des états de règle selon `cleDe` (nouvelle clé, ou null pour
 * laisser l'état tel quel) : compteurs additionnés, première et dernière dates
 * conservées, état et dates d'état de la règle fautive le plus récemment.
 * Calcul pur ; instructions du lot (migrations v3 et v4).
 */
export function fusionnerEtats(
  etats: readonly RuleState[],
  cleDe: (ruleKey: string) => string | null,
): Statement[] {
  const groupes = new Map<string, RuleState[]>();
  for (const etat of etats) {
    const cle = cleDe(etat.ruleKey);
    if (!cle) continue;
    groupes.set(cle, [...(groupes.get(cle) ?? []), etat]);
  }
  const statements: Statement[] = [];
  for (const [ruleKey, groupe] of groupes) {
    if (groupe.length === 1 && groupe[0].ruleKey === ruleKey) continue;
    const recente = groupe.reduce((a, b) => (b.lastFaultAt > a.lastFaultAt ? b : a));
    const sollicitee = groupe.reduce((a, b) =>
      (b.lastSolicitedAt ?? -1) > (a.lastSolicitedAt ?? -1) ? b : a,
    );
    type Compteur =
      | "occurrences"
      | "tipsShown"
      | "choicesShown"
      | "choicesCorrect"
      | "choicesWrong"
      | "relapses";
    const somme = (champ: Compteur) => groupe.reduce((n, e) => n + e[champ], 0);
    const fusion: RuleState = {
      ruleKey,
      state: recente.state,
      stateSince: recente.stateSince,
      occurrences: somme("occurrences"),
      firstFaultAt: Math.min(...groupe.map((e) => e.firstFaultAt)),
      lastFaultAt: recente.lastFaultAt,
      tipsShown: somme("tipsShown"),
      choicesShown: somme("choicesShown"),
      choicesCorrect: somme("choicesCorrect"),
      choicesWrong: somme("choicesWrong"),
      lastSolicitedAt: sollicitee.lastSolicitedAt,
      solicitationsThatDay: sollicitee.solicitationsThatDay,
      acquiredAt: recente.acquiredAt,
      relapses: somme("relapses"),
    };
    const anciennes = groupe.map((e) => e.ruleKey);
    statements.push(
      {
        sql: `DELETE FROM rule_states WHERE rule_key IN (${anciennes.map(() => "?").join(", ")})`,
        params: anciennes,
      },
      { sql: SQL_SAUVER, params: CHAMPS_ETAT.map((c) => fusion[c]) },
    );
  }
  return statements;
}

/** Lectures de la migration v4 : catégorie de chaque clé de faute, états des règles. */
export const REQUETES_NOTIONS: readonly Query[] = [
  {
    sql: `SELECT rule_key AS ruleKey, MAX(category_id) AS categoryId FROM faults GROUP BY rule_key
          UNION SELECT rule_key, '' FROM rule_events
          UNION SELECT rule_key, '' FROM rule_states`,
  },
  { sql: `SELECT ${SELECT_ETAT} FROM rule_states` },
];

/**
 * Migration v4 (#87) : chaque clé de règle du journal passe à sa notion
 * (`src/analysis/notions.ts`). Fautes et événements sont renommés, les états
 * d'une même notion fusionnés, le libellé de la notion enregistré. Une clé
 * qui est déjà une notion (fiche de confusion, « Autre ») ou l'accord interne
 * ne change pas : l'historique est conservé. Idempotent.
 */
export function planifierNotions(lignes: unknown[][]): Statement[] {
  const [cles, etats] = lignes as [{ ruleKey: string; categoryId: string }[], RuleState[]];
  const categories = new Map<string, string>();
  for (const { ruleKey, categoryId } of cles) {
    if (categoryId || !categories.has(ruleKey)) categories.set(ruleKey, categoryId);
  }
  const versNotion = (ruleKey: string) =>
    libelleNotion(ruleKey) !== null || ruleKey === ACCORD_RULE_KEY
      ? ruleKey
      : notionDe(ruleKey, categories.get(ruleKey) ?? "");
  const statements: Statement[] = [];
  for (const ruleKey of categories.keys()) {
    const notion = versNotion(ruleKey);
    if (notion === ruleKey) continue;
    for (const table of ["faults", "rule_events"]) {
      statements.push({
        sql: `UPDATE ${table} SET rule_key = ? WHERE rule_key = ?`,
        params: [notion, ruleKey],
      });
    }
    statements.push(
      { sql: "DELETE FROM rule_labels WHERE rule_key = ?", params: [ruleKey] },
      {
        sql: "INSERT OR REPLACE INTO rule_labels (rule_key, label) VALUES (?, ?)",
        params: [notion, libelleNotion(notion) ?? notion],
      },
    );
  }
  return [...statements, ...fusionnerEtats(etats, versNotion)];
}
