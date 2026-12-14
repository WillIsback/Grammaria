//! Applications autorisées (#162) : détection des applications installées et
//! application au premier plan, identifiées de la même façon.
//!
//! - Windows : nom de l'exécutable en minuscules, sans `.exe` (registre de
//!   désinstallation, `DisplayIcon` ; processus de la fenêtre au premier plan).
//! - Linux (X11) : classe de fenêtre en minuscules (`StartupWMClass` du fichier
//!   `.desktop`, sinon nom de l'exécutable de `Exec=` ; `WM_CLASS` de la fenêtre
//!   active). Une application a aussi des alias (fichier `.desktop` :
//!   exécutable sans `-stable`, identifiant Flatpak, `--command=`), pour
//!   reconnaître Brave, Chrome ou une application Flatpak (#188).
//! - macOS (expérimental, #168) : nom de l'exécutable du paquet `.app` en
//!   minuscules (`CFBundleExecutable` de `Info.plist`, `executableURL` de
//!   l'application active), soit les mêmes identifiants qu'ailleurs (`firefox`).
//!
//! Le raccourci ne répond que si l'application au premier plan est dans la
//! liste autorisée (toutes coupées par défaut).

use serde::Serialize;

/// Grammaria elle-même (`mainBinaryName`) : jamais cible du raccourci (#176).
const SOI: &str = "grammaria";

/// Mises en avant quand elles sont présentes.
const SUGGEREES: [&str; 3] = ["firefox", "thunderbird", "notepad++"];

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Application {
    pub id: String,
    pub nom: String,
    pub suggeree: bool,
    /// Autres identifiants possibles de sa fenêtre (Linux).
    #[serde(skip)]
    pub alias: Vec<String>,
}

impl Application {
    fn new(id: String, nom: &str) -> Self {
        let suggeree = SUGGEREES.contains(&id.as_str());
        Self {
            id,
            nom: nom.trim().to_string(),
            suggeree,
            alias: Vec::new(),
        }
    }
}

/// Identifiant d'un exécutable : nom de fichier en minuscules, sans `.exe`.
pub fn identifiant(chemin: &str) -> String {
    let nom = chemin
        .trim()
        .trim_matches('"')
        .rsplit(['/', '\\'])
        .next()
        .unwrap_or("");
    let nom = nom.to_lowercase();
    nom.strip_suffix(".exe").map(str::to_string).unwrap_or(nom)
}

/// L'application `id` est-elle autorisée ?
pub fn autorisee(id: &str, liste: &[String]) -> bool {
    !id.is_empty() && liste.iter().any(|a| a == id)
}

/// Application décrite par un fichier `.desktop`, ou None (cachée, pas une application).
#[cfg(any(target_os = "linux", test))]
pub fn lire_desktop(contenu: &str) -> Option<Application> {
    let mut entree = false;
    let (mut nom, mut exec, mut classe, mut flatpak) = (None, None, None, None);
    for ligne in contenu.lines().map(str::trim) {
        if ligne.starts_with('[') {
            entree = ligne == "[Desktop Entry]";
            continue;
        }
        let Some((cle, valeur)) = ligne.split_once('=').filter(|_| entree) else {
            continue;
        };
        match cle.trim() {
            "Name" => nom = Some(valeur),
            "Exec" => exec = Some(valeur),
            "StartupWMClass" => classe = Some(valeur.to_lowercase()),
            "X-Flatpak" => flatpak = Some(valeur.trim().to_lowercase()),
            "NoDisplay" | "Hidden" if valeur.trim() == "true" => return None,
            "Type" if valeur.trim() != "Application" => return None,
            _ => {}
        }
    }
    let exe = exec
        .and_then(executable)
        .map(|e| identifiant(&e))
        .filter(|e| e != "flatpak");
    let commande = exec.and_then(|e| {
        e.split_whitespace()
            .find_map(|mot| mot.strip_prefix("--command="))
            .map(identifiant)
    });
    let sans_canal = exe.as_deref().and_then(|e| {
        ["-stable", "-beta", "-dev", "-nightly"]
            .iter()
            .find_map(|suffixe| e.strip_suffix(suffixe))
            .map(str::to_string)
    });
    let mut alias: Vec<String> = Vec::new();
    for a in [classe, flatpak, exe, sans_canal, commande]
        .into_iter()
        .flatten()
    {
        if !a.is_empty() && !alias.contains(&a) {
            alias.push(a);
        }
    }
    let id = alias.first()?.clone();
    let mut app = Application::new(id, nom?);
    app.alias = alias.into_iter().skip(1).collect();
    Some(app)
}

/// Exécutable d'une ligne `Exec=` : saute `env` et ses `VAR=valeur`.
#[cfg(any(target_os = "linux", test))]
fn executable(exec: &str) -> Option<String> {
    exec.split_whitespace()
        .find(|mot| *mot != "env" && !mot.contains('='))
        .map(str::to_string)
}

/// Dédoublonne par identifiant, suggérées d'abord, puis par nom.
fn ranger(mut apps: Vec<Application>) -> Vec<Application> {
    apps.retain(|a| a.id != SOI);
    apps.sort_by(|a, b| a.id.cmp(&b.id));
    apps.dedup_by(|a, b| a.id == b.id);
    apps.sort_by(|a, b| {
        b.suggeree
            .cmp(&a.suggeree)
            .then_with(|| a.nom.to_lowercase().cmp(&b.nom.to_lowercase()))
    });
    apps
}

/// Applications installées.
pub fn detecter() -> Vec<Application> {
    ranger(systeme::detecter())
}

/// Application installée dont la fenêtre porte l'identifiant `id` (ou un alias).
pub fn reconnaitre(id: &str) -> Option<Application> {
    systeme::detecter()
        .into_iter()
        .find(|a| a.id == id || a.alias.iter().any(|x| x == id))
}

/// Identifiant de l'application au premier plan, si on sait le lire.
pub fn premier_plan() -> Option<String> {
    systeme::premier_plan().filter(|id| !id.is_empty())
}

#[cfg(target_os = "linux")]
mod systeme {
    use super::{lire_desktop, Application};
    use std::path::PathBuf;
    use x11rb::connection::Connection;
    use x11rb::protocol::xproto::{AtomEnum, ConnectionExt};

    fn dossiers() -> Vec<PathBuf> {
        let mut dossiers = vec![
            PathBuf::from("/usr/share/applications"),
            PathBuf::from("/usr/local/share/applications"),
            PathBuf::from("/var/lib/flatpak/exports/share/applications"),
            PathBuf::from("/var/lib/snapd/desktop/applications"),
        ];
        if let Some(maison) = std::env::var_os("HOME").map(PathBuf::from) {
            dossiers.push(maison.join(".local/share/applications"));
            dossiers.push(maison.join(".local/share/flatpak/exports/share/applications"));
        }
        dossiers
    }

    pub fn detecter() -> Vec<Application> {
        dossiers()
            .into_iter()
            .filter_map(|d| std::fs::read_dir(d).ok())
            .flatten()
            .flatten()
            .filter(|f| f.path().extension().is_some_and(|e| e == "desktop"))
            .filter_map(|f| std::fs::read_to_string(f.path()).ok())
            .filter_map(|contenu| lire_desktop(&contenu))
            .collect()
    }

    /// Classe (`WM_CLASS`, second champ) de la fenêtre active, par X11.
    pub fn premier_plan() -> Option<String> {
        let (conn, ecran) = x11rb::connect(None).ok()?;
        let racine = conn.setup().roots.get(ecran)?.root;
        let atome = conn
            .intern_atom(false, b"_NET_ACTIVE_WINDOW")
            .ok()?
            .reply()
            .ok()?
            .atom;
        let active = conn
            .get_property(false, racine, atome, AtomEnum::WINDOW, 0, 1)
            .ok()?
            .reply()
            .ok()?
            .value32()?
            .next()?;
        let classe = conn
            .get_property(false, active, AtomEnum::WM_CLASS, AtomEnum::STRING, 0, 256)
            .ok()?
            .reply()
            .ok()?
            .value;
        let champs: Vec<&[u8]> = classe
            .split(|o| *o == 0)
            .filter(|c| !c.is_empty())
            .collect();
        let classe = champs.last()?;
        Some(String::from_utf8_lossy(classe).to_lowercase())
    }
}

#[cfg(windows)]
mod systeme {
    use super::{identifiant, Application};
    use windows_sys::Win32::Foundation::CloseHandle;
    use windows_sys::Win32::System::Threading::{
        OpenProcess, QueryFullProcessImageNameW, PROCESS_QUERY_LIMITED_INFORMATION,
    };
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        GetForegroundWindow, GetWindowThreadProcessId,
    };
    use winreg::enums::{
        HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE, KEY_READ, KEY_WOW64_32KEY, KEY_WOW64_64KEY,
    };
    use winreg::RegKey;

    const DESINSTALLATION: &str = r"Software\Microsoft\Windows\CurrentVersion\Uninstall";

    pub fn detecter() -> Vec<Application> {
        let mut apps = Vec::new();
        for (racine, vue) in [
            (HKEY_LOCAL_MACHINE, KEY_WOW64_64KEY),
            (HKEY_LOCAL_MACHINE, KEY_WOW64_32KEY),
            (HKEY_CURRENT_USER, 0),
        ] {
            let Ok(cle) =
                RegKey::predef(racine).open_subkey_with_flags(DESINSTALLATION, KEY_READ | vue)
            else {
                continue;
            };
            for nom in cle.enum_keys().flatten() {
                let Ok(entree) = cle.open_subkey(&nom) else {
                    continue;
                };
                let (Ok(nom), Ok(icone)) = (
                    entree.get_value::<String, _>("DisplayName"),
                    entree.get_value::<String, _>("DisplayIcon"),
                ) else {
                    continue;
                };
                // « C:\…\firefox.exe,0 » : l'exécutable, sans l'index d'icône.
                let chemin = icone.split(',').next().unwrap_or("");
                if chemin.to_lowercase().trim_matches('"').ends_with(".exe") {
                    apps.push(Application::new(identifiant(chemin), &nom));
                }
            }
        }
        apps
    }

    pub fn premier_plan() -> Option<String> {
        // SAFETY : appels Win32 sans pointeur conservé ; le handle est fermé.
        unsafe {
            let fenetre = GetForegroundWindow();
            let mut pid = 0u32;
            GetWindowThreadProcessId(fenetre, &mut pid);
            if pid == 0 {
                return None;
            }
            let processus = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
            if processus.is_null() {
                return None;
            }
            let mut tampon = [0u16; 1024];
            let mut taille = tampon.len() as u32;
            let ok = QueryFullProcessImageNameW(processus, 0, tampon.as_mut_ptr(), &mut taille);
            CloseHandle(processus);
            (ok != 0).then(|| identifiant(&String::from_utf16_lossy(&tampon[..taille as usize])))
        }
    }
}

#[cfg(target_os = "macos")]
mod systeme {
    use super::{identifiant, Application};
    use objc2_app_kit::NSWorkspace;
    use std::path::{Path, PathBuf};

    fn dossiers() -> Vec<PathBuf> {
        let mut dossiers = vec![PathBuf::from("/Applications")];
        if let Some(maison) = std::env::var_os("HOME").map(PathBuf::from) {
            dossiers.push(maison.join("Applications"));
        }
        dossiers
    }

    /// Paquet `.app` : nom affiché (nom du paquet) et exécutable (`Info.plist`).
    fn lire_app(chemin: &Path) -> Option<Application> {
        let info: plist::Dictionary = plist::from_file(chemin.join("Contents/Info.plist")).ok()?;
        let executable = info.get("CFBundleExecutable")?.as_string()?;
        let nom = chemin.file_stem()?.to_str()?;
        Some(Application::new(identifiant(executable), nom))
    }

    pub fn detecter() -> Vec<Application> {
        dossiers()
            .into_iter()
            .filter_map(|d| std::fs::read_dir(d).ok())
            .flatten()
            .flatten()
            .filter(|f| f.path().extension().is_some_and(|e| e == "app"))
            .filter_map(|f| lire_app(&f.path()))
            .collect()
    }

    pub fn premier_plan() -> Option<String> {
        let app = NSWorkspace::sharedWorkspace().frontmostApplication()?;
        Some(identifiant(&app.executableURL()?.path()?.to_string()))
    }

    #[test]
    fn paquet_app() {
        let dossier = tempfile::tempdir().unwrap();
        let app = dossier.path().join("Firefox.app");
        std::fs::create_dir_all(app.join("Contents")).unwrap();
        let info = r#"<?xml version="1.0"?><plist version="1.0"><dict>
            <key>CFBundleExecutable</key><string>firefox</string></dict></plist>"#;
        std::fs::write(app.join("Contents/Info.plist"), info).unwrap();
        let firefox = Application::new("firefox".into(), "Firefox");
        assert_eq!(lire_app(&app), Some(firefox));
        assert_eq!(lire_app(dossier.path()), None);
    }
}

#[cfg(not(any(target_os = "linux", target_os = "macos", windows)))]
mod systeme {
    pub fn detecter() -> Vec<super::Application> {
        Vec::new()
    }
    pub fn premier_plan() -> Option<String> {
        None
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn identifiant_d_un_executable() {
        assert_eq!(
            identifiant(r#""C:\Program Files\Mozilla Firefox\firefox.exe""#),
            "firefox"
        );
        assert_eq!(
            identifiant(r"C:\Program Files\Notepad++\notepad++.exe"),
            "notepad++"
        );
        assert_eq!(identifiant("/usr/bin/Thunderbird"), "thunderbird");
        assert_eq!(identifiant(""), "");
    }

    #[test]
    fn fichier_desktop() {
        let firefox = "[Desktop Entry]\nName=Firefox\nExec=env MOZ=1 /usr/lib/firefox/firefox %u\nType=Application\n\
                       [Desktop Action new]\nName=Nouvelle fenêtre\nExec=firefox --new-window\n";
        assert_eq!(
            lire_desktop(firefox),
            Some(Application {
                id: "firefox".into(),
                nom: "Firefox".into(),
                suggeree: true,
                alias: vec![]
            })
        );
        let calc = "[Desktop Entry]\nName=LibreOffice Calc\nExec=libreoffice --calc %U\nStartupWMClass=libreoffice-calc\n";
        assert_eq!(
            lire_desktop(calc).map(|a| a.id),
            Some("libreoffice-calc".into())
        );
        assert_eq!(
            lire_desktop("[Desktop Entry]\nName=X\nExec=x\nNoDisplay=true\n"),
            None
        );
        assert_eq!(
            lire_desktop("[Desktop Entry]\nName=Lien\nType=Link\nExec=x\n"),
            None
        );
        assert_eq!(lire_desktop("[Desktop Entry]\nExec=sans-nom\n"), None);
    }

    #[test]
    fn alias_brave_chrome_flatpak() {
        let brave = lire_desktop(
            "[Desktop Entry]\nName=Brave Web Browser\nExec=/usr/bin/brave-browser-stable %U\n",
        )
        .unwrap();
        assert_eq!(brave.id, "brave-browser-stable");
        assert_eq!(brave.alias, ["brave-browser"]);
        let chrome = lire_desktop(
            "[Desktop Entry]\nName=Google Chrome\nExec=/usr/bin/google-chrome-stable\n",
        )
        .unwrap();
        assert!(chrome.alias.contains(&"google-chrome".to_string()));
        let flatpak = lire_desktop(
            "[Desktop Entry]\nName=Brave\nExec=/usr/bin/flatpak run --branch=stable --command=brave com.brave.Browser\n\
             X-Flatpak=com.brave.Browser\n",
        )
        .unwrap();
        assert_eq!(flatpak.id, "com.brave.browser");
        assert_eq!(flatpak.alias, ["brave"]);
    }

    #[test]
    fn regle_d_autorisation() {
        let liste = vec!["firefox".to_string()];
        assert!(autorisee("firefox", &liste));
        assert!(!autorisee("thunderbird", &liste));
        assert!(!autorisee("", &[String::new()]));
        assert!(!autorisee("firefox", &[]));
    }

    #[test]
    fn suggerees_d_abord_sans_doublon_ni_grammaria() {
        let apps = ranger(vec![
            Application::new("zed".into(), "Zed"),
            Application::new("grammaria".into(), "Grammaria"),
            Application::new("firefox".into(), "Firefox"),
            Application::new("firefox".into(), "Firefox ESR"),
            Application::new("abiword".into(), "AbiWord"),
        ]);
        let ids: Vec<&str> = apps.iter().map(|a| a.id.as_str()).collect();
        assert_eq!(ids, ["firefox", "abiword", "zed"]);
    }
}
