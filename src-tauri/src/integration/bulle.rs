use std::thread::sleep;
use std::time::Duration;

use tauri::{AppHandle, Manager, WebviewUrl, WebviewWindow, WebviewWindowBuilder};
use tauri_plugin_clipboard_manager::ClipboardExt;
use tauri_plugin_global_shortcut::{Code, GlobalShortcutExt, Shortcut};

use super::capture::{combinaison, rendre_presse_papiers, Source};
use super::{wayland, Integration};
use crate::logs;

const BULLE: &str = "bulle";
pub(super) const LARGEUR_BULLE: f64 = 440.0;
/// Hauteur de départ et bornes ; la bulle s'ajuste ensuite à son contenu (#175).
pub(super) const HAUTEUR_BULLE: (f64, f64, f64) = (160.0, 96.0, 560.0);
/// Échap ferme la bulle même quand le gestionnaire de fenêtres lui refuse le focus (#174).
pub(super) fn echap() -> Shortcut {
    Shortcut::new(None, Code::Escape)
}

/// Bulle sans bordure près du curseur (#161) ou de `point` (#163), recréée à chaque demande.
pub(super) fn ouvrir_bulle(app: &AppHandle, point: Option<(f64, f64)>) -> tauri::Result<()> {
    if let Some(ancienne) = app.get_webview_window(BULLE) {
        ancienne.destroy()?;
    }
    // Placée pour tenir à l'écran à sa hauteur maximale : l'ajuster ne la déplace pas.
    let (largeur, (hauteur, _, hauteur_max)) = (LARGEUR_BULLE, HAUTEUR_BULLE);
    let mut position = (100.0, 100.0);
    let curseur = point.or_else(|| app.cursor_position().ok().map(|c| (c.x, c.y)));
    if let Some((x, y)) = curseur {
        if let Ok(Some(ecran)) = app.monitor_from_point(x, y) {
            let echelle = ecran.scale_factor();
            let (ox, oy) = (f64::from(ecran.position().x), f64::from(ecran.position().y));
            let largeur_ecran = f64::from(ecran.size().width) / echelle;
            let hauteur_ecran = f64::from(ecran.size().height) / echelle;
            let (cx, cy) = ((x - ox) / echelle, (y - oy) / echelle);
            position = (
                ox / echelle + (cx + 12.0).min(largeur_ecran - largeur).max(0.0),
                oy / echelle + (cy + 12.0).min(hauteur_ecran - hauteur_max).max(0.0),
            );
        }
    }
    let page = WebviewUrl::App("index.html?vue=bulle".into());
    let bulle = crate::proteger(WebviewWindowBuilder::new(app, BULLE, page))
        // Titre propre sous Wayland, pour une règle « flottante » du compositeur (#187).
        .title(match super::wayland() {
            true => "Grammaria - bulle",
            false => "Grammaria",
        })
        .decorations(false)
        .always_on_top(true)
        .skip_taskbar(true)
        .resizable(false)
        .inner_size(largeur, hauteur)
        .position(position.0, position.1)
        .focused(true)
        .build()?;
    // Le gestionnaire de fenêtres peut ignorer `focused` : on redemande, et Échap
    // est pris au niveau du système le temps de la bulle.
    std::thread::spawn(move || {
        for _ in 0..3 {
            sleep(Duration::from_millis(80));
            if bulle.is_focused().unwrap_or(true) || bulle.set_focus().is_err() {
                break;
            }
        }
    });
    let _ = app.global_shortcut().register(echap());
    Ok(())
}

pub(super) fn bulle_seulement(fenetre: &WebviewWindow) -> Result<(), String> {
    (fenetre.label() == BULLE)
        .then_some(())
        .ok_or_else(|| "Réservé à la bulle.".into())
}

/// Ferme la bulle, puis rend le presse-papiers d'origine (après `texte` recollé s'il y en a un).
/// Extension (#163) : `texte` repart par le canal, le presse-papiers n'est pas touché.
pub(super) fn terminer(app: &AppHandle, texte: Option<String>) {
    let source = app
        .state::<Integration>()
        .capture
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .take()
        .map_or(Source::PressePapiers(None), |c| c.source);
    if let Some(bulle) = app.get_webview_window(BULLE) {
        let _ = bulle.destroy();
    }
    let _ = app.global_shortcut().unregister(echap());
    let origine = match source {
        Source::Extension(canal) => return drop(canal.send(texte)),
        Source::Wayland(coller) => {
            return drop(std::thread::spawn(move || {
                texte.map(|t| recoller_wayland(&t, coller))
            }))
        }
        Source::PressePapiers(origine) => origine,
    };
    let app = app.clone();
    std::thread::spawn(move || {
        if let Some(texte) = texte {
            // Le temps que l'application d'origine reprenne le focus.
            sleep(Duration::from_millis(200));
            if app.clipboard().write_text(texte).is_ok() {
                if let Err(erreur) = combinaison('v') {
                    logs::ecrire(
                        logs::Niveau::Erreur,
                        "intégration",
                        &format!("Collage : {erreur}"),
                    );
                }
                sleep(Duration::from_millis(300));
            }
        }
        rendre_presse_papiers(&app, origine);
    });
}

/// Wayland (#187) : texte accepté dans le presse-papiers, puis Ctrl+V par `wtype`
/// si `coller` ; sinon il y reste, à coller avec Ctrl+V.
fn recoller_wayland(texte: &str, coller: bool) {
    let resultat = wayland::ecrire(texte).and_then(|()| match coller {
        true => {
            sleep(Duration::from_millis(200));
            wayland::coller()
        }
        false => Ok(()),
    });
    if let Err(erreur) = resultat {
        logs::ecrire(
            logs::Niveau::Erreur,
            "intégration",
            &format!("Collage : {erreur}"),
        );
    }
}
