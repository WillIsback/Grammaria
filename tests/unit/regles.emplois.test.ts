import { describe, expect, it } from "vite-plus/test";
import { analyze } from "../../src/analysis/analyze";
import {
  detecteEmplois,
  notionsEmployees,
  reglesEmployees,
} from "../../src/analysis/regles/emplois";

const passages = (original: string, corrige: string) =>
  analyze(original, corrige, []).corrections.map((c) => ({ start: c.start, end: c.end }));

describe("reglesEmployees — emplois corrects d'une paire (issue #60)", () => {
  it("reconnaît les formes d'une paire laissées intactes par la correction", () => {
    const texte = "Il a mangé à la cantine.";
    expect(reglesEmployees(texte, [])).toEqual(["PAIRE:a/à", "PAIRE:la/là"]);
  });

  it("ne compte pas une forme que la correction a modifiée", () => {
    const original = "Ils on fini le dossier.";
    const corrige = "Ils ont fini le dossier.";
    expect(reglesEmployees(original, passages(original, corrige))).toEqual([]);
  });

  it("compte la règle si une autre occurrence est restée intacte", () => {
    const original = "Ils ont dit qu'ils on fini.";
    const corrige = "Ils ont dit qu'ils ont fini.";
    expect(reglesEmployees(original, passages(original, corrige))).toEqual(["PAIRE:on/ont"]);
  });

  it("ignore la casse et l'apostrophe typographique", () => {
    expect(reglesEmployees("C’est fini. Où vas-tu ?", [])).toEqual([
      "PAIRE:c'est/s'est",
      "PAIRE:ou/où",
    ]);
  });

  it("reconnaît les formes à apostrophe des nouvelles paires (issue #71)", () => {
    expect(
      reglesEmployees("Il n’y reste rien, je crois qu'elle s'y rend quand elle veut.", []),
    ).toEqual(["PAIRE:ni/n'y", "PAIRE:quand/quant/qu'en", "PAIRE:quelle/qu'elle", "PAIRE:si/s'y"]);
  });

  it("reconnaît les formes des paires de l'issue #72", () => {
    expect(reglesEmployees("Je leur transmets mes notes, près du bureau.", [])).toEqual([
      "PAIRE:leur/leurs",
      "PAIRE:mais/mes/met",
      "PAIRE:près/prêt",
    ]);
  });

  it("ne renvoie rien pour un texte sans forme de paire", () => {
    expect(reglesEmployees("Tout va bien aujourd'hui.", [])).toEqual([]);
    expect(reglesEmployees("", [])).toEqual([]);
  });

  it("ne confond pas un mot plus long avec une forme de paire", () => {
    expect(reglesEmployees("Laon, sont-ils partis ? Qu'on parte.", [])).toEqual([]);
  });
});

describe("detecteEmplois", () => {
  it("vaut pour les paires et les notions dont le moteur donne les occasions (#110)", () => {
    expect(detecteEmplois("PAIRE:a/à")).toBe(true);
    expect(detecteEmplois("ACCORD_SUJET_VERBE")).toBe(true);
    expect(detecteEmplois("TERMINAISON:er/é")).toBe(false);
    expect(detecteEmplois("GROUPE_NOMINAL")).toBe(false);
    expect(detecteEmplois("ACCORD")).toBe(false);
  });
});

describe("notionsEmployees — occasions justes du moteur (#110)", () => {
  const SV = "ACCORD_SUJET_VERBE";
  const occ = (offset: number, ok = true, notion = SV) => ({ notion, offset, length: 5, ok });

  it("garde les notions d'une occasion juste, une fois chacune", () => {
    expect(notionsEmployees([occ(0), occ(10), occ(20, false)], [])).toEqual([SV]);
  });

  it("ignore une occasion fausse, ou que la correction a modifiée", () => {
    expect(notionsEmployees([occ(0, false)], [])).toEqual([]);
    expect(notionsEmployees([occ(10)], [{ start: 12, end: 14 }])).toEqual([]);
    expect(notionsEmployees([occ(10)], [{ start: 15, end: 16 }])).toEqual([SV]);
  });

  it("écarte une occasion forgée : notion sans occasions, champs mal typés", () => {
    const forgees = [occ(0, true, "GROUPE_NOMINAL"), occ(0, true, "mot du texte"), { notion: SV }];
    expect(notionsEmployees(forgees as never, [])).toEqual([]);
    expect(notionsEmployees(undefined, [])).toEqual([]);
  });
});
