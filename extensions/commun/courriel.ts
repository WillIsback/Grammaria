/**
 * Texte d'un courriel à corriger (Thunderbird #164, Outlook #173) : l'objet puis le
 * corps, sans citations ni signature. Une table de positions relie le texte envoyé
 * aux morceaux d'origine (nœuds de texte HTML ou lignes) : le texte accepté y est
 * réinjecté mot à mot, et la mise en forme autour (gras, liens) reste en place.
 */
export type Details = {
  subject?: string;
  isPlainText?: boolean;
  body?: string;
  plainTextBody?: string;
};
export type Courriel = { texte: string; ecrire(corrige: string): Details };

/** Un nœud de texte, ou une ligne de texte brut : `data` se lit et s'écrit. */
type Morceau = { data: string };
type Position = { debut: number; fin: number; morceau: Morceau };

/** Citations, attribution de la citation et signature : jamais lues. */
const EXCLUS = "blockquote, .moz-cite-prefix, .moz-signature, style, script";
const BLOCS = /^(ADDRESS|BR|DIV|H[1-6]|HR|LI|OL|P|PRE|TABLE|TD|TH|TR|UL)$/;

export function lireCourriel(details: Details): Courriel {
  const objet = details.subject ? { data: details.subject } : null;
  const morceaux: (Morceau | null)[] = objet ? [objet, null] : [];
  let recomposer: () => Details;
  if (details.isPlainText) {
    const lignes = (details.plainTextBody ?? "").split("\n").map((data) => ({ data }));
    const signature = lignes.findIndex((l) => l.data === "-- ") >>> 0; // -1 : aucune
    const lue = (l: Morceau, i: number) =>
      i < signature && !l.data.startsWith(">") && l.data.trim();
    morceaux.push(...lignes.map((l, i) => (lue(l, i) ? l : null)));
    recomposer = () => ({ plainTextBody: lignes.map((l) => l.data).join("\n") });
  } else {
    const doc = new DOMParser().parseFromString(details.body ?? "", "text/html");
    const parcourir = (noeud: Node) => {
      for (const enfant of noeud.childNodes) {
        if (enfant instanceof Text) {
          if (enfant.data.trim() || !enfant.data.includes("\n")) morceaux.push(enfant);
        } else if (enfant instanceof Element) {
          const [exclu, bloc] = [enfant.matches(EXCLUS), BLOCS.test(enfant.tagName)];
          if (exclu || bloc) morceaux.push(null);
          if (!exclu) parcourir(enfant);
          if (bloc) morceaux.push(null);
        }
      }
    };
    parcourir(doc.body);
    const doctype = doc.doctype ? "<!DOCTYPE html>" : "";
    recomposer = () => ({ body: doctype + doc.documentElement.outerHTML });
  }

  // Table des positions : une rupture (`null`) devient un seul saut de ligne.
  const table: Position[] = [];
  let [texte, rupture] = ["", false];
  for (const morceau of morceaux) {
    rupture ||= !morceau;
    if (!morceau?.data) continue;
    if (rupture && texte) texte += "\n";
    rupture = false;
    table.push({ debut: texte.length, fin: texte.length + morceau.data.length, morceau });
    texte += morceau.data;
  }

  return {
    texte,
    ecrire(corrige) {
      for (const [debut, fin, remplacement] of differences(texte, corrige).reverse())
        remplacer(table, debut, fin, remplacement);
      return { ...(objet && { subject: objet.data }), ...recomposer() };
    },
  };
}

/** Remplace [debut, fin[ du texte d'origine : dans le premier morceau touché. */
function remplacer(table: Position[], debut: number, fin: number, remplacement: string) {
  const touches = table.filter((p) =>
    debut === fin ? p.debut <= debut && debut <= p.fin : p.debut < fin && debut < p.fin,
  );
  const cible = touches[0] ?? table.filter((p) => p.debut <= debut).at(-1) ?? table[0];
  if (!cible) return;
  if (!touches.length) touches.push(cible);
  for (const p of touches.reverse()) {
    const [a, b] = [Math.max(debut, p.debut) - p.debut, Math.min(fin, p.fin) - p.debut];
    const ajout = p === cible ? remplacement : "";
    p.morceau.data = p.morceau.data.slice(0, a) + ajout + p.morceau.data.slice(Math.max(a, b));
  }
}

const mots = (texte: string) => texte.match(/[\p{L}\p{N}]+|\s+|[^\p{L}\p{N}\s]/gu) ?? [];

/**
 * Différences mot à mot (Myers) : [début, fin[ dans `avant`, texte de remplacement.
 * Au-delà de 500 retouches, un seul remplacement de la partie changée.
 */
export function differences(avant: string, apres: string): [number, number, string][] {
  const [a, b] = [mots(avant), mots(apres)];
  const v = new Map([[1, 0]]);
  const traces: Map<number, number>[] = [];
  const precedent = (k: number, d: number, w: Map<number, number>) =>
    k === -d || (k !== d && w.get(k - 1)! < w.get(k + 1)!) ? k + 1 : k - 1;
  fini: for (let d = 0; d <= Math.min(a.length + b.length, 500); d++) {
    traces.push(new Map(v));
    for (let k = -d; k <= d; k += 2) {
      let x = precedent(k, d, v) === k + 1 ? v.get(k + 1)! : v.get(k - 1)! + 1;
      while (x < a.length && x - k < b.length && a[x] === b[x - k]) x++;
      v.set(k, x);
      if (x >= a.length && x - k >= b.length) break fini;
    }
    if (d === 500) traces.length = 0;
  }
  // Remontée : paires de mots égaux, de la fin vers le début.
  const egaux: [number, number][] = [];
  let [x, y] = [a.length, b.length];
  for (let d = traces.length - 1; d >= 0; d--) {
    const k = precedent(x - y, d, traces[d]);
    const px = traces[d].get(k)!;
    while (x > px && y > px - k) egaux.push([--x, --y]);
    [x, y] = [px, px - k];
  }
  const debuts = (m: string[], n = 0) => [0, ...m.map((s) => (n += s.length))];
  const [da, db] = [debuts(a), debuts(b)];
  const sortie: [number, number, string][] = [];
  let [ia, ib] = [0, 0];
  for (const [ea, eb] of [...egaux.reverse(), [a.length, b.length]]) {
    if (ea > ia || eb > ib) sortie.push([da[ia], da[ea], apres.slice(db[ib], db[eb])]);
    [ia, ib] = [ea + 1, eb + 1];
  }
  return sortie;
}
