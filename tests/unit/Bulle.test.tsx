import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import { Bulle } from "../../src/components/Bulle";
import { Output } from "../../src/components/Output";

function bureau(selection: unknown) {
  const invoke = vi.fn((commande: string) =>
    Promise.resolve(commande === "integration_selection" ? selection : undefined),
  );
  (window as { __TAURI__?: unknown }).__TAURI__ = { core: { invoke, Channel: class {} } };
  return invoke;
}

afterEach(() => delete (window as { __TAURI__?: unknown }).__TAURI__);

// #161 : la bulle explique un refus ou une sélection vide ; Échap la ferme.
describe("Bulle de correction", () => {
  it("application non autorisée : dit où l'autoriser", async () => {
    bureau({ etat: "refusee", application: "XTerm" });
    render(<Bulle />);
    expect(await screen.findByText(/Application non autorisée \(XTerm\)/)).toBeTruthy();
  });

  // #168 : sous macOS, sans la permission Accessibilité, la bulle dit où l'accorder.
  it("permission Accessibilité manquante : dit où l'accorder", async () => {
    bureau({ etat: "permission" });
    render(<Bulle />);
    expect(await screen.findByText(/permission Accessibilité/)).toBeTruthy();
  });

  it("sélection vide, puis Échap ferme la bulle sans rien changer", async () => {
    const invoke = bureau({ etat: "vide" });
    render(<Bulle />);
    expect(await screen.findByText(/Aucun texte sélectionné/)).toBeTruthy();
    fireEvent.keyDown(window, { key: "Escape" });
    expect(invoke).toHaveBeenCalledWith("integration_fermer", undefined);
  });

  it("Remplacer et Ignorer à la place de Copier et Réinitialiser", () => {
    const onCopy = vi.fn();
    render(
      <Output
        bulle
        outputText="Ils ont fini."
        corrections={[]}
        stats={{ processingTime: 0, modificationCount: 0 }}
        isLoading={false}
        onCopy={onCopy}
        onReset={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Remplacer" }));
    expect(onCopy).toHaveBeenCalledWith("Ils ont fini.");
    expect(screen.getByRole("button", { name: "Ignorer" })).toBeTruthy();
    expect(screen.queryByText("Résultat corrigé")?.closest(".hidden")).toBeTruthy();
  });

  it("clavier seul : focus sur Remplacer, flèches vers Ignorer (#178)", () => {
    const onCopy = vi.fn();
    render(
      <Output
        bulle
        outputText="Ils ont fini."
        corrections={[]}
        stats={{ processingTime: 0, modificationCount: 0 }}
        isLoading={false}
        onCopy={onCopy}
        onReset={vi.fn()}
      />,
    );
    const remplacer = screen.getByRole("button", { name: "Remplacer" });
    expect(document.activeElement).toBe(remplacer);
    fireEvent.keyDown(remplacer, { key: "ArrowRight" });
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Ignorer" }));
    fireEvent.keyDown(document.activeElement!, { key: "ArrowLeft" });
    expect(document.activeElement).toBe(remplacer);
  });
});
