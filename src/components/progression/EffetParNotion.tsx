/**
 * Section « Effet par notion » de l'écran Progression (#113) : pour chaque
 * notion travaillée, l'évolution de ses fautes depuis la première astuce,
 * à côté de celle des notions en attente (règles témoins). Des phrases, sans
 * aucun terme statistique ; absente quand les témoins sont coupés.
 */
import type { EffetParNotion as Effet } from "../../analysis/progression/effet";
import { nombre } from "../../utils/format";
import { card, cardHint, cardTitle, discret } from "./styles";

/** « −60 % », « +20 % », « 0 % ». */
const pourcent = (e: number) => `${e < 0 ? "−" : e > 0 ? "+" : ""}${nombre(Math.abs(e), 0)} %`;

export function EffetParNotion({ effet }: { effet: Effet }) {
  const attente = effet.enAttente.evolution;
  return (
    <section aria-labelledby="progression-effet" className={card}>
      <h3 id="progression-effet" className={cardTitle}>
        Effet par notion
      </h3>
      <p className={cardHint}>
        Vos fautes pour 1 000 mots depuis la première astuce, comparées à avant. Les notions en
        attente ne reçoivent pas encore d'astuce : elles servent de repère.
      </p>
      {effet.notions.length === 0 ? (
        <p className={`mt-3 ${discret}`}>Aucune astuce n'a encore été affichée.</p>
      ) : (
        <ul className="mt-3 divide-y divide-gray-100 dark:divide-gray-800 text-sm">
          {effet.notions.map((n) => (
            <li key={n.ruleKey} className="py-2.5 flex flex-wrap justify-between gap-x-3 gap-y-1">
              <span className="font-medium text-gray-900 dark:text-gray-100">{n.label}</span>
              {n.evolution === null ? (
                <span className={discret}>Encore un peu de texte pour mesurer</span>
              ) : (
                <span className="tabular-nums text-gray-900 dark:text-gray-100">
                  {pourcent(n.evolution)} depuis l'astuce
                  {attente !== null && `, contre ${pourcent(attente)} pour les notions en attente`}
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
