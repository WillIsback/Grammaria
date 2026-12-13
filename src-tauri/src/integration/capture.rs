use std::thread::sleep;
use std::time::Duration;

use enigo::{Direction, Enigo, Key, Keyboard, NewConError, Settings};
use tauri::{AppHandle, Manager};
use tauri_plugin_clipboard_manager::ClipboardExt;

use super::bulle::ouvrir_bulle;
use super::{Integration, Selection};
use crate::applications;
use crate::logs;

pub(super) struct Capture {
    pub(super) selection: Selection,
    pub(super) source: Source,
}

/// Où va le texte accepté : presse-papiers d'avant la copie, rendu à la fin
/// (texte seulement), ou canal d'une extension de navigateur (#163).
pub(super) enum Source {
    PressePapiers(Option<String>),
    Extension(std::sync::mpsc::Sender<Option<String>>),
}

/// Raccourci pressé : copie la sélection si l'application est autorisée, puis ouvre la bulle.
pub(super) fn capturer(app: &AppHandle) {
    let etat = app.state::<Integration>();
    let autorisees = etat.reglages().applications;
    let id = applications::premier_plan().unwrap_or_default();
    // Sans correspondance directe, l'application installée qui porte cet alias (#188).
    let reconnue = (!applications::autorisee(&id, &autorisees))
        .then(|| applications::reconnaitre(&id))
        .flatten();
    let autorisee = match &reconnue {
        None => applications::autorisee(&id, &autorisees),
        Some(a) => applications::autorisee(&a.id, &autorisees),
    };
    let capture = match () {
        _ if autorisee && sans_permission() => Capture {
            selection: Selection::Permission,
            source: Source::PressePapiers(None),
        },
        _ if autorisee => copier_selection(app),
        _ => Capture {
            selection: Selection::Refusee {
                application: reconnue.map_or(id, |a| a.nom),
            },
            source: Source::PressePapiers(None),
        },
    };
    ouvrir(app, capture, None);
}

/// Bulle près du curseur, ou de `point` (champ d'une extension, pixels physiques).
pub(super) fn ouvrir(app: &AppHandle, capture: Capture, point: Option<(f64, f64)>) {
    let etat = app.state::<Integration>();
    *etat.capture.lock().unwrap_or_else(|e| e.into_inner()) = Some(capture);
    if let Err(erreur) = ouvrir_bulle(app, point) {
        logs::ecrire(
            logs::Niveau::Erreur,
            "intégration",
            &format!("Bulle : {erreur}"),
        );
    }
}

/// Ctrl+C simulé, puis lecture du presse-papiers (vidé avant, pour savoir si la copie a eu lieu).
fn copier_selection(app: &AppHandle) -> Capture {
    let presse_papiers = app.clipboard();
    let origine = presse_papiers.read_text().ok();
    let _ = presse_papiers.clear();
    if let Err(erreur) = combinaison('c') {
        logs::ecrire(
            logs::Niveau::Erreur,
            "intégration",
            &format!("Copie : {erreur}"),
        );
    }
    for _ in 0..15 {
        sleep(Duration::from_millis(30));
        if let Ok(copie) = presse_papiers.read_text() {
            if !copie.trim().is_empty() {
                return Capture {
                    selection: Selection::Texte { texte: copie },
                    source: Source::PressePapiers(origine),
                };
            }
        }
    }
    rendre_presse_papiers(app, origine);
    Capture {
        selection: Selection::Vide,
        source: Source::PressePapiers(None),
    }
}

/// ⌘ sous macOS (#168), Ctrl ailleurs.
const MODIFICATEUR: Key = if cfg!(target_os = "macos") {
    Key::Meta
} else {
    Key::Control
};

/// macOS sans la permission Accessibilité : enigo ouvre alors la demande du système.
fn sans_permission() -> bool {
    cfg!(target_os = "macos")
        && matches!(
            Enigo::new(&Settings::default()),
            Err(NewConError::NoPermission)
        )
}

/// Ctrl (⌘ sous macOS) + `lettre`, après avoir relâché les modificateurs restés enfoncés.
pub(super) fn combinaison(lettre: char) -> Result<(), String> {
    let mut clavier = Enigo::new(&Settings::default()).map_err(|e| e.to_string())?;
    for touche in [Key::Shift, Key::Alt, Key::Meta, Key::Control] {
        let _ = clavier.key(touche, Direction::Release);
    }
    clavier
        .key(MODIFICATEUR, Direction::Press)
        .map_err(|e| e.to_string())?;
    let frappe = clavier.key(Key::Unicode(lettre), Direction::Click);
    clavier
        .key(MODIFICATEUR, Direction::Release)
        .map_err(|e| e.to_string())?;
    frappe.map_err(|e| e.to_string())
}

pub(super) fn rendre_presse_papiers(app: &AppHandle, origine: Option<String>) {
    let presse_papiers = app.clipboard();
    let _ = match origine {
        Some(texte) => presse_papiers.write_text(texte),
        None => presse_papiers.clear(),
    };
}
