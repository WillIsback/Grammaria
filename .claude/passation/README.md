# Passation de la session Grammaria-PO (06/12/2026)

Notes pour la session suivante. Ce dossier n'existe que sur la branche `claude/funny-cannon-eod6t3` : il n'a pas vocation à rejoindre `main`.

## État des lots

| Lot | Branche | PR | État |
|---|---|---|---|
| 0.6.0 | `feat/0.6.0` (b6f9de7) | #65 ouverte | Attend l'accord de William ; réserves ouvertes listées dans la PR. |
| 0.7.0 | `feat/0.7.0` (6df0f5e), créée depuis `feat/0.6.0` | aucune | Tout intégré : #74, #71, #72, #73, #75 (ménage). Alpha `0.7.0-1` : run build-desktop #57, autotest vert Linux et Windows. |

Issues ouvertes du lot 0.7.0 : epic #70, #71 à #75. Elles se ferment à la fusion de la PR du lot.

## Décisions de William

- 0.7.0 : le suivi des fautes passées sous les nouvelles fiches repart de zéro, sans migration du journal ; la 0.7.0 est livrée pendant la bêta (« Oui aux deux : repartir de zéro et livrer pendant la bêta », 06/12, relayé par la session Admin et confirmé dans Grammaria-PO).
- Pas encore tranché : la livraison de la 0.6.0 pendant la bêta, le test manuel de l'alpha 0.7.0-1, l'accord de fusion de la PR #65.
- Toujours laissés à sa décision : le mode bureau du serveur Bun, le découpage de `journal.rules.ts` et de `ProgressionScreen.tsx`, `public/data/dictionnaire.csv`.

## Suite

1. Après la fusion de la PR #65 et sur demande de William : ouvrir la PR `feat/0.7.0` → `main` avec le corps `pr-0.7.0.md` (vérifier d'abord que la base ne contient plus que les commits du lot 0.7.0, et mettre à jour la case CI).
2. Au moment de la release : retirer « (en préparation) » de la section 0.7.0 de `docs/src/content/docs/docs/decouvrir/versions.mdx`.
3. Se présenter à la session « Admin Claude Code Remote » : une session cloud ne peut lui écrire qu'après autorisation de William (`confirm_repository_trust`) ; la session précédente n'a pas pu l'obtenir.

## Banc de QA

`qa-0.7.0.cjs` (Playwright), `faux-modele-qa.mjs` (faux modèle OpenAI avec les corrections des nouvelles paires) et `horloge.ts` (horloge du serveur décalée par le fichier `offset`). Lancement, depuis un dossier qui contient ces fichiers (`$Q`) :

```bash
npx vp build
node $Q/faux-modele-qa.mjs --port 31977 &
PORT=25100 LLM_TARGET=http://127.0.0.1:31977 LLM_API_KEY=sk-autotest-cle LLM_MODEL_NAME=qa JOURNAL_PATH=$Q/qa.db bun --preload $Q/horloge.ts server.ts &
(cd $Q && node qa-0.7.0.cjs)
```
