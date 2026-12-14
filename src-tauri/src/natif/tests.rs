//! Tests de la messagerie native (#163, Thunderbird #164).

use super::*;
use std::io::Cursor;

fn cadre(octets: &[u8]) -> Vec<u8> {
    [&(octets.len() as u32).to_ne_bytes()[..], octets].concat()
}

fn lu<T: DeserializeOwned>(octets: Vec<u8>) -> Vec<Result<T, Motif>> {
    let mut flux = Cursor::new(octets);
    std::iter::from_fn(|| lire(&mut flux).unwrap()).collect()
}

#[test]
fn une_demande_se_lit_et_une_reponse_s_ecrit_avec_sa_longueur() {
    let demande = br#"{"type":"corriger","texte":"Ils on fini.","rect":{"x":10,"y":20,"hauteur":30},"application":"firefox"}"#;
    assert_eq!(
        lu::<Requete>(cadre(demande)),
        vec![Ok(Requete::Corriger {
            texte: "Ils on fini.".into(),
            rect: Some(Rect {
                x: 10.0,
                y: 20.0,
                hauteur: 30.0
            }),
            application: "firefox".into(),
        })]
    );
    let mut sortie = Vec::new();
    ecrire(
        &mut sortie,
        &Reponse::Remplacer {
            texte: "Ils ont fini.".into(),
        },
    )
    .unwrap();
    assert_eq!(
        sortie,
        cadre(br#"{"type":"remplacer","texte":"Ils ont fini."}"#)
    );
    sortie.clear();
    ecrire(&mut sortie, &Reponse::Annule).unwrap();
    assert_eq!(sortie, cadre(br#"{"type":"annule"}"#));
}

#[test]
fn les_refus_portent_leur_motif() {
    let texte = |r: &Reponse| serde_json::to_string(r).unwrap();
    assert_eq!(
        texte(&Reponse::refus(Motif::Arretee)),
        r#"{"type":"refus","motif":"arretee"}"#
    );
    assert_eq!(
        texte(&verifier("firefox", &[]).unwrap_err()),
        r#"{"type":"refus","motif":"non_autorisee","application":"Firefox"}"#
    );
    assert!(verifier("firefox", &["firefox".into()]).is_ok());
    assert!(verifier("chrome", &["google-chrome".into()]).is_ok());
    assert!(verifier("msedge", &["msedge".into()]).is_ok());
    assert!(verifier("inconnu", &["inconnu".into()]).is_err());
    assert!(verifier("", &["".into()]).is_err());
}

#[test]
fn json_invalide_ou_trop_long_est_refuse_sans_desaligner_le_flux() {
    let ok = br#"{"type":"corriger","texte":"a"}"#;
    let trop = vec![b' '; TAILLE_MAX + 1];
    let flux = [
        cadre(b"{pas du json"),
        cadre(br#"{"type":"inconnu"}"#),
        cadre(&trop),
        cadre(ok),
    ]
    .concat();
    let messages = lu::<Requete>(flux);
    assert_eq!(messages.len(), 4);
    assert_eq!(
        messages[..3],
        [
            Err(Motif::Invalide),
            Err(Motif::Invalide),
            Err(Motif::TropLong)
        ]
    );
    assert!(
        matches!(&messages[3], Ok(Requete::Corriger { texte, rect: None, .. }) if texte == "a")
    );
    // Fin de flux, même au milieu de la longueur : arrêt sans erreur.
    assert!(lu::<Requete>(vec![1, 0]).is_empty());
}

#[test]
fn une_reponse_trop_longue_devient_un_refus() {
    let mut sortie = Vec::new();
    ecrire(
        &mut sortie,
        &Reponse::Remplacer {
            texte: "é".repeat(TAILLE_MAX),
        },
    )
    .unwrap();
    assert_eq!(sortie, cadre(br#"{"type":"refus","motif":"trop_long"}"#));
}

#[test]
fn le_mode_hote_se_reconnait_aux_arguments_du_navigateur() {
    let args = |a: &[&str]| a.iter().map(|s| s.to_string()).collect::<Vec<_>>();
    assert!(mode_hote(&args(&[
        "grammaria",
        "chrome-extension://abc/",
        "--parent-window=1"
    ])));
    assert!(mode_hote(&args(&[
        "grammaria",
        "/x/fr.willisback.grammaria.json",
        "grammaria@willisback.fr"
    ])));
    assert!(mode_hote(&args(&[
        "grammaria",
        "/x/fr.willisback.grammaria.json",
        "grammaria-thunderbird@willisback.fr"
    ])));
    assert!(!mode_hote(&args(&["grammaria"])));
    assert!(!mode_hote(&args(&["grammaria", "--arriere-plan"])));
    assert!(!mode_hote(&args(&["chrome-extension://abc/"])));
}

#[test]
fn le_nom_de_l_hote_est_l_identifiant_tauri_et_les_manifestes_sont_complets() {
    let conf: Value = serde_json::from_str(include_str!("../../tauri.conf.json")).unwrap();
    assert_eq!(conf["identifier"], NOM);
    let exe = Path::new("/opt/grammaria");
    let firefox = manifeste(exe, true);
    assert_eq!(
        firefox["allowed_extensions"],
        json!([
            "grammaria@willisback.fr",
            "grammaria-thunderbird@willisback.fr"
        ])
    );
    assert_eq!(
        (firefox["name"].as_str(), firefox["type"].as_str()),
        (Some(NOM), Some("stdio"))
    );
    let chromium = manifeste(exe, false);
    assert_eq!(
        chromium["allowed_origins"][0],
        "chrome-extension://mcmhamknihgbnlmkendjdfplbnbjpneg/"
    );
    assert_eq!(chromium["path"], "/opt/grammaria");
    assert!(chromium.get("allowed_extensions").is_none());
}

#[cfg(target_os = "linux")]
#[test]
fn les_manifestes_vont_dans_les_dossiers_des_navigateurs_presents() {
    let maison = tempfile::tempdir().unwrap();
    fs::create_dir_all(maison.path().join(".mozilla")).unwrap();
    fs::create_dir_all(maison.path().join(".config/chromium")).unwrap();
    let dossiers: Vec<_> = destinations(maison.path(), None)
        .into_iter()
        .map(|(g, d)| (g, d.strip_prefix(maison.path()).unwrap().to_path_buf()))
        .collect();
    assert_eq!(
        dossiers,
        [
            (true, PathBuf::from(".mozilla/native-messaging-hosts")),
            (
                false,
                PathBuf::from(".config/chromium/NativeMessagingHosts")
            ),
        ]
    );
    // Sous XDG_CONFIG_HOME, Chromium y est cherché à la place de ~/.config.
    let config = maison.path().join("xdg");
    fs::create_dir_all(config.join("google-chrome")).unwrap();
    let chrome = config.join("google-chrome/NativeMessagingHosts");
    assert!(destinations(maison.path(), Some(&config)).contains(&(false, chrome)));
}

#[cfg(target_os = "linux")]
#[test]
fn thunderbird_seul_recoit_le_manifeste_partage_avec_firefox() {
    let maison = tempfile::tempdir().unwrap();
    let dossiers = |m: &Path| -> Vec<_> {
        let relatif = |(g, d): (bool, PathBuf)| (g, d.strip_prefix(m).unwrap().to_path_buf());
        destinations(m, None).into_iter().map(relatif).collect()
    };
    fs::create_dir_all(maison.path().join(".thunderbird")).unwrap();
    let attendu = [(true, PathBuf::from(".mozilla/native-messaging-hosts"))];
    assert_eq!(dossiers(maison.path()), attendu);
    // Avec Firefox aussi : un seul manifeste.
    fs::create_dir_all(maison.path().join(".mozilla")).unwrap();
    assert_eq!(dossiers(maison.path()), attendu);
}

#[test]
fn le_canal_exige_le_jeton_et_relaie_la_reponse() {
    let dossier = tempfile::tempdir().unwrap();
    let demande = || Requete::Corriger {
        texte: "Ils on fini.".into(),
        rect: None,
        application: "firefox".into(),
    };
    // Sans instance : refus « arretee ».
    assert_eq!(
        relayer(&demande(), Some(dossier.path())),
        Reponse::refus(Motif::Arretee)
    );
    ecouter(dossier.path(), |Requete::Corriger { texte, .. }| {
        Reponse::Remplacer {
            texte: texte.replace("on", "ont"),
        }
    })
    .unwrap();
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let droits = fs::metadata(dossier.path().join(CANAL))
            .unwrap()
            .permissions();
        assert_eq!(droits.mode() & 0o777, 0o600);
    }
    assert_eq!(
        relayer(&demande(), Some(dossier.path())),
        Reponse::Remplacer {
            texte: "Ils ont fini.".into()
        }
    );
    // Mauvais jeton : la connexion est fermée sans réponse.
    let mut canal: Canal =
        serde_json::from_slice(&fs::read(dossier.path().join(CANAL)).unwrap()).unwrap();
    canal.jeton = "faux".into();
    let reponse = TcpStream::connect((Ipv4Addr::LOCALHOST, canal.port)).and_then(|mut flux| {
        ecrire(&mut flux, &canal)?;
        ecrire(&mut flux, &demande())?;
        lire::<Reponse>(&mut flux)
    });
    assert!(!matches!(reponse, Ok(Some(_))));
}
