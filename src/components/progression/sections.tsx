import type { RegleResumee } from "../../analysis/progression/calcul";
import type { EtatCycle } from "../../analysis/regles/cycle";
import { SEUILS } from "../../analysis/regles/seuils";
import type { Progression } from "../../services/progress";
import { dateLongue, nombre, pluriel } from "../../utils/format";
import { MasteryRing } from "./charts";
import { card, cardHint, cardTitle, discret } from "./styles";

/** Sections « maîtrise » et « règles » de l'écran Progression. */

/** Partie remplie d'une barre de progression. */
const remplissage = "h-full rounded-full bg-brand-500 dark:bg-brand-400";

/** Libellés et sens des états du cycle de vie, avec un symbole qui ne dépend pas de la couleur. */
const ETATS: Record<
  EtatCycle,
  { libelle: string; singulier: string; sens: string; symbole: string; ton: string }
> = {
  observee: {
    libelle: "Observées",
    singulier: "observée",
    sens: "faute vue, sans intervention",
    symbole: "○",
    ton: "bg-gray-50 dark:bg-gray-800/60 text-gray-700 dark:text-gray-300",
  },
  signalee: {
    libelle: "Signalées",
    singulier: "signalée",
    sens: "faute qui revient : astuce proposée",
    symbole: "!",
    ton: "bg-amber-50 dark:bg-amber-500/10 text-amber-800 dark:text-amber-200",
  },
  travaillee: {
    libelle: "Travaillées",
    singulier: "travaillée",
    sens: "faute qui persiste : choix sur le bouton Copier",
    symbole: "●",
    ton: "bg-brand-50 dark:bg-brand-500/10 text-brand-800 dark:text-brand-200",
  },
  acquise: {
    libelle: "Acquises",
    singulier: "acquise",
    sens: `plus de faute depuis ${SEUILS.acquisitionJoursSansFaute} jours d'usage`,
    symbole: "✓",
    ton: "bg-emerald-50 dark:bg-emerald-500/10 text-emerald-800 dark:text-emerald-200",
  },
};

/** Sous-titre d'un total : tout est dans les semaines affichées, ou une partie seulement. */
export const depuis = (total: number, periode: number, semaines: number) =>
  total === periode
    ? "depuis votre premier texte"
    : `dont ${nombre(periode, 0)} sur les ${semaines} dernières semaines`;

export const note = (score: number | null) => (score === null ? "–" : `${nombre(score)}/20`);

export function Maitrise({ data }: { data: Progression }) {
  const m = data.mastery;
  const poidsQualite = Math.round(m.weights.quality * 100);
  const poidsRegles = Math.round(m.weights.rules * 100);
  return (
    <section aria-labelledby="progression-maitrise" className={`${card} md:col-span-2`}>
      <h3 id="progression-maitrise" className={cardTitle}>
        Score de maîtrise
      </h3>
      {m.score === null ? (
        <div className="mt-3">
          <p className="text-lg font-semibold text-gray-900 dark:text-white">
            Pas encore assez de textes
          </p>
          <p className={`mt-1 ${discret}`}>
            Le score apparaît dès que vous avez corrigé au moins {m.minimum.texts} textes et{" "}
            {nombre(m.minimum.words, 0)} mots sur les {m.recentWeeks} dernières semaines. Pour
            l'instant : {pluriel(m.recent.texts, "texte")} et {pluriel(m.recent.words, "mot")}.
          </p>
          <Jauge label="Textes" valeur={m.recent.texts} objectif={m.minimum.texts} unite="textes" />
          <Jauge label="Mots" valeur={m.recent.words} objectif={m.minimum.words} unite="mots" />
        </div>
      ) : (
        <>
          <div className="mt-3 flex items-center gap-4">
            <MasteryRing score={m.score} />
            <div className="min-w-0">
              <p className="sr-only">
                Score de maîtrise : {m.score} sur 100, {m.level}.
              </p>
              <p
                className="text-lg font-semibold text-gray-900 dark:text-white leading-snug"
                aria-hidden="true"
              >
                {m.level}
              </p>
              <dl className="mt-2 space-y-1 text-sm">
                <div className="flex flex-wrap gap-x-1.5">
                  <dt className="text-gray-600 dark:text-gray-400">Qualité récente :</dt>
                  <dd className="font-medium text-gray-900 dark:text-gray-100 tabular-nums">
                    {m.quality}/100
                  </dd>
                </div>
                <div className="flex flex-wrap gap-x-1.5">
                  <dt className="text-gray-600 dark:text-gray-400">Règles acquises :</dt>
                  <dd className="font-medium text-gray-900 dark:text-gray-100 tabular-nums">
                    {m.inCycle === 0 ? "aucune à travailler" : `${m.acquired} sur ${m.inCycle}`}
                  </dd>
                </div>
              </dl>
            </div>
          </div>
          <p className="mt-3 text-xs leading-relaxed text-gray-600 dark:text-gray-400">
            {m.inCycle === 0
              ? `Ce score reflète la qualité de vos textes des ${m.recentWeeks} dernières semaines (votre note moyenne ramenée sur 100). Dès qu'une faute reviendra souvent, la part des règles acquises comptera aussi.`
              : `Ce score combine la qualité de vos textes des ${m.recentWeeks} dernières semaines (${poidsQualite} %) et la part des règles acquises parmi celles qui vous ont posé problème (${poidsRegles} %).`}{" "}
            Écrire plus ne le fait jamais baisser : seule la proportion de fautes compte.
          </p>
        </>
      )}
    </section>
  );
}

function Jauge({
  label,
  valeur,
  objectif,
  unite,
}: {
  label: string;
  valeur: number;
  objectif: number;
  unite: string;
}) {
  const part = Math.min(1, valeur / objectif);
  return (
    <div className="mt-3">
      <div className="flex justify-between text-xs text-gray-600 dark:text-gray-400">
        <span>{label}</span>
        <span className="tabular-nums">
          {nombre(Math.min(valeur, objectif), 0)} / {nombre(objectif, 0)} {unite}
        </span>
      </div>
      <div
        className="mt-1 h-2 rounded-full bg-gray-200 dark:bg-gray-800 overflow-hidden"
        role="progressbar"
        aria-label={`${label} corrigés sur les dernières semaines`}
        aria-valuemin={0}
        aria-valuemax={objectif}
        aria-valuenow={Math.min(valeur, objectif)}
      >
        <div className={remplissage} style={{ width: `${part * 100}%` }} />
      </div>
    </div>
  );
}

export function Regles({ data }: { data: Progression }) {
  const { counts, active, acquired } = data.rules;
  return (
    <section aria-labelledby="progression-regles" className={card}>
      <h3 id="progression-regles" className={cardTitle}>
        Vos règles
      </h3>
      <p className={cardHint}>
        Chaque règle sur laquelle vous avez fait une faute passe par ces états. L'état « acquise »
        est mis à jour à chaque correction.
      </p>
      <ul className="mt-3 grid grid-cols-2 sm:grid-cols-4 gap-2 sm:gap-3">
        {(Object.keys(ETATS) as EtatCycle[]).map((etat) => (
          <li key={etat} className={`rounded-xl px-3 py-2.5 ${ETATS[etat].ton}`}>
            <div className="flex items-baseline gap-1.5">
              <span aria-hidden="true" className="text-sm">
                {ETATS[etat].symbole}
              </span>
              <span className="text-xl font-semibold tabular-nums">{counts[etat]}</span>
              <span className="text-sm font-medium">{ETATS[etat].libelle}</span>
            </div>
            <p className="text-[11px] leading-snug opacity-90 mt-0.5">{ETATS[etat].sens}</p>
          </li>
        ))}
      </ul>

      <div className="mt-4 grid gap-4 md:grid-cols-2">
        <ListeRegles
          titre="À travailler"
          vide="Aucune faute ne revient souvent en ce moment."
          regles={active}
          detail={(r) =>
            `${ETATS[r.state].singulier} · ${pluriel(r.occurrences, "faute")} · dernière le ${dateLongue(r.lastFaultAt, false)}${
              typeof r.correctUses === "number"
                ? ` · ${pluriel(r.correctUses, "emploi correct", "emplois corrects")} sur ${SEUILS.acquisitionEmploisMin} depuis`
                : ""
            }`
          }
        />
        <ListeRegles
          titre="Acquises"
          vide={`Pas encore de règle acquise : elles apparaîtront ici après ${SEUILS.acquisitionJoursSansFaute} jours d'usage sans faute.`}
          regles={acquired}
          detail={(r) =>
            `acquise le ${dateLongue(r.acquiredAt ?? r.stateSince, false)} · ${pluriel(r.occurrences, "faute")} avant`
          }
        />
      </div>
    </section>
  );
}

function ListeRegles({
  titre,
  vide,
  regles,
  detail,
}: {
  titre: string;
  vide: string;
  regles: RegleResumee[];
  detail: (r: RegleResumee) => string;
}) {
  return (
    <div className="min-w-0">
      <h4 className="text-xs font-semibold text-gray-600 dark:text-gray-400 uppercase tracking-wider">
        {titre} ({regles.length})
      </h4>
      {regles.length === 0 ? (
        <p className={`mt-2 ${discret}`}>{vide}</p>
      ) : (
        <ul className="mt-2 divide-y divide-gray-100 dark:divide-gray-800">
          {regles.map((r) => (
            <li key={r.ruleKey} className="py-2 flex items-start gap-2.5">
              <span
                aria-hidden="true"
                className={`mt-0.5 w-6 h-6 shrink-0 rounded-lg flex items-center justify-center text-xs ${ETATS[r.state].ton}`}
              >
                {ETATS[r.state].symbole}
              </span>
              <div className="min-w-0">
                <p className="text-sm font-medium text-gray-900 dark:text-gray-100 break-words">
                  {r.label}
                </p>
                <p className="text-xs text-gray-600 dark:text-gray-400">{detail(r)}</p>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function ReglesFrequentes({ data }: { data: Progression }) {
  const max = Math.max(1, ...data.frequentRules.map((r) => r.count));
  return (
    <section aria-labelledby="progression-frequentes" className={card}>
      <h3 id="progression-frequentes" className={cardTitle}>
        Règles les plus fréquentes
      </h3>
      <p className={cardHint}>
        Fautes comptées dans la note, sur {data.weeks} semaines. Les fautes de frappe y figurent
        aussi, mais ne reçoivent jamais d'astuce.
      </p>
      {data.frequentRules.length === 0 ? (
        <p className={`mt-3 ${discret}`}>Aucune faute sur la période. Bravo !</p>
      ) : (
        <ol className="mt-3 space-y-2.5">
          {data.frequentRules.map((r) => (
            <li key={r.ruleKey} className="min-w-0">
              <div className="flex items-baseline justify-between gap-3 text-sm">
                <span className="min-w-0 break-words text-gray-900 dark:text-gray-100">
                  {r.label}
                  {r.state && (
                    <span className="ml-1.5 text-xs text-gray-600 dark:text-gray-400">
                      ({ETATS[r.state].singulier})
                    </span>
                  )}
                </span>
                <span className="shrink-0 tabular-nums font-medium text-gray-900 dark:text-gray-100">
                  {pluriel(r.count, "fois", "fois")}
                </span>
              </div>
              <div
                className="mt-1 h-1.5 rounded-full bg-gray-100 dark:bg-gray-800"
                aria-hidden="true"
              >
                <div className={remplissage} style={{ width: `${(r.count / max) * 100}%` }} />
              </div>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
