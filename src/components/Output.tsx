import { type KeyboardEvent, type ReactNode, useEffect, useId, useRef, useState } from "react";
import type {
  FormeChoix,
  Intervention,
  InterventionChoix,
  Reussite,
} from "../analysis/regles/intervention";
import type { TendanceRegle } from "../analysis/progression/tendance";
import type { QuestionRevision } from "../analysis/regles/revision";
import type { CorrectionEntry, WeekSummary } from "../types";
import { nombre } from "../utils/format";
import { CorrectionsList } from "./CorrectionsList";
import { Icon, Spinner } from "./Icon";
import { InterventionMessage } from "./InterventionMessage";
import { RevisionQuestion } from "./RevisionQuestion";

interface Props {
  outputText: string;
  corrections: CorrectionEntry[];
  stats: {
    processingTime: number;
    modificationCount: number;
  };
  onCopy: (text: string) => void;
  onReset: () => void;
  isLoading: boolean;
  /**
   * Vrai tant que le modèle écrit le texte corrigé (`isLoading` retombe dès le
   * premier mot). Sans cette information, `isLoading` en tient lieu.
   */
  isWriting?: boolean;
  isLoadingCorrections?: boolean;
  /** Note sur 20 du texte courant (null tant que l'analyse n'est pas faite). */
  score?: number | null;
  week?: WeekSummary | null;
  /**
   * Progression de l'une des règles du texte, affichée avant la note : le
   * serveur ne l'envoie que si elle est favorable (issue #63).
   */
  tendance?: TendanceRegle | null;
  analysisNotice?: string | null;
  /** Boutons Copier / Réinitialiser dans l'en-tête (écrans larges) plutôt qu'en bas. */
  actionsInHeader?: boolean;
  /** Astuce ou choix à deux formes décidé par le serveur pour ce texte. */
  intervention?: Intervention | null;
  /** Règles devenues « acquises » avec ce texte. */
  reussites?: Reussite[];
  /** Forme cliquée lors du choix à deux formes (le texte est déjà copié). */
  onChoiceAnswer?: (choiceId: number, correct: boolean) => void;
  /**
   * Question de révision posée pendant que le modèle écrit (issue #62). Sans
   * réponse, elle disparaît dès que le texte corrigé est prêt.
   */
  revision?: QuestionRevision | null;
  onRevisionAnswer?: (correct: boolean) => void;
  /**
   * Bulle de correction (#161) : « Remplacer » et « Ignorer » au lieu de
   * « Copier » et « Réinitialiser », sans en-tête ni statistiques.
   */
  bulle?: boolean;
}

const COPY_ICON = (
  <Icon className="w-4 h-4 shrink-0">
    <rect x="9" y="9" width="13" height="13" rx="2" ry="2" />
    <path d="M5 15H4a2 2 0 01-2-2V4a2 2 0 012-2h9a2 2 0 012 2v1" />
  </Icon>
);

/** Carte de statistique sous le résultat (temps, nombre de corrections). */
function StatCard({
  icon,
  label,
  children,
}: {
  icon: ReactNode;
  label: string;
  children: ReactNode;
}) {
  return (
    <div
      className="bg-white dark:bg-gray-800/80 p-3.5 rounded-xl border border-gray-200/60
        dark:border-gray-700/60 shadow-subtle"
    >
      <div className="flex items-center gap-2 mb-1">
        {icon}
        <span className="text-[11px] font-medium text-gray-400 dark:text-gray-500 uppercase tracking-wider">
          {label}
        </span>
      </div>
      {children}
    </div>
  );
}

export function Output({
  outputText,
  corrections,
  stats,
  onCopy,
  onReset,
  isLoading,
  isWriting,
  isLoadingCorrections,
  score,
  week,
  tendance = null,
  analysisNotice,
  actionsInHeader = false,
  intervention = null,
  reussites = [],
  onChoiceAnswer,
  revision = null,
  onRevisionAnswer,
  bulle = false,
}: Props) {
  const copier = bulle ? "Remplacer" : "Copier";
  // Question de révision : visible pendant l'attente ; après une réponse, son
  // retour reste affiché. L'état de réponse est lié à la question posée.
  const [revisionRepondue, setRevisionRepondue] = useState<number | null>(null);
  const revisionVisible =
    revision !== null && ((isWriting ?? isLoading) || revisionRepondue === revision.reviewId);

  const [correctionsOpen, setCorrectionsOpen] = useState(true);

  // Choix à deux formes : la réponse est liée à l'intervention du texte
  // courant, une nouvelle correction repart donc d'un choix sans réponse.
  const [reponse, setReponse] = useState<{ choix: InterventionChoix; forme: FormeChoix } | null>(
    null,
  );
  const choixRecu = intervention?.type === "choix" ? intervention : null;

  // Clic accidentel : l'analyse arrive après le texte, donc le bouton Copier
  // peut être remplacé sous le pointeur. Si le pointeur survole Copier, ou si
  // le texte de cette correction a déjà été copié, le choix n'est pas proposé
  // cette fois ; la décision est prise une fois, à l'arrivée de l'intervention.
  const [survol, setSurvol] = useState(false);
  const [copie, setCopie] = useState(false);
  if (outputText === "" && (survol || copie)) {
    // Nouvelle correction : le bouton a disparu, on repart de zéro.
    setSurvol(false);
    setCopie(false);
  }
  const [decision, setDecision] = useState<{ choix: InterventionChoix | null; proposer: boolean }>({
    choix: null,
    proposer: false,
  });
  if (decision.choix !== choixRecu) {
    setDecision({ choix: choixRecu, proposer: choixRecu !== null && !survol && !copie });
  }
  const choix = decision.choix === choixRecu && decision.proposer ? choixRecu : null;
  const formeChoisie = reponse && reponse.choix === choix ? reponse.forme : null;
  const choixEnAttente = choix !== null && formeChoisie === null;
  // Choix écarté : son explication est affichée comme une simple astuce.
  const interventionAffichee: Intervention | null =
    choixRecu && !choix
      ? {
          type: "astuce",
          ruleKey: choixRecu.ruleKey,
          titre: choixRecu.titre,
          texte: choixRecu.explication,
          ...(choixRecu.masque && { position: choixRecu.masque }),
        }
      : intervention;

  // Mot masqué pendant le choix (issue #59) : sans cela, la bonne forme se
  // lirait dans le texte corrigé affiché. La position n'est utilisée que si
  // elle désigne bien la bonne forme dans le texte affiché.
  const bonneForme = choix?.formes.find((f) => f.correcte)?.texte;
  const masque =
    choix?.masque && outputText.slice(choix.masque.start, choix.masque.end) === bonneForme
      ? choix.masque
      : null;
  // Astuce : la forme corrigée qu'elle explique est surlignée dans le texte.
  const position = interventionAffichee?.type === "astuce" ? interventionAffichee.position : null;
  const surligne =
    masque ??
    (position && position.end <= outputText.length && position.start < position.end
      ? position
      : null);

  const copy = () => {
    setCopie(true);
    onCopy(outputText);
  };

  // Focus clavier. Quand les deux formes remplacent un bouton Copier qui avait
  // le focus, il passe au groupe (pas à une forme : un appui sur Entrée ne doit
  // pas répondre par mégarde). Quand elles disparaissent au clic, il revient
  // sur Copier.
  const questionId = useId();
  const copyRef = useRef<HTMLButtonElement>(null);
  const groupRef = useRef<HTMLDivElement>(null);
  const copyHadFocus = useRef(false);
  useEffect(() => {
    if (choixEnAttente && copyHadFocus.current) groupRef.current?.focus();
    if (choixEnAttente) copyHadFocus.current = false;
  }, [choixEnAttente]);
  useEffect(() => {
    if (formeChoisie) copyRef.current?.focus();
  }, [formeChoisie]);
  // Bulle (#178) : Entrée remplace dès que le texte corrigé arrive.
  const avecTexte = Boolean(outputText);
  useEffect(() => {
    if (bulle && avecTexte) copyRef.current?.focus();
  }, [bulle, avecTexte]);
  // Bulle : flèches gauche / droite entre les boutons d'action.
  const fleches = (e: KeyboardEvent<HTMLDivElement>) => {
    const pas = e.key === "ArrowLeft" ? -1 : e.key === "ArrowRight" ? 1 : 0;
    if (!bulle || !pas) return;
    const boutons = [...e.currentTarget.querySelectorAll("button")];
    const i = boutons.indexOf(document.activeElement as HTMLButtonElement);
    boutons[(i + pas + boutons.length) % boutons.length]?.focus();
    e.preventDefault();
  };

  const copyClass = `flex items-center justify-center gap-2 py-2.5
    bg-brand-600 hover:bg-brand-700 text-white rounded-xl text-sm font-semibold
    shadow-sm shadow-brand-500/25 hover:shadow-md hover:shadow-brand-500/30
    transition-all duration-200 active:scale-[0.98]
    focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2
    focus-visible:outline-brand-500`;

  const actions = (
    <>
      {choix && choixEnAttente ? (
        <div
          ref={groupRef}
          role="group"
          tabIndex={-1}
          aria-label={`${copier} le texte corrigé en choisissant la bonne forme`}
          aria-describedby={questionId}
          className={`flex gap-2 min-w-0 rounded-xl focus-visible:outline focus-visible:outline-2
            focus-visible:outline-offset-2 focus-visible:outline-brand-500
            ${actionsInHeader ? "" : "flex-1"}`}
        >
          {choix.formes.map((forme) => (
            <button
              key={forme.texte}
              type="button"
              aria-label={`${copier} avec « ${forme.texte} »`}
              title={`${copier} avec « ${forme.texte} »`}
              onClick={() => {
                // Un seul clic : le texte corrigé est copié quelle que soit la forme.
                copy();
                setReponse({ choix, forme });
                onChoiceAnswer?.(choix.choiceId, forme.correcte);
              }}
              className={`${actionsInHeader ? "px-3.5 max-w-[11rem]" : "flex-1 px-4"} min-w-0 ${copyClass}`}
            >
              {COPY_ICON}
              <span className="truncate">{forme.texte}</span>
            </button>
          ))}
        </div>
      ) : (
        <button
          ref={copyRef}
          type="button"
          onClick={copy}
          onPointerEnter={() => setSurvol(true)}
          onPointerLeave={() => setSurvol(false)}
          onFocus={() => {
            copyHadFocus.current = true;
          }}
          onBlur={(event) => {
            // Un bouton retiré de la page (remplacé par les deux formes) ne
            // doit pas faire oublier qu'il avait le focus.
            if (event.currentTarget.isConnected) copyHadFocus.current = false;
          }}
          className={`${actionsInHeader ? "px-4" : "flex-1 px-5"} ${copyClass}`}
        >
          {COPY_ICON}
          {copier}
        </button>
      )}
      {(bulle || !isLoading) && (
        <button
          type="button"
          onClick={onReset}
          className={`${actionsInHeader ? "px-4" : "px-5"} py-2.5 rounded-xl text-sm font-medium
                      text-gray-500 dark:text-gray-400 border border-gray-200/80 dark:border-gray-700/80
                      hover:bg-gray-50 dark:hover:bg-gray-800
                      hover:text-gray-700 dark:hover:text-gray-200
                      transition-all duration-200`}
        >
          {bulle ? "Ignorer" : "Réinitialiser"}
        </button>
      )}
    </>
  );
  // Zone de message toujours présente près du bouton Copier, pour que les
  // lecteurs d'écran annoncent ce qui s'y affiche.
  const message = (
    <InterventionMessage
      intervention={interventionAffichee}
      reussites={reussites}
      formeChoisie={formeChoisie}
      questionId={questionId}
    />
  );

  return (
    <div className="flex-1 flex flex-col min-w-0 md:border-l border-gray-200/60 dark:border-gray-800/60">
      {/* La bulle fait défiler son propre corps, pour garder les boutons collés en bas. */}
      <div className={`p-4 sm:p-6 ${bulle ? "" : "flex-1 overflow-y-auto"}`}>
        <div className="max-w-2xl mx-auto h-full flex flex-col">
          {/* Avec deux formes longues, les boutons passent à la ligne plutôt que d'être tronqués. */}
          <div
            className={`flex items-center justify-between gap-x-4 gap-y-2 mb-4 md:min-h-10
              ${choixEnAttente ? "flex-wrap" : ""} ${bulle ? "hidden" : ""}`}
          >
            <div className={choixEnAttente ? "flex-1 basis-0 min-w-[7rem]" : "min-w-0"}>
              <h2 className="text-sm font-semibold text-gray-900 dark:text-white whitespace-nowrap">
                Résultat corrigé
              </h2>
              <p className="text-xs text-gray-400 dark:text-gray-500 mt-0.5 truncate">
                Texte corrigé selon vos paramètres
              </p>
            </div>
            {actionsInHeader && outputText && (
              <div
                className={`flex items-center gap-2 ${choixEnAttente ? "min-w-0 ml-auto" : "shrink-0"}`}
              >
                {actions}
              </div>
            )}
          </div>

          {revision && revisionVisible && (
            <RevisionQuestion
              key={revision.reviewId}
              question={revision}
              onAnswer={(correct) => {
                setRevisionRepondue(revision.reviewId);
                onRevisionAnswer?.(correct);
              }}
            />
          )}

          {actionsInHeader && outputText && message}

          <div
            className={`${bulle ? "" : "flex-1 min-h-[320px] lg:min-h-[420px]"} bg-white dark:bg-gray-800/50 p-5 rounded-2xl
              border border-gray-200/60 dark:border-gray-700/60 shadow-subtle`}
          >
            {outputText ? (
              <p
                className="text-[15px] leading-relaxed text-gray-800 dark:text-gray-200 whitespace-pre-wrap"
                data-testid="texte-corrige"
              >
                {surligne ? (
                  <>
                    {outputText.slice(0, surligne.start)}
                    {choixEnAttente ? (
                      <span
                        role="img"
                        aria-label="mot masqué"
                        className="inline-block w-10 border-b-2 border-brand-500 align-baseline"
                      />
                    ) : (
                      <mark
                        className="rounded px-0.5 bg-brand-100 text-brand-800
                          dark:bg-brand-500/25 dark:text-brand-100"
                      >
                        {outputText.slice(surligne.start, surligne.end)}
                      </mark>
                    )}
                    {outputText.slice(surligne.end)}
                  </>
                ) : (
                  outputText
                )}
              </p>
            ) : (
              <div className="h-full flex flex-col items-center justify-center text-center py-12">
                <div className="w-16 h-16 rounded-2xl bg-brand-50 dark:bg-brand-500/10 flex items-center justify-center mb-4">
                  <Icon className="w-7 h-7 text-brand-400 dark:text-brand-500" strokeWidth={1.5}>
                    <path d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                  </Icon>
                </div>
                <p className="text-sm text-gray-400 dark:text-gray-500 max-w-[220px]">
                  Le texte corrigé apparaîtra ici
                </p>
              </div>
            )}
          </div>

          {isLoadingCorrections && !outputText && (
            <div className="mt-5 flex items-center gap-3 text-sm text-gray-400 dark:text-gray-500">
              <Spinner className="w-4 h-4 text-brand-500" />
              Correction en cours…
            </div>
          )}

          {outputText && (
            <div className="animate-slide-up">
              <div className={`mt-5 grid grid-cols-2 gap-3 ${bulle ? "hidden" : ""}`}>
                <StatCard
                  label="Temps"
                  icon={
                    <Icon className="w-3.5 h-3.5 text-gray-400">
                      <path d="M12 6v6h4.5m4.5 0a9 9 0 11-18 0 9 9 0 0118 0z" />
                    </Icon>
                  }
                >
                  <p className="text-xl font-semibold text-gray-900 dark:text-white tabular-nums">
                    {stats.processingTime}
                    <span className="text-sm font-normal text-gray-400 ml-0.5">ms</span>
                  </p>
                </StatCard>

                <StatCard
                  label="Corrections"
                  icon={
                    <Icon className="w-3.5 h-3.5 text-brand-500">
                      <path d="M7 8h10M7 12h4m1 8l-4-4H5a2 2 0 01-2-2V6a2 2 0 012-2h14a2 2 0 012 2v8a2 2 0 01-2 2h-3l-4 4z" />
                    </Icon>
                  }
                >
                  {isLoadingCorrections ? (
                    <Spinner className="w-5 h-5 mt-0.5 text-brand-500" />
                  ) : (
                    <p className="text-xl font-semibold text-brand-600 dark:text-brand-400 tabular-nums">
                      {stats.modificationCount}
                    </p>
                  )}
                </StatCard>
              </div>

              {isLoadingCorrections && (
                <div className="mt-5 flex items-center gap-2 text-xs text-gray-400 dark:text-gray-500">
                  <Spinner className="w-3.5 h-3.5 text-brand-500" />
                  <span className="uppercase tracking-wider font-semibold">
                    Analyse des corrections…
                  </span>
                </div>
              )}

              <CorrectionsList
                corrections={corrections}
                open={correctionsOpen}
                onToggle={() => setCorrectionsOpen((o) => !o)}
              />

              {analysisNotice && (
                <p className="mt-4 text-xs text-amber-700 dark:text-amber-400">{analysisNotice}</p>
              )}

              {tendance && (
                <p
                  className="mt-5 text-[13px] text-emerald-800 dark:text-emerald-300 tabular-nums"
                  data-testid="tendance-line"
                >
                  <span className="font-semibold">Vous progressez sur « {tendance.titre} » :</span>{" "}
                  {nombre(tendance.avant)} puis {nombre(tendance.depuis)} fautes pour{" "}
                  {tendance.motsParTaux.toLocaleString("fr-FR")} mots depuis la première astuce.
                </p>
              )}

              {typeof score === "number" && (
                <p
                  className={`${tendance ? "mt-1.5" : "mt-5"} text-xs text-gray-500 dark:text-gray-400 tabular-nums`}
                  data-testid="score-line"
                >
                  Note de ce texte :{" "}
                  <span className="font-semibold text-gray-900 dark:text-white">
                    {nombre(score)}/20
                  </span>
                  {week && typeof week.score === "number" && (
                    <>
                      {" · "}Moyenne sur 7 jours :{" "}
                      <span className="font-semibold text-gray-900 dark:text-white">
                        {nombre(week.score)}/20
                      </span>{" "}
                      ({week.texts} {week.texts > 1 ? "textes" : "texte"})
                    </>
                  )}
                </p>
              )}

              {!actionsInHeader && (
                <>
                  <div className="mt-3">{message}</div>
                  {/* Dans la bulle, les boutons restent visibles quand le texte défile (#175). */}
                  <div
                    role="toolbar"
                    aria-label="Actions"
                    tabIndex={-1}
                    onKeyDown={fleches}
                    className={`mt-3 flex gap-3 ${bulle ? "sticky bottom-0 py-2 bg-white dark:bg-gray-900" : ""}`}
                  >
                    {actions}
                  </div>
                </>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
