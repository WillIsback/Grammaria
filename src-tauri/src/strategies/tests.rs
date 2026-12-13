//! Tests des stratégies (#101) : sources injectées, jamais le vrai registre.

use super::*;
use std::collections::HashMap;

fn source(paires: Vec<(&'static str, Valeur)>) -> impl Fn(&str) -> Option<Valeur> {
    let carte: HashMap<&str, Valeur> = paires.into_iter().collect();
    move |nom| {
        carte.get(nom).map(|v| match v {
            Valeur::Nombre(n) => Valeur::Nombre(*n),
            Valeur::Texte(t) => Valeur::Texte(t.clone()),
            Valeur::Liste(l) => Valeur::Liste(l.clone()),
            Valeur::Autre => Valeur::Autre,
        })
    }
}

fn texte(t: &str) -> Valeur {
    Valeur::Texte(t.into())
}

#[test]
fn aucune_strategie_ne_change_rien() {
    let vide = source(vec![]);
    assert_eq!(
        Strategies::depuis(&[&vide, &vide]),
        (Strategies::default(), vec![])
    );
    assert_eq!(Strategies::depuis(&[]).0, Strategies::default());
    assert_eq!(depuis_json("{}"), Some((Strategies::default(), vec![])));
}

#[test]
fn la_machine_l_emporte_sur_l_utilisateur() {
    let machine = source(vec![
        ("MisesAJour", Valeur::Nombre(0)),
        ("Beta", Valeur::Nombre(1)),
    ]);
    let utilisateur = source(vec![
        ("MisesAJour", Valeur::Nombre(1)),
        ("ModeAssistant", Valeur::Nombre(0)),
        ("ModeleLLMNom", texte(" mistral-small ")),
    ]);
    let (s, ignorees) = Strategies::depuis(&[&machine, &utilisateur]);
    assert!(ignorees.is_empty());
    assert_eq!(s.mises_a_jour, Some(false));
    assert_eq!(s.beta, Some(true));
    assert_eq!(s.mode_assistant, Some(false));
    assert_eq!(s.modele_llm_nom.as_deref(), Some("mistral-small"));
    assert_eq!(s.demarrage_session, None);
}

#[test]
fn une_valeur_invalide_est_ignoree_et_notee() {
    let machine = source(vec![
        ("MisesAJour", Valeur::Nombre(2)),
        ("Beta", texte("1")),
        ("ModeleLLMUrl", texte("pas une adresse")),
        ("DemarrageSession", Valeur::Autre),
        ("ApplicationsAutorisees", Valeur::Nombre(1)),
    ]);
    let utilisateur = source(vec![("MisesAJour", Valeur::Nombre(0))]);
    let (s, ignorees) = Strategies::depuis(&[&machine, &utilisateur]);
    // La valeur machine invalide laisse passer celle de l'utilisateur.
    assert_eq!(s.mises_a_jour, Some(false));
    assert_eq!(s.beta, None);
    assert_eq!(s.modele_llm_url, None);
    assert_eq!(s.demarrage_session, None);
    assert_eq!(s.applications_autorisees, None);
    let mut ignorees = ignorees;
    ignorees.sort_unstable();
    assert_eq!(
        ignorees,
        [
            "ApplicationsAutorisees",
            "Beta",
            "DemarrageSession",
            "MisesAJour",
            "ModeleLLMUrl"
        ]
    );
}

#[test]
fn la_liste_accepte_plusieurs_chaines_ou_un_texte_separe_par_des_points_virgules() {
    let multi = source(vec![(
        "ApplicationsAutorisees",
        Valeur::Liste(vec![
            "Firefox".into(),
            " thunderbird ".into(),
            String::new(),
        ]),
    )]);
    let simple = source(vec![(
        "ApplicationsAutorisees",
        texte("firefox; notepad++;"),
    )]);
    let attendue = |ids: &[&str]| Some(ids.iter().map(|i| i.to_string()).collect::<Vec<_>>());
    assert_eq!(
        Strategies::depuis(&[&multi]).0.applications_autorisees,
        attendue(&["firefox", "thunderbird"])
    );
    assert_eq!(
        Strategies::depuis(&[&simple]).0.applications_autorisees,
        attendue(&["firefox", "notepad++"])
    );
}

#[test]
fn le_json_de_linux_suit_les_memes_noms() {
    let (s, ignorees) = depuis_json(
        r#"{"ApplicationsAutorisees":["firefox"],"ApplicationsVerrouillees":1,
            "MisesAJour":0,"Beta":true,"ModeleLLMUrl":"https://llm.interne.fr/v1",
            "DemarrageSession":-1,"Inconnue":3}"#,
    )
    .expect("objet JSON");
    assert_eq!(s.applications_autorisees, Some(vec!["firefox".into()]));
    assert_eq!(s.applications_verrouillees, Some(true));
    assert_eq!(s.mises_a_jour, Some(false));
    assert_eq!(
        s.modele_llm_url.as_deref(),
        Some("https://llm.interne.fr/v1")
    );
    assert_eq!((s.beta, s.demarrage_session), (None, None));
    let mut ignorees = ignorees;
    ignorees.sort_unstable();
    assert_eq!(ignorees, ["Beta", "DemarrageSession"]);
    assert_eq!(depuis_json("[1]"), None);
    assert_eq!(depuis_json("abîmé"), None);
}

fn reglages(applications: &[&str]) -> Reglages {
    Reglages {
        applications: applications.iter().map(|a| a.to_string()).collect(),
        ..Reglages::default()
    }
}

#[test]
fn la_liste_imposee_complete_ou_remplace_celle_de_l_utilisateur() {
    let mut s = Strategies {
        applications_autorisees: Some(vec!["firefox".into()]),
        demarrage_session: Some(true),
        ..Strategies::default()
    };
    let mut r = reglages(&["notepad++"]);
    s.imposer_integration(&mut r);
    assert_eq!(r.applications, ["notepad++", "firefox"]);
    assert!(r.demarrage_session && r.arriere_plan);
    s.applications_verrouillees = Some(true);
    s.imposer_integration(&mut r);
    assert_eq!(r.applications, ["firefox"]);
    // Aucune stratégie : réglages intacts.
    let mut r = reglages(&["notepad++"]);
    Strategies::default().imposer_integration(&mut r);
    assert_eq!(r, reglages(&["notepad++"]));
}

#[test]
fn un_ajout_est_refuse_quand_la_liste_est_verrouillee() {
    let avant = ["firefox".to_string()];
    let apres = ["firefox".to_string(), "notepad++".to_string()];
    assert!(Strategies::default()
        .ajout_application_autorise(&avant, &apres)
        .is_ok());
    let verrou = Strategies {
        applications_verrouillees: Some(true),
        ..Strategies::default()
    };
    assert!(verrou.ajout_application_autorise(&avant, &apres).is_err());
    assert!(verrou.ajout_application_autorise(&apres, &avant).is_ok());
}

fn amont(target: &str, cle: &str) -> Option<Upstream> {
    Some(Upstream {
        target: target.into(),
        api_key: cle.into(),
    })
}

#[test]
fn le_point_d_acces_impose_ne_recoit_que_sa_propre_cle() {
    let rien = Strategies::default();
    assert_eq!(
        cible(rien.relais(amont("http://localhost:11434", "k"))),
        Some(("http://localhost:11434".into(), "k".into()))
    );
    assert_eq!(cible(rien.relais(None)), None);

    let impose = Strategies {
        modele_llm_url: Some("https://llm.interne.fr/v1".into()),
        ..Strategies::default()
    };
    // Clé enregistrée pour la même origine : gardée.
    assert_eq!(
        cible(impose.relais(amont("https://llm.interne.fr/v1", "interne"))),
        Some(("https://llm.interne.fr/v1".into(), "interne".into()))
    );
    // Clé d'un autre serveur : jamais envoyée au point d'accès imposé.
    assert_eq!(
        cible(impose.relais(amont("https://api.mistral.ai", "perso"))),
        Some(("https://llm.interne.fr/v1".into(), String::new()))
    );
    assert_eq!(
        cible(impose.relais(None)),
        Some(("https://llm.interne.fr/v1".into(), String::new()))
    );

    let coupe = Strategies {
        mode_assistant: Some(false),
        ..impose
    };
    assert!(coupe
        .relais(amont("https://llm.interne.fr/v1", "k"))
        .is_err());
}

fn cible(relais: Result<Option<Upstream>, String>) -> Option<(String, String)> {
    relais
        .expect("relais permis")
        .map(|u| (u.target, u.api_key))
}

#[test]
fn le_modele_impose_remplace_celui_de_la_page() {
    let mut corps = serde_json::json!({"model": "choisi", "stream": true});
    Strategies::default().imposer_modele(&mut corps);
    assert_eq!(corps["model"], "choisi");
    Strategies {
        modele_llm_nom: Some("interne".into()),
        ..Strategies::default()
    }
    .imposer_modele(&mut corps);
    assert_eq!(corps["model"], "interne");
}

#[test]
fn l_export_beta_est_refuse_si_la_beta_est_coupee() {
    assert!(Strategies::default().export_beta().is_ok());
    let coupe = Strategies {
        beta: Some(false),
        ..Strategies::default()
    };
    assert!(coupe.export_beta().is_err());
}
