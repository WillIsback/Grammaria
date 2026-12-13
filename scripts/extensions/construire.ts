/**
 * Construit l'extension de navigateur (#163) : une base Manifest V3, deux
 * paquets. Firefox (`browser_specific_settings`, script d'arrière-plan) et
 * Chromium (`key` : ID stable, service worker), dans dist/extensions/.
 *
 *   bun scripts/extensions/construire.ts [v0.11.0-alpha.2]
 *
 * Une pré-version `X.Y.Z-….N` devient `X.Y.Z.N` (version numérique exigée).
 */
import { execFileSync } from "node:child_process";
import { copyFileSync, readFileSync, rmSync, writeFileSync } from "node:fs";

const SOURCE = "extensions/navigateur";
const SORTIE = "dist/extensions";
const lire = (chemin: string) => JSON.parse(readFileSync(chemin, "utf8"));

const [, x, y, z, n] =
  /^v?(\d+)\.(\d+)\.(\d+)(?:-.*?(\d+))?/.exec(process.argv[2] ?? lire("package.json").version) ??
  [];
if (!x) throw new Error("Version attendue : v1.2.3 ou v1.2.3-alpha.1");
const version = [x, y, z, n].filter(Boolean).join(".");
const { firefox, chromium, ...base } = lire(`${SOURCE}/manifest.json`);

rmSync(SORTIE, { recursive: true, force: true });
for (const [cible, propre] of Object.entries({ firefox, chromium })) {
  const dossier = `${SORTIE}/${cible}`;
  const construit = await Bun.build({
    entrypoints: [`${SOURCE}/src/background.ts`, `${SOURCE}/src/content.ts`],
    outdir: dossier,
    format: "iife",
    target: "browser",
  });
  if (!construit.success) throw new AggregateError(construit.logs, "Construction échouée");
  writeFileSync(
    `${dossier}/manifest.json`,
    JSON.stringify({ ...base, ...propre, version }, null, 2),
  );
  copyFileSync("src-tauri/icons/128x128.png", `${dossier}/icone.png`);
  execFileSync("zip", ["-qr", `../grammaria-${cible}-${version}.zip`, "."], { cwd: dossier });
  console.log(`${SORTIE}/grammaria-${cible}-${version}.zip`);
}
