/**
 * Rubrique « Applications » du menu Paramètres (bureau) : Grammaria en
 * arrière-plan et démarrage avec la session (#159). Tout est coupé par défaut.
 */
import { useEffect, useState } from "react";
import { messageErreur } from "../desktop/tauri";
import {
  enregistrerReglagesIntegration,
  lireReglagesIntegration,
  type ReglagesIntegration,
} from "../services/integration";
import { CasesACocher } from "./ReglagesCorrection";

export function ReglagesApplications() {
  const [reglages, setReglages] = useState<ReglagesIntegration | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);

  useEffect(() => {
    lireReglagesIntegration()
      .then(setReglages)
      .catch((e: unknown) => setErreur(messageErreur(e)));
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
      {erreur && (
        <p role="alert" className="mt-2 text-sm text-red-700 dark:text-red-300">
          {erreur}
        </p>
      )}
    </>
  );
}
