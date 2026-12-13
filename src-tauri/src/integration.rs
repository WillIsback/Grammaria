//! Intégration aux applications (epic #158). Tout est coupé par défaut.
//!
//! - Arrière-plan (#159) : icône dans la zone de notification ; fermer la
//!   fenêtre la cache au lieu de quitter ; démarrage avec la session en option
//!   (lancé avec `--arriere-plan` : la fenêtre reste cachée).
//! - Applications autorisées (#162) : détection (`applications.rs`) et liste
//!   des applications où le raccourci répond.
//!
//! Les réglages sont dans `integration.json`, à côté de `settings.json`.

use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use serde::{Deserialize, Serialize};
use tauri::menu::{Menu, MenuItem};
use tauri::tray::TrayIconBuilder;
use tauri::{AppHandle, Manager, State, WindowEvent};
use tauri_plugin_autostart::ManagerExt;

use crate::applications::{self, Application};
use crate::logs;

pub const FICHIER: &str = "integration.json";
/// Argument du lancement avec la session : la fenêtre reste cachée.
pub const ARG_ARRIERE_PLAN: &str = "--arriere-plan";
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
}

pub struct Integration {
    chemin: PathBuf,
    reglages: Mutex<Reglages>,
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

/// Applique les réglages au démarrage (icône), et branche la fermeture de la fenêtre.
pub fn installer(app: &AppHandle) -> tauri::Result<()> {
    appliquer(app, &app.state::<Integration>().reglages());
    Ok(())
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

fn appliquer(app: &AppHandle, reglages: &Reglages) {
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
    etat.enregistrer(&reglages)
        .inspect_err(|erreur| logs::echec_commande("integration_enregistrer", erreur))?;
    appliquer(&app, &reglages);
    Ok(reglages)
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
        };
        Integration::new(dossier.path())
            .enregistrer(&reglages)
            .unwrap();
        assert_eq!(Integration::new(dossier.path()).reglages(), reglages);
        let texte = fs::read_to_string(dossier.path().join(FICHIER)).unwrap();
        assert!(texte.contains("\"arrierePlan\": true"), "{texte}");
    }
}
