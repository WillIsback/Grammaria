import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import { ecrireChamp, lireChamp } from "../../extensions/navigateur/src/champ";
import manifeste from "../../extensions/navigateur/manifest.json";
import { application, HOTE, messageRefus, pageInterdite } from "../../extensions/commun/messages";

// #163 : l'extension lit le champ actif, ne touche jamais un champ sensible, et
// écrit le texte accepté par la bulle de Grammaria.
afterEach(() => {
  document.body.innerHTML = "";
});

function champ(html: string) {
  document.body.innerHTML = html;
  const el = document.body.firstElementChild as HTMLElement;
  el.focus();
  return el;
}

describe("Filtre des champs sensibles", () => {
  it.each([
    '<input type="password" value="secret">',
    '<input autocomplete="cc-number" value="4970">',
    '<input autocomplete="billing cc-csc" value="123">',
    '<input autocomplete="current-password" value="secret">',
    '<input autocomplete="new-password" value="secret">',
    '<input autocomplete="one-time-code" value="123456">',
    '<textarea autocomplete="section-a cc-name">Jean</textarea>',
  ])("%s : rien n'est lu", (html) => {
    champ(html);
    expect(lireChamp(document)).toEqual({ avis: expect.stringMatching(/protégé/) });
  });

  it("aucun champ de texte actif : un avis, rien n'est lu", () => {
    champ('<input type="checkbox">');
    expect(lireChamp(document)).toEqual({ avis: expect.stringMatching(/Aucun champ/) });
    document.body.innerHTML = "";
    expect(lireChamp(document)).toEqual({ avis: expect.stringMatching(/Aucun champ/) });
  });

  it("pages du navigateur et des magasins d'extensions : rien n'est envoyé", () => {
    for (const url of [
      "about:preferences",
      "chrome://settings",
      "edge://extensions",
      "moz-extension://abc/page.html",
      "https://addons.mozilla.org/fr/firefox/",
      "https://chromewebstore.google.com/detail/x",
      "https://chrome.google.com/webstore/x",
      "https://microsoftedge.microsoft.com/addons/x",
    ])
      expect(pageInterdite(url), url).toBe(true);
    expect(pageInterdite("https://exemple.fr/formulaire")).toBe(false);
  });
});

describe("Lecture et écriture du champ", () => {
  it("textarea : tout le champ, remplacé avec un événement input", () => {
    const el = champ("<textarea>Ils on fini.</textarea>") as HTMLTextAreaElement;
    const lu = lireChamp(document);
    if ("avis" in lu) throw new Error(lu.avis);
    expect(lu.texte).toBe("Ils on fini.");
    expect(lu.rect).toEqual({ x: expect.any(Number), y: expect.any(Number), hauteur: 0 });
    const input = vi.fn();
    el.addEventListener("input", input);
    expect(ecrireChamp(lu, "Ils ont fini.")).toBe(true);
    expect(el.value).toBe("Ils ont fini.");
    expect(input).toHaveBeenCalled();
  });

  it("input texte : seulement la sélection quand il y en a une", () => {
    const el = champ('<input type="text" value="Bonjour, ils on fini.">') as HTMLInputElement;
    el.setSelectionRange(9, 21);
    const lu = lireChamp(document);
    if ("avis" in lu) throw new Error(lu.avis);
    expect(lu.texte).toBe("ils on fini.");
    expect(ecrireChamp(lu, "ils ont fini.")).toBe(true);
    expect(el.value).toBe("Bonjour, ils ont fini.");
  });

  it("champ modifié pendant la correction : rien n'est remplacé", () => {
    const el = champ("<textarea>Ils on fini.</textarea>") as HTMLTextAreaElement;
    const lu = lireChamp(document);
    if ("avis" in lu) throw new Error(lu.avis);
    el.value = "Autre chose";
    expect(ecrireChamp(lu, "Ils ont fini.")).toBe(false);
    expect(el.value).toBe("Autre chose");
  });

  it("contenteditable : texte lu puis remplacé", () => {
    const el = champ('<div contenteditable="true">Ils on fini.</div>');
    const lu = lireChamp(document);
    if ("avis" in lu) throw new Error(lu.avis);
    expect(lu.texte).toBe("Ils on fini.");
    expect(ecrireChamp(lu, "Ils ont fini.")).toBe(true);
    expect(el.textContent).toBe("Ils ont fini.");
  });

  it("garde Ctrl+Z : execCommand(insertText) d'abord", () => {
    const execCommand = vi.fn(() => true);
    Object.assign(document, { execCommand });
    try {
      champ("<textarea>Ils on fini.</textarea>");
      const lu = lireChamp(document);
      if ("avis" in lu) throw new Error(lu.avis);
      expect(ecrireChamp(lu, "Ils ont fini.")).toBe(true);
      expect(execCommand).toHaveBeenCalledWith("insertText", false, "Ils ont fini.");
    } finally {
      delete (document as { execCommand?: unknown }).execCommand;
    }
  });
});

describe("Messages de l'extension", () => {
  it("refus de Grammaria : message clair", () => {
    expect(messageRefus({ type: "refus", motif: "arretee" })).toMatch(/n'est pas lancée/);
    expect(messageRefus({ type: "refus", motif: "non_autorisee", application: "Firefox" })).toBe(
      "Firefox n'est pas autorisé dans Grammaria (Paramètres, Applications).",
    );
    expect(messageRefus({ type: "refus", motif: "absente" })).toMatch(/introuvable/);
    expect(messageRefus({ type: "refus", motif: "trop_long" })).toMatch(/trop long/);
  });

  it("application annoncée à Grammaria", () => {
    const ua = (s: string) => `Mozilla/5.0 (X11; Linux x86_64) ${s}`;
    expect(application(ua("Gecko/20100101 Firefox/140.0"), [])).toBe("firefox");
    expect(application(ua("Thunderbird/140.0"), [])).toBe("thunderbird");
    expect(application(ua("Chrome/140"), ["Chromium", "Microsoft Edge"])).toBe("msedge");
    expect(application(ua("Chrome/140"), ["Chromium", "Brave"])).toBe("brave");
    expect(application(ua("Chrome/140"), ["Chromium", "Google Chrome"])).toBe("chrome");
    expect(application(ua("Chrome/140"), ["Chromium"])).toBe("chromium");
    expect(application(ua("Chrome/140 Vivaldi/7.0"), ["Chromium"])).toBe("vivaldi");
  });
});

// Les identifiants de l'extension sont ceux qu'autorise le manifeste de l'hôte (natif.rs).
it("ID Chromium (tiré de la clé), ID Firefox et nom d'hôte connus de Grammaria", () => {
  const natif = readFileSync("src-tauri/src/natif.rs", "utf8");
  const empreinte = createHash("sha256").update(Buffer.from(manifeste.chromium.key, "base64"));
  const id = empreinte
    .digest("hex")
    .slice(0, 32)
    .replaceAll(/./g, (c) => String.fromCodePoint(97 + Number.parseInt(c, 16)));
  expect(natif).toContain(`IDS_CHROMIUM: &[&str] = &["${id}"]`);
  expect(natif).toMatch(
    new RegExp(
      `IDS_GECKO: &\\[&str\\] = &\\[\\s*"${manifeste.firefox.browser_specific_settings.gecko.id}"`,
    ),
  );
  expect(natif).toContain(`pub const NOM: &str = "${HOTE}";`);
});

it("l'extension ne journalise rien (ni console, ni stockage)", () => {
  for (const fichier of ["api", "background", "champ", "content"]) {
    const source = readFileSync(`extensions/navigateur/src/${fichier}.ts`, "utf8");
    expect(source, fichier).not.toMatch(/console\.|storage|localStorage|fetch\(/);
  }
});
