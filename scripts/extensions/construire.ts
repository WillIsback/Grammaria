/**
 * Construit les extensions dans dist/extensions/. Navigateur (#163) : une base
 * Manifest V3, deux paquets, Firefox (`browser_specific_settings`, script
 * d'arrière-plan) et Chromium (`key` : ID stable, service worker). Thunderbird
 * (#164) : une MailExtension, `grammaria-thunderbird-<version>.xpi`.
 *
 *   node scripts/extensions/construire.ts [v0.11.0-alpha.2]
 *
 * Une pré-version `X.Y.Z-….N` devient `X.Y.Z.N` (version numérique exigée).
 * Le champ `key` (ID fixe des alphas non empaquetées) n'est gardé que pour une
 * pré-version : le Chrome Web Store et Edge Add-ons attribuent leur propre ID.
 */
import { execFileSync } from "node:child_process";
import { copyFileSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { build } from "vite-plus";

const SORTIE = "dist/extensions";
const lire = (chemin: string) => JSON.parse(readFileSync(chemin, "utf8"));

const [, x, y, z, n] =
  /^v?(\d+)\.(\d+)\.(\d+)(?:-.*?(\d+))?/.exec(process.argv[2] ?? lire("package.json").version) ??
  [];
if (!x) throw new Error("Version attendue : v1.2.3 ou v1.2.3-alpha.1");
const version = [x, y, z, n].filter(Boolean).join(".");
const { firefox, chromium, ...base } = lire("extensions/navigateur/manifest.json");
const CIBLES = {
  firefox: ["extensions/navigateur", "zip", { ...base, ...firefox }, ["background", "content"]],
  chromium: [
    "extensions/navigateur",
    "zip",
    { ...base, ...chromium, key: n ? chromium.key : undefined },
    ["background", "content"],
  ],
  thunderbird: [
    "extensions/thunderbird",
    "xpi",
    lire("extensions/thunderbird/manifest.json"),
    ["background"],
  ],
} as const;

rmSync(SORTIE, { recursive: true, force: true });
for (const [cible, [source, format, manifeste, entrees]] of Object.entries(CIBLES)) {
  const outDir = `${SORTIE}/${cible}`;
  for (const entree of entrees) {
    const [entry, fileName] = [`${source}/src/${entree}.ts`, () => `${entree}.js`];
    const lib = { entry, fileName, formats: ["iife" as const], name: "grammaria" };
    const options = { outDir, emptyOutDir: false, minify: false, lib };
    await build({ configFile: false, publicDir: false, logLevel: "warn", build: options });
  }
  writeFileSync(`${outDir}/manifest.json`, JSON.stringify({ ...manifeste, version }, null, 2));
  copyFileSync("src-tauri/icons/128x128.png", `${outDir}/icone.png`);
  const paquet = `grammaria-${cible}-${version}.${format}`;
  execFileSync("zip", ["-qr", `../${paquet}`, "."], { cwd: outDir });
  console.log(`${SORTIE}/${paquet}`);
}
