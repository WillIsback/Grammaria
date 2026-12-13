import { readFileSync } from "node:fs";
import { describe, expect, it } from "vite-plus/test";
import { lireCourriel } from "../../extensions/commun/courriel";
import thunderbird from "../../extensions/thunderbird/manifest.json";

// #164 : le courriel est lu sans citations ni signature, puis le texte accepté est
// réinjecté dans les nœuds de texte, sans perdre la mise en forme autour des mots.
const analyser = (html: string) => new DOMParser().parseFromString(html, "text/html");

const HTML =
  '<!DOCTYPE html><html><head><style>p { margin: 0 }</style></head><body><p>Ils <b>on</b> fini, voir <a href="https://exemple.fr">le liens</a>.</p>' +
  '<div class="moz-cite-prefix">Le 12/12, Alice a écrit :<br></div><blockquote type="cite">Il on dit.</blockquote>' +
  '<div class="moz-signature">-- <br>Jean Dupond, il on</div></body></html>';

describe("Courriel HTML", () => {
  it("texte lu : objet puis corps, sans citation ni signature", () => {
    const { texte } = lireCourriel({ subject: "Reunion", body: HTML });
    expect(texte).toBe("Reunion\nIls on fini, voir le liens.");
  });

  it("réinjection : gras, liens, citation et signature conservés", () => {
    const courriel = lireCourriel({ subject: "Reunion", body: HTML });
    const sortie = courriel.ecrire("Réunion\nIls ont fini, voir les liens.");
    expect(sortie.subject).toBe("Réunion");
    const doc = analyser(sortie.body ?? "");
    expect(doc.querySelector("b")?.outerHTML).toBe("<b>ont</b>");
    expect(doc.querySelector("a")?.outerHTML).toBe('<a href="https://exemple.fr">les liens</a>');
    expect(doc.querySelector("p")?.textContent).toBe("Ils ont fini, voir les liens.");
    expect(doc.querySelector("blockquote")?.textContent).toBe("Il on dit.");
    expect(doc.querySelector(".moz-signature")?.textContent).toBe("-- Jean Dupond, il on");
    expect(doc.querySelector("style")?.textContent).toBe("p { margin: 0 }");
    expect(sortie.body).toMatch(/^<!DOCTYPE html>/);
  });

  it("un mot corrigé à la limite d'un nœud reste hors du gras", () => {
    const courriel = lireCourriel({ body: "<p><b>Ils </b>on fini.</p><p>Merci</p>" });
    expect(courriel.texte).toBe("Ils on fini.\nMerci");
    const doc = analyser(courriel.ecrire("Ils ont fini.\nMerci !").body ?? "");
    expect(doc.body.innerHTML).toBe("<p><b>Ils </b>ont fini.</p><p>Merci !</p>");
  });

  it("texte inchangé : corps identique, objet absent conservé absent", () => {
    const body = "<p>Bonjour<br>à <i>tous</i></p>";
    const courriel = lireCourriel({ body });
    expect(courriel.texte).toBe("Bonjour\nà tous");
    const sortie = courriel.ecrire(courriel.texte);
    expect(analyser(sortie.body ?? "").body.innerHTML).toBe(body);
    expect(sortie.subject).toBeUndefined();
  });

  it("réécriture complète : le texte remplace celui du premier nœud", () => {
    const courriel = lireCourriel({ body: "<p>un <b>deux</b> trois</p>" });
    const doc = analyser(courriel.ecrire("quatre").body ?? "");
    expect(doc.body.textContent).toBe("quatre");
  });
});

describe("Courriel en texte brut", () => {
  const corps = "Bonjour,\n\nIls on fini.\n\n> Il on dit.\n>> encore\n\n-- \nJean, il on\n";

  it("citations `>` et signature `-- ` exclues", () => {
    const { texte } = lireCourriel({ subject: "Objet", isPlainText: true, plainTextBody: corps });
    expect(texte).toBe("Objet\nBonjour,\nIls on fini.");
  });

  it("réinjection : seules les lignes lues changent", () => {
    const courriel = lireCourriel({ subject: "", isPlainText: true, plainTextBody: corps });
    expect(courriel.texte).toBe("Bonjour,\nIls on fini.");
    const sortie = courriel.ecrire("Bonjour,\nIls ont fini.");
    expect(sortie).toEqual({
      plainTextBody: corps.replace("Ils on fini", "Ils ont fini"),
    });
  });
});

it("MailExtension : ID connu de l'hôte natif, permissions minimales", () => {
  const natif = readFileSync("src-tauri/src/natif.rs", "utf8");
  const id = thunderbird.browser_specific_settings.gecko.id;
  expect(natif).toMatch(new RegExp(`IDS_GECKO: [^;]*"${id}"`));
  // Manifeste posé par le .msi (HKLM, clé Mozilla commune à Firefox et Thunderbird).
  const msi = JSON.parse(readFileSync("src-tauri/wix/natif/grammaria-firefox.json", "utf8"));
  expect(msi.allowed_extensions).toContain(id);
  expect(thunderbird.permissions.sort()).toEqual(["compose", "nativeMessaging", "notifications"]);
  expect(Object.keys(thunderbird.commands)).toEqual(["corriger"]);
});

it("Thunderbird et code commun : rien n'est journalisé (ni console, ni stockage)", () => {
  for (const fichier of ["commun/courriel", "commun/messages", "thunderbird/src/background"]) {
    const source = readFileSync(`extensions/${fichier}.ts`, "utf8");
    expect(source, fichier).not.toMatch(/console\.|storage|localStorage|fetch\(/);
  }
});
