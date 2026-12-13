/**
 * Réglages imposés par l'organisation (#101) : lus par Rust une seule fois au démarrage
 * (registre ou `/etc/grammaria/policies.json`), demandés ici par `strategies_lire`. Rien n'est
 * recopié dans le `localStorage`. Un réglage imposé est grisé, avec « Défini par votre organisation ».
 */
import { useEffect, useState } from "react";
import { apiTauri } from "../desktop/tauri";

/** Champs absents ou null : laissés à l'utilisateur. */
export interface Strategies {
  applicationsAutorisees?: string[] | null;
  applicationsVerrouillees?: boolean | null;
  misesAJour?: boolean | null;
  beta?: boolean | null;
  modeAssistant?: boolean | null;
  modeleLlmUrl?: string | null;
  modeleLlmNom?: string | null;
  demarrageSession?: boolean | null;
}

export const IMPOSE = "Défini par votre organisation";

/** Stratégies de l'application de bureau ; aucune dans un navigateur. */
export function useStrategies(): Strategies {
  const [strategies, setStrategies] = useState<Strategies>({});
  useEffect(() => {
    apiTauri()
      ?.invoke<Strategies>("strategies_lire")
      .then((s) => setStrategies(s ?? {}))
      .catch(() => undefined);
  }, []);
  return strategies;
}

/** Case à cocher imposée (`valeur` non nulle) : fixée, désactivée, avec le libellé. */
export function imposer<C extends { checked: boolean; disabled?: boolean; aide?: string }>(
  c: C,
  valeur: boolean | null | undefined,
): C {
  return valeur == null ? c : { ...c, checked: valeur, disabled: true, aide: IMPOSE };
}

export function Impose({ quoi }: { quoi?: string }) {
  return (
    <p role="note" className="mt-1 text-xs text-amber-700 dark:text-amber-400">
      {quoi && `${quoi}. `}
      {IMPOSE}.
    </p>
  );
}
