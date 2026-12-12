import { describe, expect, it } from "vite-plus/test";
import { normalizeTarget, parseUpdate } from "../../api/reglages";

describe("normalizeTarget", () => {
  it.each([
    ["http://localhost:11434", "http://localhost:11434"],
    ["http://localhost:11434/", "http://localhost:11434"],
    ["https://api.openai.com/v1", "https://api.openai.com"],
    ["  https://api.mistral.ai/v1/ ".trim(), "https://api.mistral.ai"],
  ])("%s → %s", (input, expected) => {
    expect(normalizeTarget(input)).toBe(expected);
  });

  // Mêmes cas que `les_parametres_et_identifiants_sont_refuses` (src-tauri/src/store.rs).
  it.each([
    "http://moi:secret@exemple.fr",
    "http://moi@exemple.fr/v1",
    "http://:secret@exemple.fr",
    "https://api.exemple.fr/v1?cle=1",
    "https://api.exemple.fr/?",
    "https://api.exemple.fr/v1#ancre",
    "https://api.exemple.fr#",
  ])("refuse paramètres et identifiants : %s", (input) => {
    expect(() => normalizeTarget(input)).toThrow(
      "L'adresse du modèle ne doit contenir ni paramètres ni identifiants.",
    );
  });

  it("garde un chemin sans paramètres", () => {
    expect(normalizeTarget("https://api.exemple.fr/openai/v1/")).toBe(
      "https://api.exemple.fr/openai",
    );
  });
});

describe("api/reglages — validation pure", () => {
  it("parseUpdate normalise et ne garde que les champs connus", () => {
    expect(
      parseUpdate({ llmTarget: " https://api.example.com/v1/ ", llmModelName: " m ", autre: 1 }),
    ).toEqual({ llmTarget: "https://api.example.com", llmModelName: "m" });
    expect(parseUpdate({})).toEqual({});
  });

  it.each([[null], ["texte"], [{ llmApiKey: 1 }], [{ llmModelName: "x".repeat(2_001) }]])(
    "parseUpdate refuse %j",
    (input) => {
      expect(() => parseUpdate(input)).toThrow();
    },
  );
});
