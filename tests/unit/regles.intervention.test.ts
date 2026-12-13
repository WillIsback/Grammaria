import { describe, expect, it } from "vite-plus/test";
import { analyze } from "../../src/analysis/analyze";
import type { EtatCycle, RuleState } from "../../src/analysis/regles/cycle";
import {
  type Candidat,
  choisirIntervention,
  construireChoix,
  expliquer,
  identifier,
  type InterventionChoix,
  type PassageCorrige,
  positionDansCorrige,
  PRIORITE,
  REPONSES,
} from "../../src/analysis/regles/intervention";
import { JOUR_MS, SEUILS } from "../../src/analysis/regles/seuils";

const NOW = new Date(2026, 10, 18, 12).getTime();
const ORIGINAL = "Bonjour. Hier, ils on mangé tous les gâteaux de la fête. Merci.";
const CORRIGE = "Bonjour. Hier, ils ont mangé tous les gâteaux de la fête. Merci.";

function passage(original = ORIGINAL, corrige = CORRIGE): PassageCorrige {
  const [c] = analyze(original, corrige, []).corrections;
  return { start: c.start, end: c.end, avant: c.avant, apres: c.apres };
}

function etat(ruleKey: string, state: EtatCycle, extra: Partial<RuleState> = {}): RuleState {
  return {
    ruleKey,
    state,
    stateSince: NOW - JOUR_MS,
    occurrences: 5,
    firstFaultAt: NOW - 10 * JOUR_MS,
    lastFaultAt: NOW,
    tipsShown: 0,
    choicesShown: 0,
    choicesCorrect: 0,
    choicesWrong: 0,
    lastSolicitedAt: null,
    solicitationsThatDay: 0,
    acquiredAt: null,
    relapses: 0,
    ...extra,
  };
}

function candidat(
  ruleKey: string,
  state: EtatCycle,
  extra: Partial<RuleState> = {},
  autres: Partial<Candidat> = {},
): Candidat {
  return {
    state: etat(ruleKey, state, extra),
    titre: ruleKey,
    astuce: `Astuce de ${ruleKey}`,
    passages: [passage()],
    ...autres,
  };
}

describe("construireChoix", () => {
  it("propose les deux formes sur la phrase de l'utilisateur", () => {
    const choix = construireChoix(ORIGINAL, passage(), () => 0);
    expect(choix).toEqual({
      avant: "Hier, ils ",
      apres: " mangé tous les gâteaux de la fête.",
      formes: [
        { texte: "ont", correcte: true },
        { texte: "on", correcte: false },
      ],
    });
  });

  it("tire l'ordre des deux formes au hasard", () => {
    const premier = (tirage: number) =>
      construireChoix(ORIGINAL, passage(), () => tirage)?.formes[0].texte;
    expect(premier(0.2)).toBe("ont");
    expect(premier(0.7)).toBe("on");

    const vus = new Set<string>();
    for (let i = 0; i < 200; i++)
      vus.add(construireChoix(ORIGINAL, passage())?.formes[0].texte ?? "");
    expect(vus).toEqual(new Set(["on", "ont"]));
  });

  it("raccourcit une phrase longue autour de la forme", () => {
    const debut =
      "Je vous écris pour vous dire que malgré tout ce qui a été annoncé la semaine dernière";
    const fin = "décidé de reporter la réunion prévue avec toute l'équipe au mois prochain";
    const original = `${debut} ils on ${fin}.`;
    const choix = construireChoix(original, passage(original, original.replace(" on ", " ont ")));
    expect(choix?.avant.startsWith("… ")).toBe(true);
    expect(choix?.avant.endsWith(" ils ")).toBe(true);
    expect(choix?.apres.endsWith(" …")).toBe(true);
    expect(choix?.avant.length).toBeLessThanOrEqual(SEUILS.choixContexteMax + 2);
    expect(choix?.apres.length).toBeLessThanOrEqual(SEUILS.choixContexteMax + 2);
  });

  it("renonce pour un ajout ou une suppression pure", () => {
    expect(construireChoix("Il va bien", { start: 2, end: 2, avant: "", apres: "ne" })).toBeNull();
    expect(construireChoix("Il ne va", { start: 3, end: 5, avant: "ne", apres: "" })).toBeNull();
  });

  it("renonce quand une forme ne tient pas sur un bouton", () => {
    const longue = "x".repeat(SEUILS.choixLongueurMaxForme + 1);
    expect(
      construireChoix(`Il ${longue} ici`, {
        start: 3,
        end: 3 + longue.length,
        avant: longue,
        apres: "y",
      }),
    ).toBeNull();
  });

  it("renonce si le passage ne correspond pas au texte d'origine", () => {
    expect(construireChoix("", passage())).toBeNull();
  });
});

describe("choisirIntervention", () => {
  it("ne propose rien pour une règle observée ou acquise", () => {
    expect(choisirIntervention([candidat("A", "observee")], ORIGINAL, NOW)).toBeNull();
    expect(choisirIntervention([candidat("A", "acquise")], ORIGINAL, NOW)).toBeNull();
    expect(choisirIntervention([], ORIGINAL, NOW)).toBeNull();
  });

  it("affiche l'astuce de la fiche pour une règle signalée", () => {
    expect(choisirIntervention([candidat("A", "signalee")], ORIGINAL, NOW)).toEqual({
      type: "astuce",
      ruleKey: "A",
      titre: "A",
      texte: "Astuce de A",
    });
  });

  it("propose le choix à deux formes pour une règle travaillée", () => {
    const intervention = choisirIntervention(
      [candidat("A", "travaillee")],
      ORIGINAL,
      NOW,
      () => 0.9,
    );
    expect(intervention).toMatchObject({
      type: "choix",
      ruleKey: "A",
      explication: "Astuce de A",
      formes: [
        { texte: "on", correcte: false },
        { texte: "ont", correcte: true },
      ],
    });
  });

  it("fait passer le choix avant l'astuce, et n'en retient qu'une", () => {
    const intervention = choisirIntervention(
      [candidat("A", "signalee"), candidat("B", "travaillee")],
      ORIGINAL,
      NOW,
    );
    expect(intervention).toMatchObject({ type: "choix", ruleKey: "B" });
  });

  it("respecte une sollicitation par règle et par jour", () => {
    const dejaVue = { lastSolicitedAt: NOW - 60_000, solicitationsThatDay: 1 };
    expect(choisirIntervention([candidat("A", "travaillee", dejaVue)], ORIGINAL, NOW)).toBeNull();
    expect(choisirIntervention([candidat("A", "signalee", dejaVue)], ORIGINAL, NOW)).toBeNull();

    // Le lendemain, la règle peut de nouveau être sollicitée.
    const hier = { lastSolicitedAt: NOW - JOUR_MS, solicitationsThatDay: 1 };
    expect(choisirIntervention([candidat("A", "travaillee", hier)], ORIGINAL, NOW)).not.toBeNull();
  });

  it("passe à une autre règle quand la première a épuisé son budget du jour", () => {
    const intervention = choisirIntervention(
      [
        candidat("A", "travaillee", { lastSolicitedAt: NOW - 1000, solicitationsThatDay: 1 }),
        candidat("B", "signalee"),
      ],
      ORIGINAL,
      NOW,
    );
    expect(intervention).toMatchObject({ type: "astuce", ruleKey: "B" });
  });

  it("entre deux règles de même rang, prend la moins récemment sollicitée", () => {
    const intervention = choisirIntervention(
      [
        candidat("A", "signalee", { lastSolicitedAt: NOW - 2 * JOUR_MS, solicitationsThatDay: 1 }),
        candidat("B", "signalee", { lastSolicitedAt: NOW - 5 * JOUR_MS, solicitationsThatDay: 1 }),
      ],
      ORIGINAL,
      NOW,
    );
    expect(intervention?.ruleKey).toBe("B");
  });

  it("se rabat sur une astuce quand le choix n'est pas constructible", () => {
    const intervention = choisirIntervention(
      [
        candidat(
          "A",
          "travaillee",
          {},
          {
            passages: [{ start: 2, end: 2, avant: "", apres: "ne" }],
          },
        ),
      ],
      "Il va bien",
      NOW,
    );
    expect(intervention).toMatchObject({ type: "astuce", ruleKey: "A" });
  });

  it("rédige une astuce à partir de la correction pour une règle sans fiche", () => {
    const intervention = choisirIntervention(
      [candidat("ACCORD", "signalee", {}, { astuce: null })],
      ORIGINAL,
      NOW,
    );
    expect(intervention).toMatchObject({
      type: "astuce",
      texte: "Vous avez écrit « on » ; la forme correcte ici est « ont ».",
    });
  });
});

describe("positionDansCorrige (issue #59)", () => {
  it("retrouve la forme corrigée dans le texte corrigé", () => {
    const debut = ORIGINAL.indexOf(" on ") + 1;
    const position = positionDansCorrige(ORIGINAL, CORRIGE, debut, debut + 2, "ont");
    expect(position).toEqual({ start: debut, end: debut + 3 });
    expect(CORRIGE.slice(position?.start, position?.end)).toBe("ont");
  });

  it("tient compte des corrections précédentes, qui décalent le texte", () => {
    const original = "Les enfant on mangé, puis ils on dormi.";
    const corrige = "Les enfants ont mangé, puis ils ont dormi.";
    const debut = original.lastIndexOf(" on ") + 1;
    const position = positionDansCorrige(original, corrige, debut, debut + 2, "ont");
    expect(position).toEqual({
      start: corrige.lastIndexOf("ont"),
      end: corrige.lastIndexOf("ont") + 3,
    });
  });

  it("renvoie null si le passage n'a pas été corrigé en cette forme", () => {
    expect(positionDansCorrige(ORIGINAL, ORIGINAL, 19, 21, "ont")).toBeNull();
    expect(positionDansCorrige(ORIGINAL, "Tout autre chose.", 19, 21, "ont")).toBeNull();
  });
});

describe("construireChoix — position du mot à masquer (issue #59)", () => {
  it("donne la position de la bonne forme quand le texte corrigé est fourni", () => {
    const choix = construireChoix(ORIGINAL, passage(), () => 0, SEUILS, CORRIGE);
    const debut = CORRIGE.indexOf("ont");
    expect(choix?.masque).toEqual({ start: debut, end: debut + 3 });
  });

  it("n'en donne pas sans texte corrigé", () => {
    expect(construireChoix(ORIGINAL, passage(), () => 0)?.masque).toBeUndefined();
  });

  it("choisirIntervention transmet le texte corrigé", () => {
    const proposee = choisirIntervention(
      [candidat("PAIRE:on/ont", "travaillee")],
      ORIGINAL,
      NOW,
      () => 0,
      SEUILS,
      CORRIGE,
    );
    expect(proposee).toMatchObject({ type: "choix", masque: { start: CORRIGE.indexOf("ont") } });
  });
});

// Alpha 0.9.0-2 : l'astuce situe la forme corrigée qu'elle explique, pour la surligner.
describe("choisirIntervention — position de l'astuce", () => {
  it("donne la position de la forme corrigée dans le texte corrigé", () => {
    const astuce = choisirIntervention(
      [candidat("A", "signalee")],
      ORIGINAL,
      NOW,
      () => 0,
      SEUILS,
      CORRIGE,
    );
    const start = CORRIGE.indexOf("ont");
    expect(astuce).toMatchObject({ type: "astuce", position: { start, end: start + 3 } });
  });
});

// Issue #107 : une réponse propre à chaque événement du journal.
describe("REPONSES — table événement → intervention (#107)", () => {
  it("fixe la réponse de chaque événement", () => {
    expect(REPONSES).toEqual({
      observee: null,
      signalee: "astuce",
      travaillee: "choix",
      acquise: null,
      reponse_fausse: "explication",
      rechute: "rappel_acquise",
      emploi: "confirmation",
      attention: "attention",
    });
  });

  it("priorité dans un texte : rechute, choix, astuce, attention, confirmation", () => {
    expect(PRIORITE).toEqual(["rappel_acquise", "choix", "astuce", "attention", "confirmation"]);
    const tous = [
      candidat("E", "signalee", { tipsShown: 1 }, { passages: [], evenement: "emploi" }),
      candidat("D", "signalee", {}, { evenement: "attention" }),
      candidat("C", "signalee"),
      candidat("B", "travaillee"),
      candidat("PAIRE:on/ont", "signalee", { relapses: 1 }, { evenement: "rechute" }),
    ];
    const types: (string | undefined)[] = [];
    for (let n = tous.length; n > 0; n--) {
      types.push(choisirIntervention(tous.slice(0, n), ORIGINAL, NOW)?.type);
    }
    expect(types).toEqual(["rappel_acquise", "choix", "astuce", "attention", "confirmation"]);
  });

  it("une seule intervention, et le budget du jour s'applique à chaque événement", () => {
    const dejaVue = { lastSolicitedAt: NOW - 60_000, solicitationsThatDay: 1 };
    for (const evenement of ["rechute", "attention", "emploi"] as const) {
      const c = candidat("PAIRE:on/ont", "signalee", dejaVue, { evenement });
      expect(choisirIntervention([c], ORIGINAL, NOW)).toBeNull();
    }
    const intervention = choisirIntervention(
      [
        candidat("A", "signalee", dejaVue, { evenement: "rechute" }),
        candidat("B", "signalee", {}, { evenement: "attention" }),
      ],
      ORIGINAL,
      NOW,
    );
    expect(intervention).toMatchObject({ type: "attention", ruleKey: "B" });
  });

  it("une règle observée ne reçoit rien, même sur une faute d'attention", () => {
    const c = candidat("A", "observee", {}, { evenement: "attention" });
    expect(choisirIntervention([c], ORIGINAL, NOW)).toBeNull();
  });

  it("rechute : rappel « acquise », astuce et question de révision sur un exemple", () => {
    const c = candidat("PAIRE:on/ont", "signalee", { relapses: 1 }, { evenement: "rechute" });
    const rappel = choisirIntervention([c], ORIGINAL, NOW, () => 0);
    expect(rappel).toMatchObject({
      type: "rappel_acquise",
      ruleKey: "PAIRE:on/ont",
      texte: "Astuce de PAIRE:on/ont",
      question: {
        reviewId: 0,
        avant: "Les clients ",
        formes: [
          { texte: "ont", correcte: true },
          { texte: "on", correcte: false },
        ],
      },
    });
    // Sans phrase d'exemple pour la règle : le rappel, sans question.
    const sans = candidat("A", "signalee", {}, { evenement: "rechute" });
    expect(choisirIntervention([sans], ORIGINAL, NOW)).toMatchObject({ question: null });
  });

  it("faute d'attention : rappel bref sur la forme, sans fiche ni choix", () => {
    const c = candidat("PAIRE:on/ont", "travaillee", {}, { evenement: "attention" });
    expect(choisirIntervention([c], ORIGINAL, NOW, () => 0, SEUILS, CORRIGE)).toEqual({
      type: "attention",
      ruleKey: "PAIRE:on/ont",
      titre: "PAIRE:on/ont",
      fautive: "on",
      corrigee: "ont",
      position: { start: CORRIGE.indexOf("ont"), end: CORRIGE.indexOf("ont") + 3 },
    });
  });

  it("emploi correct : confirmation brève", () => {
    const c = candidat("A", "signalee", { tipsShown: 1 }, { passages: [], evenement: "emploi" });
    expect(choisirIntervention([c], ORIGINAL, NOW)).toEqual({
      type: "confirmation",
      ruleKey: "A",
      titre: "A",
    });
  });

  it("mauvaise réponse au choix : la règle de la fiche et son exemple", () => {
    const choix = choisirIntervention(
      [candidat("PAIRE:on/ont", "travaillee")],
      ORIGINAL,
      NOW,
      () => 0,
    ) as InterventionChoix;
    expect(choix.exemple).toBe("Les clients ont confirmé leur venue.");
    expect(expliquer(choix, { texte: "on", correcte: false })).toEqual({
      type: "explication",
      ruleKey: "PAIRE:on/ont",
      titre: "PAIRE:on/ont",
      texte: "Astuce de PAIRE:on/ont",
      exemple: "Les clients ont confirmé leur venue.",
      bonne: "ont",
      fautive: "on",
    });
  });

  it("identifier : l'id de l'événement va au choix ou à la question du rappel", () => {
    const choix = choisirIntervention([candidat("A", "travaillee")], ORIGINAL, NOW)!;
    expect(identifier(choix, 7)).toMatchObject({ choiceId: 7 });
    const c = candidat("PAIRE:on/ont", "signalee", {}, { evenement: "rechute" });
    const rappel = choisirIntervention([c], ORIGINAL, NOW)!;
    expect(identifier(rappel, 9)).toMatchObject({ question: { reviewId: 9 } });
  });
});
