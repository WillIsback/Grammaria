import { afterEach, describe, expect, it } from "vite-plus/test";
import { appliquerEvenement, jourLocal, peutSolliciter } from "../../src/analysis/regles/cycle";
import { activerTurbo, estTurbo, JOUR_MS, jourMs } from "../../src/analysis/regles/seuils";

// Mode turbo (#123) : un « jour » des seuils dure une minute.
describe("mode turbo", () => {
  afterEach(() => activerTurbo(null));
  const MIN = 60_000;
  const t0 = new Date(2026, 0, 5, 10).getTime();

  it("désactivé par défaut : un jour dure 24 h", () => {
    expect(estTurbo()).toBe(false);
    expect(jourMs()).toBe(JOUR_MS);
    expect(jourLocal(t0)).toBe(jourLocal(t0 + 10 * MIN));
  });

  it("activé : un jour dure une minute, pour les seuils comme pour le budget du jour", () => {
    activerTurbo(1);
    expect(estTurbo()).toBe(true);
    expect(jourMs()).toBe(MIN);
    expect(jourLocal(t0)).not.toBe(jourLocal(t0 + MIN));

    // Signalée à la 3e faute, sollicitée une fois : nouvelle sollicitation une minute après.
    const etat = appliquerEvenement("R", null, { type: "faute", count: 3 }, {}, t0)!.state;
    expect(etat.state).toBe("signalee");
    const sollicitee = appliquerEvenement("R", etat, { type: "astuce" }, {}, t0)!.state;
    expect(peutSolliciter(sollicitee, t0 + 10_000)).toBe(false);
    expect(peutSolliciter(sollicitee, t0 + MIN)).toBe(true);

    // Acquise après « 14 jours » sans faute : 14 minutes.
    const textes = [2, 4, 6, 8, 10].map((m) => t0 + m * MIN);
    const usage = (now: number) =>
      appliquerEvenement("R", etat, { type: "usage" }, { textTimesSinceLastFault: textes }, now);
    expect(usage(t0 + 13 * MIN)?.state.state).toBe("signalee");
    expect(usage(t0 + 15 * MIN)?.state.state).toBe("acquise");
  });
});
