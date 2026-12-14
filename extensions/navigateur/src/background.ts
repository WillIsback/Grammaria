/**
 * Arrière-plan (#163) : menu « Corriger avec Grammaria » et raccourci. Envoie le
 * champ lu à Grammaria par la messagerie native (la bulle s'ouvre dans Grammaria),
 * puis fait écrire le texte accepté.
 */
import { api, type Onglet } from "./api";
import { application, demander, messageRefus, type Demande } from "../../commun/messages";

const MENU = { id: "grammaria-corriger", title: "Corriger avec Grammaria", contexts: ["editable"] };
const connecter = (hote: string) => api.runtime.connectNative(hote);

async function corriger(onglet?: Onglet, frameId = 0) {
  const id = onglet?.id;
  if (id === undefined) return;
  const envoyer = (message: object) => api.tabs.sendMessage(id, message, { frameId });
  // Page du navigateur ou d'un magasin : l'injection est refusée, rien n'est lu.
  const target = { tabId: id, frameIds: [frameId] };
  const injection = api.scripting.executeScript({ target, files: ["content.js"] });
  if ((await injection.catch(() => null)) === null) return;
  const lu = (await envoyer({ type: "lire" })) as Omit<Demande, "type" | "application"> | null;
  if (!lu) return;
  const marques = (navigator as { userAgentData?: { brands: { brand: string }[] } }).userAgentData;
  const nom = application(navigator.userAgent, marques?.brands.map((m) => m.brand) ?? []);
  const reponse = await demander(connecter, { type: "corriger", ...lu, application: nom });
  if (reponse.type === "remplacer") await envoyer({ type: "ecrire", texte: reponse.texte });
  else if (reponse.type === "refus") await envoyer({ type: "avis", texte: messageRefus(reponse) });
}

api.runtime.onInstalled.addListener(() => api.contextMenus.create(MENU));
api.contextMenus.onClicked.addListener((info, onglet) => void corriger(onglet, info.frameId));
api.commands.onCommand.addListener((commande, onglet) => {
  if (commande === "corriger") void corriger(onglet);
});
