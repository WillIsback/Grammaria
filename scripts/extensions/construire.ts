/**
 * Construit l'extension de navigateur (#163) : une base Manifest V3, deux paquets
 * dans dist/extensions/. Firefox (`browser_specific_settings`, script d'arrière-plan)
 * et Chromium (`key` : ID stable, service worker).
 *
 *   node scripts/extensions/construire.ts [v0.11.0-alpha.2]
 *
 * Une pré-version `X.Y.Z-….N` devient `X.Y.Z.N` (version numérique exigée).
 */
import { execFileSync } from "node:child_process";
import { copyFileSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { build } from "vite-plus";

const [SOURCE, SORTIE] = ["extensions/navigateur", "dist/extensions"];
const lire = (chemin: string) => JSON.parse(readFileSync(chemin, "utf8"));

const [, x, y, z, n] =
  /^v?(\d+)\.(\d+)\.(\d+)(?:-.*?(\d+))?/.exec(process.argv[2] ?? lire("package.json").version) ??
  [];
if (!x) throw new Error("Version attendue : v1.2.3 ou v1.2.3-alpha.1");
const version = [x, y, z, n].filter(Boolean).join(".");
const { firefox, chromium, ...base } = lire(`${SOURCE}/manifest.json`);

rmSync(SORTIE, { recursive: true, force: true });
for (const [cible, propre] of Object.entries({ firefox, chromium })) {
  const outDir = `${SORTIE}/${cible}`;
  for (const entree of ["background", "content"]) {
    const [entry, fileName] = [`${SOURCE}/src/${entree}.ts`, () => `${entree}.js`];
    const lib = { entry, fileName, formats: ["iife" as const], name: "grammaria" };
    const options = { outDir, emptyOutDir: false, minify: false, lib };
    await build({ configFile: false, publicDir: false, logLevel: "warn", build: options });
  }
  const manifeste = JSON.stringify({ ...base, ...propre, version }, null, 2);
  writeFileSync(`${outDir}/manifest.json`, manifeste);
  copyFileSync("src-tauri/icons/128x128.png", `${outDir}/icone.png`);
  execFileSync("zip", ["-qr", `../grammaria-${cible}-${version}.zip`, "."], { cwd: outDir });
  console.log(`${SORTIE}/grammaria-${cible}-${version}.zip`);
}
