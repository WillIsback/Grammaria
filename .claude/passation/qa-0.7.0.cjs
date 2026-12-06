// QA lot 0.7.0 (#71, #72, #73) : nouvelles fiches sur l'application construite.
const { chromium } = require('playwright');
const fs = require('fs');
const Q = __dirname; const BASE = 'http://127.0.0.1:25100'; const JOUR = 86400000;
const res = [];
const ok = (nom, cond, detail = '') => { res.push(!!cond); console.log(`${cond ? 'PASS' : 'FAIL'}  ${nom}${detail ? '  — ' + detail : ''}`); };
const jour = (n) => fs.writeFileSync(Q + '/offset', String(Math.round(n * JOUR)));
const FAUTES = "Je crois quelle a reçu le devis. Dans la salle, il ni a plus de place. Si j'avais le temps, je viendrai volontiers. Je leurs ai transmis le compte rendu. Le dossier est près pour la signature. J'ai relu le contrat, mes il manque une signature.";
const TITRES = { "PAIRE:quelle/qu'elle": "quelle / qu'elle", "PAIRE:ni/n'y": "ni / n'y", "TERMINAISON:rai/rais": "Futur ou conditionnel : -rai / -rais", "PAIRE:leur/leurs": "leur / leurs", "PAIRE:près/prêt": "près / prêt", "PAIRE:mais/mes/met": "mais / mes / met" };
const SANS = "Je leur écris quand elle s'y rend, et le dossier sera prêt demain, tout près de la gare.";
(async () => {
  const browser = await chromium.launch({ args: ['--no-sandbox'] });
  const ctx = await browser.newContext({ viewport: { width: 1360, height: 900 } });
  const page = await ctx.newPage();
  const erreurs = [];
  page.on('console', (m) => { if (m.type() === 'error') erreurs.push(m.text()); });
  page.on('pageerror', (e) => erreurs.push('PAGEERROR ' + e.message));
  await page.goto(BASE, { waitUntil: 'networkidle' });
  const corriger = async (texte) => {
    await page.locator('textarea').fill(texte);
    await page.getByRole('button', { name: 'Corriger' }).click();
    await page.locator('[data-testid="score-line"]').waitFor({ state: 'visible', timeout: 60000 });
    await page.waitForTimeout(400);
  };
  jour(0);
  await corriger(FAUTES);
  const liste = await page.locator('body').innerText();
  const absents = Object.values(TITRES).filter((t) => !liste.includes(t));
  ok('Liste des corrections : les six titres de fiche', absents.length === 0, absents.join(' | '));
  await page.screenshot({ path: Q + '/11-nouvelles-fiches.png', fullPage: true });
  await corriger(FAUTES);
  await corriger(FAUTES);
  const astuce = page.locator('[data-testid="intervention-astuce"]');
  const tAstuce = (await astuce.count()) ? await astuce.innerText() : '';
  ok('3e faute : une astuce d\'une nouvelle fiche', /qu'il|lorsque|énumérer|« je »|cependant|prête|« lui »|« nous »/.test(tAstuce), tAstuce.replace(/\s+/g, ' ').slice(0, 140));
  await page.screenshot({ path: Q + '/12-astuce-nouvelle-fiche.png' });
  const regles = (await (await ctx.request.get(BASE + '/api/rules')).json()).rules;
  for (const [cle, titre] of Object.entries(TITRES)) {
    const r = regles.find((x) => x.ruleKey === cle);
    ok(`Journal : ${cle} nommée « ${titre} »`, r && r.label === titre, JSON.stringify(r && { state: r.state, label: r.label }));
  }
  ok('Journal : pas de règle ACCORD pour leur → leurs ni de règle moteur QUELLE', !regles.some((x) => /QUELLE|COND_VS_FUTUR/.test(x.ruleKey)), regles.map((x) => x.ruleKey).join(','));
  // Emplois corrects.
  jour(1);
  await corriger(SANS);
  const evTxt = JSON.stringify(await (await ctx.request.get(BASE + '/api/rules/events?limit=200')).json());
  const emplois = (await (await ctx.request.get(BASE + '/api/rules/events?limit=200')).json());
  const empl = JSON.stringify(emplois).match(/\{[^{}]*"emploi"[^{}]*\}/g) ?? [];
  ok('Emplois corrects : leur/leurs et près/prêt (suivies) notés, pas quand ni si/s\'y (non suivies)', ["PAIRE:leur/leurs", "PAIRE:près/prêt"].every((k) => empl.some((e) => e.includes(k))) && !empl.some((e) => /quand|si\/s'y/.test(e)), empl.join(' ').slice(0, 300));
  ok('Journal sans texte de l\'utilisateur', !/devis|salle|volontiers|compte rendu|signature|gare|écris/.test(evTxt));
  // Révision trois jours plus tard.
  jour(4);
  await page.reload({ waitUntil: 'networkidle' });
  await page.locator('textarea').fill(SANS.repeat(2));
  await page.getByRole('button', { name: 'Corriger' }).click();
  const question = page.getByRole('group', { name: /Question de révision/ });
  await question.waitFor({ state: 'visible', timeout: 15000 }).catch(() => {});
  const visible = await question.isVisible();
  const tQ = visible ? await question.innerText() : '';
  ok('Révision : question posée sur une nouvelle fiche', visible && Object.values(TITRES).some((t) => tQ.includes(t)), tQ.replace(/\s+/g, ' ').slice(0, 180));
  await page.screenshot({ path: Q + '/13-revision-nouvelle-fiche.png' });
  if (visible) {
    const textes = await question.getByRole('button').allInnerTexts();
    ok('Révision : deux formes', textes.length === 2, textes.join(' / '));
  }
  await page.locator('[data-testid="score-line"]').waitFor({ state: 'visible', timeout: 60000 });
  ok('Console sans erreur', erreurs.length === 0, erreurs.join(' | ').slice(0, 200));
  console.log(`${res.filter(Boolean).length}/${res.length} vérifications passées`);
  await browser.close();
})();
