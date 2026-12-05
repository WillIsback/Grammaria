/**
 * Fiches de règles au format « remplacez par X, car Y ».
 *
 * Les confusions les plus courantes (homophones, terminaisons -er/-é et
 * -rai/-rais) sont
 * reconnues directement dans le diff, sans dépendre de LanguageTool : la clé
 * est donc stable quel que soit le moteur.
 *
 * Les règles du moteur les plus fréquentes ont aussi leur fiche, sous
 * l'identifiant de la règle (issue #74) : elle donne le titre et l'astuce
 * affichés à la place du libellé technique du moteur.
 */

export interface Fiche {
  titre: string;
  astuce: string;
}

/**
 * Nom lisible d'une règle sans fiche : son libellé fixe (description de la règle
 * du moteur), sinon sa catégorie, sinon la clé de la règle. Jamais le message du
 * correcteur, qui peut citer les mots du texte.
 */
export function libelleSansFiche(
  ruleKey: string,
  faute?: { label?: string | null; categoryName?: string | null } | null,
): string {
  return faute?.label || faute?.categoryName || ruleKey;
}

export const FICHES: Record<string, Fiche> = {
  "PAIRE:a/à": {
    titre: "a / à",
    astuce:
      "Remplacez par « avait ». Si la phrase reste correcte, écrivez « a », car c'est le verbe avoir ; sinon écrivez « à », la préposition.",
  },
  "PAIRE:ou/où": {
    titre: "ou / où",
    astuce:
      "Remplacez par « ou bien ». Si la phrase reste correcte, écrivez « ou », car il exprime un choix ; sinon écrivez « où », qui indique un lieu ou un moment.",
  },
  "PAIRE:et/est": {
    titre: "et / est",
    astuce:
      "Remplacez par « était ». Si la phrase reste correcte, écrivez « est », car c'est le verbe être ; sinon écrivez « et », qui relie deux éléments.",
  },
  "PAIRE:on/ont": {
    titre: "on / ont",
    astuce:
      "Remplacez par « avaient ». Si la phrase reste correcte, écrivez « ont », car c'est le verbe avoir ; sinon écrivez « on », le pronom, remplaçable par « il ».",
  },
  "PAIRE:son/sont": {
    titre: "son / sont",
    astuce:
      "Remplacez par « étaient ». Si la phrase reste correcte, écrivez « sont », car c'est le verbe être ; sinon écrivez « son », le possessif, remplaçable par « mon ».",
  },
  "PAIRE:ces/ses": {
    titre: "ces / ses",
    astuce:
      "Mettez le groupe au singulier. Si vous obtenez « son » ou « sa », écrivez « ses », car c'est un possessif ; si vous obtenez « ce » ou « cette », écrivez « ces ».",
  },
  "PAIRE:ce/se": {
    titre: "ce / se",
    astuce:
      "Remplacez par « me » en changeant le sujet en « je ». Si la phrase reste correcte, écrivez « se », car c'est un pronom placé devant un verbe ; sinon écrivez « ce ».",
  },
  "PAIRE:c'est/s'est": {
    titre: "c'est / s'est",
    astuce:
      "Remplacez par « cela est ». Si la phrase reste correcte, écrivez « c'est » ; sinon écrivez « s'est », car il s'agit d'un verbe pronominal (« il s'est levé », « je me suis levé »).",
  },
  "PAIRE:la/là": {
    titre: "la / là",
    astuce:
      "Remplacez par « là-bas ». Si la phrase reste correcte, écrivez « là », car il indique un lieu ; sinon écrivez « la », l'article ou le pronom.",
  },
  "PAIRE:sa/ça": {
    titre: "sa / ça",
    astuce:
      "Remplacez par « cela ». Si la phrase reste correcte, écrivez « ça » ; sinon écrivez « sa », car c'est un possessif, remplaçable par « ma ».",
  },
  "PAIRE:peu/peut/peux": {
    titre: "peu / peut / peux",
    astuce:
      "Remplacez par « pouvait ». Si la phrase reste correcte, c'est le verbe pouvoir : « peut » avec il ou elle, « peux » avec je ou tu. Sinon écrivez « peu », le contraire de « beaucoup ».",
  },
  // Issue #71. Au singulier seulement : « quelle → quelles » reste un accord.
  "PAIRE:quelle/qu'elle": {
    titre: "quelle / qu'elle",
    astuce:
      "Remplacez par « qu'il ». Si la phrase reste correcte, écrivez « qu'elle », car c'est « que » suivi de « elle » ; sinon écrivez « quelle », qui accompagne un nom ou une question.",
  },
  "PAIRE:quand/quant/qu'en": {
    titre: "quand / quant / qu'en",
    astuce:
      "Remplacez par « lorsque » : si la phrase reste correcte, écrivez « quand ». Devant « à » ou « au », au sens de « pour ce qui est de », écrivez « quant ». Sinon, c'est « que » suivi de « en » : « qu'en ».",
  },
  "PAIRE:ni/n'y": {
    titre: "ni / n'y",
    astuce:
      "« Ni » sert à énumérer dans une négation : ni le devis ni la facture. Dans tous les autres cas, écrivez « n'y », « ne » suivi de « y » : il n'y a pas, je n'y vais pas.",
  },
  "PAIRE:si/s'y": {
    titre: "si / s'y",
    astuce:
      "Passez la phrase à « je » : si le mot devient « m'y » (elle s'y rend → je m'y rends), écrivez « s'y » ; sinon écrivez « si ».",
  },
  // Issue #72. « met → mets » et « prêt → prête » restent des accords.
  "PAIRE:mais/mes/met": {
    titre: "mais / mes / met",
    astuce:
      "Remplacez par « cependant » : si la phrase reste correcte, écrivez « mais ». Mettez au singulier : si « mon » ou « ma » convient, écrivez « mes ». Remplacez par « mettait » : si la phrase reste correcte, écrivez « met ».",
  },
  "PAIRE:près/prêt": {
    titre: "près / prêt",
    astuce:
      "Mettez au féminin : si « prête » convient, écrivez « prêt », qui veut dire disposé ou préparé (prêt à partir) ; sinon écrivez « près », qui indique la proximité et ne change jamais (près de la gare).",
  },
  "PAIRE:leur/leurs": {
    titre: "leur / leurs",
    astuce:
      "Devant un verbe, remplacez par « lui » : si la phrase reste correcte, écrivez « leur », sans -s (je leur écris). Devant un nom, écrivez « leurs » s'il y a plusieurs choses (leurs dossiers), « leur » s'il n'y en a qu'une (leur voiture).",
  },
  "TERMINAISON:er/é": {
    titre: "Terminaison -er, -é ou -ez",
    astuce:
      "Remplacez le verbe par « vendre » ou « vendu ». Si « vendre » convient, écrivez -er, car c'est un infinitif ; si « vendu » convient, écrivez -é, car c'est un participe passé. La terminaison -ez est réservée au sujet « vous ».",
  },
  // Issue #73. Pas de suivi des emplois corrects : critère des quatorze jours.
  "TERMINAISON:rai/rais": {
    titre: "Futur ou conditionnel : -rai / -rais",
    astuce:
      "Remplacez « je » par « nous » : si vous entendez « -rons », écrivez « -rai », le futur ; si vous entendez « -rions », écrivez « -rais », le conditionnel.",
  },
  "NOM_VERBE:ail/aille": {
    titre: "Nom ou verbe : travail / travaille",
    astuce:
      "Mettez « un » ou « le » devant le mot. Si la phrase reste correcte, écrivez le nom en -ail, -eil ou -euil (« un travail », « un conseil »), car c'est une chose ; sinon écrivez le verbe, qui double le l : « je travaille », « ils travaillent », « j'ai travaillé ».",
  },

  // Règles du moteur (issue #74), choisies sur le corpus de test.
  ACCORD_R_PERS_VERBE: {
    titre: "Accord du verbe avec je, tu, il…",
    astuce:
      "Regardez le pronom juste avant le verbe : « tu » appelle un -s, « ils » ou « elles » un -nt ; « il », « elle », « on » ou « ça » n'en prennent pas.",
  },
  D_N: {
    titre: "Accord du nom avec son déterminant",
    astuce:
      "Regardez le petit mot devant le nom : « les », « des », « ces », « plusieurs » demandent un nom au pluriel.",
  },
  AGREEMENT_POSTPONED_ADJ: {
    titre: "Accord de l'adjectif après le nom",
    astuce: "L'adjectif prend le genre et le nombre du nom qu'il suit : une mise à jour gratuite.",
  },
  ACCORD_SUJET_VERBE: {
    titre: "Accord du verbe avec son sujet",
    astuce: "Remplacez le sujet par « il » ou « ils » : le verbe s'accorde comme avec ce pronom.",
  },
  QUE_AVOIR: {
    titre: "Participe passé avec avoir, après « que »",
    astuce:
      "Avec avoir, le participe s'accorde avec « que » quand celui-ci est placé avant : les documents que vous avez envoyés.",
  },
  P_V_PAS: {
    titre: "« Ne » oublié dans une négation",
    astuce:
      "À l'écrit, une négation a deux mots : « ne… pas ». Devant une voyelle, « ne » devient « n' ».",
  },
  ETRE_VPPA_OU_ADJ: {
    titre: "Participe passé avec être",
    astuce: "Avec être, le participe s'accorde avec le sujet : la salle est réservée.",
  },
  PRONSUJ_NONVERBE: {
    titre: "Nom écrit à la place du verbe",
    astuce:
      "Remplacez par « je vous envoyais ». Si la phrase reste correcte, écrivez le verbe, « envoie », et non le nom, « envoi ».",
  },
  AGREEMENT_TOUT_LE: {
    titre: "Accord de « tout » devant le, la, les",
    astuce:
      "« Tout » prend le genre et le nombre du nom qui suit : tout le monde, toute l'équipe, tous les dossiers.",
  },
};

/** Fiche de la règle `ruleKey`, ou null. Seules les clés propres de `FICHES` comptent. */
export function ficheDe(ruleKey: string): Fiche | null {
  return Object.hasOwn(FICHES, ruleKey) ? FICHES[ruleKey] : null;
}

/** Préfixe des clés des fiches de type paire (confusions de mots : a / à, on / ont…). */
export const PREFIXE_PAIRE = "PAIRE:";

/** Formes de chaque paire, lues dans les clés des fiches : « PAIRE:a/à » → a, à. */
const GROUPES: string[][] = Object.keys(FICHES)
  .filter((cle) => cle.startsWith(PREFIXE_PAIRE))
  .map((cle) => cle.slice(PREFIXE_PAIRE.length).split("/"));

const TERMINAISONS = ["ées", "ée", "és", "er", "ez", "é"];

function normaliser(mot: string): string {
  return mot.trim().toLowerCase().replace(/’/g, "'");
}

function decouper(mot: string): { radical: string; terminaison: string } | null {
  for (const terminaison of TERMINAISONS) {
    if (mot.endsWith(terminaison) && mot.length - terminaison.length >= 2) {
      return { radical: mot.slice(0, -terminaison.length), terminaison };
    }
  }
  return null;
}

/** Clé de la fiche de type paire dont `mot` est l'une des formes ; null sinon. */
export function paireDuMot(mot: string): string | null {
  const m = normaliser(mot);
  const groupe = GROUPES.find((g) => g.includes(m));
  return groupe ? `${PREFIXE_PAIRE}${groupe.join("/")}` : null;
}

/** Noms en -ail, -eil, -euil dont le verbe double le l : travail / travaille. */
const NOM_EN_IL = /^[\p{L}]{2,}(ail|eil|euil|ueil)$/u;
const FINALES_VERBE = new Set(["e", "es", "ent", "er", "é", "és", "ée", "ées", "ez", "ons"]);
/** Adjectifs dont le féminin double aussi le l : « pareil → pareille » est un accord. */
const ADJECTIFS_EN_IL = new Set(["pareil", "nonpareil", "vermeil", "vieil"]);

/** Vrai si l'un des mots est le nom et l'autre le verbe : « travail / travaillent ». */
function nomOuVerbe(a: string, b: string): boolean {
  const verifier = (nom: string, verbe: string) =>
    NOM_EN_IL.test(nom) &&
    !ADJECTIFS_EN_IL.has(nom) &&
    verbe.startsWith(`${nom}l`) &&
    FINALES_VERBE.has(verbe.slice(nom.length + 1));
  return verifier(a, b) || verifier(b, a);
}

/** Verbe en -rai ou -rais, radical d'une lettre au moins : « irai », « voudrais ». */
const FUTUR_OU_CONDITIONNEL = /^(\p{L}+)rais?$/u;
/** Mots en -rai qui ne sont pas des verbes : « vrai → vrais » est un accord. */
const NON_VERBES_EN_RAI = new Set(["vrai", "frai", "minerai", "rai"]);

/** Vrai si « avant → après » passe du futur au conditionnel, ou l'inverse : « viendrai / viendrais ». */
function futurOuConditionnel(a: string, b: string): boolean {
  const ma = FUTUR_OU_CONDITIONNEL.exec(a);
  const mb = FUTUR_OU_CONDITIONNEL.exec(b);
  if (!ma || !mb || ma[1] !== mb[1]) return false;
  return !NON_VERBES_EN_RAI.has(`${ma[1]}rai`);
}

/** Clé de fiche si le remplacement « avant → après » est une confusion connue. */
export function detecterConfusion(avant: string, apres: string): string | null {
  const a = normaliser(avant);
  const b = normaliser(apres);
  if (!a || !b || a === b) return null;

  const paire = (x: string, y: string) =>
    GROUPES.find((groupe) => groupe.includes(x) && groupe.includes(y));

  const groupe = paire(a, b);
  if (groupe) return `${PREFIXE_PAIRE}${groupe.join("/")}`;

  // Mot composé : « la-bas → là-bas », « celle-la → celle-là ». Limité à
  // la / là : pour « peu-être → peut-être », le test de la fiche peu / peut
  // (« remplacez par pouvait ») ne s'applique pas à l'adverbe.
  const pa = a.split("-");
  const pb = b.split("-");
  if (pa.length > 1 && pa.length === pb.length) {
    const differentes = pa.map((p, i) => [p, pb[i]]).filter(([x, y]) => x !== y);
    if (differentes.length === 1 && paire(differentes[0][0], differentes[0][1])?.[0] === "la") {
      return "PAIRE:la/là";
    }
  }

  if (nomOuVerbe(a, b)) return "NOM_VERBE:ail/aille";
  if (futurOuConditionnel(a, b)) return "TERMINAISON:rai/rais";

  const da = decouper(a);
  const db = decouper(b);
  if (da && db && da.radical === db.radical) {
    // « mangé → mangée » est un accord, pas une confusion infinitif/participe.
    const infinitifOuVous = (t: string) => t === "er" || t === "ez";
    if (infinitifOuVous(da.terminaison) || infinitifOuVous(db.terminaison)) {
      return "TERMINAISON:er/é";
    }
  }
  return null;
}
