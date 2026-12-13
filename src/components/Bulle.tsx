/**
 * Bulle de correction (#161) : fenêtre sans bordure ouverte près du curseur
 * par le raccourci global (#160). Corrige la sélection avec les réglages de la
 * fenêtre principale ; le journal, l'astuce et le choix à deux formes sont les
 * mêmes. « Remplacer » recolle le texte corrigé, « Ignorer » ou Échap ferme.
 * La hauteur suit le contenu (#175) ; au-delà du maximum, le texte défile et
 * les boutons restent visibles.
 */
import { useEffect, useRef, useState } from "react";
import { useCorrector } from "../hooks/useCorrector";
import { answerChoice } from "../services/journal";
import {
  ajusterBulle,
  fermerBulle,
  lireSelection,
  remplacerSelection,
  type Selection,
} from "../services/integration";
import { Output } from "./Output";

const fermer = () => void fermerBulle().catch(() => window.close());

export function Bulle() {
  const c = useCorrector();
  const { setTextContent, textContent, handleCorrect } = c;
  const [selection, setSelection] = useState<Selection | null | undefined>(undefined);
  // Le journal (analyse, réponse au choix) est écrit avant que la bulle se ferme.
  const analyseEnCours = useRef(false);
  analyseEnCours.current = c.isLoadingCorrections;
  const reponse = useRef<Promise<unknown>>(Promise.resolve());
  const remplacer = async (texte: string) => {
    await reponse.current;
    for (let i = 0; i < 50 && analyseEnCours.current; i++) {
      await new Promise((r) => setTimeout(r, 100));
    }
    await remplacerSelection(texte);
  };

  useEffect(() => {
    lireSelection()
      .then((s) => {
        setSelection(s);
        if (s?.etat === "texte") setTextContent(s.texte);
      })
      .catch(() => setSelection(null));
  }, [setTextContent]);

  // Correction lancée une fois le texte en place.
  useEffect(() => {
    if (textContent) void handleCorrect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [textContent]);

  // La fenêtre suit la hauteur du contenu (en-tête + corps).
  const entete = useRef<HTMLDivElement>(null);
  const corps = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (typeof ResizeObserver === "undefined" || !corps.current) return;
    const observateur = new ResizeObserver(() => {
      const hauteur = (entete.current?.offsetHeight ?? 0) + (corps.current?.offsetHeight ?? 0);
      void ajusterBulle(hauteur + 2).catch(() => undefined);
    });
    observateur.observe(corps.current);
    return () => observateur.disconnect();
  }, []);

  useEffect(() => {
    window.focus();
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") fermer();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  let message: string | null = null;
  if (selection === null) message = "Aucune sélection à corriger.";
  else if (selection?.etat === "vide")
    message =
      "Aucun texte sélectionné (ou copié sous Wayland) : sélectionnez-en, puis le raccourci.";
  else if (selection?.etat === "permission")
    message =
      "Grammaria a besoin de la permission Accessibilité pour copier la sélection : Réglages Système → Confidentialité et sécurité → Accessibilité, activez Grammaria, puis relancez le raccourci.";
  else if (selection?.etat === "refusee")
    message = `Application non autorisée${selection.application ? ` (${selection.application})` : ""} : autorisez-la dans Paramètres → Applications.`;
  else if (selection?.etat === "erreur") message = selection.message;

  return (
    <div className="h-screen flex flex-col bg-white dark:bg-gray-900 text-gray-900 dark:text-gray-100 border border-gray-200 dark:border-gray-700">
      <div
        ref={entete}
        data-tauri-drag-region
        className="flex items-center justify-between px-4 h-9 border-b border-gray-200/70 dark:border-gray-800/70 text-xs font-semibold"
      >
        Grammaria
        {/* Wayland sans recollage (#187) : le texte corrigé reste copié. */}
        {selection?.etat === "texte" && selection.pressePapiers && (
          <span className="font-normal text-gray-500">Remplacer copie : collez avec Ctrl+V</span>
        )}
        {/* Hors tabulation : Échap ferme déjà, Tab mène d'abord à Remplacer (#178). */}
        <button
          type="button"
          aria-label="Fermer"
          tabIndex={-1}
          onClick={fermer}
          className="px-2 text-gray-500"
        >
          ×
        </button>
      </div>
      <div className="flex-1 min-h-0 overflow-y-auto">
        <div ref={corps}>
          {message ? (
            <p role="status" className="p-4 text-sm">
              {message}
            </p>
          ) : (
            <Output
              bulle
              outputText={c.outputText}
              corrections={c.corrections}
              stats={c.stats}
              isLoading={c.isLoading}
              isWriting={c.isWriting}
              isLoadingCorrections={c.isLoadingCorrections}
              analysisNotice={c.error ?? c.analysisNotice}
              intervention={c.analysis?.intervention ?? null}
              reussites={c.analysis?.reussites ?? []}
              onChoiceAnswer={(id, juste) => {
                reponse.current = answerChoice(id, juste).catch(() => undefined);
              }}
              // Après la réponse au choix, appelée juste après la copie.
              onCopy={(texte) => setTimeout(() => void remplacer(texte), 0)}
              onReset={fermer}
            />
          )}
        </div>
      </div>
    </div>
  );
}
