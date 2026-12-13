/**
 * Effet par notion (#113) : pour chaque notion travaillée, l'évolution de ses
 * fautes pour 1 000 mots depuis la première intervention, face à l'ensemble
 * des notions différées (règles témoins, #93) pendant leur attente.
 *
 * Les notions en attente sont mesurées sur la même période relative que
 * l'export et l'agrégateur : avant leur signalement, puis pendant les
 * `differeJours` d'attente. `bilan` est le seul calcul de groupe, importé
 * aussi par `scripts/beta/agreger.ts`.
 *
 * Affiché seulement si `temoinsActifs()` (`regles/temoins.ts`) : c'est le
 * point d'entrée unique qui coupe à la fois le tirage et cette mesure
 * (réglage « Règles témoins », serveur sans `GRAMMARIA_TEMOINS`, stratégie DSI).
 *
 * Logique pure : des nombres et des clés de règle, jamais un mot du texte.
 */
import { jourMs, SEUILS, type Seuils } from "../regles/seuils";
import { groupeDe } from "../regles/temoins";
import { evolution, type Mesure } from "./mesure";
import { MESURE } from "./reglages";
import type { MesureTemoin } from "./temoins";

/** Mots écrits depuis la première intervention avant de mesurer (défaut retenu, #113). */
export const SEUIL_MOTS_EFFET = 2000;

export interface VolumeEffet {
  mots: number;
  fautes: number;
}

export interface BilanEffet {
  regles: number;
  /** Fautes pour 1 000 mots, non arrondies ; null sans mot. */
  avant: number | null;
  depuis: number | null;
  /** Évolution en % entier (négatif : baisse) ; null si non mesurable. */
  evolution: number | null;
}

interface EffetNotion {
  ruleKey: string;
  label: string;
  /** Évolution en % depuis la première intervention ; null sous le seuil de mots. */
  evolution: number | null;
}

export interface EffetParNotion {
  notions: EffetNotion[];
  enAttente: BilanEffet;
}

/** Somme des fautes sur somme des mots d'un groupe de notions, avant puis depuis. */
export function bilan(lignes: readonly { avant: VolumeEffet; depuis: VolumeEffet }[]): BilanEffet {
  const somme = (p: "avant" | "depuis") =>
    lignes.reduce((s, l) => ({ mots: s.mots + l[p].mots, fautes: s.fautes + l[p].fautes }), {
      mots: 0,
      fautes: 0,
    });
  const taux = (v: VolumeEffet) => (v.mots > 0 ? (v.fautes / v.mots) * MESURE.motsParTaux : null);
  const avant = somme("avant");
  const depuis = somme("depuis");
  return {
    regles: lignes.length,
    avant: taux(avant),
    depuis: taux(depuis),
    evolution: evolution(avant, depuis),
  };
}

/** Effet par notion, à partir de la mesure « avant / depuis » et de celle des témoins. */
export function effetParNotion(
  mesure: Mesure,
  temoins: readonly MesureTemoin[],
  graine: string,
  seuils: Seuils = SEUILS,
): EffetParNotion {
  const pivots = new Map(mesure.suivies.map((r) => [r.ruleKey, r.pivot]));
  const attente = seuils.differeJours * jourMs();
  // Tirée « différée » mais sollicitée pendant l'attente (tirage coupé à ce moment-là) : pas en attente.
  const enAttente = temoins.filter(
    (t) =>
      groupeDe(t.ruleKey, graine, seuils) === "differee" &&
      (pivots.get(t.ruleKey) ?? Infinity) >= t.signalement + attente,
  );
  return {
    notions: mesure.suivies.map((r) => ({
      ruleKey: r.ruleKey,
      label: r.label,
      evolution: r.depuis.mots >= SEUIL_MOTS_EFFET ? evolution(r.avant, r.depuis) : null,
    })),
    enAttente: bilan(enAttente.map((t) => ({ avant: t.avant, depuis: t.fenetre }))),
  };
}
