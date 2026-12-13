import { describe, expect, it } from "bun:test";
import { type InstantaneSuivi, planifierSuivi } from "../journal.rules.ts";
import { analyze } from "../src/analysis/analyze.ts";
import type { EtatCycle, RuleState } from "../src/analysis/regles/cycle.ts";
import { SEUILS } from "../src/analysis/regles/seuils.ts";
import { activerTemoins, groupeDe } from "../src/analysis/regles/temoins.ts";
import { corriger, DAY, EMPLOI_ON, FAUTE_ON, jour, ouvrirJournal } from "./helpers.ts";

/**
 * #107 : une réponse propre à chaque événement du journal, calculée par
 * `planifierSuivi` sur un instantané préparé, puis vérifiée de bout en bout.
 */
const ON = "PAIRE:on/ont";
const NOW = jour(30);
/** « on / ont » fautif et juste dans le même texte : faute d'attention (#108). */
const ATTENTION_ON: [string, string] = [
  "Ils ont dit qu'ils on fini.",
  "Ils ont dit qu'ils ont fini.",
];

function etat(state: EtatCycle, extra: Partial<RuleState> = {}): RuleState {
  return {
    ruleKey: ON,
    state,
    stateSince: NOW - 40 * DAY,
    occurrences: 6,
    firstFaultAt: NOW - 60 * DAY,
    lastFaultAt: NOW - 40 * DAY,
    tipsShown: 1,
    choicesShown: 0,
    choicesCorrect: 0,
    choicesWrong: 0,
    lastSolicitedAt: null,
    solicitationsThatDay: 0,
    acquiredAt: state === "acquise" ? NOW - 20 * DAY : null,
    relapses: 0,
    ...extra,
  };
}

function planifier(
  [original, corrige]: [string, string],
  etats: RuleState[],
  extra: Partial<InstantaneSuivi> = {},
) {
  const instantane: InstantaneSuivi = {
    etats,
    fautesRecentes: [],
    textes: [],
    dernieresFautes: [],
    emplois: [],
    confirmations: [],
    graine: null,
    ...extra,
  };
  const plan = planifierSuivi(analyze(original, corrige, []), instantane, NOW, {
    original,
    corrected: corrige,
    random: () => 0,
  });
  return { ...plan, types: plan.evenements.map((e) => e.type) };
}

describe("planifierSuivi — une réponse par événement (#107)", () => {
  it("rechute : rappel « acquise » avec question, journalisé « rappel », identifiable", () => {
    const plan = planifier(FAUTE_ON, [etat("acquise")]);
    expect(plan.suivi.intervention).toMatchObject({
      type: "rappel_acquise",
      ruleKey: ON,
      question: { reviewId: 0, ruleKey: ON },
    });
    expect(plan.types).toEqual(["rechute", "rappel"]);
    // L'id de l'événement « rappel » devient le `reviewId` de la question.
    expect(plan.indexChoix).toBe(plan.statements.length - 1);
  });

  it("faute d'attention : rappel bref, « attention » journalisé, la règle n'avance pas", () => {
    const plan = planifier(ATTENTION_ON, [etat("signalee")]);
    expect(plan.suivi.intervention).toMatchObject({ type: "attention", fautive: "on" });
    expect(plan.types).toEqual(["attention"]);
    expect(plan.indexChoix).toBeNull();
  });

  it("emploi correct après une astuce : confirmation, une fois par notion et par jour", () => {
    const plan = planifier(EMPLOI_ON, [etat("signalee")]);
    expect(plan.suivi.intervention).toEqual({
      type: "confirmation",
      ruleKey: ON,
      titre: "on / ont",
    });
    expect(plan.types).toEqual(["emploi", "confirmation"]);

    const dejaFaite = { confirmations: [{ ruleKey: ON, at: NOW - 60_000 }] };
    expect(SEUILS.confirmationsParRegleEtParJour).toBe(1);
    expect(planifier(EMPLOI_ON, [etat("signalee")], dejaFaite).types).toEqual(["emploi"]);
    // La veille ne compte pas.
    const hier = { confirmations: [{ ruleKey: ON, at: NOW - DAY }] };
    expect(planifier(EMPLOI_ON, [etat("signalee")], hier).types).toEqual([
      "emploi",
      "confirmation",
    ]);
    // Sans astuce vue depuis le signalement : rien à confirmer.
    expect(planifier(EMPLOI_ON, [etat("signalee", { tipsShown: 0 })]).types).toEqual(["emploi"]);
  });

  it("une question de révision déjà posée : aucune autre intervention", () => {
    const instantane = { etats: [etat("acquise")], fautesRecentes: [], textes: [] };
    const plan = planifierSuivi(
      analyze(...FAUTE_ON, []),
      { ...instantane, dernieresFautes: [], emplois: [], graine: null },
      NOW,
      { original: FAUTE_ON[0], sansIntervention: true },
    );
    expect(plan.suivi.intervention).toBeNull();
  });

  it("règle différée (témoin) : ni rappel d'attention, ni confirmation", () => {
    let graine = 0;
    while (groupeDe(ON, String(graine)) !== "differee") graine++;
    const differee = etat("signalee", { stateSince: NOW - DAY });
    activerTemoins(true);
    try {
      const avec = { graine: String(graine) };
      expect(planifier(ATTENTION_ON, [differee], avec).suivi.intervention).toBeNull();
      expect(planifier(EMPLOI_ON, [differee], avec).suivi.intervention).toBeNull();
    } finally {
      activerTemoins(false);
    }
  });
});

describe("Journal — réponses aux événements, de bout en bout (#107)", () => {
  it("mauvaise réponse au choix : « explication » journalisée avec la réponse", async () => {
    const journal = await ouvrirJournal();
    let choiceId: number | null = null;
    for (let i = 0; i < 5 && choiceId === null; i++) {
      const { intervention } = await corriger(journal, FAUTE_ON, jour(i));
      if (i === 0) {
        for (let k = 1; k < SEUILS.signalementOccurrences; k++) {
          await corriger(journal, FAUTE_ON, jour(0) + k);
        }
      }
      if (intervention?.type === "choix") choiceId = intervention.choiceId;
    }
    expect(choiceId).not.toBeNull();
    expect(await journal.answerChoice(choiceId!, false, jour(5))).toBe("recorded");
    const types = (await journal.ruleEvents()).map((e) => e.type);
    expect(types.slice(0, 2)).toEqual(["explication", "reponse_fausse"]);
    await journal.close();
  });

  it("la question du rappel se répond comme une question de révision", async () => {
    const journal = await ouvrirJournal();
    const { intervention } = await corriger(journal, FAUTE_ON, jour(0));
    expect(intervention).toBeNull();
    // Une règle acquise, puis la faute revient : rechute.
    const db = (journal as unknown as { driver: { batch: (s: unknown[]) => Promise<unknown> } })
      .driver;
    await db.batch([
      { sql: "UPDATE rule_states SET state = 'acquise', acquired_at = ?", params: [jour(1)] },
    ]);
    const rappel = (await corriger(journal, FAUTE_ON, jour(20))).intervention;
    expect(rappel?.type).toBe("rappel_acquise");
    const reviewId = rappel?.type === "rappel_acquise" ? rappel.question?.reviewId : undefined;
    expect(reviewId).toBeGreaterThan(0);
    expect(await journal.answerRevision(reviewId!, true, jour(20) + 1)).toBe("recorded");
    expect(await journal.answerRevision(reviewId!, true, jour(20) + 2)).toBe("conflict");
    await journal.close();
  });
});
