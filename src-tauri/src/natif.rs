//! Messagerie native des extensions de navigateur (#163, et Thunderbird #164).
//!
//! L'extension n'a aucune interface : elle envoie le texte d'un champ à
//! Grammaria, qui ouvre sa bulle habituelle, puis écrit dans le champ le texte
//! accepté. Le navigateur lance l'exécutable Grammaria comme « hôte natif »
//! (reconnu à ses arguments, voir `mode_hote`) : JSON précédé de sa longueur
//! (u32 natif) sur l'entrée et la sortie standard, 64 Kio au plus. L'hôte
//! relaie chaque demande à l'instance en cours par un canal local
//! (127.0.0.1, port et jeton dans un fichier du dossier de données, 0600).
//!
//! - `{type:"corriger", texte, rect?, application}` → `{type:"remplacer", texte}`,
//!   `{type:"annule"}` (bulle fermée) ou `{type:"refus", motif, application?}`.
//!
//! Le texte n'est jamais écrit dans un journal.

use std::fs;
use std::io::{self, Read, Write};
use std::net::{Ipv4Addr, TcpListener, TcpStream};
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::Duration;

use serde::de::DeserializeOwned;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

use crate::{applications, integration, logs};

/// Nom de l'hôte natif ; c'est aussi l'identifiant Tauri (dossier de données).
pub const NOM: &str = "fr.willisback.grammaria";
/// Extensions Firefox (et Thunderbird, #164) autorisées à lancer l'hôte.
pub const IDS_GECKO: &[&str] = &["grammaria@willisback.fr"];
/// Extensions Chromium autorisées : ID de développement (clé du manifeste),
/// puis ceux des magasins une fois publiées.
pub const IDS_CHROMIUM: &[&str] = &["mcmhamknihgbnlmkendjdfplbnbjpneg"];
pub const TAILLE_MAX: usize = 64 * 1024;
const CANAL: &str = "canal-natif.json";

/// Applications annoncées par l'extension : nom affiché et identifiants
/// possibles dans `applications.rs` (Windows, puis classes de fenêtre X11).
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
        #[serde(default)]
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
        #[serde(default, skip_serializing_if = "Option::is_none")]
        application: Option<String>,
    },
    Annule,
}

impl Reponse {
    pub fn refus(motif: Motif) -> Self {
        Reponse::Refus {
            motif,
            application: None,
        }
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

/// Vrai si le navigateur a lancé l'exécutable comme hôte natif : Chromium
/// passe l'origine `chrome-extension://<id>/`, Firefox le chemin du manifeste
/// puis l'ID de l'extension.
pub fn mode_hote(arguments: &[String]) -> bool {
    arguments
        .iter()
        .skip(1)
        .any(|a| a.starts_with("chrome-extension://") || IDS_GECKO.contains(&a.as_str()))
}

/// Mode hôte : relaie chaque demande à l'instance, jusqu'à la fin de l'entrée.
pub fn hote() {
    let (mut entree, mut sortie) = (io::stdin().lock(), io::stdout().lock());
    let dossier = dossier_donnees();
    while let Ok(Some(lu)) = lire::<Requete>(&mut entree) {
        let reponse = match lu {
            Ok(requete) => relayer(&requete, dossier.as_deref()),
            Err(motif) => Reponse::refus(motif),
        };
        if ecrire(&mut sortie, &reponse).is_err() {
            break;
        }
    }
}

/// Envoie la demande à l'instance ; sans réponse, Grammaria est arrêtée.
fn relayer(requete: &Requete, dossier: Option<&Path>) -> Reponse {
    let essai = || -> io::Result<Reponse> {
        let chemin = dossier.ok_or(io::ErrorKind::NotFound)?.join(CANAL);
        let canal: Canal = serde_json::from_slice(&fs::read(chemin)?)?;
        let mut flux = TcpStream::connect((Ipv4Addr::LOCALHOST, canal.port))?;
        ecrire(&mut flux, &canal)?;
        ecrire(&mut flux, requete)?;
        lire(&mut flux)?
            .and_then(Result::ok)
            .ok_or(io::ErrorKind::UnexpectedEof.into())
    };
    essai().unwrap_or(Reponse::refus(Motif::Arretee))
}

/// Instance : ouvre le canal local et note port et jeton dans `dossier`.
pub fn ecouter<F>(dossier: &Path, traiter: F) -> io::Result<()>
where
    F: Fn(Requete) -> Reponse + Send + Sync + 'static,
{
    let ecoute = TcpListener::bind((Ipv4Addr::LOCALHOST, 0))?;
    let mut octets = [0u8; 16];
    rustls::crypto::ring::default_provider()
        .secure_random
        .fill(&mut octets)
        .map_err(|_| io::Error::other("aléa indisponible"))?;
    let canal = Canal {
        port: ecoute.local_addr()?.port(),
        jeton: octets.iter().map(|o| format!("{o:02x}")).collect(),
    };
    ecrire_prive(&dossier.join(CANAL), &serde_json::to_vec(&canal)?)?;
    let traiter = Arc::new(traiter);
    std::thread::spawn(move || {
        for flux in ecoute.incoming().flatten() {
            let (traiter, jeton) = (traiter.clone(), canal.jeton.clone());
            std::thread::spawn(move || servir(flux, &jeton, &*traiter));
        }
    });
    Ok(())
}

fn servir(
    mut flux: TcpStream,
    jeton: &str,
    traiter: &dyn Fn(Requete) -> Reponse,
) -> io::Result<()> {
    flux.set_read_timeout(Some(Duration::from_secs(5)))?;
    if !matches!(lire::<Canal>(&mut flux)?, Some(Ok(c)) if c.jeton == jeton) {
        return Ok(());
    }
    let reponse = match lire(&mut flux)? {
        Some(Ok(requete)) => traiter(requete),
        Some(Err(motif)) => Reponse::refus(motif),
        None => return Ok(()),
    };
    ecrire(&mut flux, &reponse)
}

/// Instance : manifestes d'hôte et canal local ; une erreur est notée, sans plus.
pub fn demarrer(app: &tauri::AppHandle, donnees: &Path) {
    let app = app.clone();
    let canal = ecouter(donnees, move |r| integration::depuis_extension(&app, r));
    for erreur in [installer_manifestes(donnees), canal]
        .into_iter()
        .filter_map(Result::err)
    {
        let message = format!("Messagerie native : {erreur}");
        logs::ecrire(logs::Niveau::Avertissement, "extension", &message);
    }
}

/// Fichier lisible par l'utilisateur seul (Unix ; sous Windows, le dossier de
/// données l'est déjà).
fn ecrire_prive(chemin: &Path, octets: &[u8]) -> io::Result<()> {
    let _ = fs::remove_file(chemin);
    let mut options = fs::OpenOptions::new();
    options.write(true).create_new(true);
    #[cfg(unix)]
    std::os::unix::fs::OpenOptionsExt::mode(&mut options, 0o600);
    options.open(chemin)?.write_all(octets)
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
    let maison = std::env::var_os("HOME").map(PathBuf::from);
    let base = if cfg!(windows) {
        std::env::var_os("APPDATA").map(PathBuf::from)
    } else if cfg!(target_os = "macos") {
        maison.map(|m| m.join("Library/Application Support"))
    } else {
        std::env::var_os("XDG_DATA_HOME")
            .map(PathBuf::from)
            .filter(|p| p.is_absolute())
            .or(maison.map(|m| m.join(".local/share")))
    };
    base.map(|b| b.join(NOM))
}

/// Manifeste d'hôte pour Firefox (`gecko`) ou Chromium, vers l'exécutable `exe`.
pub fn manifeste(exe: &Path, gecko: bool) -> Value {
    let mut manifeste = json!({
        "name": NOM,
        "description": "Grammaria, correcteur de français",
        "path": exe,
        "type": "stdio",
    });
    let origines = IDS_CHROMIUM
        .iter()
        .map(|id| format!("chrome-extension://{id}/"));
    match gecko {
        true => manifeste["allowed_extensions"] = json!(IDS_GECKO),
        false => manifeste["allowed_origins"] = json!(origines.collect::<Vec<_>>()),
    }
    manifeste
}

/// Dossiers des manifestes utilisateur (Linux ; macOS expérimental), écrits
/// seulement si le dossier du navigateur existe. Vrai : Firefox.
fn destinations(maison: &Path) -> Vec<(bool, PathBuf)> {
    let liste: &[(bool, &str)] = if cfg!(target_os = "macos") {
        &[
            (
                true,
                "Library/Application Support/Mozilla/NativeMessagingHosts",
            ),
            (
                false,
                "Library/Application Support/Google/Chrome/NativeMessagingHosts",
            ),
            (
                false,
                "Library/Application Support/Chromium/NativeMessagingHosts",
            ),
        ]
    } else {
        &[
            (true, ".mozilla/native-messaging-hosts"),
            (false, ".config/google-chrome/NativeMessagingHosts"),
            (false, ".config/chromium/NativeMessagingHosts"),
            (false, ".config/microsoft-edge/NativeMessagingHosts"),
            (
                false,
                ".config/BraveSoftware/Brave-Browser/NativeMessagingHosts",
            ),
        ]
    };
    let liste = liste.iter().map(|(gecko, d)| (*gecko, maison.join(d)));
    liste
        .filter(|(_, d)| d.parent().is_some_and(Path::is_dir))
        .collect()
}

/// Écrit les manifestes absents ou obsolètes ; Windows : HKCU vers des
/// fichiers du dossier de données (le .msi pose ceux de HKLM).
pub fn installer_manifestes(donnees: &Path) -> io::Result<()> {
    // AppImage : l'exécutable monté change à chaque lancement, pas le fichier.
    let exe = match std::env::var_os("APPIMAGE") {
        Some(appimage) => PathBuf::from(appimage),
        None => std::env::current_exe()?,
    };
    let fichiers: Vec<(bool, PathBuf)> = if cfg!(windows) {
        let natif = donnees.join("natif");
        vec![
            (true, natif.join("grammaria-firefox.json")),
            (false, natif.join("grammaria-chromium.json")),
        ]
    } else {
        let maison = std::env::var_os("HOME")
            .map(PathBuf::from)
            .unwrap_or_default();
        destinations(&maison)
            .into_iter()
            .map(|(gecko, d)| (gecko, d.join(format!("{NOM}.json"))))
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
    for (cle, gecko) in [
        ("Mozilla", true),
        ("Google\\Chrome", false),
        ("Microsoft\\Edge", false),
    ] {
        let fichier = &fichiers[usize::from(!gecko)].1;
        winreg::RegKey::predef(winreg::enums::HKEY_CURRENT_USER)
            .create_subkey(format!("Software\\{cle}\\NativeMessagingHosts\\{NOM}"))?
            .0
            .set_value("", &fichier.as_os_str())?;
    }
    Ok(())
}

#[cfg(test)]
mod tests;
