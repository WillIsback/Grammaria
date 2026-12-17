/**
 * Rattachement d'une règle du moteur à sa notion (#86), selon la table de
 * grammaria-rc (`notions.data.ts`) : identifiant exact, motif le plus long
 * (`PREFIXE*`, `*SUFFIXE`), catégorie, sinon `AUTRE`. Même logique que le
 * moteur (`src/notions.rs`). Depuis #110, la notion vient du moteur
 * (`rule.notion`) ; la table sert encore aux libellés, à la migration v4 des
 * journaux 0.5 à 0.8 et aux détections sans notion.
 */
import { NOTIONS_TSV } from "./notions.data";

export const NOTION_AUTRE = "AUTRE";

const LIBELLES = new Map<string, string>();
const EXACTS = new Map<string, string>();
const CATEGORIES = new Map<string, string>();
const MOTIFS: [string, string][] = [];
for (const ligne of NOTIONS_TSV.split("\n")) {
  if (!ligne.trim() || ligne.startsWith("#")) continue;
  const [cle, valeur] = ligne.replace(/^= /, "").split("\t");
  if (ligne.startsWith("= ")) LIBELLES.set(cle, valeur);
  else if (cle.startsWith("cat:")) CATEGORIES.set(cle.slice(4), valeur);
  else if (cle.startsWith("*") || cle.endsWith("*")) MOTIFS.push([cle, valeur]);
  else EXACTS.set(cle, valeur);
}
MOTIFS.sort((a, b) => b[0].length - a[0].length);

const correspond = (motif: string, id: string) =>
  motif.startsWith("*") ? id.endsWith(motif.slice(1)) : id.startsWith(motif.slice(0, -1));

/** Notion d'une règle du moteur (identifiant sans numéro de sous-règle). */
export function notionDe(ruleId: string, categoryId = ""): string {
  const id = ruleId.replace(/\[\d+\]$/, "");
  return (
    EXACTS.get(id) ??
    MOTIFS.find(([m]) => correspond(m, id))?.[1] ??
    CATEGORIES.get(categoryId) ??
    NOTION_AUTRE
  );
}

/** Libellé d'une notion, ou null pour une clé qui n'en est pas une. */
export const libelleNotion = (notion: string): string | null => LIBELLES.get(notion) ?? null;
