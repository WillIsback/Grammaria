/**
 * Intégration aux applications (epic #158), application de bureau seulement :
 * réglages lus et enregistrés par Rust (`src-tauri/src/integration.rs`).
 */
import { apiTauri } from "../desktop/tauri";

export interface ReglagesIntegration {
  arrierePlan: boolean;
  demarrageSession: boolean;
  /** Applications où le raccourci répond (identifiants de `applications.rs`). */
  applications: string[];
  /** Raccourci global (ex. « Ctrl+Shift+Space ») ; null : coupé. */
  raccourci: string | null;
}

/** Ce que le raccourci a trouvé, lu par la bulle. */
export type Selection =
  | { etat: "texte"; texte: string }
  | { etat: "vide" }
  | { etat: "refusee"; application: string }
  | { etat: "permission" };

/** Application installée, détectée par Rust. */
export interface Application {
  id: string;
  nom: string;
  /** Firefox, Thunderbird, Notepad++ : mises en avant. */
  suggeree: boolean;
}

function invoke<T>(commande: string, args?: Record<string, unknown>): Promise<T> {
  const api = apiTauri();
  if (!api) return Promise.reject(new Error("Application de bureau requise."));
  return api.invoke<T>(commande, args);
}

export const lireReglagesIntegration = () => invoke<ReglagesIntegration>("integration_reglages");

export const enregistrerReglagesIntegration = (reglages: ReglagesIntegration) =>
  invoke<ReglagesIntegration>("integration_enregistrer", { reglages });

export const detecterApplications = () => invoke<Application[]>("integration_applications");

/** Vrai sous Wayland : le raccourci global n'y est pas disponible. */
export const sousWayland = () => invoke<boolean>("integration_wayland");

/** Bulle : la sélection capturée par le raccourci. */
export const lireSelection = () => invoke<Selection | null>("integration_selection");

/** Bulle : recolle `texte` à la place de la sélection, puis ferme la bulle. */
export const remplacerSelection = (texte: string) =>
  invoke<void>("integration_remplacer", { texte });

/** Bulle : ferme sans rien changer. */
export const fermerBulle = () => invoke<void>("integration_fermer");

/** Bulle : hauteur ajustée à son contenu (bornée côté Rust). */
export const ajusterBulle = (hauteur: number) => invoke<void>("integration_ajuster", { hauteur });
