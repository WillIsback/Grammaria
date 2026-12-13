import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import { ReglagesApplications } from "../../src/components/ReglagesApplications";

function bureau(reglages: Record<string, unknown>) {
  const applications = [
    { id: "firefox", nom: "Firefox", suggeree: true },
    { id: "gedit", nom: "Éditeur de texte", suggeree: false },
  ];
  const invoke = vi.fn((commande: string, args?: { reglages: unknown }) =>
    Promise.resolve(
      commande === "integration_enregistrer"
        ? args?.reglages
        : commande === "integration_applications"
          ? applications
          : reglages,
    ),
  );
  (window as { __TAURI__?: unknown }).__TAURI__ = { core: { invoke, Channel: class {} } };
  return invoke;
}

afterEach(() => delete (window as { __TAURI__?: unknown }).__TAURI__);

// #159 : arrière-plan et démarrage avec la session, coupés par défaut.
describe("Paramètres → Applications", () => {
  it("coupé par défaut : le démarrage avec la session attend l'arrière-plan", async () => {
    const invoke = bureau({ arrierePlan: false, demarrageSession: false, applications: [] });
    render(<ReglagesApplications />);
    const arrierePlan = await screen.findByRole("checkbox", { name: /Rester en arrière-plan/ });
    const session = screen.getByRole("checkbox", { name: /Démarrer avec la session/ });
    expect((arrierePlan as HTMLInputElement).checked).toBe(false);
    expect((session as HTMLInputElement).disabled).toBe(true);

    fireEvent.click(arrierePlan);
    expect(invoke).toHaveBeenLastCalledWith("integration_enregistrer", {
      reglages: { arrierePlan: true, demarrageSession: false, applications: [] },
    });
    await vi.waitFor(() => expect((session as HTMLInputElement).disabled).toBe(false));
  });
});

// #162 : une case par application détectée, toutes coupées par défaut.
describe("Paramètres → Applications autorisées", () => {
  it("autorise une application, et le filtre réduit la liste", async () => {
    const invoke = bureau({ arrierePlan: false, demarrageSession: false, applications: [] });
    render(<ReglagesApplications />);
    const firefox = await screen.findByRole("checkbox", { name: /Firefox/ });
    expect((firefox as HTMLInputElement).checked).toBe(false);
    fireEvent.click(firefox);
    expect(invoke).toHaveBeenLastCalledWith("integration_enregistrer", {
      reglages: { arrierePlan: false, demarrageSession: false, applications: ["firefox"] },
    });
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "édit" } });
    expect(screen.queryByRole("checkbox", { name: /Firefox/ })).toBeNull();
    expect(screen.getByRole("checkbox", { name: /Éditeur de texte/ })).toBeTruthy();
  });
});
