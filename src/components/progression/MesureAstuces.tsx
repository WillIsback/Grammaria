/**
 * Section « Ce que changent les astuces » de l'écran Progression : réponses
 * aux choix et règles acquises (issue #33), et le bouton d'export anonyme de
 * la bêta (issue #34). L'évolution des fautes, notion par notion, est dans
 * « Effet par notion » (#113).
 */
import { useState } from "react";
import type { Mesure } from "../../analysis/progression/mesure";
import { nombre } from "../../utils/format";
import { ExportDialog } from "./ExportDialog";
import { boutonSecondaire, card, cardTitle } from "./styles";

export function MesureAstuces({ mesure }: { mesure: Mesure }) {
  const [exportOuvert, setExportOuvert] = useState(false);
  const choix = mesure.choix.justes + mesure.choix.fausses;

  return (
    <section aria-labelledby="progression-mesure" className={card}>
      <h3 id="progression-mesure" className={cardTitle}>
        Ce que changent les astuces
      </h3>
      <dl className="mt-3 grid gap-3 sm:grid-cols-2 text-sm">
        <div className="rounded-xl border border-gray-100 dark:border-gray-800 px-3 py-2.5">
          <dt className="text-xs text-gray-600 dark:text-gray-400">Choix du bouton Copier</dt>
          <dd className="mt-0.5 text-gray-900 dark:text-gray-100">
            {choix === 0
              ? "aucune réponse pour l'instant"
              : `${nombre(mesure.choix.justes, 0)} bonne${mesure.choix.justes > 1 ? "s" : ""} réponse${mesure.choix.justes > 1 ? "s" : ""} sur ${nombre(choix, 0)} (${mesure.choix.taux} %)`}
          </dd>
        </div>
        <div className="rounded-xl border border-gray-100 dark:border-gray-800 px-3 py-2.5">
          <dt className="text-xs text-gray-600 dark:text-gray-400">Règles acquises</dt>
          <dd className="mt-0.5 text-gray-900 dark:text-gray-100">
            {mesure.acquises.total === 0
              ? "aucune pour l'instant"
              : `${nombre(mesure.acquises.total, 0)}, dont ${nombre(mesure.acquises.restees, 0)} sans aucune rechute depuis`}
          </dd>
        </div>
      </dl>

      <div className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-2">
        <button
          type="button"
          onClick={() => setExportOuvert(true)}
          className={`px-4 py-2 ${boutonSecondaire}`}
        >
          Exporter mes résultats
        </button>
        <p className="text-xs text-gray-600 dark:text-gray-400">
          Pour les tests de Grammaria : un fichier de chiffres, sans aucun texte.
        </p>
      </div>
      {exportOuvert && <ExportDialog onClose={() => setExportOuvert(false)} />}
    </section>
  );
}
