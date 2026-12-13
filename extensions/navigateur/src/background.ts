/**
 * Arrière-plan (#163) : menu « Corriger avec Grammaria » et raccourci. Lit le
 * champ, l'envoie à Grammaria par la messagerie native (la bulle s'ouvre dans
 * Grammaria), puis écrit le texte accepté. Aucune interface ici.
 */
import { api, type Onglet } from "./api";
import {
  application,
  HOTE,
  messageRefus,
  type Demande,
  type Rect,
  type Reponse,
  tropLongue,
} from "./messages";

const MENU = "grammaria-corriger";

function demander(demande: Demande): Promise<Reponse> {
  if (tropLongue(demande)) return Promise.resolve({ type: "refus", motif: "trop_long" });
  return new Promise((resoudre) => {
    try {
      const port = api.runtime.connectNative(HOTE);
      port.onMessage.addListener((reponse) => {
        resoudre(reponse);
        port.disconnect();
      });
      port.onDisconnect.addListener(() => resoudre({ type: "refus", motif: "absente" }));
      port.postMessage(demande);
    } catch {
      resoudre({ type: "refus", motif: "absente" });
    }
  });
}

async function corriger(onglet?: Onglet, frameId = 0) {
  if (onglet?.id === undefined) return;
  const id = onglet.id;
  const envoyer = (message: object) => api.tabs.sendMessage(id, message, { frameId });
  try {
    // Page du navigateur ou d'un magasin : l'injection est refusée, rien n'est lu.
    await api.scripting.executeScript({
      target: { tabId: id, frameIds: [frameId] },
      files: ["content.js"],
    });
  } catch {
    return;
  }
  const lu = (await envoyer({ type: "lire" })) as { texte: string; rect: Rect } | null;
  if (!lu) return;
  const marques = (navigator as { userAgentData?: { brands: { brand: string }[] } }).userAgentData;
  const reponse = await demander({
    type: "corriger",
    texte: lu.texte,
    rect: lu.rect,
    application: application(navigator.userAgent, marques?.brands.map((m) => m.brand) ?? []),
  });
  if (reponse.type === "remplacer") await envoyer({ type: "ecrire", texte: reponse.texte });
  else if (reponse.type === "refus") await envoyer({ type: "avis", texte: messageRefus(reponse) });
}

api.runtime.onInstalled.addListener(() =>
  api.contextMenus.create({ id: MENU, title: "Corriger avec Grammaria", contexts: ["editable"] }),
);
api.contextMenus.onClicked.addListener((info, onglet) => void corriger(onglet, info.frameId));
api.commands.onCommand.addListener((commande, onglet) => {
  if (commande === "corriger") void corriger(onglet);
});
