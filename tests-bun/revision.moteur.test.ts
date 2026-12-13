import { afterAll, describe, expect, it } from "bun:test";
import { GrammarChecker } from "../grammar.ts";
import { analyze } from "../src/analysis/analyze.ts";
import { EXEMPLES_REVISION } from "../src/analysis/regles/revision.ts";

/**
 * Questions de révision (issues #74 et #111) : chaque phrase, paires et terminaisons comprises,
 * passe par le vrai moteur puis par l'analyse de Grammaria (`analyze`), comme une copie dont le
 * correcteur rétablit la bonne forme. La forme fautive donne une faute de la notion de la
 * question à l'endroit du trou : règle du moteur (#86) ou confusion reconnue dans le diff
 * (`PAIRE:`, `TERMINAISON:`). La forme correcte ne déclenche rien dans le moteur, pour que la
 * question ne montre qu'une seule faute. Ce que le modèle écrirait n'est pas vérifié ici.
 */
const checker = new GrammarChecker();
afterAll(() => checker.close());

const phrases = Object.entries(EXEMPLES_REVISION).flatMap(([ruleKey, exemples]) =>
  exemples.map((e) => ({ ruleKey, ...e })),
);

describe("phrases de révision, vérifiées par le moteur et l'analyse", () => {
  it("il y a des phrases à vérifier", () => {
    expect(phrases.length).toBeGreaterThanOrEqual(66);
    expect(EXEMPLES_REVISION["TERMINAISON:er/é"]?.length).toBeGreaterThanOrEqual(4);
  });

  it.each(phrases.map((p) => [`${p.ruleKey} : ${p.avant}_${p.apres}`, p] as const))(
    "%s",
    async (_, p) => {
      const [fautive, juste] = [p.mauvaise, p.bonne].map((f) => `${p.avant}${f}${p.apres}`);
      const trou = { debut: p.avant.length, fin: p.avant.length + p.mauvaise.length };
      const { corrections } = analyze(fautive, juste, await checker.check(fautive));
      const ici = corrections.filter((c) => c.start < trou.fin && c.end > trou.debut);
      expect(ici.flatMap((c) => c.faults.map((f) => f.ruleKey))).toContain(p.ruleKey);
      expect(await checker.check(juste)).toEqual([]);
    },
    15_000,
  );
});
