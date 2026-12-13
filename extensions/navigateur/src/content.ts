/**
 * Script injecté dans le cadre du champ, à la demande seulement (#163) : lit
 * le champ actif, écrit le texte accepté, affiche les avis. N'envoie rien
 * lui-même : seul le script d'arrière-plan parle à Grammaria.
 */
import { api } from "./api";
import { ecrireChamp, lireChamp, type Lecture } from "./champ";

function afficherAvis(texte: string) {
  const hote = document.createElement("grammaria-avis");
  const boite = document.createElement("div");
  boite.setAttribute("role", "status");
  boite.textContent = `Grammaria : ${texte}`;
  boite.style.cssText =
    "position:fixed;z-index:2147483647;right:16px;bottom:16px;max-width:380px;padding:10px 14px;" +
    "border-radius:8px;background:#1e3a5f;color:#fff;font:14px/1.4 system-ui,sans-serif;" +
    "box-shadow:0 4px 16px rgba(0,0,0,.25)";
  hote.attachShadow({ mode: "closed" }).append(boite);
  document.documentElement.append(hote);
  setTimeout(() => hote.remove(), 6000);
}

const global = globalThis as { grammariaPret?: boolean };
if (!global.grammariaPret) {
  global.grammariaPret = true;
  let lu: Lecture | null = null;
  api.runtime.onMessage.addListener((message, _, repondre) => {
    if (message.type === "lire") {
      const lecture = lireChamp(document);
      lu = "avis" in lecture ? null : lecture;
      if ("avis" in lecture) afficherAvis(lecture.avis);
      repondre(lu && { texte: lu.texte, rect: lu.rect });
    } else if (message.type === "ecrire" && lu) {
      if (!ecrireChamp(lu, message.texte ?? ""))
        afficherAvis("le champ a changé pendant la correction : rien n'est remplacé.");
      lu = null;
    } else if (message.type === "avis") afficherAvis(message.texte ?? "");
  });
}
