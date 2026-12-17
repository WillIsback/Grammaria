import { useCallback, useEffect, useRef, useState } from "react";
import type { AnalyzedCorrection } from "../analysis/analyze";
import type { QuestionRevision } from "../analysis/regles/revision";
import { type AnalysisResponse, analyzeCorrection, fetchRevision } from "../services/journal";
import { runLanguageTool } from "../services/languagetool";
import type { CorrectionEntry, CorrectionSettings, CorrectionStats, LTResponse } from "../types";
import { ErreurCorrection, MESSAGE_ECHEC_CORRECTION } from "../utils/erreursModele";
import { activerTurbo } from "../analysis/regles/seuils";
import { activerTemoins } from "../analysis/regles/temoins";
import { isDesktopApp } from "../services/appUpdate";
import { correctText } from "../utils/llm";
import { getCurrentModel } from "../utils/models";
import { MAX_CONTENT_LENGTH, prepareInput } from "../utils/sanitize";

const SETTINGS_KEY = "grammaria:settings";

/**
 * Dernières corrections gardées en mémoire (#124) : un texte identique, avec
 * les mêmes réglages et le même modèle, reprend son résultat sans appel au
 * modèle ni nouvelle écriture au journal. Rien n'est écrit sur disque.
 */
const CACHE_MAX = 5;

/**
 * Attente avant de demander la question de révision (#62). Une correction plus
 * rapide n'en pose pas : la question, sans lien avec le texte, ne ferait que
 * passer à l'écran, tout en comptant comme posée et en privant le texte de son
 * astuce ou de son choix à deux formes.
 */
export const DELAI_REVISION_MS = 1500;
interface ResultatEnCache {
  outputText: string;
  corrections: CorrectionEntry[];
  analysis: AnalysisResponse;
  stats: CorrectionStats;
}

const DEFAULT_SETTINGS: CorrectionSettings = {
  mode: "formel",
  fixGrammar: true,
  fixSpelling: true,
  fixSyntax: true,
  fixStyle: true,
  revisionQuestion: true,
  turbo: false,
  temoins: true,
};

/**
 * Ne reprend des réglages enregistrés que les clés connues et bien typées :
 * une ancienne sauvegarde (par exemple l'ex-réglage « engine ») est ignorée.
 */
function restoreSettings(saved: unknown): Partial<CorrectionSettings> {
  if (!saved || typeof saved !== "object") return {};
  const restored: Partial<CorrectionSettings> = {};
  for (const [key, fallback] of Object.entries(DEFAULT_SETTINGS) as [
    keyof CorrectionSettings,
    CorrectionSettings[keyof CorrectionSettings],
  ][]) {
    const value = (saved as Record<string, unknown>)[key];
    if (typeof value === typeof fallback) Object.assign(restored, { [key]: value });
  }
  return restored;
}

/** Libellé de règle affiché pour une modification analysée. */
function describeCorrection(c: AnalyzedCorrection): CorrectionEntry {
  const fault = c.faults[0];
  let regle = "Non classé";
  if (c.fiche) regle = c.fiche.titre;
  else if (fault) regle = fault.message || fault.categoryName || fault.ruleKey;
  return { avant: c.avant, apres: c.apres, regle };
}

/** `revision: false` : pas de question de révision, que la vue n'afficherait pas (bulle). */
export function useCorrector({ revision: avecRevision = true } = {}) {
  const [textContent, setTextContent] = useState("");
  const [outputText, setOutputText] = useState("");
  const [corrections, setCorrections] = useState<CorrectionEntry[]>([]);
  const [isLoadingText, setIsLoadingText] = useState(false);
  const [isLoadingCorrections, setIsLoadingCorrections] = useState(false);
  /**
   * Vrai du lancement jusqu'au texte corrigé complet. `isLoadingText` retombe
   * dès le premier mot (le bouton Copier est alors utilisable) ; la question de
   * révision, elle, reste affichée tant que le modèle écrit (issue #62).
   */
  const [isWriting, setIsWriting] = useState(false);
  const [analysis, setAnalysis] = useState<AnalysisResponse | null>(null);
  const [analysisNotice, setAnalysisNotice] = useState<string | null>(null);
  /** Question de révision posée pendant l'attente de la correction en cours. */
  const [revision, setRevision] = useState<QuestionRevision | null>(null);
  const revisionPoseeRef = useRef(false);
  const [settings, setSettings] = useState<CorrectionSettings>(DEFAULT_SETTINGS);
  const [error, setError] = useState<string | null>(null);
  /** Détail technique de l'erreur, affiché replié sous « Détails ». */
  const [errorDetails, setErrorDetails] = useState<string | null>(null);
  const [stats, setStats] = useState<CorrectionStats>({
    processingTime: 0,
    modificationCount: 0,
  });

  const isRunningRef = useRef(false);
  const cacheRef = useRef(new Map<string, ResultatEnCache>());
  const abortControllerRef = useRef<AbortController | null>(null);

  // Charger les settings sauvegardés
  useEffect(() => {
    try {
      const savedSettings = localStorage.getItem(SETTINGS_KEY);
      if (savedSettings) {
        const restored = restoreSettings(JSON.parse(savedSettings));
        setSettings((prev) => ({ ...prev, ...restored }));
      }
    } catch {
      /* use defaults */
    }
  }, []);

  // Mode turbo (#123) : le journal tourne dans la page sur le bureau seulement.
  useEffect(() => activerTurbo(settings.turbo && isDesktopApp() ? 1 : null), [settings.turbo]);
  useEffect(() => activerTemoins(settings.temoins !== false && isDesktopApp()), [settings.temoins]);

  // Cleanup à l'unmount (la sauvegarde différée est annulée par son propre effet)
  useEffect(() => () => abortControllerRef.current?.abort(), []);

  // Debounce de la sauvegarde des settings (500ms)
  useEffect(() => {
    const minuteur = setTimeout(() => {
      try {
        localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
      } catch {
        /* ignore */
      }
    }, 500);
    return () => clearTimeout(minuteur);
  }, [settings]);

  /** Efface le résultat de la correction précédente. */
  const clearResult = useCallback(() => {
    setOutputText("");
    setCorrections([]);
    setAnalysis(null);
    setAnalysisNotice(null);
    setRevision(null);
    revisionPoseeRef.current = false;
    setStats({ processingTime: 0, modificationCount: 0 });
    setError(null);
    setErrorDetails(null);
  }, []);

  /** Lance la correction ; Maj+clic (`shiftKey`) ignore le cache et corrige à nouveau. */
  const handleCorrect = useCallback(
    async (event?: { shiftKey?: boolean }) => {
      if (isRunningRef.current) return;
      if (!textContent.trim()) {
        setError("Veuillez entrer du texte");
        setErrorDetails(null);
        return;
      }
      const cle = `${getCurrentModel()}\n${JSON.stringify(settings)}\n${prepareInput(textContent).text}`;
      const enCache = event?.shiftKey ? undefined : cacheRef.current.get(cle);
      if (enCache) {
        clearResult();
        setOutputText(enCache.outputText);
        setCorrections(enCache.corrections);
        setAnalysis(enCache.analysis);
        setStats(enCache.stats);
        setAnalysisNotice(
          "Texte déjà corrigé : résultat repris sans nouvel appel au modèle. Maj+clic pour corriger à nouveau.",
        );
        return;
      }

      isRunningRef.current = true;
      setIsLoadingText(true);
      setIsWriting(true);
      setIsLoadingCorrections(false);
      clearResult();

      abortControllerRef.current = new AbortController();

      // Question de révision (issue #62) : demandée si le modèle écrit encore
      // après DELAI_REVISION_MS, jamais attendue. Si elle arrive pendant
      // l'écriture, elle tient lieu de sollicitation pour ce texte.
      let enEcriture = true;
      const signal = abortControllerRef.current.signal;
      const minuteur =
        !avecRevision || settings.revisionQuestion === false
          ? undefined
          : setTimeout(() => {
              void fetchRevision(signal).then((question) => {
                if (!question || !enEcriture) return;
                revisionPoseeRef.current = true;
                setRevision(question);
              });
            }, DELAI_REVISION_MS);
      const finEcriture = () => {
        enEcriture = false;
        clearTimeout(minuteur);
      };

      try {
        // Le LLM ne renvoie que le texte corrigé. Le correcteur grammatical
        // intégré tourne en parallèle sur le texte d'origine pour classer les
        // fautes. Les trois étapes (détection, correction, analyse) reçoivent le
        // même texte préparé : sinon une coupe ou un caractère retiré
        // apparaîtrait comme une correction, voire comme une faute.
        const input = prepareInput(textContent);
        // Avertissements cumulés, affichés ensemble.
        const notices: string[] = [];
        const notify = (notice: string) => {
          notices.push(notice);
          setAnalysisNotice(notices.join(" "));
        };
        if (input.truncated) {
          notify(
            `Le texte dépasse ${MAX_CONTENT_LENGTH.toLocaleString("fr-FR")} caractères : ` +
              `seuls les ${input.text.length.toLocaleString("fr-FR")} premiers ont été corrigés ` +
              `(sur ${input.originalLength.toLocaleString("fr-FR")}).`,
          );
        }
        const ltPromise: Promise<LTResponse | null> = runLanguageTool(input.text, signal).catch(
          () => null,
        );

        const { text: finalText, duration } = await correctText(input.text, settings, {
          onText: (text) => {
            if (!text) return;
            setOutputText(text);
            setIsLoadingText(false);
          },
        }).finally(finEcriture);

        if (!finalText || finalText.trim().length === 0) {
          throw new ErreurCorrection(
            "Le modèle a renvoyé une réponse vide. Réessayez dans un instant.",
            "Réponse vide du modèle.",
          );
        }

        setOutputText(finalText);
        setIsLoadingText(false);
        setIsWriting(false);
        setIsLoadingCorrections(true);
        setStats((prev) => ({ ...prev, processingTime: duration }));

        // Le texte corrigé est déjà affiché : un échec de l'analyse ne doit
        // jamais bloquer la copie.
        try {
          const detections = await ltPromise;
          if (detections === null) {
            notify(
              "Le correcteur grammatical est indisponible : l'analyse des fautes est partielle.",
            );
          }
          const result = await analyzeCorrection(
            input.text,
            finalText,
            detections ?? { matches: [] },
            signal,
            revisionPoseeRef.current,
          );
          // Pas d'astuce dans la liste : elle ne vient que de l'intervention,
          // dans le budget de trois règles travaillées (#122).
          const entries = result.corrections.map(describeCorrection);
          setAnalysis(result);
          setCorrections(entries);
          setStats((prev) => ({ ...prev, modificationCount: entries.length }));
          const cache = cacheRef.current;
          cache.delete(cle);
          cache.set(cle, {
            outputText: finalText,
            corrections: entries,
            // Un résultat repris du cache n'est pas une nouvelle correction : ni badge à
            // annoncer de nouveau, ni choix à deux formes dont la réponse compterait deux fois.
            analysis: {
              ...result,
              nouveauxBadges: undefined,
              intervention: result.intervention?.type === "choix" ? null : result.intervention,
            },
            stats: { processingTime: duration, modificationCount: entries.length },
          });
          if (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value as string);
        } catch (analysisError) {
          if (analysisError instanceof Error && analysisError.name === "AbortError") return;
          notify("L'analyse des fautes est indisponible pour ce texte.");
        }
      } catch (err) {
        if (err instanceof Error && err.name === "AbortError") return;
        // Message simple ; le détail technique est replié sous « Détails ».
        if (err instanceof ErreurCorrection) {
          setError(err.message);
          setErrorDetails(err.details || null);
        } else {
          setError(err instanceof Error ? err.message : MESSAGE_ECHEC_CORRECTION);
        }
      } finally {
        finEcriture(); // aussi sur une erreur levée avant le flux
        isRunningRef.current = false;
        setIsLoadingText(false);
        setIsWriting(false);
        setIsLoadingCorrections(false);
        abortControllerRef.current = null;
      }
    },
    [textContent, settings, clearResult, avecRevision],
  );

  const handleReset = useCallback(() => {
    setTextContent("");
    clearResult();
  }, [clearResult]);

  return {
    textContent,
    setTextContent,
    outputText,
    corrections,
    analysis,
    analysisNotice,
    revision,
    settings,
    setSettings,
    isLoading: isLoadingText,
    isWriting,
    isLoadingCorrections,
    error,
    errorDetails,
    stats,
    handleCorrect,
    handleReset,
  };
}
