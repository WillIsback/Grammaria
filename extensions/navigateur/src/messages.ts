/**
 * Protocole de la messagerie native (#163), partagé avec Thunderbird (#164) :
 * `{type:"corriger", texte, rect, application}` vers Grammaria, qui répond
 * `remplacer`, `annule` ou `refus` (voir `src-tauri/src/natif.rs`).
 */
export const HOTE = "fr.willisback.grammaria";
/** Taille maximale d'un message, en octets de JSON. */
export const TAILLE_MAX = 64 * 1024;

export interface Rect {
  x: number;
  y: number;
  hauteur: number;
}

export interface Demande {
  type: "corriger";
  texte: string;
  rect?: Rect;
  application: string;
}

/** `absente` : l'hôte natif n'a pas pu être lancé (côté extension seulement). */
export type Motif = "arretee" | "non_autorisee" | "trop_long" | "invalide" | "vide" | "absente";

export type Reponse =
  | { type: "remplacer"; texte: string }
  | { type: "annule" }
  | { type: "refus"; motif: Motif; application?: string };

const MESSAGES: Record<Motif, string> = {
  arretee: "Grammaria n'est pas lancée : ouvrez-la, puis réessayez.",
  non_autorisee: "n'est pas autorisé dans Grammaria (Paramètres, Applications).",
  trop_long: "Texte trop long pour Grammaria (64 Kio au plus) : sélectionnez-en une partie.",
  invalide: "Demande refusée par Grammaria.",
  vide: "Le champ est vide.",
  absente: "Grammaria est introuvable : installez-la, ou lancez-la une fois.",
};

export function messageRefus(reponse: Extract<Reponse, { type: "refus" }>): string {
  const message = MESSAGES[reponse.motif] ?? MESSAGES.invalide;
  return reponse.motif === "non_autorisee"
    ? `${reponse.application ?? "Ce navigateur"} ${message}`
    : message;
}

/** Pages où rien n'est lu : celles du navigateur et des magasins d'extensions. */
export const pageInterdite = (url: string) =>
  /^(about|chrome|edge|brave|opera|vivaldi|moz-extension|chrome-extension|view-source):/.test(
    url,
  ) ||
  /^https:\/\/(addons\.mozilla\.org|chromewebstore\.google\.com|chrome\.google\.com\/webstore|microsoftedge\.microsoft\.com\/addons)\//.test(
    url,
  );

/** Application annoncée à Grammaria (clés de `NAVIGATEURS` dans natif.rs). */
export function application(ua: string, marques: string[]): string {
  if (/Thunderbird\//.test(ua)) return "thunderbird";
  if (/Firefox\//.test(ua)) return "firefox";
  if (/Vivaldi\//.test(ua)) return "vivaldi";
  const connues: [string, string][] = [
    ["Microsoft Edge", "msedge"],
    ["Brave", "brave"],
    ["Opera", "opera"],
    ["Google Chrome", "chrome"],
  ];
  return connues.find(([marque]) => marques.includes(marque))?.[1] ?? "chromium";
}

/** Demande trop longue pour l'hôte : elle n'est pas envoyée. */
export const tropLongue = (demande: Demande) =>
  new TextEncoder().encode(JSON.stringify(demande)).length > TAILLE_MAX;
