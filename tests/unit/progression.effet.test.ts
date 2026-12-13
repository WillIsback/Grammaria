import { describe, expect, it } from "vite-plus/test";
import { bilan, effetParNotion, SEUIL_MOTS_EFFET } from "../../src/analysis/progression/effet";
import { calculerMesure, type EntreeMesure } from "../../src/analysis/progression/mesure";
import { mesurerTemoins } from "../../src/analysis/progression/temoins";
import { groupeDe } from "../../src/analysis/regles/temoins";

const JOUR = 24 * 60 * 60 * 1000;
const T0 = Date.UTC(2026, 0, 5, 7, 13);
const jour = (n: number) => T0 + n * JOUR;
const GRAINE = "graine-effet";
const cles = Array.from({ length: 60 }, (_, i) => `REGLE_${i}`);
const [W, W2] = cles.filter((k) => groupeDe(k, GRAINE) === "travaillee");
const [D, D2] = cles.filter((k) => groupeDe(k, GRAINE) === "differee");

/** Un texte de 200 mots par jour, des jours 0 à 39 (8 000 mots). */
const texts = Array.from({ length: 40 }, (_, i) => ({ at: jour(i), words: 200 }));
const fautes = (ruleKey: string, ...jours: number[]) =>
  jours.map((n) => ({ at: jour(n), ruleKey, categoryId: "X" }));
const evt = (ruleKey: string, n: number, type: string) => ({ at: jour(n), ruleKey, type });

function effet(partiel: Pick<EntreeMesure, "faults" | "events">) {
  const entree: EntreeMesure = { texts, states: [], ...partiel };
  return effetParNotion(calculerMesure(entree), mesurerTemoins(entree), GRAINE);
}

describe("bilan — calcul de groupe partagé avec l'agrégateur", () => {
  it("somme des fautes sur somme des mots, pour 1 000 mots, et évolution", () => {
    const v = (fautes: number, mots: number) => ({ fautes, mots });
    expect(
      bilan([
        { avant: v(3, 500), depuis: v(1, 1000) },
        { avant: v(2, 500), depuis: v(1, 1000) },
      ]),
    ).toEqual({ regles: 2, avant: 5, depuis: 1, evolution: -80 });
  });

  it("aucune notion, ou aucun mot : rien de mesurable", () => {
    expect(bilan([])).toEqual({ regles: 0, avant: null, depuis: null, evolution: null });
    const zero = { fautes: 0, mots: 0 };
    expect(bilan([{ avant: zero, depuis: zero }]).evolution).toBeNull();
  });
});

describe("effetParNotion (#113)", () => {
  it("notion travaillée face aux notions en attente, sur leur période d'attente", () => {
    const r = effet({
      // W : 3 fautes avant l'astuce (600 mots), 1 depuis (7 400 mots).
      // D : 3 fautes avant son signalement (600 mots), 3 pendant l'attente (4 200 mots).
      faults: [...fautes(W, 0, 1, 2, 20), ...fautes(D, 0, 1, 2, 5, 10, 15)],
      events: [evt(W, 2, "signalee"), evt(W, 2, "astuce"), evt(D, 2, "signalee")],
    });
    expect(r.notions).toEqual([{ ruleKey: W, label: W, evolution: -97 }]);
    expect(r.enAttente.regles).toBe(1);
    expect(r.enAttente.evolution).toBe(-86);
  });

  it(`moins de ${SEUIL_MOTS_EFFET} mots depuis l'intervention : pas encore de mesure`, () => {
    expect(SEUIL_MOTS_EFFET).toBe(2000);
    const r = effet({
      faults: [...fautes(W, 20, 25, 29), ...fautes(W2, 20, 25, 30)],
      // W : 10 textes (2 000 mots) depuis le jour 29 ; W2 : 9 (1 800 mots) depuis le jour 30.
      events: [evt(W, 29, "astuce"), evt(W2, 30, "choix")],
    });
    expect(r.notions.map((n) => [n.ruleKey, n.evolution])).toEqual([
      [W, -100],
      [W2, null],
    ]);
  });

  it("une notion tirée « différée » qui a reçu une astuce pendant l'attente n'est pas en attente", () => {
    const r = effet({
      faults: [...fautes(D, 0, 1, 2, 5), ...fautes(D2, 0, 1, 2, 8)],
      events: [
        // D2 : tirage coupé au signalement, astuce tout de suite.
        evt(D2, 2, "signalee"),
        evt(D2, 3, "astuce"),
        // D : astuce seulement après les 21 jours d'attente.
        evt(D, 2, "signalee"),
        evt(D, 24, "astuce"),
      ],
    });
    expect(r.enAttente.regles).toBe(1);
    expect(r.notions.map((n) => n.ruleKey)).toEqual([D2, D]);
  });

  it("les notions tirées « travaillées » ne comptent jamais dans l'attente", () => {
    const r = effet({ faults: fautes(W, 0, 1, 2), events: [evt(W, 2, "signalee")] });
    expect(r.enAttente).toEqual({ regles: 0, avant: null, depuis: null, evolution: null });
  });
});
