Lot **v0.7.0** (minor) : plus de fautes couvertes par une fiche et une question de révision. Neuf règles du moteur choisies selon leur fréquence sur le corpus de test, sept nouvelles paires de confusions et le futur confondu avec le conditionnel. S'ajoute la tâche de ménage prévue avant une version mineure. Epic : #70. Branche créée depuis `feat/0.6.0` : la PR ne s'ouvre qu'après la fusion de la PR #65.

## Contenu

- **Fiches et questions de révision pour neuf règles du moteur** (Closes #74)
  `ACCORD_R_PERS_VERBE`, `D_N`, `AGREEMENT_POSTPONED_ADJ`, `ACCORD_SUJET_VERBE`, `QUE_AVOIR`, `P_V_PAS`, `ETRE_VPPA_OU_ADJ`, `PRONSUJ_NONVERBE`, `AGREEMENT_TOUT_LE`. Le titre de la fiche remplace le libellé technique du moteur dans la liste, l'astuce et le journal. 20 phrases de révision, chacune vérifiée par le vrai moteur dans un test : la forme fautive déclenche la règle à l'endroit du trou, la forme correcte ne déclenche rien.
- **Paires quelle/qu'elle, quand/quant/qu'en, ni/n'y, si/s'y** (Closes #71)
  quelle/qu'elle au singulier seulement : « quelle → quelles » reste un accord.
- **Paires mais/mes/met, près/prêt, leur/leurs** (Closes #72)
  « leur → leurs » donne la fiche ; « petit → petits », « met → mets » et « prêt → prête » restent des accords.
- **Futur ou conditionnel, -rai / -rais** (Closes #73)
  Même radical, -rai devenu -rais ou l'inverse, radicaux courts compris (irai, serai). vrai, frai, minerai et rai sont exclus. Pas de suivi des emplois corrects : la règle garde le critère des 14 jours.
- Les sept paires ont le suivi des emplois corrects (#60). Le badge « Homophones apprivoisés » se gagne parmi 18 fiches au lieu de 11.
- Documentation : Corrections (tableau des fiches, section des règles du moteur), Comment ça marche, Démarche pédagogique (trente fiches), Badges, Versions (section 0.7.0, avec la note sur l'historique), Corriger, accueil.

Closes #70

## Rupture d'historique

Ces fautes étaient notées sous la règle du moteur qui les signalait (QUELLE_OU_QU_ELLE, LEURS_LEUR, COND_VS_FUTUR…) ou comme un accord pour « leur → leurs ». Elles le sont désormais sous leur fiche : leur suivi dans la Progression repart de zéro sous ce nouveau nom, et les fautes déjà notées restent rattachées à l'ancienne règle. C'est noté dans la page Versions. Le journal n'est pas migré.

## Ménage avant la version mineure (Closes #75)

| Zone | `main` | `feat/0.6.0` | `feat/0.7.0` | Écart du lot |
|---|---|---|---|---|
| Logique d'analyse (`src/analysis`) | 2 940 | 3 244 | 3 435 | +191 |
| Interface (`src/` hors analyse) | 7 153 | 7 372 | 7 372 | 0 |
| Serveur et journal (racine, `api/`, `scripts/`) | 5 809 | 4 920 | 4 904 | −16 |
| Rust (`src-tauri`) | 7 425 | 7 273 | 7 273 | 0 |

Les +191 lignes d'analyse sont des données (et une ligne d'en-tête) : 17 fiches, 39 phrases de révision et 13 lignes de détection. Le ménage retire `CSP_BUREAU`, une copie de la politique de sécurité que rien ne lisait, ainsi que `export` sur onze valeurs que seul leur fichier emploie (knip ne signale plus d'export de valeur inutilisé). Il simplifie aussi un filtre de test. Bilan : −17 lignes, comportement inchangé, aucun test retiré.

Toujours laissés à la décision du propriétaire : le mode bureau du serveur Bun, le découpage de `journal.rules.ts` (850 lignes) et de `ProgressionScreen.tsx` (596 lignes), `public/data/dictionnaire.csv`.

## Bump

- [ ] Patch
- [x] **Minor**
- [ ] Major
- [ ] Aucune release

## Vérifications

- `vp check` vert ; 898 tests d'interface (849 en 0.6.0), 196 tests serveur (174 en 0.6.0), dont `revision.moteur.test.ts` qui fait passer les phrases de révision par le vrai moteur. Chaque issue : tests écrits d'abord, sur sa sous-branche `feat/0.7.0-<tâche>`.
- Les tests « journal sans texte » restent verts.
- Les 19 phrases correctes des nouvelles paires et de -rai / -rais passent dans le vrai moteur sans aucun signalement.

## QA sur l'application construite

Application web construite (`vp build`), vrai serveur Bun, vrai moteur, faux modèle, horloge décalée, pilotage par Chromium : **14 vérifications sur 14**. Un texte contenant six des nouvelles fautes donne les six titres de fiche, puis l'astuce à la troisième occurrence. Le journal les enregistre sous les nouvelles clés, sans règle moteur ni accord. Les emplois corrects sont notés pour les règles suivies seulement, et la question de révision arrive trois jours plus tard. Le journal ne contient aucun texte, et la console n'affiche aucune erreur.

## Alpha du lot

`0.7.0-1`, non signée, sur le dernier commit du lot (`6df0f5e`) : [run build-desktop #57](https://github.com/WillIsback/Grammaria/actions/runs/47580929503). Paquets Linux et Windows en artefacts du run. Build, tests Rust et **autotest de l'application réelle** (WebKitGTK sous Xvfb, WebView2) verts sur les deux systèmes.

## Réserves à lever

- [ ] CI verte.
- [x] 🐧 Nouvelles fiches sur l'application web construite (QA, 14 sur 14).
- [x] 🐧🪟 Application de bureau, non-régression : alpha `0.7.0-1`, autotest vert sur Linux et Windows.
- [ ] 🐧🪟 **Application de bureau, nouvelles fiches à l'écran** : sur l'alpha, corriger « Je leurs ai transmis le compte rendu. » Signal attendu : la ligne « leurs → leur » porte le titre « leur / leurs » et son astuce, pas « Accord » ni un libellé du moteur.
- [ ] **Avec votre modèle** : la liste des corrections montre-t-elle les fiches attendues sur vos textes réels ? Un modèle qui reformule autour de la faute produit un passage à plusieurs mots, qui reste « non classé ».
- [x] **Rupture d'historique** : le suivi de ces fautes repart de zéro, sans migration du journal. Accepté par le propriétaire le 06/12.
- [x] **Bêta en cours** : la 0.7.0 est livrée pendant la bêta, bien qu'elle change les règles mesurées. Décidé par le propriétaire le 06/12.
- [ ] Réserves encore ouvertes de la 0.6.0 (PR #65) : nouvelles mécaniques sur le bureau, durée réelle de la question de révision, coût de la ligne de progression sur un long journal.
- [ ] Page Versions : retirer « (en préparation) » au moment de la release.
- [ ] Accord du propriétaire pour fusionner et publier.

🤖 Generated with [Claude Code](https://claude.com/claude-code)

https://claude.ai/code/session_018APxuKYzEpmqroDhxHbHGx
