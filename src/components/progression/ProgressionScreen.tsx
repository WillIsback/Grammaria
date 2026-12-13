import type React from "react";
import { useEffect, useRef } from "react";
import type { Tendance } from "../../analysis/progression/calcul";
import { useChargement } from "../../hooks/useChargement";
import { fetchProgress, type Progression } from "../../services/progress";
import { nombre } from "../../utils/format";
import { WeeklyChart } from "./charts";
import { EffetParNotion } from "./EffetParNotion";
import { MesureAstuces } from "./MesureAstuces";
import { depuis, Maitrise, note, Regles, ReglesFrequentes } from "./sections";
import { boutonPrincipal, card, cardHint, cardTitle, discret } from "./styles";

interface Props {
  /** Retour à l'écran de correction. */
  onClose: () => void;
  /**
   * Emplacement réservé à la galerie de badges (issue #16) : la section
   * « Badges » n'apparaît que si ce contenu est fourni.
   */
  badges?: React.ReactNode;
  /** Hauteur de l'en-tête (et du bandeau éventuel) sous lequel l'écran commence, en pixels. */
  top?: number;
  /** Le journal a changé quand cette valeur change (comparée par identité) : les données sont rechargées. */
  reloadKey?: unknown;
}

const TENDANCES: Record<Tendance, { symbole: string; texte: string; ton: string }> = {
  baisse: {
    symbole: "↓",
    texte: "en baisse : vous progressez",
    ton: "text-emerald-700 dark:text-emerald-300",
  },
  hausse: { symbole: "↑", texte: "en hausse", ton: "text-amber-700 dark:text-amber-300" },
  stable: { symbole: "→", texte: "stable", ton: "text-gray-600 dark:text-gray-300" },
};

export function ProgressionScreen({ onClose, badges, top = 64, reloadKey }: Props) {
  // `reloadKey` : rechargement demandé par l'appelant, l'affichage reste en place.
  const { data, erreur, reessayer } = useChargement(fetchProgress, reloadKey);
  const titleRef = useRef<HTMLHeadingElement>(null);

  // Le focus va au titre de l'écran, puis revient au bouton d'ouverture à la fermeture.
  useEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    titleRef.current?.focus();
    return () => opener?.focus();
  }, []);

  // Échap ramène à la correction (sauf si une fenêtre de dialogue est ouverte).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.defaultPrevented && !document.querySelector("[role=dialog]")) {
        onClose();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div
      style={{ top }}
      className="fixed inset-x-0 bottom-0 z-30 overflow-y-auto overscroll-contain bg-[#f7f9fc] dark:bg-gray-950"
    >
      <section
        aria-labelledby="progression-titre"
        className="max-w-5xl mx-auto px-4 sm:px-6 py-5 sm:py-8"
      >
        <button
          type="button"
          onClick={onClose}
          className="inline-flex items-center gap-1.5 -ml-2 px-2 py-1.5 rounded-lg text-sm font-medium
            text-brand-700 dark:text-brand-300 hover:bg-brand-50 dark:hover:bg-brand-500/10
            focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40 transition-colors"
        >
          <svg
            aria-hidden="true"
            className="w-4 h-4"
            fill="none"
            stroke="currentColor"
            viewBox="0 0 24 24"
            strokeWidth={2.2}
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M15 18l-6-6 6-6" />
          </svg>
          Retour à la correction
        </button>

        <div className="mt-3 mb-5 sm:mb-6">
          <h2
            id="progression-titre"
            ref={titleRef}
            tabIndex={-1}
            className="text-xl sm:text-2xl font-semibold tracking-tight text-gray-900 dark:text-white focus:outline-none"
          >
            Ma progression
          </h2>
          <p className={`${discret} mt-1`}>
            Calculée à partir de votre journal des fautes, sur les {data ? data.weeks : 12}{" "}
            dernières semaines.
          </p>
        </div>

        {erreur ? (
          <div className={`${card} text-center py-10`} role="alert">
            <p className="text-sm text-gray-700 dark:text-gray-300">
              La progression n'a pas pu être chargée.
            </p>
            <button
              type="button"
              onClick={reessayer}
              className={`mt-4 px-4 py-2 ${boutonPrincipal}`}
            >
              Réessayer
            </button>
          </div>
        ) : !data ? (
          <p role="status" className={`${discret} py-10 text-center`}>
            Chargement de votre progression…
          </p>
        ) : data.empty ? (
          <EmptyState onClose={onClose} />
        ) : (
          <Contenu data={data} badges={badges} />
        )}
      </section>
    </div>
  );
}

function EmptyState({ onClose }: { onClose: () => void }) {
  return (
    <div className={`${card} text-center py-12 px-6`}>
      <div className="w-16 h-16 mx-auto rounded-2xl bg-brand-50 dark:bg-brand-500/10 flex items-center justify-center mb-4">
        <svg
          aria-hidden="true"
          className="w-7 h-7 text-brand-600 dark:text-brand-400"
          fill="none"
          stroke="currentColor"
          viewBox="0 0 24 24"
          strokeWidth={2}
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M3 3v18h18" />
          <path d="M7 15l4-4 3 3 5-6" />
        </svg>
      </div>
      <h3 className="text-base font-semibold text-gray-900 dark:text-white">
        Aucun texte corrigé pour l'instant
      </h3>
      <p className={`mt-2 ${discret} max-w-md mx-auto`}>
        Chaque texte que vous corrigez est noté dans votre journal. Après quelques textes, vous
        verrez ici votre note semaine après semaine, vos fautes les plus fréquentes et les règles
        que vous maîtrisez.
      </p>
      <button
        type="button"
        onClick={onClose}
        className={`mt-6 px-5 py-2.5 ${boutonPrincipal} shadow-sm shadow-brand-500/20`}
      >
        Corriger un premier texte
      </button>
    </div>
  );
}

function Contenu({ data, badges }: { data: Progression; badges?: React.ReactNode }) {
  const { mastery, recent, previous, trend, totals, period } = data;
  return (
    <div className="space-y-4 sm:space-y-5">
      <div className="grid gap-4 sm:gap-5 md:grid-cols-5">
        <Maitrise data={data} />

        <div className="md:col-span-3 grid grid-cols-2 gap-3 sm:gap-4">
          <Tuile
            titre="Note moyenne"
            valeur={note(period.score)}
            detail={
              <>
                sur {data.weeks} semaines
                <span className="block">
                  {mastery.recentWeeks} dernières semaines : {note(recent.score)}
                </span>
              </>
            }
          />
          <Tuile
            titre="Fautes pour 100 mots"
            valeur={recent.faultsPer100 === null ? "–" : nombre(recent.faultsPer100)}
            detail={
              <>
                {mastery.recentWeeks} dernières semaines
                {trend && (
                  <span className={`block font-medium ${TENDANCES[trend].ton}`}>
                    <span aria-hidden="true">{TENDANCES[trend].symbole} </span>
                    {TENDANCES[trend].texte}
                    {previous.faultsPer100 !== null && (
                      <span className="font-normal text-gray-600 dark:text-gray-400">
                        {" "}
                        (avant : {nombre(previous.faultsPer100)})
                      </span>
                    )}
                  </span>
                )}
              </>
            }
          />
          <Tuile
            titre="Textes corrigés"
            valeur={nombre(totals.texts, 0)}
            detail={depuis(totals.texts, period.texts, data.weeks)}
          />
          <Tuile
            titre="Mots corrigés"
            valeur={nombre(totals.words, 0)}
            detail={depuis(totals.words, period.words, data.weeks)}
          />
        </div>
      </div>

      <div className="grid gap-4 sm:gap-5 lg:grid-cols-2">
        <div className={card}>
          <h3 className={cardTitle}>Note moyenne par semaine</h3>
          <p className={cardHint}>Sur 20 ; une barre plus haute, c'est mieux.</p>
          <div className="mt-3">
            <WeeklyChart
              kind="bars"
              title="Note moyenne sur 20, par semaine"
              description={descriptionSerie(
                data,
                data.series.map((s) => s.score),
                (v) => `${nombre(v)} sur 20`,
              )}
              points={data.series.map((s) => ({ start: s.start, value: s.score }))}
              max={20}
              ticks={[0, 10, 20]}
              format={nombre}
              valueLabel="Note sur 20"
            />
          </div>
        </div>
        <div className={card}>
          <h3 className={cardTitle}>Fautes pour 100 mots, par semaine</h3>
          <p className={cardHint}>Une courbe qui descend, c'est mieux.</p>
          <div className="mt-3">
            <WeeklyChart
              kind="line"
              title="Fautes pour 100 mots, par semaine"
              description={descriptionSerie(
                data,
                data.series.map((s) => s.faultsPer100),
                (v) => `${nombre(v)} fautes pour 100 mots`,
              )}
              points={data.series.map((s) => ({ start: s.start, value: s.faultsPer100 }))}
              format={nombre}
              valueLabel="Fautes pour 100 mots"
            />
          </div>
        </div>
      </div>

      <Regles data={data} />

      <ReglesFrequentes data={data} />

      {data.effet && <EffetParNotion effet={data.effet} />}

      <MesureAstuces mesure={data.mesure} />

      {/* Pas de cadre autour de la galerie : chaque badge est déjà une carte. */}
      {badges && (
        <div data-testid="progression-badges" className="pt-3 sm:pt-4">
          {badges}
        </div>
      )}
    </div>
  );
}

/** Résumé en phrase d'une série, pour la description du graphique. */
function descriptionSerie(
  data: Progression,
  values: (number | null)[],
  format: (v: number) => string,
): string {
  const remplies = values.filter((v): v is number => v !== null);
  if (remplies.length === 0) return "Aucun texte corrigé sur la période.";
  const premiere = remplies[0];
  const derniere = remplies[remplies.length - 1];
  return `${remplies.length} semaines avec des textes sur ${data.weeks}. Première valeur : ${format(premiere)} ; dernière : ${format(derniere)}. Le détail est dans le tableau qui suit.`;
}

function Tuile({
  titre,
  valeur,
  detail,
}: {
  titre: string;
  valeur: string;
  detail: React.ReactNode;
}) {
  return (
    <div className={`${card} !p-3.5 sm:!p-4`}>
      <p className="text-[11px] font-semibold text-gray-600 dark:text-gray-400 uppercase tracking-wider">
        {titre}
      </p>
      <p className="mt-1 text-2xl font-semibold text-gray-900 dark:text-white tabular-nums break-words">
        {valeur}
      </p>
      <div className="mt-1 text-xs text-gray-600 dark:text-gray-400">{detail}</div>
    </div>
  );
}
