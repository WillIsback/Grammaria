/**
 * Protocole de la messagerie native, commun aux extensions (navigateur #163,
 * Thunderbird #164), voir `src-tauri/src/natif.rs`.
 */
export const HOTE = "fr.willisback.grammaria";
export const TAILLE_MAX = 64 * 1024;

export type Rect = { x: number; y: number; hauteur: number };
export type Demande = { type: "corriger"; texte: string; rect?: Rect; application: string };

/** `absente` : l'hôte natif n'a pas pu être lancé (côté extension seulement). */
export type Motif = "arretee" | "non_autorisee" | "trop_long" | "invalide" | "vide" | "absente";

export type Reponse =
  | { type: "remplacer"; texte: string }
  | { type: "annule" }
  | { type: "refus"; motif: Motif; application?: string };

/** Refus de Grammaria (par motif) et avis de l'extension. */
export const MESSAGES = {
  arretee: "Grammaria n'est pas lancée : ouvrez-la, puis réessayez.",
  non_autorisee: "n'est pas autorisé dans Grammaria (Paramètres, Applications).",
  trop_long: "Texte trop long pour Grammaria (64 Kio au plus) : sélectionnez-en une partie.",
  invalide: "Demande refusée par Grammaria.",
  vide: "Le champ est vide.",
  absente: "Grammaria est introuvable : installez-la, ou lancez-la une fois.",
  protege: "champ protégé (mot de passe, paiement ou code) : Grammaria ne le lit pas.",
  aucun: "Aucun champ de texte actif : cliquez dans le champ à corriger.",
  change: "le champ ou le courriel a changé pendant la correction : rien n'est remplacé.",
};

export function messageRefus({ motif, application: nom }: Extract<Reponse, { type: "refus" }>) {
  const message = MESSAGES[motif] ?? MESSAGES.invalide;
  return motif === "non_autorisee" ? `${nom ?? "Ce navigateur"} ${message}` : message;
}

/** Pages où rien n'est lu : celles du navigateur et des magasins d'extensions. */
const INTERDITES =
  /^((about|chrome|edge|brave|opera|vivaldi|moz-extension|chrome-extension|view-source):|https:\/\/(addons\.mozilla\.org|chromewebstore\.google\.com|chrome\.google\.com\/webstore|microsoftedge\.microsoft\.com\/addons)\/)/;
export const pageInterdite = (url: string) => INTERDITES.test(url);

const MARQUES = {
  "Microsoft Edge": "msedge",
  Brave: "brave",
  Opera: "opera",
  "Google Chrome": "chrome",
};

/** Application annoncée à Grammaria (clés de `NAVIGATEURS` dans natif.rs). */
export function application(ua: string, marques: string[]): string {
  const moteur = ["Thunderbird", "Firefox", "Vivaldi"].find((m) => ua.includes(`${m}/`));
  if (moteur) return moteur.toLowerCase();
  return Object.entries(MARQUES).find(([marque]) => marques.includes(marque))?.[1] ?? "chromium";
}

/** Demande trop longue pour l'hôte : elle n'est pas envoyée. */
export const tropLongue = (demande: Demande) =>
  new TextEncoder().encode(JSON.stringify(demande)).length > TAILLE_MAX;

export type Evenement<F> = { addListener(rappel: F): void };
export type Port = {
  postMessage(message: unknown): void;
  disconnect(): void;
  onMessage: Evenement<(reponse: Reponse) => void>;
  onDisconnect: Evenement<() => void>;
};

/** Envoie une demande à Grammaria par l'hôte natif ; `absente` s'il ne se lance pas. */
export function demander(connecter: (hote: string) => Port, demande: Demande): Promise<Reponse> {
  if (tropLongue(demande)) return Promise.resolve({ type: "refus", motif: "trop_long" });
  const absente: Reponse = { type: "refus", motif: "absente" };
  return new Promise((resoudre) => {
    try {
      const port = connecter(HOTE);
      port.onMessage.addListener((reponse) => {
        resoudre(reponse);
        port.disconnect();
      });
      port.onDisconnect.addListener(() => resoudre(absente));
      port.postMessage(demande);
    } catch {
      resoudre(absente);
    }
  });
}
