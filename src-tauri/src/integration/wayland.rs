//! Capture sous Wayland (#187), sans simulation de touches par enigo : outils
//! `wl-clipboard` (`wl-paste`, `wl-copy`), `hyprctl` et `wtype`, appelés par
//! des commandes (aucune dépendance). Le déclencheur est `grammaria --corriger`,
//! lié à un raccourci du bureau ; le portail GlobalShortcuts n'est pas géré ici.

use std::io::{ErrorKind, Write};
use std::process::{Command, Stdio};

/// Comment capturer, selon la session.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Session {
    /// X11, Windows, macOS : Ctrl+C / Ctrl+V simulés (enigo).
    Native,
    /// Hyprland : fenêtre active par `hyprctl`, sélection primaire, `wtype`.
    Hyprland,
    /// Autre compositeur Wayland : presse-papiers seul, fenêtre active illisible.
    Wayland,
}

impl Session {
    pub fn lire() -> Self {
        Self::depuis(cfg!(target_os = "linux"), |v| std::env::var(v).ok())
    }

    /// `var` lit une variable d'environnement (paramètre, pour les tests).
    pub(super) fn depuis(linux: bool, var: impl Fn(&str) -> Option<String>) -> Self {
        let wayland = linux
            && (var("XDG_SESSION_TYPE").as_deref() == Some("wayland")
                || var("WAYLAND_DISPLAY").is_some());
        match () {
            _ if !wayland => Self::Native,
            _ if var("HYPRLAND_INSTANCE_SIGNATURE").is_some() => Self::Hyprland,
            _ => Self::Wayland,
        }
    }
}

/// Commande à lier au raccourci du bureau : l'AppImage si c'en est une.
pub(super) fn commande_corriger(appimage: Option<&str>) -> String {
    match appimage.filter(|c| !c.is_empty()) {
        Some(chemin) if chemin.contains(' ') => format!("\"{chemin}\" {}", super::ARG_CORRIGER),
        Some(chemin) => format!("{chemin} {}", super::ARG_CORRIGER),
        None => format!("grammaria {}", super::ARG_CORRIGER),
    }
}

/// Classe (minuscules) de la fenêtre active d'après `hyprctl activewindow -j`.
pub(super) fn classe_active(json: &str) -> Option<String> {
    let valeur: serde_json::Value = serde_json::from_str(json).ok()?;
    let classe = valeur.get("class")?.as_str()?.trim().to_lowercase();
    (!classe.is_empty()).then_some(classe)
}

pub(super) fn fenetre_active() -> Option<String> {
    let sortie = Command::new("hyprctl")
        .args(["activewindow", "-j"])
        .output()
        .ok()?;
    classe_active(&String::from_utf8_lossy(&sortie.stdout))
}

/// Arguments de `wl-paste` : texte seul, sans retour à la ligne ajouté.
pub(super) fn arguments_lecture(primaire: bool) -> Vec<&'static str> {
    let mut args = vec!["--no-newline", "--type", "text"];
    if primaire {
        args.insert(0, "--primary");
    }
    args
}

const SANS_WL_CLIPBOARD: &str =
    "wl-clipboard est introuvable : installez-le (paquet wl-clipboard) pour corriger sous Wayland.";

/// Sélection primaire (texte surligné) ou presse-papiers ; vide si rien de texte.
pub(super) fn lire(primaire: bool) -> Result<String, String> {
    match Command::new("wl-paste")
        .args(arguments_lecture(primaire))
        .stderr(Stdio::null())
        .output()
    {
        Ok(sortie) if sortie.status.success() => {
            Ok(String::from_utf8_lossy(&sortie.stdout).into_owned())
        }
        Ok(_) => Ok(String::new()),
        Err(e) if e.kind() == ErrorKind::NotFound => Err(SANS_WL_CLIPBOARD.into()),
        Err(e) => Err(format!("wl-paste : {e}")),
    }
}

/// Met `texte` dans le presse-papiers (`wl-copy` reste en arrière-plan pour le servir).
pub(super) fn ecrire(texte: &str) -> Result<(), String> {
    let mut copie = Command::new("wl-copy")
        .stdin(Stdio::piped())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|e| match e.kind() {
            ErrorKind::NotFound => SANS_WL_CLIPBOARD.to_string(),
            _ => format!("wl-copy : {e}"),
        })?;
    let envoi = copie
        .stdin
        .take()
        .map(|mut e| e.write_all(texte.as_bytes()));
    let fin = copie.wait().map_err(|e| e.to_string())?;
    match envoi {
        Some(Ok(())) if fin.success() => Ok(()),
        _ => Err("wl-copy a échoué.".into()),
    }
}

/// Arguments de `wtype` pour Ctrl+V.
pub(super) const ARGS_COLLER: [&str; 5] = ["-M", "ctrl", "v", "-m", "ctrl"];

/// Vrai si `wtype` (clavier virtuel) est installé.
pub(super) fn wtype_present(path: Option<&str>) -> bool {
    path.is_some_and(|p| std::env::split_paths(p).any(|d| d.join("wtype").is_file()))
}

pub(super) fn coller() -> Result<(), String> {
    let statut = Command::new("wtype")
        .args(ARGS_COLLER)
        .status()
        .map_err(|e| format!("wtype : {e}"))?;
    statut
        .success()
        .then_some(())
        .ok_or_else(|| "wtype a échoué.".into())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn session(vars: &[(&str, &str)], linux: bool) -> Session {
        Session::depuis(linux, |v| {
            vars.iter()
                .find(|(n, _)| *n == v)
                .map(|(_, val)| val.to_string())
        })
    }

    #[test]
    fn la_strategie_suit_la_session() {
        assert_eq!(
            session(&[("XDG_SESSION_TYPE", "x11")], true),
            Session::Native
        );
        assert_eq!(session(&[], true), Session::Native);
        let hypr = [
            ("WAYLAND_DISPLAY", "wayland-1"),
            ("HYPRLAND_INSTANCE_SIGNATURE", "abc"),
        ];
        assert_eq!(session(&hypr, true), Session::Hyprland);
        assert_eq!(
            session(&hypr, false),
            Session::Native,
            "hors Linux : inchangé"
        );
        let gnome = [("XDG_SESSION_TYPE", "wayland")];
        assert_eq!(session(&gnome, true), Session::Wayland);
    }

    #[test]
    fn la_classe_hyprland_est_lue_en_minuscules() {
        let json = r#"{"address":"0x1","class":"Brave-browser","title":"Mail","pid":42}"#;
        assert_eq!(classe_active(json).as_deref(), Some("brave-browser"));
        assert_eq!(classe_active(r#"{"class":""}"#), None);
        assert_eq!(classe_active("{}"), None);
        assert_eq!(classe_active("Invalid"), None, "aucune fenêtre active");
    }

    #[test]
    fn commandes_construites() {
        assert_eq!(commande_corriger(None), "grammaria --corriger");
        assert_eq!(commande_corriger(Some("")), "grammaria --corriger");
        assert_eq!(
            commande_corriger(Some("/home/w/Grammaria.AppImage")),
            "/home/w/Grammaria.AppImage --corriger"
        );
        assert_eq!(
            commande_corriger(Some("/home/w/Mes apps/G.AppImage")),
            "\"/home/w/Mes apps/G.AppImage\" --corriger"
        );
        assert_eq!(
            arguments_lecture(true),
            ["--primary", "--no-newline", "--type", "text"]
        );
        assert_eq!(arguments_lecture(false), ["--no-newline", "--type", "text"]);
        assert_eq!(ARGS_COLLER.join(" "), "-M ctrl v -m ctrl");
    }

    #[test]
    fn wtype_cherche_dans_le_path() {
        let dossier = tempfile::tempdir().unwrap();
        let path = dossier.path().to_str().unwrap();
        assert!(!wtype_present(Some(path)));
        assert!(!wtype_present(None));
        std::fs::write(dossier.path().join("wtype"), "").unwrap();
        assert!(wtype_present(Some(path)));
    }
}
