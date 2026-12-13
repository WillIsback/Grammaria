/**
 * Champ de saisie de la page (#163) : lecture du texte à corriger, puis
 * écriture du texte accepté par la bulle de Grammaria. Jamais un mot de passe,
 * un champ de paiement ou un code à usage unique.
 */
import { pageInterdite, type Rect } from "./messages";

type Saisie = HTMLInputElement | HTMLTextAreaElement;

export interface Lecture {
  el: HTMLElement;
  texte: string;
  rect: Rect;
  /** Texte brut lu, comparé avant d'écrire : le champ n'a pas changé entre-temps. */
  avant: string;
  debut: number;
  fin: number;
  /** contenteditable : plage remplacée. */
  plage?: Range;
}

const TYPES_TEXTE = new Set(["text", "search", "email", "url", "tel"]);
const AUTOCOMPLETE_SENSIBLE = /^(cc-.+|current-password|new-password|one-time-code)$/;
const EDITABLE = '[contenteditable=""],[contenteditable="true"],[contenteditable="plaintext-only"]';
const PROTEGE = "champ protégé (mot de passe, paiement ou code) : Grammaria ne le lit pas.";
const AUCUN = "Aucun champ de texte actif : cliquez dans le champ à corriger.";

const sensible = (el: Element) =>
  (el as HTMLInputElement).type === "password" ||
  (el.getAttribute("autocomplete") ?? "")
    .toLowerCase()
    .split(/\s+/)
    .some((mot) => AUTOCOMPLETE_SENSIBLE.test(mot));

/** Élément actif, y compris dans une racine fantôme ou un cadre de même origine. */
function elementActif(doc: Document) {
  let [el, x, y] = [doc.activeElement, 0, 0];
  for (;;) {
    const cadre = el?.localName === "iframe" ? (el as HTMLIFrameElement) : null;
    if (el?.shadowRoot?.activeElement) el = el.shadowRoot.activeElement;
    else if (cadre?.contentDocument?.activeElement) {
      const r = cadre.getBoundingClientRect();
      [el, x, y] = [cadre.contentDocument.activeElement, x + r.left, y + r.top];
    } else return { el, x, y };
  }
}

/** Position approximative du champ à l'écran, en pixels physiques. */
function position(doc: Document, el: Element, x: number, y: number): Rect {
  const vue = doc.defaultView;
  const r = el.getBoundingClientRect();
  const echelle = vue?.devicePixelRatio || 1;
  const barre = vue ? Math.max(0, vue.outerHeight - vue.innerHeight) : 0;
  return {
    x: Math.round(((vue?.screenX ?? 0) + x + r.left) * echelle),
    y: Math.round(((vue?.screenY ?? 0) + barre + y + r.top) * echelle),
    hauteur: Math.round(r.height * echelle),
  };
}

/** Texte du champ actif (sa sélection s'il y en a une), ou un avis à afficher. */
export function lireChamp(doc: Document): Lecture | { avis: string } {
  if (pageInterdite(doc.location?.href ?? "")) return { avis: PROTEGE };
  const { el, x, y } = elementActif(doc);
  const saisie = el?.localName === "input" || el?.localName === "textarea";
  const cible = (saisie ? el : el?.closest(EDITABLE)) as HTMLElement | null;
  if (!cible) return { avis: AUCUN };
  if (sensible(cible)) return { avis: PROTEGE };
  const rect = position(doc, cible, x, y);
  if (saisie) {
    const champ = cible as Saisie;
    if (champ.localName === "input" && !TYPES_TEXTE.has(champ.type)) return { avis: AUCUN };
    const [s, e] = [champ.selectionStart ?? 0, champ.selectionEnd ?? 0];
    const [debut, fin] = s < e ? [s, e] : [0, champ.value.length];
    const texte = champ.value.slice(debut, fin);
    return texte.trim()
      ? { el: champ, texte, rect, avant: texte, debut, fin }
      : { avis: "Le champ est vide." };
  }
  const selection = cible.ownerDocument.getSelection();
  const choisie =
    selection?.rangeCount && !selection.isCollapsed ? selection.getRangeAt(0).cloneRange() : null;
  const dedans = choisie && cible.contains(choisie.commonAncestorContainer);
  const plage = dedans ? choisie : cible.ownerDocument.createRange();
  if (!dedans) plage.selectNodeContents(cible);
  const texte = dedans ? String(selection) : (cible.innerText ?? cible.textContent ?? "");
  if (!texte.trim()) return { avis: "Le champ est vide." };
  return { el: cible, texte, rect, avant: plage.toString(), debut: 0, fin: 0, plage };
}

/** Insertion par l'éditeur du navigateur : l'annulation (Ctrl+Z) reste possible. */
function inserer(doc: Document, texte: string) {
  try {
    return typeof doc.execCommand === "function" && doc.execCommand("insertText", false, texte);
  } catch {
    return false;
  }
}

/** Remplace le texte lu par `texte` ; faux si le champ a changé entre-temps. */
export function ecrireChamp(lu: Lecture, texte: string): boolean {
  const { el, plage } = lu;
  const champ = el as Saisie;
  if ((plage ? plage.toString() : champ.value.slice(lu.debut, lu.fin)) !== lu.avant) return false;
  const doc = el.ownerDocument;
  el.focus();
  if (plage) {
    const selection = doc.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(plage);
  } else champ.setSelectionRange(lu.debut, lu.fin);
  if (inserer(doc, texte)) return true;
  if (plage) {
    plage.deleteContents();
    plage.insertNode(doc.createTextNode(texte));
  } else champ.setRangeText(texte, lu.debut, lu.fin, "end");
  el.dispatchEvent(new Event("input", { bubbles: true }));
  return true;
}
