import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vite-plus/test";
import { LlmSettings } from "../../src/components/LlmSettings";
import type { ServerSettings } from "../../src/services/settings";

const base: ServerSettings = {
  editable: true,
  configured: false,
  llmTarget: "",
  llmModelName: "",
  llmDisableThinking: false,
  hasApiKey: false,
};

function jsonResponse(body: unknown, ok = true) {
  return Promise.resolve({ ok, status: ok ? 200 : 400, json: () => Promise.resolve(body) });
}

describe("LlmSettings — serveur du modèle (application de bureau)", () => {
  it("invite à configurer le modèle au premier lancement", () => {
    render(<LlmSettings settings={base} onSaved={vi.fn()} />);
    expect(screen.getByRole("status").textContent).toContain("pour commencer");
  });

  it("settings.json illisible : avertissement clair à la place de l'invitation", () => {
    render(<LlmSettings settings={{ ...base, settingsUnreadable: true }} onSaved={vi.fn()} />);
    expect(screen.getByRole("alert").textContent).toBe(
      "Vos réglages n’ont pas pu être lus. Saisissez à nouveau l’adresse du modèle et la clé.",
    );
    expect(screen.queryByText(/pour commencer/)).toBeNull();
  });

  it("serveur web ou réglages lisibles (champ absent ou faux) : pas d'avertissement", () => {
    render(<LlmSettings settings={{ ...base, settingsUnreadable: false }} onSaved={vi.fn()} />);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("bureau : dit où est rangée la clé enregistrée (trousseau ou fichier)", () => {
    const avecCle = { ...base, configured: true, llmTarget: "https://api.exemple.fr" };
    const { rerender } = render(
      <LlmSettings
        settings={{ ...avecCle, hasApiKey: true, apiKeyStorage: "trousseau" }}
        onSaved={vi.fn()}
      />,
    );
    expect(screen.getByText("Clé protégée par le trousseau de votre système.")).toBeTruthy();
    expect(screen.queryByText(/Aucun trousseau/)).toBeNull();

    rerender(
      <LlmSettings
        settings={{ ...avecCle, hasApiKey: true, apiKeyStorage: "fichier" }}
        onSaved={vi.fn()}
      />,
    );
    expect(
      screen.getByText(
        "Aucun trousseau disponible sur ce système : la clé est gardée dans un fichier lisible par votre seul compte.",
      ),
    ).toBeTruthy();
    expect(screen.queryByText(/protégée par le trousseau/)).toBeNull();
  });

  it("sans clé, ou sur le serveur web (champ absent) : aucune phrase sur le stockage", () => {
    const { rerender } = render(
      <LlmSettings settings={{ ...base, apiKeyStorage: "aucune" }} onSaved={vi.fn()} />,
    );
    expect(screen.queryByText(/trousseau/)).toBeNull();
    rerender(<LlmSettings settings={{ ...base, hasApiKey: true }} onSaved={vi.fn()} />);
    expect(screen.queryByText(/trousseau/)).toBeNull();
  });

  const configure = { ...base, configured: true, llmTarget: "https://api.example.com" };

  function assistant(adresse?: string, cle?: string) {
    fireEvent.click(screen.getByRole("button", { name: /Configurer le serveur|Modifier/ }));
    if (adresse !== undefined)
      fireEvent.change(screen.getByLabelText("Adresse"), { target: { value: adresse } });
    fireEvent.click(screen.getByRole("button", { name: "Suivant" }));
    if (cle !== undefined)
      fireEvent.change(screen.getByLabelText(/Clé API/), { target: { value: cle } });
    fireEvent.click(screen.getByRole("button", { name: "Terminer" }));
  }

  function corps(fetchMock: ReturnType<typeof vi.fn>, n = 0) {
    const [url, init] = fetchMock.mock.calls[n] as unknown as [string, RequestInit];
    expect(url).toBe("/api/settings");
    expect(init.method).toBe("PUT");
    return JSON.parse(init.body as string);
  }

  it("un seul bouton au premier lancement ; l'assistant n'écrit qu'à « Terminer »", async () => {
    const saved = {
      ...base,
      configured: true,
      llmTarget: "http://localhost:11434",
      hasApiKey: true,
    };
    const fetchMock = vi.fn(() => jsonResponse(saved));
    globalThis.fetch = fetchMock as unknown as typeof fetch;
    const onSaved = vi.fn();
    render(<LlmSettings settings={base} onSaved={onSaved} />);
    expect(screen.getAllByRole("button").map((b) => b.textContent)).toEqual([
      "Configurer le serveur",
    ]);

    fireEvent.click(screen.getByRole("button", { name: "Configurer le serveur" }));
    fireEvent.change(screen.getByLabelText("Adresse"), {
      target: { value: "http://localhost:11434/v1" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Suivant" }));
    expect(fetchMock).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText(/Clé API/), { target: { value: "sk-test" } });
    fireEvent.click(screen.getByRole("button", { name: "Terminer" }));

    await waitFor(() => expect(onSaved).toHaveBeenCalledWith(saved));
    expect(corps(fetchMock)).toEqual({
      llmTarget: "http://localhost:11434/v1",
      llmApiKey: "sk-test",
    });
  });

  it("« Annuler » referme l'assistant sans rien écrire", () => {
    const fetchMock = vi.fn();
    globalThis.fetch = fetchMock as unknown as typeof fetch;
    render(<LlmSettings settings={configure} onSaved={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "Modifier" }));
    fireEvent.click(screen.getByRole("button", { name: "Annuler" }));
    expect(screen.getByRole("button", { name: "Modifier" })).toBeTruthy();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("résumé : adresse, clé, et rappel d'une connexion http hors du poste", () => {
    const { rerender } = render(
      <LlmSettings settings={{ ...configure, llmTarget: "http://gpu:8000" }} onSaved={vi.fn()} />,
    );
    expect(screen.getByText("http://gpu:8000")).toBeTruthy();
    expect(screen.getByText(/non chiffrée/)).toBeTruthy();
    rerender(
      <LlmSettings
        settings={{ ...configure, llmTarget: "http://localhost:11434" }}
        onSaved={vi.fn()}
      />,
    );
    expect(screen.queryByText(/non chiffrée/)).toBeNull();
  });

  it("une clé laissée vide n'efface pas la clé enregistrée", async () => {
    const settings = { ...configure, hasApiKey: true };
    const fetchMock = vi.fn(() => jsonResponse(settings));
    globalThis.fetch = fetchMock as unknown as typeof fetch;
    render(<LlmSettings settings={settings} onSaved={vi.fn()} />);
    assistant();
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    expect(corps(fetchMock)).toEqual({ llmTarget: "https://api.example.com" });
  });

  it("affiche l'erreur renvoyée par le serveur et garde l'assistant ouvert", async () => {
    globalThis.fetch = vi.fn(() =>
      jsonResponse({ error: "L'adresse du modèle doit commencer par http:// ou https://." }, false),
    ) as unknown as typeof fetch;
    render(<LlmSettings settings={base} onSaved={vi.fn()} />);
    assistant("http://x");
    await waitFor(() => expect(screen.getByText(/doit commencer par http/)).toBeTruthy());
    expect(screen.getByRole("button", { name: "Terminer" })).toBeTruthy();
  });

  // Issue #10 : le raisonnement du modèle rendait la correction ~7 fois plus lente.
  it("« Avancé » : couper le raisonnement s'enregistre aussitôt", async () => {
    const settings = { ...configure, llmDisableThinking: true };
    const fetchMock = vi.fn(() => jsonResponse(settings));
    globalThis.fetch = fetchMock as unknown as typeof fetch;
    render(<LlmSettings settings={settings} onSaved={vi.fn()} />);
    const box = screen.getByRole("checkbox", {
      name: /Couper le raisonnement/,
    }) as HTMLInputElement;
    expect(box.checked).toBe(true);
    fireEvent.click(box);
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    expect(corps(fetchMock)).toEqual({ llmDisableThinking: false });
  });
});
