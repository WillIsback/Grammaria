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
}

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
