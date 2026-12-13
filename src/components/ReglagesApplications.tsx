/**
 * Rubrique « Applications » du menu Paramètres (bureau) : Grammaria en
 * arrière-plan et démarrage avec la session (#159), applications autorisées
 * (#162). Tout est coupé par défaut.
 */
import { useEffect, useState } from "react";
import { messageErreur } from "../desktop/tauri";
import {
  type Application,
  detecterApplications,
  enregistrerReglagesIntegration,
  lireReglagesIntegration,
  type ReglagesIntegration,
} from "../services/integration";
import { CasesACocher } from "./ReglagesCorrection";
import { sectionTitle } from "./Sidebar";

export function ReglagesApplications() {
  const [reglages, setReglages] = useState<ReglagesIntegration | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [applications, setApplications] = useState<Application[] | null>(null);
  const [filtre, setFiltre] = useState("");

  useEffect(() => {
    lireReglagesIntegration()
      .then(setReglages)
      .catch((e: unknown) => setErreur(messageErreur(e)));
    detecterApplications()
      .then(setApplications)
      .catch(() => setApplications([]));
  }, []);

  const changer = (modif: Partial<ReglagesIntegration>) => {
    if (!reglages) return;
    setErreur(null);
    enregistrerReglagesIntegration({ ...reglages, ...modif })
      .then(setReglages)
      .catch((e: unknown) => setErreur(messageErreur(e)));
  };

  if (!reglages) {
    return erreur ? <p className="text-sm text-red-700 dark:text-red-300">{erreur}</p> : null;
  }
  return (
    <>
      <CasesACocher
        cases={[
          {
            key: "arrierePlan",
            checked: reglages.arrierePlan,
            titre: "Rester en arrière-plan",
            aide: "Fermer la fenêtre garde Grammaria dans la zone de notification.",
          },
          {
            key: "demarrageSession",
            checked: reglages.arrierePlan && reglages.demarrageSession,
            disabled: !reglages.arrierePlan,
            titre: "Démarrer avec la session",
            aide: "Grammaria se lance en arrière-plan à l'ouverture de la session.",
          },
        ]}
        onChange={(key, valeur) => changer({ [key]: valeur })}
      />
      <h3 className={sectionTitle + " mt-6"}>Applications autorisées</h3>
      <p className="mb-2 text-xs text-gray-500 dark:text-gray-400">
        Le raccourci ne corrige que dans les applications cochées. Toutes sont coupées par défaut.
      </p>
      {applications === null ? (
        <p className="text-sm text-gray-500">Recherche des applications…</p>
      ) : applications.length === 0 ? (
        <p className="text-sm text-gray-500">Aucune application trouvée.</p>
      ) : (
        <>
          <input
            type="search"
            value={filtre}
            onChange={(e) => setFiltre(e.target.value)}
            placeholder="Filtrer"
            aria-label="Filtrer les applications"
            className="mb-2 w-full rounded-xl border border-gray-200 dark:border-gray-700 bg-transparent px-3 py-1.5 text-sm"
          />
          <CasesACocher
            cases={applications
              .filter((a) => a.nom.toLowerCase().includes(filtre.trim().toLowerCase()))
              .map((a) => ({
                key: a.id,
                checked: reglages.applications.includes(a.id),
                titre: a.nom,
                aide: a.suggeree ? "Suggérée" : undefined,
              }))}
            onChange={(id, valeur) =>
              changer({
                applications: valeur
                  ? [...reglages.applications, id]
                  : reglages.applications.filter((a) => a !== id),
              })
            }
          />
        </>
      )}
      {erreur && (
        <p role="alert" className="mt-2 text-sm text-red-700 dark:text-red-300">
          {erreur}
        </p>
      )}
    </>
  );
}
