// QA : décale l'horloge du serveur du nombre de millisecondes lu dans un fichier.
import { readFileSync } from "node:fs";
const Reelle = Date;
const decalage = () => Number(readFileSync(new URL("./offset", import.meta.url), "utf8")) || 0;
class Decalee extends Reelle {
  constructor(...args: unknown[]) {
    if (args.length === 0) super(Reelle.now() + decalage());
    // @ts-expect-error transmission telle quelle
    else super(...args);
  }
  static now() {
    return Reelle.now() + decalage();
  }
}
// @ts-expect-error remplacement global pour la QA
globalThis.Date = Decalee;
