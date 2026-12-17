import { describe, expect, it } from "vite-plus/test";
import { analyze } from "../../src/analysis/analyze";
import { emploisDuTexte, estAttention } from "../../src/analysis/regles/attention";
import { appliquerEvenement, type RuleState } from "../../src/analysis/regles/cycle";
import { ATTENTION_REPOUSSE_ACQUISITION, JOUR_MS, SEUILS } from "../../src/analysis/regles/seuils";

/** Fautes du texte corrigé, chacune marquée « d'attention » ou non. */
function attentionDes(original: string, corrige: string) {
  const analyse = analyze(original, corrige, []);
  const emplois = emploisDuTexte(analyse, original);
  return analyse.corrections.flatMap((c) =>
    c.faults.map((f) => [f.ruleKey, estAttention(f, emplois)]),
  );
}

describe("estAttention — faute d'attention ou règle ignorée (#108)", () => {
  it("même notion juste et fausse dans le texte : faute d'attention", () => {
    expect(attentionDes("Ils ont dit qu'ils on fini.", "Ils ont dit qu'ils ont fini.")).toEqual([
      ["PAIRE:on/ont", true],
    ]);
  });

  it("paire : une forme juste de la paire ailleurs suffit, quelle qu'elle soit", () => {
    expect(attentionDes("Il a mangé et il à bu.", "Il a mangé et il a bu.")).toEqual([
      ["PAIRE:a/à", true],
    ]);
  });

  it("notions différentes : pas d'attention", () => {
    expect(attentionDes("Il a mangé et ils on bu.", "Il a mangé et ils ont bu.")).toEqual([
      ["PAIRE:on/ont", false],
    ]);
  });

  it("aucun emploi correct de la notion : règle ignorée", () => {
    expect(attentionDes("Ils on fini, ils on bu.", "Ils ont fini, ils ont bu.")).toEqual([
      ["PAIRE:on/ont", false],
      ["PAIRE:on/ont", false],
    ]);
  });

  it("sans le texte d'origine, aucun emploi de paire n'est connu", () => {
    const analyse = analyze("Ils ont dit qu'ils on fini.", "Ils ont dit qu'ils ont fini.", []);
    expect(emploisDuTexte(analyse, undefined)).toEqual([]);
  });

  it("accord sujet-verbe : emplois tirés des occasions du moteur (#110)", () => {
    const original = "Les enfants était contents. Ils mangent.";
    const corrige = "Les enfants étaient contents. Ils mangent.";
    const accord = {
      message: "Accord",
      shortMessage: "",
      offset: 12,
      length: 5,
      replacements: [{ value: "étaient" }],
      rule: { id: "ACCORD_SUJET_VERBE", notion: "ACCORD_SUJET_VERBE" },
    };
    const occasions = (ok: boolean) => [
      { notion: "ACCORD_SUJET_VERBE", offset: 12, length: 5, ok: false },
      { notion: "ACCORD_SUJET_VERBE", offset: 32, length: 7, ok },
    ];
    const marque = (ok: boolean) => {
      const analyse = analyze(original, corrige, [accord], occasions(ok));
      const emplois = emploisDuTexte(analyse, original);
      return analyse.corrections.flatMap((c) => c.faults.map((f) => estAttention(f, emplois)));
    };
    expect(marque(true)).toEqual([true]);
    expect(marque(false)).toEqual([false]);
    // Les occasions ne demandent pas le texte d'origine : elles n'en portent rien.
    expect(
      emploisDuTexte(analyze(original, corrige, [accord], occasions(true)), undefined),
    ).toEqual(["ACCORD_SUJET_VERBE"]);
  });
});

describe("cycle — une faute d'attention ne fait pas avancer l'état (#108)", () => {
  const REGLE = "PAIRE:on/ont";
  const J0 = new Date(2026, 10, 2, 12).getTime();
  const faute = (state: RuleState | null, attention: boolean, now = J0, previous: number[] = []) =>
    appliquerEvenement(
      REGLE,
      state,
      { type: "faute", count: 1, attention },
      { previousFaultTimes: previous },
      now,
    )!;

  it("crée la règle observée, mais ne la signale pas", () => {
    const une = faute(null, true).state;
    const r = faute(une, true, J0 + 2, [J0, J0 + 1]);
    expect(r.transitions).toEqual([]);
    expect(r.state).toMatchObject({ state: "observee", occurrences: 2, lastFaultAt: J0 });
    // La même faute, sans attention, aurait signalé la règle.
    expect(faute(une, false, J0 + 2, [J0, J0 + 1]).state.state).toBe("signalee");
  });

  it("ne fait passer ni en travaillée ni en rechute", () => {
    const base = faute(null, false).state;
    const signalee: RuleState = {
      ...base,
      state: "signalee",
      tipsShown: SEUILS.astucesAvantTravail,
    };
    expect(faute(signalee, true).state.state).toBe("signalee");
    expect(faute(signalee, false).state.state).toBe("travaillee");
    const acquise: RuleState = { ...base, state: "acquise", acquiredAt: J0 - JOUR_MS };
    const r = faute(acquise, true);
    expect(r.transitions).toEqual([]);
    expect(r.state).toMatchObject({ state: "acquise", relapses: 0 });
  });
});

// Décision par défaut de #107, en attente de Will : une faute d'attention ne
// repousse pas l'acquisition. Pour l'inverser : ATTENTION_REPOUSSE_ACQUISITION.
describe("cycle — une faute d'attention ne met pas à jour la dernière faute (#107)", () => {
  const J0 = new Date(2026, 10, 2, 12).getTime();
  const base: RuleState = {
    ...appliquerEvenement("PAIRE:on/ont", null, { type: "faute", count: 1 }, {}, J0)!.state,
    state: "signalee",
  };
  const faute = (attention: boolean) =>
    appliquerEvenement(
      "PAIRE:on/ont",
      base,
      { type: "faute", count: 1, attention },
      {},
      J0 + 3 * JOUR_MS,
    )!.state;

  it("la faute est comptée, mais la date de dernière faute ne bouge pas", () => {
    expect(ATTENTION_REPOUSSE_ACQUISITION).toBe(false);
    expect(faute(true)).toMatchObject({ occurrences: 2, lastFaultAt: J0 });
    expect(faute(false).lastFaultAt).toBe(J0 + 3 * JOUR_MS);
  });

  it("le rappel d'attention et le rappel d'acquise consomment le budget du jour, sans astuce", () => {
    for (const type of ["attention", "rappel"] as const) {
      const r = appliquerEvenement("PAIRE:on/ont", base, { type }, {}, J0 + 1)!.state;
      expect(r).toMatchObject({ lastSolicitedAt: J0 + 1, solicitationsThatDay: 1, tipsShown: 0 });
      expect(r.state).toBe("signalee");
    }
  });
});
