/** Réglages imposés par l'organisation (#101), lus par Rust au démarrage : grisés, avec le libellé. */
import { useEffect, useState } from "react";
import { apiTauri } from "../desktop/tauri";

type Option<T> = T | null | undefined;
/** Champ absent ou null : laissé à l'utilisateur. */
export interface Strategies {
  applicationsAutorisees?: Option<string[]>;
  applicationsVerrouillees?: Option<boolean>;
  misesAJour?: Option<boolean>;
  beta?: Option<boolean>;
  modeAssistant?: Option<boolean>;
  modeleLlmUrl?: Option<string>;
  modeleLlmNom?: Option<string>;
  demarrageSession?: Option<boolean>;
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
export const imposer = <C extends { checked: boolean; disabled?: boolean; aide?: string }>(
  c: C,
  valeur: Option<boolean>,
): C => (valeur == null ? c : { ...c, checked: valeur, disabled: true, aide: IMPOSE });

export const Impose = ({ quoi }: { quoi?: string }) => (
  <p role="note" className="mt-1 text-xs text-amber-700 dark:text-amber-400">
    {quoi && `${quoi}. `}
    {IMPOSE}.
  </p>
);
