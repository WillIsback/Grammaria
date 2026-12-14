import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import { ReglagesApplications } from "../../src/components/ReglagesApplications";

function bureau(reglages: Record<string, unknown>, wayland: unknown = null) {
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
          : commande === "integration_wayland"
            ? wayland
            : commande === "strategies_lire"
              ? {}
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
    const invoke = bureau({
      arrierePlan: false,
      demarrageSession: false,
      applications: [],
      raccourci: null,
    });
    render(<ReglagesApplications />);
    const arrierePlan = await screen.findByRole("checkbox", { name: /Rester en arrière-plan/ });
    const session = screen.getByRole("checkbox", { name: /Démarrer avec la session/ });
    expect((arrierePlan as HTMLInputElement).checked).toBe(false);
    expect((session as HTMLInputElement).disabled).toBe(true);

    fireEvent.click(arrierePlan);
    expect(invoke).toHaveBeenLastCalledWith("integration_enregistrer", {
      reglages: { arrierePlan: true, demarrageSession: false, applications: [], raccourci: null },
    });
    await vi.waitFor(() => expect((session as HTMLInputElement).disabled).toBe(false));
  });
});

// #162 : une case par application détectée, toutes coupées par défaut.
describe("Paramètres → Applications autorisées", () => {
  it("autorise une application, et le filtre réduit la liste", async () => {
    const invoke = bureau({
      arrierePlan: false,
      demarrageSession: false,
      applications: [],
      raccourci: null,
    });
    render(<ReglagesApplications />);
    const firefox = await screen.findByRole("checkbox", { name: /Firefox/ });
    expect((firefox as HTMLInputElement).checked).toBe(false);
    fireEvent.click(firefox);
    expect(invoke).toHaveBeenLastCalledWith("integration_enregistrer", {
      reglages: {
        arrierePlan: false,
        demarrageSession: false,
        applications: ["firefox"],
        raccourci: null,
      },
    });
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "édit" } });
    expect(screen.queryByRole("checkbox", { name: /Firefox/ })).toBeNull();
    expect(screen.getByRole("checkbox", { name: /Éditeur de texte/ })).toBeTruthy();
  });
});

// #160 : raccourci coupé par défaut ; sous Wayland, un message clair à la place.
describe("Paramètres → Raccourci global", () => {
  const base = { arrierePlan: false, demarrageSession: false, applications: [], raccourci: null };

  it("active le raccourci proposé", async () => {
    const invoke = bureau(base);
    render(<ReglagesApplications />);
    const caseRaccourci = await screen.findByRole("checkbox", { name: /par un raccourci/ });
    expect((caseRaccourci as HTMLInputElement).checked).toBe(false);
    fireEvent.click(caseRaccourci);
    expect(invoke).toHaveBeenLastCalledWith("integration_enregistrer", {
      reglages: { ...base, raccourci: "Ctrl+Shift+Space" },
    });
  });

  it("application cochée sans raccourci : invite à l'activer (#188)", async () => {
    bureau({
      arrierePlan: true,
      demarrageSession: false,
      applications: ["firefox"],
      raccourci: null,
    });
    render(<ReglagesApplications />);
    expect(await screen.findByText(/Activez le raccourci global/)).toBeTruthy();
  });

  it("sous Hyprland (#187), donne la ligne de hyprland.conf", async () => {
    bureau(base, { hyprland: true, commande: "/opt/G.AppImage --corriger" });
    render(<ReglagesApplications />);
    expect(
      await screen.findByText("bind = CTRL SHIFT, space, exec, /opt/G.AppImage --corriger"),
    ).toBeTruthy();
    expect(screen.getByText(/wtype pour recoller/)).toBeTruthy();
    expect(screen.queryByText(/n'est pas disponible/)).toBeNull();
    expect(screen.queryByRole("checkbox", { name: /par un raccourci/ })).toBeNull();
    expect(screen.getByRole("checkbox", { name: /Firefox/ })).toBeTruthy();
  });

  it("sous Wayland ailleurs, la commande à lier et le presse-papiers", async () => {
    bureau(base, { hyprland: false, commande: "grammaria --corriger" });
    render(<ReglagesApplications />);
    expect(await screen.findByText("grammaria --corriger")).toBeTruthy();
    expect(screen.getByText(/collez-le avec Ctrl\+V/)).toBeTruthy();
    expect(screen.getByText(/les applications autorisées ne s'appliquent pas/)).toBeTruthy();
  });
});
