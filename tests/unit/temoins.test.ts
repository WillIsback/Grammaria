import { afterEach, describe, expect, it } from "vite-plus/test";
import { appliquerEvenement } from "../../src/analysis/regles/cycle";
import { JOUR_MS } from "../../src/analysis/regles/seuils";
import { activerTemoins, estDifferee, groupeDe } from "../../src/analysis/regles/temoins";

// Règles témoins (#93) : tirage travaillée / différée au premier signalement.
describe("règles témoins", () => {
  afterEach(() => activerTemoins(false));
  const t0 = new Date(2026, 0, 5, 10).getTime();
  const signalee = (ruleKey: string) =>
    appliquerEvenement(ruleKey, null, { type: "faute", count: 3 }, {}, t0)!.state;
  const cles = Array.from({ length: 400 }, (_, i) => `REGLE_${i}`);
  const differee = (graine: string) => cles.find((k) => groupeDe(k, graine) === "differee")!;

  it("tirage stable pour une graine, proche de la moitié, différent d'une graine à l'autre", () => {
    const groupes = cles.map((k) => groupeDe(k, "graine-a"));
    expect(cles.map((k) => groupeDe(k, "graine-a"))).toEqual(groupes);
    const part = groupes.filter((g) => g === "differee").length / cles.length;
    expect(part).toBeGreaterThan(0.4);
    expect(part).toBeLessThan(0.6);
    expect(cles.map((k) => groupeDe(k, "graine-b"))).not.toEqual(groupes);
  });

  it("une règle différée l'est pendant 21 jours après son signalement, puis plus", () => {
    activerTemoins(true);
    const etat = signalee(differee("g"));
    expect(estDifferee(etat, "g", t0 + 20 * JOUR_MS)).toBe(true);
    expect(estDifferee(etat, "g", t0 + 21 * JOUR_MS)).toBe(false);
    const travaillee = cles.find((k) => groupeDe(k, "g") === "travaillee")!;
    expect(estDifferee(signalee(travaillee), "g", t0)).toBe(false);
  });

  it("jamais différée : tirage coupé, sans graine, après une rechute ou hors « signalée »", () => {
    const etat = signalee(differee("g"));
    expect(estDifferee(etat, "g", t0)).toBe(false);
    activerTemoins(true);
    expect(estDifferee(etat, null, t0)).toBe(false);
    expect(estDifferee({ ...etat, relapses: 1 }, "g", t0)).toBe(false);
    expect(estDifferee({ ...etat, state: "travaillee" }, "g", t0)).toBe(false);
  });
});
