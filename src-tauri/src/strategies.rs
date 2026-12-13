//! Réglages imposés par l'organisation (#101), lus une fois au démarrage : registre
//! `Software\Policies\Grammaria` (HKLM puis HKCU) sous Windows, `policies.json` sous
//! Linux. Machine > utilisateur > réglage local ; valeur invalide ignorée et notée.
//! La clé API n'est jamais une stratégie (trousseau ou `GRAMMARIA_LLM_API_KEY`).

use serde::Serialize;
use serde_json::Value;
use tauri::State;
use url::Url;

use crate::integration::Reglages;
use crate::logs::{self, Niveau};
use crate::store::Upstream;

#[cfg(windows)]
const CLE_REGISTRE: &str = r"Software\Policies\Grammaria";
#[cfg(target_os = "linux")]
const FICHIER: &str = "/etc/grammaria/policies.json";
/// Clé API d'un point d'accès imposé, faute de clé enregistrée pour lui.
const VARIABLE_CLE: &str = "GRAMMARIA_LLM_API_KEY";

/// Réglages imposés ; `None` : laissé à l'utilisateur.
#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Strategies {
    pub applications_autorisees: Option<Vec<String>>,
    pub applications_verrouillees: Option<bool>,
    pub mises_a_jour: Option<bool>,
    pub beta: Option<bool>,
    pub mode_assistant: Option<bool>,
    pub modele_llm_url: Option<String>,
    pub modele_llm_nom: Option<String>,
    pub demarrage_session: Option<bool>,
}

/// Source de stratégies (valeurs au format JSON, registre converti) : valeur d'un nom.
pub type Source<'a> = &'a dyn Fn(&str) -> Option<Value>;

const IMPOSE: &str = "Défini par votre organisation";

impl Strategies {
    /// Sources par priorité décroissante. Une valeur invalide est ignorée (une
    /// source suivante peut la fournir) et son nom est renvoyé, pour le journal.
    pub fn depuis(sources: &[Source]) -> (Self, Vec<&'static str>) {
        let mut ignorees = Vec::new();
        let mut lire = |nom: &'static str, conv: fn(&Value) -> Option<Value>| {
            sources.iter().filter_map(|s| s(nom)).find_map(|v| {
                conv(&v).or_else(|| {
                    ignorees.push(nom);
                    None
                })
            })
        };
        let booleen = |v: &Value| matches!(v.as_u64(), Some(0 | 1)).then(|| v.clone());
        let (oui, texte) = (
            |v: Option<Value>| v.map(|v| v == 1),
            |v: Option<Value>| v.and_then(|v| v.as_str().map(str::to_string)),
        );
        let s = Strategies {
            applications_autorisees: lire("ApplicationsAutorisees", liste)
                .and_then(|v| serde_json::from_value(v).ok()),
            applications_verrouillees: oui(lire("ApplicationsVerrouillees", booleen)),
            mises_a_jour: oui(lire("MisesAJour", booleen)),
            beta: oui(lire("Beta", booleen)),
            mode_assistant: oui(lire("ModeAssistant", booleen)),
            modele_llm_url: texte(lire("ModeleLLMUrl", adresse)),
            modele_llm_nom: texte(lire("ModeleLLMNom", nom)),
            demarrage_session: oui(lire("DemarrageSession", booleen)),
        };
        (s, ignorees)
    }

    /// Stratégies du système, lues au démarrage ; les valeurs ignorées sont notées.
    pub fn lire() -> Self {
        let (strategies, ignorees) = lire_systeme();
        for nom in ignorees {
            logs::ecrire(
                Niveau::Avertissement,
                "stratégies",
                &format!("{nom} ignorée : type ou valeur invalide."),
            );
        }
        strategies
    }

    /// Liste imposée : remplace (verrouillée) ou complète celle de l'utilisateur.
    /// Démarrage avec la session imposé : l'arrière-plan, qu'il suppose, aussi.
    pub fn imposer_integration(&self, reglages: &mut Reglages) {
        if let Some(liste) = &self.applications_autorisees {
            if self.applications_verrouillees == Some(true) {
                reglages.applications.clear();
            }
            for id in liste {
                if !reglages.applications.contains(id) {
                    reglages.applications.push(id.clone());
                }
            }
        }
        if let Some(demarrage) = self.demarrage_session {
            reglages.demarrage_session = demarrage;
            reglages.arriere_plan |= demarrage;
        }
    }

    /// Liste verrouillée : aucune application ne s'ajoute à `avant`.
    pub fn ajout_application_autorise(
        &self,
        avant: &[String],
        apres: &[String],
    ) -> Result<(), String> {
        if self.applications_verrouillees == Some(true)
            && apres.iter().any(|id| !avant.contains(id))
        {
            return Err(format!("Liste des applications : {IMPOSE}."));
        }
        Ok(())
    }

    /// Point d'accès du relais. Imposé : la clé enregistrée ne part que vers sa
    /// propre origine, sinon celle de `GRAMMARIA_LLM_API_KEY`. Mode assistant
    /// coupé : refus.
    pub fn relais(&self, local: Option<Upstream>) -> Result<Option<Upstream>, String> {
        if self.mode_assistant == Some(false) {
            return Err(format!("Mode assistant désactivé : {IMPOSE}."));
        }
        let Some(url) = &self.modele_llm_url else {
            return Ok(local);
        };
        let origine = |t: &str| Url::parse(t).ok().map(|u| u.origin());
        let api_key = local
            .filter(|u| origine(&u.target) == origine(url) && !u.api_key.is_empty())
            .map(|u| u.api_key)
            .or_else(|| std::env::var(VARIABLE_CLE).ok())
            .unwrap_or_default();
        Ok(Some(Upstream {
            target: url.clone(),
            api_key,
        }))
    }

    /// Modèle imposé : remplace celui choisi par la page.
    pub fn imposer_modele(&self, corps: &mut Value) {
        if let (Some(nom), Some(objet)) = (&self.modele_llm_nom, corps.as_object_mut()) {
            objet.insert("model".into(), nom.clone().into());
        }
    }

    /// Bêta coupée : ni participation ni export.
    pub fn export_beta(&self) -> Result<(), String> {
        match self.beta {
            Some(false) => Err(format!("Export de la bêta désactivé : {IMPOSE}.")),
            _ => Ok(()),
        }
    }
}

/// Liste d'identifiants (minuscules, sans vides) : tableau ou texte séparé par `;`.
fn liste(v: &Value) -> Option<Value> {
    let ids: Vec<&str> = match v {
        Value::Array(a) => a.iter().map(Value::as_str).collect::<Option<_>>()?,
        Value::String(t) => t.split(';').collect(),
        _ => return None,
    };
    let ids = ids.iter().map(|id| id.trim().to_lowercase());
    Some(ids.filter(|id| !id.is_empty()).collect::<Vec<_>>().into())
}

/// Texte non vide, sans espaces autour.
fn nom(v: &Value) -> Option<Value> {
    Some(v.as_str()?.trim())
        .filter(|t| !t.is_empty())
        .map(Into::into)
}

/// Adresse http(s) avec un hôte.
fn adresse(v: &Value) -> Option<Value> {
    nom(v).filter(|t| {
        Url::parse(t.as_str().unwrap_or_default())
            .is_ok_and(|u| matches!(u.scheme(), "http" | "https") && u.has_host())
    })
}

/// Stratégies d'un `policies.json` ; `None` s'il n'est pas un objet JSON.
#[cfg(any(target_os = "linux", test))]
pub fn depuis_json(texte: &str) -> Option<(Strategies, Vec<&'static str>)> {
    let objet = match serde_json::from_str(texte).ok()? {
        Value::Object(o) => o,
        _ => return None,
    };
    Some(Strategies::depuis(&[&|nom: &str| objet.get(nom).cloned()]))
}

#[cfg(windows)]
fn lire_systeme() -> (Strategies, Vec<&'static str>) {
    use winreg::enums::{
        HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE, REG_DWORD, REG_EXPAND_SZ, REG_MULTI_SZ, REG_SZ,
    };
    use winreg::types::FromRegValue;
    use winreg::{RegKey, HKEY};
    let registre = |racine: HKEY| {
        let cle = RegKey::predef(racine).open_subkey(CLE_REGISTRE).ok();
        move |nom: &str| {
            let brute = cle.as_ref()?.get_raw_value(nom).ok()?;
            Some(match brute.vtype {
                REG_DWORD => u32::from_reg_value(&brute).ok()?.into(),
                REG_MULTI_SZ => Vec::<String>::from_reg_value(&brute).ok()?.into(),
                REG_SZ | REG_EXPAND_SZ => String::from_reg_value(&brute).ok()?.into(),
                _ => Value::Null,
            })
        }
    };
    let (machine, utilisateur) = (registre(HKEY_LOCAL_MACHINE), registre(HKEY_CURRENT_USER));
    Strategies::depuis(&[&machine, &utilisateur])
}

#[cfg(target_os = "linux")]
fn lire_systeme() -> (Strategies, Vec<&'static str>) {
    match std::fs::read_to_string(FICHIER) {
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Default::default(),
        lu => lu.ok().and_then(|t| depuis_json(&t)).unwrap_or_else(|| {
            logs::ecrire(
                Niveau::Avertissement,
                "stratégies",
                &format!("{FICHIER} illisible : ignoré."),
            );
            Default::default()
        }),
    }
}

/// Aucune source ailleurs (macOS) : aucune stratégie.
#[cfg(not(any(windows, target_os = "linux")))]
fn lire_systeme() -> (Strategies, Vec<&'static str>) {
    Strategies::depuis(&[])
}

/// Stratégies lues au démarrage, pour les Paramètres.
#[tauri::command]
pub fn strategies_lire(strategies: State<'_, Strategies>) -> Strategies {
    strategies.inner().clone()
}

#[cfg(test)]
mod tests;
