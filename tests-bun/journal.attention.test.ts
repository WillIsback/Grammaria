import { Database } from "bun:sqlite";
import { describe, expect, it } from "bun:test";
import { SCHEMA_VERSION } from "../journal.ts";
import { avecBase, corriger, FAUTE_ON, jour, ouvrirJournal } from "./helpers.ts";

/** « on / ont » fautif et juste dans le même texte : faute d'attention (#108). */
const ATTENTION_ON: [string, string] = [
  "Ils ont dit qu'ils on fini.",
  "Ils ont dit qu'ils ont fini.",
];

describe("Journal — faute d'attention (#108)", () => {
  it("journalisée avec l'indicateur, sans faire avancer la règle ni intervenir", async () => {
    await avecBase(async (path) => {
      const journal = await ouvrirJournal(path);
      for (let i = 0; i < 4; i++) {
        expect((await corriger(journal, ATTENTION_ON, jour(0) + i)).intervention).toBeNull();
      }
      const [regle] = await journal.rules();
      expect(regle).toMatchObject({ ruleKey: "PAIRE:on/ont", state: "observee", occurrences: 4 });
      // Ces fautes d'attention ne comptent pas non plus pour un signalement ultérieur.
      await corriger(journal, FAUTE_ON, jour(1));
      expect((await journal.rules())[0]).toMatchObject({ state: "observee", occurrences: 5 });

      // La mesure ne change pas : note sur 20 et taux de fautes comptent la faute.
      const periode = await journal.period(7, jour(1) + 1);
      expect(periode).toMatchObject({ texts: 5, faults: 5 });
      expect(periode.score).toBeLessThan(20);
      const resume = await journal.summary(7, jour(1) + 1);
      expect(resume.rules.map((r) => [r.ruleKey, r.count])).toEqual([["PAIRE:on/ont", 5]]);
      await journal.close();

      const db = new Database(path, { readonly: true });
      expect(db.query("SELECT attention FROM faults ORDER BY id").values().flat()).toEqual([
        1, 1, 1, 1, 0,
      ]);
      db.close();
    });
  });

  it("sans emploi correct de la notion, le cycle reste celui d'une règle ignorée", async () => {
    const journal = await ouvrirJournal();
    for (let i = 0; i < 2; i++) await corriger(journal, FAUTE_ON, jour(0) + i);
    expect((await corriger(journal, FAUTE_ON, jour(0) + 2)).intervention?.type).toBe("astuce");
    expect((await journal.rules())[0]?.state).toBe("signalee");
    await journal.close();
  });
});

describe("Journal — migration v4 → v5 : colonne « attention » (#108)", () => {
  it("ajoute la colonne à 0 sans rien perdre ; rouvrir ne refait rien", async () => {
    await avecBase(async (path) => {
      const journal = await ouvrirJournal(path);
      await corriger(journal, FAUTE_ON, jour(0));
      await journal.close();
      // Journal de la version 4 : la même base, sans la colonne.
      let db = new Database(path);
      db.exec("ALTER TABLE faults DROP COLUMN attention; PRAGMA user_version = 4;");
      db.close();

      for (let i = 0; i < 2; i++) {
        await (await ouvrirJournal(path)).close();
        db = new Database(path, { readonly: true });
        expect(db.query("PRAGMA user_version").get()).toEqual({ user_version: SCHEMA_VERSION });
        expect(db.query("SELECT rule_key, counted, attention FROM faults").all()).toEqual([
          { rule_key: "PAIRE:on/ont", counted: 1, attention: 0 },
        ]);
        db.close();
      }
      expect(SCHEMA_VERSION).toBe(5);
    });
  });
});
