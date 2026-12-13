import type { ReactNode } from "react";
import {
  expliquer,
  type FormeChoix,
  type Intervention,
  type Reussite,
} from "../analysis/regles/intervention";
import { SEUILS } from "../analysis/regles/seuils";
import { answerRevision } from "../services/journal";
import { RevisionQuestion } from "./RevisionQuestion";

interface Props {
  intervention: Intervention | null;
  reussites: Reussite[];
  /** Forme cliquée lors du choix à deux formes ; null tant qu'aucune ne l'est. */
  formeChoisie: FormeChoix | null;
  /** Identifiant de la question du choix, que le groupe des deux boutons référence. */
  questionId?: string;
}

const BOX = "mb-3 px-3.5 py-2.5 rounded-xl border text-[13px] leading-relaxed";
/** Boîtes de message près du bouton Copier, partagées avec la question de révision. */
export const NEUTRAL = `${BOX} bg-brand-50/70 border-brand-100 text-gray-700
  dark:bg-brand-500/10 dark:border-brand-500/20 dark:text-gray-200`;
export const SUCCESS = `${BOX} bg-emerald-50/80 border-emerald-100 text-emerald-900
  dark:bg-emerald-500/10 dark:border-emerald-500/20 dark:text-emerald-100`;
export const LABEL = "font-semibold text-gray-900 dark:text-white";

/** Le blanc d'une phrase à trou ; lu « … » par les lecteurs d'écran. */
export function Trou() {
  return (
    <>
      <span
        className="inline-block w-8 mx-0.5 border-b-2 border-brand-500 align-baseline"
        aria-hidden="true"
      />
      <span className="sr-only"> … </span>
    </>
  );
}

/**
 * Message discret près du bouton Copier, un rendu court par type (#107), le
 * même dans la fenêtre et dans la bulle : choix à deux formes, explication,
 * astuce, rappel d'une règle acquise, faute d'attention, confirmation,
 * réussite. Jamais de fenêtre : la copie n'est pas retardée. La zone `role="status"` reste dans la page même vide, pour
 * que son contenu soit annoncé quand il apparaît.
 */
export function InterventionMessage({ intervention, reussites, formeChoisie, questionId }: Props) {
  const blocs: ReactNode[] = [];
  const i =
    intervention?.type === "choix" && formeChoisie && !formeChoisie.correcte
      ? expliquer(intervention, formeChoisie)
      : intervention;

  if (i?.type === "choix") {
    const bonne = i.formes.find((f) => f.correcte)?.texte ?? "";
    if (!formeChoisie) {
      blocs.push(
        <p key="choix" id={questionId} className={NEUTRAL} data-testid="intervention-choix">
          <span className={LABEL}>Quelle forme est la bonne ?</span> « {i.avant}
          <Trou />
          {i.apres} »{" "}
          <span className="text-gray-500 dark:text-gray-400">
            Les deux boutons copient le texte corrigé.
          </span>
        </p>,
      );
    } else {
      blocs.push(
        <p key="juste" className={SUCCESS} data-testid="intervention-juste">
          <span className="font-semibold">Bonne réponse : « {bonne} ».</span> Le texte corrigé est
          copié.
        </p>,
      );
    }
  } else if (i?.type === "explication") {
    blocs.push(
      <p key="faux" className={NEUTRAL} data-testid="intervention-explication">
        <span className={LABEL}>
          Il fallait écrire « {i.bonne} », et non « {i.fautive} ».
        </span>{" "}
        {i.texte} {i.exemple && `Exemple : « ${i.exemple} » `}Le texte corrigé est copié.
      </p>,
    );
  } else if (i?.type === "astuce") {
    blocs.push(
      <p key="astuce" className={NEUTRAL} data-testid="intervention-astuce">
        <span className={LABEL}>Astuce · {i.titre}</span> — {i.texte}
      </p>,
    );
  } else if (i?.type === "rappel_acquise") {
    const q = i.question;
    blocs.push(
      q ? (
        <RevisionQuestion
          key={q.reviewId}
          libelle="Vous l'aviez acquise"
          question={q}
          onAnswer={(correct) => void answerRevision(q.reviewId, correct).catch(() => undefined)}
        />
      ) : (
        <p key="rappel" className={NEUTRAL} data-testid="intervention-rappel">
          <span className={LABEL}>Vous l&apos;aviez acquise · {i.titre}</span> — {i.texte}
        </p>
      ),
    );
  } else if (i?.type === "attention") {
    blocs.push(
      <p key="attention" className={NEUTRAL} data-testid="intervention-attention">
        <span className={LABEL}>Inattention · {i.titre}</span> — « {i.fautive} » pour « {i.corrigee}{" "}
        » : vous l&apos;écrivez bien ailleurs dans ce texte.
      </p>,
    );
  } else if (i?.type === "confirmation") {
    blocs.push(
      <p key="confirmation" className={SUCCESS} data-testid="intervention-confirmation">
        Bien vu : « {i.titre} » est juste.
      </p>,
    );
  }

  if (reussites.length > 0) {
    const titres = reussites.map((r) => `« ${r.titre} »`).join(", ");
    blocs.push(
      <p key="reussite" className={SUCCESS} data-testid="intervention-reussite">
        <span className="font-semibold">
          {reussites.length > 1 ? "Règles acquises" : "Règle acquise"} : {titres}.
        </span>{" "}
        Plus aucune faute depuis {SEUILS.acquisitionJoursSansFaute} jours, bravo !
      </p>,
    );
  }

  return (
    <div role="status" aria-live="polite">
      {blocs}
    </div>
  );
}
