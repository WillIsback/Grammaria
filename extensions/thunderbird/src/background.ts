/**
 * Arrière-plan Thunderbird (#164) : bouton « Corriger » de la fenêtre de rédaction
 * et raccourci. L'objet et le corps, hors citations et signature, partent vers
 * Grammaria par l'hôte natif de Firefox ; la bulle s'ouvre dans Grammaria, puis le
 * texte accepté est réinjecté dans le brouillon.
 */
import { lireCourriel, type Details } from "../../commun/courriel";
import { demander, MESSAGES, messageRefus } from "../../commun/messages";
import type { Evenement, Port } from "../../commun/messages";

type Onglet = { id?: number; type?: string };
declare const messenger: {
  runtime: { connectNative(hote: string): Port };
  compose: {
    getComposeDetails(onglet: number): Promise<Details>;
    setComposeDetails(onglet: number, details: Details): Promise<void>;
  };
  composeAction: { onClicked: Evenement<(onglet: Onglet) => void> };
  commands: { onCommand: Evenement<(commande: string, onglet?: Onglet) => void> };
  notifications: { create(options: { type: "basic"; title: string; message: string }): void };
};

const avertir = (message: string) =>
  messenger.notifications.create({ type: "basic", title: "Grammaria", message });
const connecter = (hote: string) => messenger.runtime.connectNative(hote);
const CHAMPS = ["subject", "body", "plainTextBody"] as const;

async function corriger(onglet?: Onglet) {
  const id = onglet?.id;
  if (id === undefined || onglet?.type !== "messageCompose") return;
  const details = await messenger.compose.getComposeDetails(id);
  const courriel = lireCourriel(details);
  if (!courriel.texte.trim()) return avertir(MESSAGES.vide);
  const demande = { type: "corriger" as const, texte: courriel.texte, application: "thunderbird" };
  const reponse = await demander(connecter, demande);
  if (reponse.type === "refus") return avertir(messageRefus(reponse));
  if (reponse.type !== "remplacer") return;
  // Brouillon modifié pendant la correction : rien n'est remplacé.
  const actuel = await messenger.compose.getComposeDetails(id);
  if (CHAMPS.some((champ) => actuel[champ] !== details[champ])) return avertir(MESSAGES.change);
  await messenger.compose.setComposeDetails(id, courriel.ecrire(reponse.texte));
}

messenger.composeAction.onClicked.addListener((onglet) => void corriger(onglet));
messenger.commands.onCommand.addListener((commande, onglet) => {
  if (commande === "corriger") void corriger(onglet);
});
