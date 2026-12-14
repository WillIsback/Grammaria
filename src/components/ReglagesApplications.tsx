/**
 * Rubrique « Applications » du menu Paramètres (bureau) : Grammaria en
 * arrière-plan et démarrage avec la session (#159), raccourci global (#160),
 * applications autorisées (#162). Tout est coupé par défaut.
 */
import { useEffect, useState } from "react";
import { messageErreur } from "../desktop/tauri";
import {
  type Application,
  detecterApplications,
  enregistrerReglagesIntegration,
  lireReglagesIntegration,
  type ReglagesIntegration,
  sousWayland,
  type Wayland,
} from "../services/integration";

import { imposer, useStrategies } from "./Impose";
import { CasesACocher } from "./ReglagesCorrection";
import { sectionTitle } from "./Sidebar";

/** ⌥⌘G sur Mac (#168). */
const RACCOURCI_PROPOSE = navigator.userAgent.includes("Mac")
  ? "Alt+Command+G"
  : "Ctrl+Shift+Space";

export function ReglagesApplications() {
  const [reglages, setReglages] = useState<ReglagesIntegration | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [applications, setApplications] = useState<Application[] | null>(null);
  const [filtre, setFiltre] = useState("");
  const [wayland, setWayland] = useState<Wayland | null>(null);
  const [brouillon, setBrouillon] = useState(RACCOURCI_PROPOSE);
  const strategies = useStrategies();

  useEffect(() => {
    sousWayland()
      .then((w) => setWayland(w || null))
      .catch(() => undefined);
    lireReglagesIntegration()
      .then((r) => {
        setReglages(r);
        if (r.raccourci) setBrouillon(r.raccourci);
      })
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
          imposer(
            {
              key: "arrierePlan",
              checked: reglages.arrierePlan,
              titre: "Rester en arrière-plan",
              aide: "Fermer la fenêtre garde Grammaria dans la zone de notification.",
            },
            strategies.demarrageSession || null,
          ),
          imposer(
            {
              key: "demarrageSession",
              checked: reglages.arrierePlan && reglages.demarrageSession,
              disabled: !reglages.arrierePlan,
              titre: "Démarrer avec la session",
              aide: "Grammaria se lance en arrière-plan à l'ouverture de la session.",
            },
            strategies.demarrageSession,
          ),
        ]}
        onChange={(key, valeur) => changer({ [key]: valeur })}
      />
      <h3 className={sectionTitle + " mt-6"}>Raccourci global</h3>
      {wayland ? (
        <div className="space-y-2 px-3 text-sm text-gray-600 dark:text-gray-400">
          <p>
            {wayland.hyprland
              ? "Sous Hyprland, ajoutez cette ligne à hyprland.conf, surlignez du texte puis pressez Ctrl+Shift+Espace : la bulle le corrige, Remplacer le recolle."
              : "Sous Wayland, liez cette commande à un raccourci personnalisé du bureau (Paramètres → Clavier), copiez du texte (Ctrl+C) puis pressez-le : Remplacer copie le texte corrigé, collez-le avec Ctrl+V."}
          </p>
          <code className="block select-all break-all rounded-xl bg-gray-100 dark:bg-gray-800 px-3 py-2 text-xs">
            {wayland.hyprland
              ? `bind = CTRL SHIFT, space, exec, ${wayland.commande}`
              : wayland.commande}
          </code>
          <p className="text-xs">
            {wayland.hyprland
              ? "Requis : wl-clipboard ; wtype pour recoller (sinon collez avec Ctrl+V). Seules les applications cochées ci-dessous répondent."
              : "Requis : wl-clipboard. La fenêtre active n'étant pas lisible, les applications autorisées ne s'appliquent pas : presser le raccourci vaut accord."}
          </p>
        </div>
      ) : (
        <>
          <CasesACocher
            cases={[
              {
                key: "raccourci",
                checked: reglages.raccourci !== null,
                titre: "Corriger la sélection par un raccourci",
                aide: "Dans une application autorisée : sélectionnez du texte, puis le raccourci.",
              },
            ]}
            onChange={(_, valeur) => changer({ raccourci: valeur ? brouillon : null })}
          />
          <form
            className="mt-2 flex gap-2 px-3"
            onSubmit={(e) => {
              e.preventDefault();
              changer({ raccourci: brouillon.trim() });
            }}
          >
            <input
              value={brouillon}
              onChange={(e) => setBrouillon(e.target.value)}
              aria-label="Touches du raccourci"
              className="flex-1 rounded-xl border border-gray-200 dark:border-gray-700 bg-transparent px-3 py-1.5 text-sm"
            />
            <button
              type="submit"
              className="rounded-xl border border-gray-200 dark:border-gray-700 px-3 text-sm"
            >
              Enregistrer
            </button>
          </form>
        </>
      )}

      <h3 className={sectionTitle + " mt-6"}>Applications autorisées</h3>
      {!wayland && reglages.raccourci === null && reglages.applications.length > 0 && (
        <p role="status" className="mb-2 text-sm text-amber-700 dark:text-amber-400">
          Activez le raccourci global ci-dessus : sélectionnez ensuite du texte dans une application
          cochée, puis pressez le raccourci pour ouvrir la correction.
        </p>
      )}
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
              .map((a) =>
                imposer(
                  {
                    key: a.id,
                    checked: reglages.applications.includes(a.id),
                    titre: a.nom,
                    aide: a.suggeree ? "Suggérée" : undefined,
                  },
                  // Imposée par la liste ; verrouillée : figée telle quelle.
                  strategies.applicationsAutorisees?.includes(a.id) ||
                    (strategies.applicationsVerrouillees
                      ? reglages.applications.includes(a.id)
                      : null),
                ),
              )}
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
