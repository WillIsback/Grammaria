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
//!   écrit dans un journal.
//! - Wayland (#187) : pas de raccourci global ; `grammaria --corriger`, lié à un
//!   raccourci du bureau, lance la même capture (voir `wayland.rs`).
//!
//! Les réglages sont dans `integration.json`, à côté de `settings.json`.

use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use serde::{Deserialize, Serialize};
use tauri::menu::{Menu, MenuItem};
use tauri::tray::TrayIconBuilder;
use tauri::{AppHandle, Manager, State, WebviewWindow, WindowEvent};
use tauri_plugin_autostart::ManagerExt;
use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut, ShortcutEvent, ShortcutState};

use crate::applications::{self, Application};
use crate::logs;
use crate::natif::{self, Motif, Reponse, Requete};
use crate::strategies::Strategies;
use bulle::{bulle_seulement, echap, terminer, HAUTEUR_BULLE, LARGEUR_BULLE};
use capture::{capturer, Capture, Source};

mod bulle; // Fenêtre de la bulle (#161).
mod capture; // Copie de la sélection et presse-papiers (#160).
mod wayland; // Capture sous Wayland (#187).

pub const FICHIER: &str = "integration.json";
/// Argument du lancement avec la session : la fenêtre reste cachée.
pub const ARG_ARRIERE_PLAN: &str = "--arriere-plan";
/// Argument qui lance la capture, relayé à l'instance ouverte (#187).
pub const ARG_CORRIGER: &str = "--corriger";
const ICONE: &str = "grammaria";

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
    /// Raccourci global (ex. « Ctrl+Shift+Space », « Alt+Command+G » sur Mac) ; None : coupé.
    pub raccourci: Option<String>,
}

/// Ce que le raccourci a trouvé, lu par la bulle. `Permission` : macOS sans la
/// permission Accessibilité (le système vient de la demander). `presse_papiers` :
/// Remplacer laisse le texte corrigé copié, à coller avec Ctrl+V (Wayland, #187).
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(tag = "etat", rename_all = "camelCase")]
pub enum Selection {
    #[serde(rename_all = "camelCase")]
    Texte {
        texte: String,
        #[serde(skip_serializing_if = "std::ops::Not::not")]
        presse_papiers: bool,
    },
    Vide,
    Refusee {
        application: String,
    },
    Permission,
    Erreur {
        message: String,
    },
}

/// Vrai sous Wayland : ni raccourci global ni copier-coller simulé.
pub fn wayland() -> bool {
    wayland::Session::lire() != wayland::Session::Native
}

/// `grammaria --corriger` relayé par single-instance (#187) : vrai s'il est traité.
pub fn relayer(app: &AppHandle, args: &[String]) -> bool {
    let corriger = args.iter().any(|a| a == ARG_CORRIGER);
    if corriger {
        let app = app.clone();
        std::thread::spawn(move || capturer(&app));
    }
    corriger
}

/// Lancée par `--corriger` : capture avant d'ouvrir la fenêtre principale (qui
/// prendrait le focus), puis bulle une fois l'application prête.
pub fn corriger_au_demarrage(app: &AppHandle) {
    if std::env::args().any(|a| a == ARG_CORRIGER) {
        let capture = capture::lire(app);
        let app = app.clone();
        std::thread::spawn(move || {
            std::thread::sleep(std::time::Duration::from_millis(300));
            capture::ouvrir(&app, capture, None);
        });
    }
}

pub struct Integration {
    chemin: PathBuf,
    reglages: Mutex<Reglages>,
    capture: Mutex<Option<Capture>>,
}

impl Integration {
    /// Un fichier absent ou illisible donne les valeurs par défaut (tout coupé).
    /// Les réglages imposés par l'organisation (#101) s'appliquent par-dessus.
    pub fn new(dossier: &Path, strategies: &Strategies) -> Self {
        let chemin = dossier.join(FICHIER);
        let mut reglages = fs::read_to_string(&chemin)
            .ok()
            .and_then(|texte| serde_json::from_str(&texte).ok())
            .unwrap_or_default();
        strategies.imposer_integration(&mut reglages);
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

/// Vrai si Grammaria a été lancée avec la session, ou par `--corriger` (#187 :
/// seule la bulle s'ouvre ; relancer Grammaria montre la fenêtre).
pub fn lance_en_arriere_plan(app: &AppHandle) -> bool {
    let args: Vec<String> = std::env::args().collect();
    args.iter().any(|a| a == ARG_CORRIGER)
        || args.iter().any(|a| a == ARG_ARRIERE_PLAN)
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

/// Demande d'une extension (#163) : bulle près du champ si l'application est
/// autorisée ; `annule` si elle est fermée sans texte accepté.
pub fn depuis_extension(app: &AppHandle, requete: Requete) -> Reponse {
    let Requete::Corriger {
        texte,
        rect,
        application,
    } = requete;
    let autorisees = app.state::<Integration>().reglages().applications;
    if let Err(refus) = natif::verifier(&application, &autorisees) {
        return refus;
    } else if texte.trim().is_empty() {
        return Reponse::refus(Motif::Vide);
    }
    let (canal, reception) = std::sync::mpsc::channel();
    let selection = Selection::Texte {
        texte,
        presse_papiers: false,
    };
    let source = Source::Extension(canal);
    let point = rect.map(|r| (r.x, r.y + r.hauteur));
    capture::ouvrir(app, Capture { selection, source }, point);
    let accepte = reception.recv().ok().flatten();
    accepte.map_or(Reponse::Annule, |texte| Reponse::Remplacer { texte })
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
    strategies: State<'_, Strategies>,
    mut reglages: Reglages,
) -> Result<Reglages, String> {
    if let Some(texte) = &reglages.raccourci {
        lire_raccourci(texte)?;
    }
    strategies.ajout_application_autorise(&etat.reglages().applications, &reglages.applications)?;
    strategies.imposer_integration(&mut reglages);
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

/// Sous Wayland (#187), ce que la rubrique Applications explique ; None ailleurs.
#[derive(Debug, PartialEq, Eq, Serialize)]
pub struct Wayland {
    hyprland: bool,
    /// Commande à lier à un raccourci du bureau.
    commande: String,
}

#[tauri::command]
pub fn integration_wayland() -> Option<Wayland> {
    let session = wayland::Session::lire();
    let appimage = std::env::var("APPIMAGE").ok();
    (session != wayland::Session::Native).then(|| Wayland {
        hyprland: session == wayland::Session::Hyprland,
        commande: wayland::commande_corriger(appimage.as_deref()),
    })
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
        assert!(lire_raccourci("Alt+Command+G").is_ok());
        assert!(lire_raccourci("Ctrl+Truc").is_err());
        assert!(lire_raccourci("").is_err());
    }

    #[test]
    fn la_selection_se_lit_en_json_sans_journal() {
        let texte = serde_json::to_string(&Selection::Texte {
            texte: "Ils on fini.".into(),
            presse_papiers: false,
        })
        .unwrap();
        assert_eq!(texte, r#"{"etat":"texte","texte":"Ils on fini."}"#);
        let copie = serde_json::to_string(&Selection::Texte {
            texte: "a".into(),
            presse_papiers: true,
        })
        .unwrap();
        assert_eq!(
            copie,
            r#"{"etat":"texte","texte":"a","pressePapiers":true}"#
        );
        let refus = serde_json::to_string(&Selection::Refusee {
            application: "gedit".into(),
        })
        .unwrap();
        assert_eq!(refus, r#"{"etat":"refusee","application":"gedit"}"#);
        // Aucun appel au journal technique ne reçoit la sélection.
        let source = [
            include_str!("mod.rs"),
            include_str!("capture.rs"),
            include_str!("bulle.rs"),
            include_str!("wayland.rs"),
            include_str!("../natif.rs"),
        ]
        .concat();
        for ligne in source.lines().filter(|l| l.contains("logs::ecrire")) {
            assert!(!ligne.contains("texte"), "{ligne}");
        }
    }

    #[test]
    fn tout_est_coupe_par_defaut_et_un_fichier_abime_est_ignore() {
        let dossier = tempfile::tempdir().unwrap();
        assert_eq!(
            Integration::new(dossier.path(), &Strategies::default()).reglages(),
            Reglages::default()
        );
        fs::write(dossier.path().join(FICHIER), "{ abîmé").unwrap();
        assert_eq!(
            Integration::new(dossier.path(), &Strategies::default()).reglages(),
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
        Integration::new(dossier.path(), &Strategies::default())
            .enregistrer(&reglages)
            .unwrap();
        assert_eq!(
            Integration::new(dossier.path(), &Strategies::default()).reglages(),
            reglages
        );
        let texte = fs::read_to_string(dossier.path().join(FICHIER)).unwrap();
        assert!(texte.contains("\"arrierePlan\": true"), "{texte}");
    }
}
