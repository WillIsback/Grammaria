//! Intégration aux applications (epic #158). Tout est coupé par défaut.
//!
//! - Arrière-plan (#159) : icône dans la zone de notification ; fermer la
//!   fenêtre la cache au lieu de quitter ; démarrage avec la session en option
//!   (lancé avec `--arriere-plan` : la fenêtre reste cachée).
//! - Applications autorisées (#162) : détection (`applications.rs`) et liste
//!   des applications où le raccourci répond.
//!
//! - Raccourci global (#160) : copie la sélection de l'application au premier
//!   plan (si elle est autorisée), l'ouvre dans la bulle (#161), recolle le
//!   texte accepté puis rend le presse-papiers d'origine. Le texte ne quitte
//!   pas la machine (hors modèle choisi par l'utilisateur) et n'est jamais
//!   écrit dans un journal. Sous Wayland, le raccourci n'est pas disponible.
//!
//! Les réglages sont dans `integration.json`, à côté de `settings.json`.

use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::thread::sleep;
use std::time::Duration;

use enigo::{Direction, Enigo, Key, Keyboard};
use serde::{Deserialize, Serialize};
use tauri::menu::{Menu, MenuItem};
use tauri::tray::TrayIconBuilder;
use tauri::{
    AppHandle, Manager, State, WebviewUrl, WebviewWindow, WebviewWindowBuilder, WindowEvent,
};
use tauri_plugin_autostart::ManagerExt;
use tauri_plugin_clipboard_manager::ClipboardExt;
use tauri_plugin_global_shortcut::{
    Code, GlobalShortcutExt, Shortcut, ShortcutEvent, ShortcutState,
};

use crate::applications::{self, Application};
use crate::logs;

pub const FICHIER: &str = "integration.json";
/// Argument du lancement avec la session : la fenêtre reste cachée.
pub const ARG_ARRIERE_PLAN: &str = "--arriere-plan";
const ICONE: &str = "grammaria";
const BULLE: &str = "bulle";
const LARGEUR_BULLE: f64 = 440.0;
/// Hauteur de départ et bornes ; la bulle s'ajuste ensuite à son contenu (#175).
const HAUTEUR_BULLE: (f64, f64, f64) = (160.0, 96.0, 560.0);
/// Échap ferme la bulle même quand le gestionnaire de fenêtres lui refuse le focus (#174).
fn echap() -> Shortcut {
    Shortcut::new(None, Code::Escape)
}

/// Réglages d'intégration, tous coupés par défaut.
#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Reglages {
    /// Fermer la fenêtre garde Grammaria dans la zone de notification.
    pub arriere_plan: bool,
    /// Démarrer avec la session (en arrière-plan).
    pub demarrage_session: bool,
    /// Applications où le raccourci répond (identifiants de `applications.rs`).
    pub applications: Vec<String>,
    /// Raccourci global (ex. « Ctrl+Shift+Space ») ; None : coupé.
    pub raccourci: Option<String>,
}

/// Ce que le raccourci a trouvé, lu par la bulle.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(tag = "etat", rename_all = "camelCase")]
pub enum Selection {
    Texte { texte: String },
    Vide,
    Refusee { application: String },
}

struct Capture {
    selection: Selection,
    /// Presse-papiers d'avant la copie, rendu à la fin (texte seulement).
    origine: Option<String>,
}

/// Vrai sous Wayland : ni raccourci global ni copier-coller simulé.
pub fn wayland() -> bool {
    cfg!(target_os = "linux")
        && (std::env::var("XDG_SESSION_TYPE").is_ok_and(|t| t == "wayland")
            || std::env::var_os("WAYLAND_DISPLAY").is_some())
}

pub struct Integration {
    chemin: PathBuf,
    reglages: Mutex<Reglages>,
    capture: Mutex<Option<Capture>>,
}

impl Integration {
    /// Un fichier absent ou illisible donne les valeurs par défaut (tout coupé).
    pub fn new(dossier: &Path) -> Self {
        let chemin = dossier.join(FICHIER);
        let reglages = fs::read_to_string(&chemin)
            .ok()
            .and_then(|texte| serde_json::from_str(&texte).ok())
            .unwrap_or_default();
        Self {
            chemin,
            reglages: Mutex::new(reglages),
            capture: Mutex::new(None),
        }
    }

    pub fn reglages(&self) -> Reglages {
        self.reglages
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .clone()
    }

    fn enregistrer(&self, reglages: &Reglages) -> Result<(), String> {
        let texte = serde_json::to_string_pretty(reglages).map_err(|e| e.to_string())?;
        fs::write(&self.chemin, texte).map_err(|e| format!("Réglages non enregistrés : {e}"))?;
        *self.reglages.lock().unwrap_or_else(|e| e.into_inner()) = reglages.clone();
        Ok(())
    }
}

/// Applique les réglages au démarrage (icône, démarrage, raccourci).
pub fn installer(app: &AppHandle) -> tauri::Result<()> {
    if let Err(erreur) = appliquer(app, &app.state::<Integration>().reglages()) {
        logs::ecrire(logs::Niveau::Erreur, "intégration", &erreur);
    }
    Ok(())
}

/// Plugin du raccourci global : la capture part au relâchement des touches,
/// pour que Ctrl+C ne se combine pas avec les touches du raccourci.
pub fn plugin_raccourci() -> tauri::plugin::TauriPlugin<tauri::Wry> {
    tauri_plugin_global_shortcut::Builder::new()
        .with_handler(|app, raccourci, evenement: ShortcutEvent| {
            if evenement.state == ShortcutState::Released {
                let app = app.clone();
                let echap = *raccourci == echap();
                std::thread::spawn(move || match echap {
                    true => terminer(&app, None),
                    false => capturer(&app),
                });
            }
        })
        .build()
}

/// Vrai si Grammaria a été lancée avec la session : la fenêtre reste cachée.
pub fn lance_en_arriere_plan(app: &AppHandle) -> bool {
    std::env::args().any(|a| a == ARG_ARRIERE_PLAN)
        && app.state::<Integration>().reglages().arriere_plan
}

/// Fermer la fenêtre principale la cache quand l'arrière-plan est actif.
pub fn sur_evenement_fenetre(fenetre: &tauri::Window, evenement: &WindowEvent) {
    if let WindowEvent::CloseRequested { api, .. } = evenement {
        if fenetre.label() == "main" && fenetre.state::<Integration>().reglages().arriere_plan {
            api.prevent_close();
            let _ = fenetre.hide();
        }
    }
}

fn afficher_fenetre(app: &AppHandle) {
    if let Some(fenetre) = app.get_webview_window("main") {
        let _ = fenetre.unminimize();
        let _ = fenetre.show();
        let _ = fenetre.set_focus();
    }
}

fn appliquer(app: &AppHandle, reglages: &Reglages) -> Result<(), String> {
    match (reglages.arriere_plan, app.tray_by_id(ICONE)) {
        (true, None) => {
            if let Err(erreur) = creer_icone(app) {
                logs::ecrire(
                    logs::Niveau::Erreur,
                    "intégration",
                    &format!("Icône : {erreur}"),
                );
            }
        }
        (false, Some(_)) => {
            let _ = app.remove_tray_by_id(ICONE);
        }
        _ => {}
    }
    let lanceur = app.autolaunch();
    let resultat = match (
        reglages.arriere_plan && reglages.demarrage_session,
        lanceur.is_enabled(),
    ) {
        (true, Ok(false)) => lanceur.enable(),
        (false, Ok(true)) => lanceur.disable(),
        _ => Ok(()),
    };
    if let Err(erreur) = resultat {
        logs::ecrire(
            logs::Niveau::Erreur,
            "intégration",
            &format!("Démarrage avec la session : {erreur}"),
        );
    }
    let raccourcis = app.global_shortcut();
    let _ = raccourcis.unregister_all();
    match &reglages.raccourci {
        Some(_) if wayland() => {
            Err("Sous Wayland, le raccourci global n'est pas disponible.".into())
        }
        Some(texte) => raccourcis
            .register(lire_raccourci(texte)?)
            .map_err(|e| format!("Raccourci « {texte} » indisponible (déjà pris ?) : {e}")),
        None => Ok(()),
    }
}

fn lire_raccourci(texte: &str) -> Result<Shortcut, String> {
    texte
        .parse()
        .map_err(|_| format!("Raccourci « {texte} » invalide (ex. Ctrl+Shift+Space)."))
}

/// Raccourci pressé : copie la sélection si l'application est autorisée, puis ouvre la bulle.
fn capturer(app: &AppHandle) {
    let etat = app.state::<Integration>();
    let autorisees = etat.reglages().applications;
    let id = applications::premier_plan().unwrap_or_default();
    // Sans correspondance directe, l'application installée qui porte cet alias (#188).
    let reconnue = (!applications::autorisee(&id, &autorisees))
        .then(|| applications::reconnaitre(&id))
        .flatten();
    let capture = match &reconnue {
        None if applications::autorisee(&id, &autorisees) => copier_selection(app),
        Some(a) if applications::autorisee(&a.id, &autorisees) => copier_selection(app),
        _ => Capture {
            selection: Selection::Refusee {
                application: reconnue.map_or(id, |a| a.nom),
            },
            origine: None,
        },
    };
    *etat.capture.lock().unwrap_or_else(|e| e.into_inner()) = Some(capture);
    if let Err(erreur) = ouvrir_bulle(app) {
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
                    origine,
                };
            }
        }
    }
    rendre_presse_papiers(app, origine);
    Capture {
        selection: Selection::Vide,
        origine: None,
    }
}

/// Ctrl + `lettre`, après avoir relâché les modificateurs restés enfoncés.
fn combinaison(lettre: char) -> Result<(), String> {
    let mut clavier = Enigo::new(&enigo::Settings::default()).map_err(|e| e.to_string())?;
    for touche in [Key::Shift, Key::Alt, Key::Meta] {
        let _ = clavier.key(touche, Direction::Release);
    }
    clavier
        .key(Key::Control, Direction::Press)
        .map_err(|e| e.to_string())?;
    let frappe = clavier.key(Key::Unicode(lettre), Direction::Click);
    clavier
        .key(Key::Control, Direction::Release)
        .map_err(|e| e.to_string())?;
    frappe.map_err(|e| e.to_string())
}

fn rendre_presse_papiers(app: &AppHandle, origine: Option<String>) {
    let presse_papiers = app.clipboard();
    let _ = match origine {
        Some(texte) => presse_papiers.write_text(texte),
        None => presse_papiers.clear(),
    };
}

/// Bulle sans bordure près du curseur (#161), recréée à chaque raccourci.
fn ouvrir_bulle(app: &AppHandle) -> tauri::Result<()> {
    if let Some(ancienne) = app.get_webview_window(BULLE) {
        ancienne.destroy()?;
    }
    // Placée pour tenir à l'écran à sa hauteur maximale : l'ajuster ne la déplace pas.
    let (largeur, (hauteur, _, hauteur_max)) = (LARGEUR_BULLE, HAUTEUR_BULLE);
    let mut position = (100.0, 100.0);
    if let Ok(curseur) = app.cursor_position() {
        if let Ok(Some(ecran)) = app.monitor_from_point(curseur.x, curseur.y) {
            let echelle = ecran.scale_factor();
            let (ox, oy) = (f64::from(ecran.position().x), f64::from(ecran.position().y));
            let largeur_ecran = f64::from(ecran.size().width) / echelle;
            let hauteur_ecran = f64::from(ecran.size().height) / echelle;
            let (cx, cy) = ((curseur.x - ox) / echelle, (curseur.y - oy) / echelle);
            position = (
                ox / echelle + (cx + 12.0).min(largeur_ecran - largeur).max(0.0),
                oy / echelle + (cy + 12.0).min(hauteur_ecran - hauteur_max).max(0.0),
            );
        }
    }
    let page = WebviewUrl::App("index.html?vue=bulle".into());
    let bulle = crate::proteger(WebviewWindowBuilder::new(app, BULLE, page))
        .title("Grammaria")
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

fn bulle_seulement(fenetre: &WebviewWindow) -> Result<(), String> {
    (fenetre.label() == BULLE)
        .then_some(())
        .ok_or_else(|| "Réservé à la bulle.".into())
}

/// Ferme la bulle, puis rend le presse-papiers d'origine (après `texte` recollé s'il y en a un).
fn terminer(app: &AppHandle, texte: Option<String>) {
    let origine = app
        .state::<Integration>()
        .capture
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .take()
        .and_then(|c| c.origine);
    if let Some(bulle) = app.get_webview_window(BULLE) {
        let _ = bulle.destroy();
    }
    let _ = app.global_shortcut().unregister(echap());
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

fn creer_icone(app: &AppHandle) -> tauri::Result<()> {
    let ouvrir = MenuItem::with_id(app, "ouvrir", "Ouvrir Grammaria", true, None::<&str>)?;
    let quitter = MenuItem::with_id(app, "quitter", "Quitter", true, None::<&str>)?;
    let mut icone = TrayIconBuilder::with_id(ICONE)
        .tooltip("Grammaria")
        .menu(&Menu::with_items(app, &[&ouvrir, &quitter])?)
        .on_menu_event(|app, evenement| match evenement.id().as_ref() {
            "ouvrir" => afficher_fenetre(app),
            "quitter" => app.exit(0),
            _ => {}
        });
    if let Some(image) = app.default_window_icon() {
        icone = icone.icon(image.clone());
    }
    icone.build(app)?;
    Ok(())
}

/// Réglages d'intégration, pour la rubrique Applications des Paramètres.
#[tauri::command]
pub fn integration_reglages(etat: State<'_, Integration>) -> Reglages {
    etat.reglages()
}

/// Enregistre puis applique les réglages d'intégration.
#[tauri::command]
pub fn integration_enregistrer(
    app: AppHandle,
    etat: State<'_, Integration>,
    reglages: Reglages,
) -> Result<Reglages, String> {
    if let Some(texte) = &reglages.raccourci {
        lire_raccourci(texte)?;
    }
    etat.enregistrer(&reglages)
        .inspect_err(|erreur| logs::echec_commande("integration_enregistrer", erreur))?;
    appliquer(&app, &reglages)?;
    Ok(reglages)
}

/// Ce que le raccourci a trouvé (bulle seulement).
#[tauri::command]
pub fn integration_selection(
    fenetre: WebviewWindow,
    etat: State<'_, Integration>,
) -> Result<Option<Selection>, String> {
    bulle_seulement(&fenetre)?;
    Ok(etat
        .capture
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .as_ref()
        .map(|c| c.selection.clone()))
}

/// Remplace la sélection par `texte` dans l'application d'origine (bulle seulement).
#[tauri::command]
pub fn integration_remplacer(
    app: AppHandle,
    fenetre: WebviewWindow,
    texte: String,
) -> Result<(), String> {
    bulle_seulement(&fenetre)?;
    terminer(&app, Some(texte));
    Ok(())
}

/// Ferme la bulle sans rien changer (bulle seulement).
#[tauri::command]
pub fn integration_fermer(app: AppHandle, fenetre: WebviewWindow) -> Result<(), String> {
    bulle_seulement(&fenetre)?;
    terminer(&app, None);
    Ok(())
}

/// Ajuste la hauteur de la bulle à son contenu, dans ses bornes (bulle seulement).
#[tauri::command]
pub fn integration_ajuster(fenetre: WebviewWindow, hauteur: f64) -> Result<(), String> {
    bulle_seulement(&fenetre)?;
    let (_, min, max) = HAUTEUR_BULLE;
    fenetre
        .set_size(tauri::LogicalSize::new(
            LARGEUR_BULLE,
            hauteur.clamp(min, max),
        ))
        .map_err(|e| e.to_string())
}

/// Vrai sous Wayland : la rubrique Applications l'explique.
#[tauri::command]
pub fn integration_wayland() -> bool {
    wayland()
}

/// Applications installées, suggérées d'abord.
#[tauri::command]
pub async fn integration_applications() -> Result<Vec<Application>, String> {
    tauri::async_runtime::spawn_blocking(applications::detecter)
        .await
        .map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn raccourcis_valides_et_invalides() {
        assert!(lire_raccourci("Ctrl+Shift+Space").is_ok());
        assert!(lire_raccourci("CommandOrControl+Alt+G").is_ok());
        assert!(lire_raccourci("Ctrl+Truc").is_err());
        assert!(lire_raccourci("").is_err());
    }

    #[test]
    fn la_selection_se_lit_en_json_sans_journal() {
        let texte = serde_json::to_string(&Selection::Texte {
            texte: "Ils on fini.".into(),
        })
        .unwrap();
        assert_eq!(texte, r#"{"etat":"texte","texte":"Ils on fini."}"#);
        let refus = serde_json::to_string(&Selection::Refusee {
            application: "gedit".into(),
        })
        .unwrap();
        assert_eq!(refus, r#"{"etat":"refusee","application":"gedit"}"#);
        // Aucun appel au journal technique ne reçoit la sélection.
        let source = include_str!("integration.rs");
        for ligne in source.lines().filter(|l| l.contains("logs::ecrire")) {
            assert!(!ligne.contains("texte"), "{ligne}");
        }
    }

    #[test]
    fn tout_est_coupe_par_defaut_et_un_fichier_abime_est_ignore() {
        let dossier = tempfile::tempdir().unwrap();
        assert_eq!(
            Integration::new(dossier.path()).reglages(),
            Reglages::default()
        );
        fs::write(dossier.path().join(FICHIER), "{ abîmé").unwrap();
        assert_eq!(
            Integration::new(dossier.path()).reglages(),
            Reglages::default()
        );
    }

    #[test]
    fn les_reglages_enregistres_sont_relus() {
        let dossier = tempfile::tempdir().unwrap();
        let reglages = Reglages {
            arriere_plan: true,
            demarrage_session: true,
            applications: vec!["firefox".into()],
            raccourci: Some("Ctrl+Shift+Space".into()),
        };
        Integration::new(dossier.path())
            .enregistrer(&reglages)
            .unwrap();
        assert_eq!(Integration::new(dossier.path()).reglages(), reglages);
        let texte = fs::read_to_string(dossier.path().join(FICHIER)).unwrap();
        assert!(texte.contains("\"arrierePlan\": true"), "{texte}");
    }
}
