import { afterAll, describe, expect, it } from "bun:test";
import { GrammarChecker } from "../grammar.ts";
import { notionDe } from "../src/analysis/notions.ts";
import { EXEMPLES_REVISION } from "../src/analysis/regles/revision.ts";

/**
 * Questions de révision des règles du moteur (issue #74) : chaque phrase est vérifiée par le
 * vrai moteur. La forme fautive déclenche une règle de la notion de la question (#86) à l'endroit du trou ; la forme
 * correcte ne déclenche rien, pour que la question ne montre qu'une seule faute.
 */
const checker = new GrammarChecker();
afterAll(() => checker.close());

const REGLES_INTERNES = /^(PAIRE|TERMINAISON|NOM_VERBE):/;
const phrases = Object.entries(EXEMPLES_REVISION)
  .filter(([ruleKey]) => !REGLES_INTERNES.test(ruleKey))
  .flatMap(([ruleKey, exemples]) => exemples.map((e) => ({ ruleKey, ...e })));

describe("révisions des règles du moteur, vérifiées par le moteur", () => {
  it("il y a des phrases à vérifier", () => {
    expect(phrases.length).toBeGreaterThanOrEqual(18);
  });

  it.each(phrases.map((p) => [`${p.ruleKey} : ${p.avant}_${p.apres}`, p] as const))(
    "%s",
    async (_, p) => {
      const fautive = await checker.check(`${p.avant}${p.mauvaise}${p.apres}`);
      const trou = { debut: p.avant.length, fin: p.avant.length + p.mauvaise.length };
      const ici = fautive.filter((m) => m.offset < trou.fin && m.offset + m.length > trou.debut);
      expect(ici.map((m) => notionDe(m.rule.id, m.rule.category?.id))).toContain(p.ruleKey);
      expect(await checker.check(`${p.avant}${p.bonne}${p.apres}`)).toEqual([]);
    },
    15_000,
  );
});
