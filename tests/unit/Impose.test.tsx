import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import type { Strategies } from "../../src/components/Impose";
import { LlmSettings } from "../../src/components/LlmSettings";
import { ReglagesApplications } from "../../src/components/ReglagesApplications";
import { ReglagesApprentissage } from "../../src/components/ReglagesCorrection";
import { UpdateSettings } from "../../src/components/UpdateSettings";
import type { CorrectionSettings } from "../../src/types";

/** Application de bureau dont les stratégies valent `strategies`. */
function bureau(strategies: Strategies, reponses: Record<string, unknown> = {}) {
  const invoke = vi.fn((commande: string) =>
    Promise.resolve(commande === "strategies_lire" ? strategies : reponses[commande]),
  );
  (window as { __TAURI__?: unknown }).__TAURI__ = { core: { invoke, Channel: class {} } };
  return invoke;
}

afterEach(() => delete (window as { __TAURI__?: unknown }).__TAURI__);

const case_ = async (nom: RegExp) =>
  (await screen.findByRole("checkbox", { name: nom })) as HTMLInputElement;

// #101 : un réglage imposé est grisé, avec « Défini par votre organisation ».
describe("Réglages imposés par l'organisation", () => {
  it("Beta=0 : les règles témoins sont coupées et grisées", async () => {
    bureau({ beta: false });
    const settings = { temoins: true } as CorrectionSettings;
    render(<ReglagesApprentissage settings={settings} setSettings={vi.fn()} />);
    await vi.waitFor(async () => expect((await case_(/Règles témoins/)).disabled).toBe(true));
    expect((await case_(/Règles témoins/)).checked).toBe(false);
    expect(screen.getByText(/Défini par votre organisation/)).toBeTruthy();
  });

  it("aucune stratégie : rien n'est grisé", async () => {
    bureau({ beta: null });
    render(
      <ReglagesApprentissage
        settings={{ temoins: true } as CorrectionSettings}
        setSettings={vi.fn()}
      />,
    );
    expect((await case_(/Règles témoins/)).disabled).toBe(false);
    expect(screen.queryByText(/organisation/)).toBeNull();
  });

  it("MisesAJour=0 : la rubrique le dit au lieu de proposer une recherche", async () => {
    bureau({ misesAJour: false });
    const status = { currentVersion: "0.11.0", mode: "inactive", phase: "idle" };
    const update = { status, check: vi.fn(), install: vi.fn(), openReleasePage: vi.fn() };
    render(<UpdateSettings update={update as never} />);
    expect(await screen.findByText(/Défini par votre organisation/)).toBeTruthy();
    expect(screen.queryByText(/pas encore actives/)).toBeNull();
  });

  it("liste verrouillée et démarrage imposé : cases grisées", async () => {
    bureau(
      {
        applicationsAutorisees: ["firefox"],
        applicationsVerrouillees: true,
        demarrageSession: true,
      },
      {
        integration_reglages: {
          arrierePlan: true,
          demarrageSession: true,
          applications: ["firefox"],
          raccourci: null,
        },
        integration_applications: [
          { id: "firefox", nom: "Firefox", suggeree: true },
          { id: "gedit", nom: "Éditeur de texte", suggeree: false },
        ],
        integration_wayland: false,
      },
    );
    render(<ReglagesApplications />);
    await vi.waitFor(async () => expect((await case_(/Éditeur de texte/)).disabled).toBe(true));
    expect((await case_(/Firefox/)).checked).toBe(true);
    expect((await case_(/Démarrer avec la session/)).disabled).toBe(true);
  });

  it("point d'accès imposé : l'adresse n'est pas modifiable", async () => {
    bureau({ modeleLlmUrl: "https://llm.interne.fr" });
    const settings = {
      editable: true,
      configured: true,
      llmTarget: "https://llm.interne.fr",
      llmModelName: "",
      llmDisableThinking: true,
      hasApiKey: false,
    };
    render(<LlmSettings settings={settings} onSaved={vi.fn()} />);
    expect(await screen.findByText(/Défini par votre organisation/)).toBeTruthy();
    screen.getByRole("button", { name: "Modifier" }).click();
    expect(((await screen.findByLabelText("Adresse")) as HTMLInputElement).disabled).toBe(true);
  });
});
