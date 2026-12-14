//! Messagerie native des extensions de navigateur (#163, et Thunderbird #164).
//!
//! Le navigateur lance Grammaria comme « hôte natif » : JSON précédé de sa
//! longueur (u32 natif), 64 Kio au plus. L'hôte relaie chaque demande à
//! l'instance par un canal local (127.0.0.1, port et jeton dans un fichier 0600
//! du dossier de données). Le texte n'est jamais écrit dans un journal.

use std::fs;
use std::io::{self, Read, Write};
use std::net::{Ipv4Addr, TcpListener, TcpStream};
use std::path::{Path, PathBuf};
use std::time::Duration;

use serde::de::DeserializeOwned;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

use crate::{applications, integration, logs};

/// Nom de l'hôte natif ; c'est aussi l'identifiant Tauri (dossier de données).
pub const NOM: &str = "fr.willisback.grammaria";
/// Firefox, puis Thunderbird (#164), qui partagent manifestes et clés de registre.
pub const IDS_GECKO: &[&str] = &[
    "grammaria@willisback.fr",
    "grammaria-thunderbird@willisback.fr",
];
/// ID de développement (clé du manifeste), puis ceux des magasins une fois publiées.
pub const IDS_CHROMIUM: &[&str] = &["mcmhamknihgbnlmkendjdfplbnbjpneg"];
pub const TAILLE_MAX: usize = 64 * 1024;
const CANAL: &str = "canal-natif.json";

/// Clé annoncée par l'extension, nom affiché et identifiants possibles dans
/// `applications.rs` (Windows, puis classes de fenêtre X11).
const NAVIGATEURS: &[(&str, &str, &[&str])] = &[
    ("firefox", "Firefox", &["firefox", "firefox-esr"]),
    ("thunderbird", "Thunderbird", &["thunderbird"]),
    ("chrome", "Chrome", &["chrome", "google-chrome"]),
    ("chromium", "Chromium", &["chromium", "chromium-browser"]),
    ("msedge", "Edge", &["msedge", "microsoft-edge"]),
    ("brave", "Brave", &["brave", "brave-browser"]),
    ("opera", "Opera", &["opera"]),
    ("vivaldi", "Vivaldi", &["vivaldi", "vivaldi-stable"]),
];

/// Dossiers des manifestes utilisateur sous la maison, écrits seulement si le
/// dossier du navigateur existe (macOS expérimental).
const DOSSIERS: &[&str] = if cfg!(target_os = "macos") {
    &[
        "Library/Application Support/Mozilla/NativeMessagingHosts",
        "Library/Mozilla/NativeMessagingHosts",
        "Library/Application Support/Google/Chrome/NativeMessagingHosts",
        "Library/Application Support/Chromium/NativeMessagingHosts",
    ]
} else {
    &[
        ".mozilla/native-messaging-hosts",
        ".config/google-chrome/NativeMessagingHosts",
        ".config/chromium/NativeMessagingHosts",
        ".config/microsoft-edge/NativeMessagingHosts",
        ".config/BraveSoftware/Brave-Browser/NativeMessagingHosts",
    ]
};

/// Profil de Thunderbird, qui lit les manifestes de Firefox : sa présence suffit
/// pour les dossiers Mozilla (#164). Sous macOS, Thunderbird lit `~/Library/Mozilla`.
const THUNDERBIRD: &str = if cfg!(target_os = "macos") {
    "Library/Thunderbird"
} else {
    ".thunderbird"
};

/// Position du champ à l'écran, en pixels physiques (approximative).
#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
pub struct Rect {
    pub x: f64,
    pub y: f64,
    #[serde(default)]
    pub hauteur: f64,
}

#[derive(Debug, PartialEq, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "lowercase")]
pub enum Requete {
    Corriger {
        texte: String,
        rect: Option<Rect>,
        #[serde(default)]
        application: String,
    },
}

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Motif {
    Arretee,
    NonAutorisee,
    TropLong,
    Invalide,
    Vide,
}

#[derive(Debug, PartialEq, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "lowercase")]
pub enum Reponse {
    Remplacer {
        texte: String,
    },
    Refus {
        motif: Motif,
        #[serde(skip_serializing_if = "Option::is_none")]
        application: Option<String>,
    },
    Annule,
}

impl Reponse {
    pub fn refus(motif: Motif) -> Self {
        let application = None;
        Reponse::Refus { motif, application }
    }
}

/// Port et jeton du canal local ; l'hôte renvoie le tout en premier message.
#[derive(Serialize, Deserialize)]
struct Canal {
    port: u16,
    jeton: String,
}

/// Lit un message : `None` en fin de flux, `Some(Err(motif))` s'il est trop
/// long (sauté, le flux reste aligné) ou n'est pas du JSON attendu.
pub fn lire<T: DeserializeOwned>(flux: &mut impl Read) -> io::Result<Option<Result<T, Motif>>> {
    let mut longueur = [0u8; 4];
    match flux.read_exact(&mut longueur) {
        Err(e) if e.kind() == io::ErrorKind::UnexpectedEof => return Ok(None),
        resultat => resultat?,
    }
    let longueur = u32::from_ne_bytes(longueur) as usize;
    if longueur > TAILLE_MAX {
        io::copy(&mut flux.by_ref().take(longueur as u64), &mut io::sink())?;
        return Ok(Some(Err(Motif::TropLong)));
    }
    let mut octets = vec![0; longueur];
    flux.read_exact(&mut octets)?;
    let message = serde_json::from_slice(&octets).map_err(|_| Motif::Invalide);
    Ok(Some(message))
}

/// Écrit un message ; au-delà de 64 Kio, un refus `trop_long` à sa place.
pub fn ecrire(flux: &mut impl Write, message: &impl Serialize) -> io::Result<()> {
    let mut octets = serde_json::to_vec(message)?;
    if octets.len() > TAILLE_MAX {
        octets = serde_json::to_vec(&Reponse::refus(Motif::TropLong))?;
    }
    flux.write_all(&(octets.len() as u32).to_ne_bytes())?;
    flux.write_all(&octets)?;
    flux.flush()
}

/// Chromium passe l'origine `chrome-extension://<id>/`, Firefox le chemin du
/// manifeste puis l'ID de l'extension.
pub fn mode_hote(arguments: &[String]) -> bool {
    let hote = |a: &String| a.starts_with("chrome-extension://") || IDS_GECKO.contains(&a.as_str());
    arguments.iter().skip(1).any(hote)
}

/// Mode hôte : relaie chaque demande à l'instance, jusqu'à la fin de l'entrée.
pub fn hote() -> io::Result<()> {
    let (mut entree, mut sortie) = (io::stdin().lock(), io::stdout().lock());
    let dossier = dossier_donnees();
    while let Some(lu) = lire::<Requete>(&mut entree)? {
        let reponse = lu.map_or_else(Reponse::refus, |r| relayer(&r, dossier.as_deref()));
        ecrire(&mut sortie, &reponse)?;
    }
    Ok(())
}

/// Envoie la demande à l'instance ; sans réponse, Grammaria est arrêtée.
fn relayer(requete: &Requete, dossier: Option<&Path>) -> Reponse {
    let essai = || -> Option<Reponse> {
        let canal: Canal = serde_json::from_slice(&fs::read(dossier?.join(CANAL)).ok()?).ok()?;
        let mut flux = TcpStream::connect((Ipv4Addr::LOCALHOST, canal.port)).ok()?;
        ecrire(&mut flux, &canal).ok()?;
        ecrire(&mut flux, requete).ok()?;
        lire(&mut flux).ok()??.ok()
    };
    essai().unwrap_or(Reponse::refus(Motif::Arretee))
}

/// Instance : ouvre le canal local et note port et jeton dans `dossier`,
/// lisible par l'utilisateur seul (sous Windows, le dossier l'est déjà).
pub fn ecouter<F>(dossier: &Path, traiter: F) -> io::Result<()>
where
    F: Fn(Requete) -> Reponse + Clone + Send + 'static,
{
    let ecoute = TcpListener::bind((Ipv4Addr::LOCALHOST, 0))?;
    let mut octets = [0u8; 16];
    let alea = rustls::crypto::ring::default_provider().secure_random;
    let indisponible = |_| io::Error::other("aléa indisponible");
    alea.fill(&mut octets).map_err(indisponible)?;
    let port = ecoute.local_addr()?.port();
    let jeton = octets.iter().map(|o| format!("{o:02x}")).collect();
    let chemin = dossier.join(CANAL);
    let _ = fs::remove_file(&chemin);
    let mut options = fs::OpenOptions::new();
    options.write(true).create_new(true);
    #[cfg(unix)]
    std::os::unix::fs::OpenOptionsExt::mode(&mut options, 0o600);
    let canal = Canal { port, jeton };
    let octets = serde_json::to_vec(&canal)?;
    options.open(chemin)?.write_all(&octets)?;
    std::thread::spawn(move || {
        for mut flux in ecoute.incoming().flatten() {
            let (traiter, jeton) = (traiter.clone(), canal.jeton.clone());
            std::thread::spawn(move || -> io::Result<()> {
                flux.set_read_timeout(Some(Duration::from_secs(5)))?;
                if matches!(lire::<Canal>(&mut flux)?, Some(Ok(c)) if c.jeton == jeton) {
                    if let Some(lu) = lire(&mut flux)? {
                        ecrire(&mut flux, &lu.map_or_else(Reponse::refus, traiter))?;
                    }
                }
                Ok(())
            });
        }
    });
    Ok(())
}

/// Instance : manifestes d'hôte et canal local ; une erreur est notée, sans plus.
pub fn demarrer(app: &tauri::AppHandle, donnees: &Path) {
    let app = app.clone();
    let canal = ecouter(donnees, move |r| integration::depuis_extension(&app, r));
    let resultats = [installer_manifestes(donnees), canal];
    for erreur in resultats.into_iter().filter_map(Result::err) {
        let message = format!("Messagerie native : {erreur}");
        logs::ecrire(logs::Niveau::Avertissement, "extension", &message);
    }
}

/// Refus si l'application annoncée n'est pas dans la liste autorisée (#162).
pub fn verifier(application: &str, autorisees: &[String]) -> Result<(), Reponse> {
    let connu = NAVIGATEURS.iter().find(|(cle, _, _)| *cle == application);
    let autorisee = |ids: &[&str]| ids.iter().any(|id| applications::autorisee(id, autorisees));
    match connu {
        Some((_, _, ids)) if autorisee(ids) => Ok(()),
        _ => Err(Reponse::Refus {
            motif: Motif::NonAutorisee,
            application: Some(connu.map_or(application, |(_, nom, _)| nom).to_string()),
        }),
    }
}

/// Dossier de données de Tauri (`app_data_dir`), retrouvé sans Tauri.
fn dossier_donnees() -> Option<PathBuf> {
    let env = |nom| std::env::var_os(nom).map(PathBuf::from);
    let base = if cfg!(windows) {
        env("APPDATA")
    } else if cfg!(target_os = "macos") {
        env("HOME").map(|m| m.join("Library/Application Support"))
    } else {
        let xdg = env("XDG_DATA_HOME").filter(|p| p.is_absolute());
        xdg.or(env("HOME").map(|m| m.join(".local/share")))
    };
    base.map(|b| b.join(NOM))
}

/// Manifeste d'hôte pour Firefox (`gecko`) ou Chromium, vers l'exécutable `exe`.
pub fn manifeste(exe: &Path, gecko: bool) -> Value {
    let origine = |id| format!("chrome-extension://{id}/");
    let origines: Vec<_> = IDS_CHROMIUM.iter().map(origine).collect();
    let (cle, ids) = match gecko {
        true => ("allowed_extensions", json!(IDS_GECKO)),
        false => ("allowed_origins", json!(origines)),
    };
    let description = "Grammaria, correcteur de français";
    json!({ "name": NOM, "description": description, "path": exe, "type": "stdio", cle: ids })
}

/// Dossiers des manifestes présents ; vrai : Firefox ou Thunderbird.
/// `config` : `XDG_CONFIG_HOME` s'il est défini (absolu), que suit Chromium.
fn destinations(maison: &Path, config: Option<&Path>) -> Vec<(bool, PathBuf)> {
    let chemin = |d: &str| match (d.strip_prefix(".config/"), config) {
        (Some(reste), Some(config)) => config.join(reste),
        _ => maison.join(d),
    };
    let present = |d: &&&str| {
        let thunderbird = d.contains("ozilla") && maison.join(THUNDERBIRD).is_dir();
        thunderbird || chemin(d).parent().is_some_and(Path::is_dir)
    };
    let dossier = |d: &&str| (d.contains("ozilla"), chemin(d));
    DOSSIERS.iter().filter(present).map(dossier).collect()
}

/// Écrit les manifestes absents ou obsolètes ; Windows : HKCU vers des
/// fichiers du dossier de données (le .msi pose ceux de HKLM).
pub fn installer_manifestes(donnees: &Path) -> io::Result<()> {
    // AppImage : l'exécutable monté change à chaque lancement, pas le fichier.
    let exe = std::env::var_os("APPIMAGE").map_or_else(std::env::current_exe, |a| Ok(a.into()))?;
    let fichiers: Vec<(bool, PathBuf)> = if cfg!(windows) {
        let fichier = |nom| donnees.join("natif").join(format!("grammaria-{nom}.json"));
        vec![(true, fichier("firefox")), (false, fichier("chromium"))]
    } else {
        let maison = PathBuf::from(std::env::var_os("HOME").unwrap_or_default());
        let fichier = |(gecko, d): (bool, PathBuf)| (gecko, d.join(format!("{NOM}.json")));
        let xdg = std::env::var_os("XDG_CONFIG_HOME").map(PathBuf::from);
        let config = xdg.filter(|p| p.is_absolute());
        destinations(&maison, config.as_deref())
            .into_iter()
            .map(fichier)
            .collect()
    };
    for (gecko, fichier) in &fichiers {
        let octets = serde_json::to_vec_pretty(&manifeste(&exe, *gecko))?;
        if fs::read(fichier).ok().as_deref() != Some(octets.as_slice()) {
            fs::create_dir_all(fichier.parent().unwrap_or(donnees))?;
            fs::write(fichier, octets)?;
        }
    }
    #[cfg(windows)]
    for cle in ["Mozilla", "Google\\Chrome", "Microsoft\\Edge"] {
        winreg::RegKey::predef(winreg::enums::HKEY_CURRENT_USER)
            .create_subkey(format!("Software\\{cle}\\NativeMessagingHosts\\{NOM}"))?
            .0
            .set_value("", &fichiers[usize::from(cle != "Mozilla")].1.as_os_str())?;
    }
    Ok(())
}

#[cfg(test)]
mod tests;
