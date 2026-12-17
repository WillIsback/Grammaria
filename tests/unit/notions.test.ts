import { describe, expect, it } from "vite-plus/test";
import { regleDuMoteur } from "../../src/analysis/analyze";
import { FICHES } from "../../src/analysis/fiches";
import { libelleNotion, notionDe } from "../../src/analysis/notions";
import { EXEMPLES_REVISION } from "../../src/analysis/regles/revision";

// Notions pédagogiques (#86) : même rattachement que grammaria-rc.
describe("notions", () => {
  it("identifiant exact, motif le plus long, catégorie, sinon Autre", () => {
    expect(notionDe("ACCORD_R_PERS_VERBE")).toBe("ACCORD_SUJET_VERBE");
    expect(notionDe("ON_ONT[2]")).toBe("PAIRE:on/ont");
    expect(notionDe("FR_COMPOUNDS_HORS_JEU")).toBe("TRAITS_UNION");
    expect(notionDe("SUBJ_TRUC")).toBe("SUBJONCTIF");
    expect(notionDe("INCONNUE", "CAT_PLEONASMES")).toBe("PLEONASMES");
    expect(notionDe("INCONNUE", "XYZ")).toBe("AUTRE");
    expect(libelleNotion("GROUPE_NOMINAL")).toBe("Accords dans le groupe nominal");
    expect(libelleNotion("D_N")).toBeNull();
  });

  it("une règle du moteur est journalisée sous sa notion ; une détection forgée sous Autre", () => {
    expect(regleDuMoteur({ id: "D_N", category: { id: "AGREEMENT", name: "x" } })).toEqual({
      ruleKey: "GROUPE_NOMINAL",
      label: "Accords dans le groupe nominal",
    });
    expect(regleDuMoteur({ id: "mot du texte", description: "texte" })).toEqual({
      ruleKey: "AUTRE",
      label: "Autre",
    });
  });

  it("la notion donnée par le moteur prime (#110), si Grammaria la connaît", () => {
    // Le moteur rattache une confusion de paire à la paire, quelle que soit la règle (rc #27).
    expect(regleDuMoteur({ id: "D_N", notion: "PAIRE:a/à" }).ruleKey).toBe("PAIRE:a/à");
    // Notion forgée ou inconnue : rattachement par l'identifiant, comme avant.
    expect(regleDuMoteur({ id: "D_N", notion: "texte libre" }).ruleKey).toBe("GROUPE_NOMINAL");
    expect(regleDuMoteur({ id: "mot du texte", notion: "AUTRE" }).ruleKey).toBe("AUTRE");
  });

  it("toute fiche et toute série de révision porte sur une notion", () => {
    for (const cle of Object.keys(FICHES)) expect(libelleNotion(cle), cle).not.toBeNull();
    for (const cle of Object.keys(EXEMPLES_REVISION)) expect(FICHES[cle], cle).toBeDefined();
  });
});
