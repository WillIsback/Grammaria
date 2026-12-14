/**
 * Guide DSI (#102) : le tableau des stratégies de la page suit exactement les noms lus
 * par `src-tauri/src/strategies.rs` (#101), dans les deux sens.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vite-plus/test";

const racine = join(import.meta.dirname, "../..");
const lire = (chemin: string) => readFileSync(join(racine, chemin), "utf-8");

describe("Guide DSI : tableau des stratégies", () => {
  it("contient chaque stratégie de strategies.rs, et seulement elles", () => {
    const code = [...lire("src-tauri/src/strategies.rs").matchAll(/lire\("(\w+)"/g)].map(
      (m) => m[1],
    );
    const page = lire("docs/src/content/docs/docs/demarrer/deploiement-dsi.mdx");
    const section = page.split("## Imposer des réglages par stratégie")[1].split("\n## ")[0];
    const tableau = [...section.matchAll(/^\| `(\w+)` \|/gm)].map((m) => m[1]);
    expect(code.length).toBeGreaterThan(0);
    expect([...tableau].sort()).toEqual([...code].sort());
  });
});
