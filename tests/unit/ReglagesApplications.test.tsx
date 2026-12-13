import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import { ReglagesApplications } from "../../src/components/ReglagesApplications";

function bureau(reglages: Record<string, unknown>) {
  const invoke = vi.fn((commande: string, args?: { reglages: unknown }) =>
    Promise.resolve(commande === "integration_enregistrer" ? args?.reglages : reglages),
  );
  (window as { __TAURI__?: unknown }).__TAURI__ = { core: { invoke, Channel: class {} } };
  return invoke;
}

afterEach(() => delete (window as { __TAURI__?: unknown }).__TAURI__);

// #159 : arrière-plan et démarrage avec la session, coupés par défaut.
describe("Paramètres → Applications", () => {
  it("coupé par défaut : le démarrage avec la session attend l'arrière-plan", async () => {
    const invoke = bureau({ arrierePlan: false, demarrageSession: false });
    render(<ReglagesApplications />);
    const arrierePlan = await screen.findByRole("checkbox", { name: /Rester en arrière-plan/ });
    const session = screen.getByRole("checkbox", { name: /Démarrer avec la session/ });
    expect((arrierePlan as HTMLInputElement).checked).toBe(false);
    expect((session as HTMLInputElement).disabled).toBe(true);

    fireEvent.click(arrierePlan);
    expect(invoke).toHaveBeenLastCalledWith("integration_enregistrer", {
      reglages: { arrierePlan: true, demarrageSession: false },
    });
    await vi.waitFor(() => expect((session as HTMLInputElement).disabled).toBe(false));
  });
});
