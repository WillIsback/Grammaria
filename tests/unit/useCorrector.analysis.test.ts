import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { DELAI_REVISION_MS, useCorrector } from "../../src/hooks/useCorrector";

vi.mock("../../src/utils/llm", () => ({
  correctText: vi.fn(),
}));

const ORIGINAL = "Ils on vu les dossier.";
const CORRECTED = "Ils ont vu les dossiers.";

function json(body: unknown, ok = true) {
  return Promise.resolve({ ok, status: ok ? 200 : 500, json: () => Promise.resolve(body) });
}

async function runCorrection(fetchMock: ReturnType<typeof vi.fn>) {
  globalThis.fetch = fetchMock as unknown as typeof fetch;
  const { correctText } = await import("../../src/utils/llm");
  vi.mocked(correctText).mockResolvedValue({ text: CORRECTED, duration: 42 });

  const { result } = renderHook(() => useCorrector());
  await act(async () => {
    result.current.setTextContent(ORIGINAL);
  });
  await act(async () => {
    await result.current.handleCorrect();
  });
  return result;
}

describe("useCorrector — analyse des fautes", () => {
  beforeEach(() => {
    vi.stubGlobal("localStorage", {
      getItem: vi.fn().mockReturnValue(null),
      setItem: vi.fn(),
      removeItem: vi.fn(),
      clear: vi.fn(),
    });
  });

  it("envoie le texte d'origine, le texte corrigé et les détections au journal", async () => {
    const matches = [{ offset: 4, length: 2, rule: { id: "ON_ONT" } }];
    const occasions = [{ notion: "ACCORD_SUJET_VERBE", offset: 0, length: 3, ok: true }];
    const fetchMock = vi.fn((url: string, _init?: RequestInit) => {
      if (url === "/api/check") return json({ matches, occasions });
      return json({
        corrections: [
          {
            avant: "on",
            apres: "ont",
            faults: [
              { message: "on / ont", categoryName: "Confusion de mots", ruleKey: "PAIRE:on/ont" },
            ],
            fiche: { titre: "on / ont", astuce: "Remplacez par « avaient »." },
          },
          { avant: "dossier", apres: "dossiers", faults: [], fiche: null },
        ],
        wordCount: 5,
        faultCount: 1,
        unclassifiedCount: 1,
        score: 0,
        week: { texts: 3, words: 120, faults: 4, score: 13.3 },
      });
    });

    const result = await runCorrection(fetchMock);
    await waitFor(() => expect(result.current.analysis).not.toBeNull());

    const analyzeCall = fetchMock.mock.calls.find(([url]) => url === "/api/analyze");
    expect(JSON.parse(analyzeCall?.[1]?.body as string)).toEqual({
      original: ORIGINAL,
      corrected: CORRECTED,
      matches,
      // Occasions d'emploi du moteur (#110) : positions seules, jamais le texte.
      occasions,
    });

    expect(result.current.outputText).toBe(CORRECTED);
    // La liste nomme la règle, sans astuce : l'astuce ne vient que de
    // l'intervention, dans le budget de trois règles travaillées (#122).
    expect(result.current.corrections).toEqual([
      { avant: "on", apres: "ont", regle: "on / ont" },
      { avant: "dossier", apres: "dossiers", regle: "Non classé" },
    ]);
    expect(result.current.analysis?.week.score).toBe(13.3);
    expect(result.current.stats).toEqual({ processingTime: 42, modificationCount: 2 });
    expect(result.current.analysisNotice).toBeNull();
  });

  it("rend le texte corrigé même si l'analyse échoue", async () => {
    const fetchMock = vi.fn((url: string, _init?: RequestInit) => {
      if (url === "/api/check") return json({ matches: [] });
      return json({}, false);
    });

    const result = await runCorrection(fetchMock);

    expect(result.current.outputText).toBe(CORRECTED);
    expect(result.current.error).toBeNull();
    expect(result.current.isLoading).toBe(false);
    expect(result.current.analysisNotice).toContain("indisponible");
  });

  it("signale une analyse partielle quand le correcteur grammatical ne répond pas", async () => {
    const fetchMock = vi.fn((url: string, _init?: RequestInit) => {
      if (url === "/api/check") return Promise.reject(new Error("down"));
      return json({
        corrections: [],
        wordCount: 5,
        faultCount: 0,
        unclassifiedCount: 0,
        score: 20,
        week: { texts: 1, words: 5, faults: 0, score: 20 },
      });
    });

    const result = await runCorrection(fetchMock);
    await waitFor(() => expect(result.current.analysis).not.toBeNull());

    expect(result.current.analysisNotice).toContain("partielle");
    const analyzeCall = fetchMock.mock.calls.find(([url]) => url === "/api/analyze");
    expect(JSON.parse(analyzeCall?.[1]?.body as string).matches).toEqual([]);
  });
});

// Régression QA (2026-11-18) : le texte envoyé au correcteur était nettoyé et
// tronqué, mais la détection grammaticale et /api/analyze recevaient le texte brut. La partie
// coupée apparaissait comme une « correction » comptée comme faute, sans que
// l'utilisateur sache que la fin de son texte avait disparu.
describe("useCorrector — texte préparé et troncature", () => {
  beforeEach(() => {
    vi.stubGlobal("localStorage", {
      getItem: vi.fn().mockReturnValue(null),
      setItem: vi.fn(),
      removeItem: vi.fn(),
      clear: vi.fn(),
    });
  });

  const analysisBody = {
    corrections: [],
    wordCount: 1,
    faultCount: 0,
    unclassifiedCount: 0,
    score: 20,
    week: { texts: 1, words: 1, faults: 0, score: 20 },
  };

  async function correctWith(input: string) {
    const fetchMock = vi.fn((url: string, _init?: RequestInit) => {
      if (url === "/api/check") return json({ matches: [] });
      return json(analysisBody);
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;
    const { correctText } = await import("../../src/utils/llm");
    vi.mocked(correctText).mockReset();
    vi.mocked(correctText).mockImplementation(async (text: string) => ({ text, duration: 1 }));

    const { result } = renderHook(() => useCorrector());
    await act(async () => {
      result.current.setTextContent(input);
    });
    await act(async () => {
      await result.current.handleCorrect();
    });
    await waitFor(() => expect(result.current.analysis).not.toBeNull());

    const ltBody = fetchMock.mock.calls.find(([url]) => url === "/api/check")?.[1]?.body;
    const analyzeBody = fetchMock.mock.calls.find(([url]) => url === "/api/analyze")?.[1]?.body;
    return {
      result,
      sentToLlm: vi.mocked(correctText).mock.calls[0]?.[0],
      sentToLt: JSON.parse(ltBody as string).text,
      analyzed: JSON.parse(analyzeBody as string),
    };
  }

  it("un texte trop long est coupé partout pareil et l'utilisateur est prévenu", async () => {
    const long = "Le projet avance bien. ".repeat(600); // 13 800 caractères
    const { result, sentToLlm, sentToLt, analyzed } = await correctWith(long);

    expect(sentToLlm.length).toBeLessThanOrEqual(10000);
    expect(sentToLt).toBe(sentToLlm);
    expect(analyzed.original).toBe(sentToLlm);
    expect(analyzed.corrected).toBe(sentToLlm);
    expect(result.current.analysisNotice).toMatch(/dépasse 10[\s\u202f]000 caractères/);
  });

  it("aucun avertissement pour un texte court", async () => {
    const { result } = await correctWith("Bonjour à tous.");
    expect(result.current.analysisNotice).toBeNull();
  });

  it("les caractères typographiques arrivent intacts au correcteur et à l'analyse", async () => {
    const text = "Le cœur de l’équipe a coûté 10 €… Brzęczyszczykiewicz 😊";
    const { sentToLlm, sentToLt, analyzed } = await correctWith(`  ${text}  `);
    expect(sentToLlm).toBe(text);
    expect(sentToLt).toBe(text);
    expect(analyzed.original).toBe(text);
  });

  describe("question de révision (issue #62)", () => {
    const QUESTION = {
      reviewId: 12,
      ruleKey: "PAIRE:on/ont",
      titre: "on / ont",
      explication: "Remplacez par « avaient ».",
      avant: "Les clients ",
      apres: " confirmé leur venue.",
      formes: [
        { texte: "on", correcte: false },
        { texte: "ont", correcte: true },
      ],
    };
    const ANALYSE = {
      corrections: [],
      wordCount: 5,
      faultCount: 0,
      unclassifiedCount: 0,
      score: 20,
    };
    const serveur = (question: unknown) =>
      vi.fn((url: string, _init?: RequestInit) => {
        if (url === "/api/check") return json({ matches: [] });
        if (url === "/api/revision") return json({ question });
        return json(ANALYSE);
      });
    const corpsAnalyse = (fetchMock: ReturnType<typeof vi.fn>) => {
      const appel = fetchMock.mock.calls.find(([url]) => url === "/api/analyze");
      if (!appel) throw new Error("l'analyse n'a pas été appelée");
      return JSON.parse((appel[1] as RequestInit).body as string);
    };

    /** Correction qui dure `duree` ms (minuteurs simulés), menée jusqu'au bout. */
    async function correctionDe(
      duree: number,
      fetchMock: ReturnType<typeof vi.fn>,
      options?: { revision: boolean },
    ) {
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
      globalThis.fetch = fetchMock as unknown as typeof fetch;
      const { correctText } = await import("../../src/utils/llm");
      vi.mocked(correctText).mockImplementation(
        () => new Promise((r) => setTimeout(() => r({ text: CORRECTED, duration: duree }), duree)),
      );
      const { result } = renderHook(() => useCorrector(options));
      await act(async () => {
        result.current.setTextContent(ORIGINAL);
      });
      let fin: Promise<void> = Promise.resolve();
      await act(async () => {
        fin = result.current.handleCorrect();
      });
      await act(() => vi.advanceTimersByTimeAsync(duree - 1));
      const pendantEcriture = {
        revision: result.current.revision,
        isWriting: result.current.isWriting,
      };
      await act(async () => {
        await vi.advanceTimersByTimeAsync(10 * DELAI_REVISION_MS);
        await fin;
      });
      vi.useRealTimers();
      return { result, pendantEcriture };
    }
    const revisionDemandee = (fetchMock: ReturnType<typeof vi.fn>) =>
      fetchMock.mock.calls.some(([url]) => url === "/api/revision");

    it("demande une question quand le modèle écrit encore et l'affiche pendant l'écriture", async () => {
      const fetchMock = serveur(QUESTION);
      const { pendantEcriture } = await correctionDe(3 * DELAI_REVISION_MS, fetchMock);
      expect(revisionDemandee(fetchMock)).toBe(true);
      expect(pendantEcriture).toEqual({ revision: QUESTION, isWriting: true });
      expect(corpsAnalyse(fetchMock).revisionPosee).toBe(true);
    });

    it("une correction rapide ne pose pas de question et garde son intervention", async () => {
      // Bug signalé : une question sans lien avec le texte passait à l'écran le
      // temps d'un éclair, puis l'analyse, la croyant posée, retirait l'astuce.
      const fetchMock = serveur(QUESTION);
      const { result } = await correctionDe(DELAI_REVISION_MS / 3, fetchMock);
      expect(revisionDemandee(fetchMock)).toBe(false);
      expect(result.current.revision).toBeNull();
      expect(corpsAnalyse(fetchMock).revisionPosee).toBeUndefined();
    });

    it("une question arrivée après l'écriture n'est ni affichée ni signalée", async () => {
      const fetchMock = vi.fn((url: string, _init?: RequestInit) => {
        if (url === "/api/check") return json({ matches: [] });
        if (url === "/api/revision")
          return new Promise((r) => setTimeout(() => r(json({ question: QUESTION })), 1000));
        return json(ANALYSE);
      });
      const { result } = await correctionDe(DELAI_REVISION_MS + 500, fetchMock);
      expect(revisionDemandee(fetchMock)).toBe(true);
      expect(result.current.revision).toBeNull();
      expect(corpsAnalyse(fetchMock).revisionPosee).toBeUndefined();
    });

    it("la bulle, qui n'affiche pas la question, ne la demande pas", async () => {
      const fetchMock = serveur(QUESTION);
      await correctionDe(3 * DELAI_REVISION_MS, fetchMock, { revision: false });
      expect(revisionDemandee(fetchMock)).toBe(false);
      expect(corpsAnalyse(fetchMock).revisionPosee).toBeUndefined();
    });

    it("ne signale rien à l'analyse quand aucune question n'était due", async () => {
      const fetchMock = serveur(null);
      const { result } = await correctionDe(3 * DELAI_REVISION_MS, fetchMock);
      expect(result.current.revision).toBeNull();
      expect(corpsAnalyse(fetchMock).revisionPosee).toBeUndefined();
    });

    it("ne demande rien quand le réglage est désactivé", async () => {
      const fetchMock = serveur(QUESTION);
      globalThis.fetch = fetchMock as unknown as typeof fetch;
      const { correctText } = await import("../../src/utils/llm");
      vi.mocked(correctText).mockResolvedValue({ text: CORRECTED, duration: 42 });
      const { result } = renderHook(() => useCorrector());
      await act(async () => {
        result.current.setTextContent(ORIGINAL);
        result.current.setSettings({ ...result.current.settings, revisionQuestion: false });
      });
      await act(async () => {
        await result.current.handleCorrect();
      });
      expect(fetchMock.mock.calls.some(([url]) => url === "/api/revision")).toBe(false);
      expect(result.current.revision).toBeNull();
    });

    it("signale que le modèle écrit encore après le premier fragment, jusqu'au texte complet", async () => {
      // Trouvé en QA : `isLoading` retombe dès le premier mot (Copier est alors
      // utilisable). La question de révision a besoin d'un signal qui dure
      // jusqu'à la fin de l'écriture.
      globalThis.fetch = serveur(QUESTION) as unknown as typeof fetch;
      const { correctText } = await import("../../src/utils/llm");
      let terminer: (v: { text: string; duration: number }) => void = () => {};
      vi.mocked(correctText).mockImplementation((_texte, _reglages, options) => {
        options?.onText?.("Ils ont");
        return new Promise((resolve) => {
          terminer = resolve;
        });
      });
      const { result } = renderHook(() => useCorrector());
      await act(async () => {
        result.current.setTextContent(ORIGINAL);
      });
      let fin: Promise<void> = Promise.resolve();
      await act(async () => {
        fin = result.current.handleCorrect();
        await Promise.resolve();
      });
      await waitFor(() => expect(result.current.outputText).toBe("Ils ont"));
      expect(result.current.isLoading).toBe(false);
      expect(result.current.isWriting).toBe(true);
      await act(async () => {
        terminer({ text: CORRECTED, duration: 42 });
        await fin;
      });
      expect(result.current.isWriting).toBe(false);
    });

    it("une panne de la question ne gêne pas la correction", async () => {
      const fetchMock = vi.fn((url: string, _init?: RequestInit) => {
        if (url === "/api/check") return json({ matches: [] });
        if (url === "/api/revision") return Promise.reject(new Error("panne"));
        return json(ANALYSE);
      });
      const result = await runCorrection(fetchMock);
      expect(result.current.outputText).toBe(CORRECTED);
      expect(result.current.revision).toBeNull();
    });
  });
});

describe("useCorrector — cache de la correction (#124)", () => {
  beforeEach(() => {
    vi.stubGlobal("localStorage", {
      getItem: vi.fn().mockReturnValue(null),
      setItem: vi.fn(),
      removeItem: vi.fn(),
      clear: vi.fn(),
    });
  });

  const analyse = {
    corrections: [{ avant: "on", apres: "ont", faults: [], fiche: null }],
    wordCount: 5,
    faultCount: 1,
    unclassifiedCount: 0,
    score: 0,
    week: { texts: 1, words: 5, faults: 1, score: 10 },
  };
  const fetchMock = () =>
    vi.fn((url: string) => json(url === "/api/check" ? { matches: [] } : analyse));
  const appels = (f: ReturnType<typeof vi.fn>, url: string) =>
    f.mock.calls.filter(([u]) => u === url).length;

  it("un texte déjà corrigé reprend son résultat : ni modèle, ni journal", async () => {
    const f = fetchMock();
    const result = await runCorrection(f);
    const { correctText } = await import("../../src/utils/llm");
    vi.mocked(correctText).mockClear();
    await act(async () => {
      await result.current.handleCorrect();
    });
    expect(correctText).not.toHaveBeenCalled();
    expect(appels(f, "/api/analyze")).toBe(1);
    expect(result.current.outputText).toBe(CORRECTED);
    expect(result.current.corrections).toEqual([
      { avant: "on", apres: "ont", regle: "Non classé" },
    ]);
    expect(result.current.analysisNotice).toContain("déjà corrigé");
  });

  it("un texte modifié, des réglages changés ou Maj+clic relancent la correction", async () => {
    const f = fetchMock();
    const result = await runCorrection(f);
    const { correctText } = await import("../../src/utils/llm");
    const corriger = async (event?: { shiftKey: boolean }) => {
      await act(async () => {
        await result.current.handleCorrect(event);
      });
    };
    vi.mocked(correctText).mockClear();
    await corriger({ shiftKey: true });
    await act(async () => {
      result.current.setTextContent(`${ORIGINAL} Encore.`);
    });
    await corriger();
    await act(async () => {
      result.current.setSettings((s) => ({ ...s, mode: "informel" }));
    });
    await corriger();
    expect(correctText).toHaveBeenCalledTimes(3);
    expect(appels(f, "/api/analyze")).toBe(4);
  });
});
