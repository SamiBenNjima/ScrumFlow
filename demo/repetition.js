// Exécution avec playwright-cli run-code --filename demo/repetition.js
async page => {
  const origin = 'http://localhost:8180'
  const started = Date.now()
  const checks = []
  const unexpected = []
  page.on('response', response => {
    if (response.url().includes('/api/v1/') && response.status() >= 400 && response.status() !== 409) {
      unexpected.push(response.status() + ' ' + new URL(response.url()).pathname)
    }
  })
  page.setDefaultTimeout(15000)
  const button = name => page.getByRole('button', { name, exact: true })
  const field = name => page.getByLabel(name, { exact: true })
  const visible = text => page.getByText(text, { exact: true }).waitFor({ state: 'visible' })
  const go = async name => {
    await page.getByRole('link', { name, exact: true }).click()
    await page.getByRole('heading', { name: name === 'Synthèse' ? 'Synthèse du projet' : name, exact: true, level: 2 }).waitFor()
  }
  const login = async role => {
    await field('Username or email').fill(role)
    await field('Password').fill('Scrumflow-demo-1')
    await button('Sign In').click()
    await visible(role + ' · ' + role.toUpperCase())
  }
  const switchRole = async role => {
    await button('Déconnexion').click()
    await login(role)
  }
  const check = async (label, ...values) => {
    for (const value of values) await visible(value)
    checks.push(label)
  }
  const submit = async (name, code) => {
    const response = page.waitForResponse(r => r.url().includes('/api/v1/') && r.request().method() !== 'GET')
    await button(name).click()
    const result = await response
    if (result.status() !== code) throw Error(name + ' : HTTP ' + result.status())
  }

  await page.goto(origin)
  await login('po')
  await check('Accès et projet', 'Réservation de salles')
  await go('Parties prenantes')
  await visible('Aucune partie prenante.')
  await page.getByText('Ajouter une partie prenante', { exact: true }).click()
  await field('Nom').fill('Campus Nord')
  await field('E-mail').fill('client@campus-nord.test')
  await page.getByRole('combobox', { name: 'Intérêt', exact: true }).selectOption('ELEVE')
  await submit('Ajouter', 201)
  await check('Client', 'Campus Nord · Client')

  await switchRole('sm')
  await go('Équipe')
  const developer = page.getByRole('article').filter({ hasText: 'Démo DEV' })
  await developer.getByText('Gérer le membre').click()
  await field('Disponibilité (%) — Démo DEV').fill('80')
  await developer.getByRole('button', { name: 'Enregistrer' }).click()
  await check('Équipe', 'Disponibilité actuelle · 80 %')
  await go('Backlog')
  await field('Objectif du sprint').fill('Réserver une salle disponible')
  const stories = page.getByRole('checkbox')
  await stories.first().waitFor()
  if (await stories.count() !== 3) throw Error('Trois stories initiales attendues')
  for (const box of await stories.all()) await box.check()
  await submit('Démarrer le sprint', 409)
  await check('Surcharge refusée', 'Sprint refusé. 10 points sélectionnés pour une capacité de 8.')
  await page.getByRole('checkbox', { name: /2 points/ }).uncheck()
  await submit('Démarrer le sprint', 201)
  await check('Sprint actif', 'Sprint actif', '8 / 8 points')

  await switchRole('dev')
  await go('Ressources')
  await visible('Aucune réservation.')
  await field('Début').fill('2027-01-05T09:00')
  await field('Fin').fill('2027-01-05T10:00')
  await submit('Réserver', 201)
  await check('Salle', 'Du 05/01/2027 09:00 au 05/01/2027 10:00')
  await field('Début').fill('2027-01-05T09:30')
  await field('Fin').fill('2027-01-05T10:30')
  await submit('Réserver', 409)
  await check('Conflit refusé', 'Cette ressource est déjà réservée sur ce créneau.')
  await go('Risques')
  await visible('Aucun risque déclaré.')
  await field('Description').fill('Conflit de réservation')
  await field('Probabilité (1 à 5)').fill('3')
  await field('Impact (1 à 5)').fill('4')
  await submit('Déclarer', 201)
  await check('Risque', 'Criticité · 12 / 25')
  await go('Kanban')
  const move = async (name, value) => {
    const selector = field('Statut — ' + name)
    await selector.selectOption(value)
    await page.getByRole('article').filter({ hasText: name }).locator('select:enabled').waitFor()
    if (await selector.inputValue() !== value) throw Error('Statut inattendu : ' + name)
  }
  await move('Réserver une salle', 'EN_COURS')
  for (const status of ['EN_COURS', 'EN_REVUE', 'TERMINE']) {
    await move('Consulter les salles disponibles', status)
  }
  await page.reload()
  await field('Statut — Réserver une salle').waitFor()
  if (await field('Statut — Réserver une salle').inputValue() !== 'EN_COURS'
      || await field('Statut — Consulter les salles disponibles').inputValue() !== 'TERMINE') {
    throw Error('Kanban non persisté')
  }
  checks.push('Kanban')

  await switchRole('sm')
  await go('Kanban')
  await button('Clôturer le sprint').click()
  await submit('Confirmer la clôture', 200)
  await go('Rapports')
  await check('Rapport et incrément', 'Vélocité · 3 points', '1 / 2 stories terminées',
    'Consulter les salles disponibles · 3 points', 'Réserver une salle · 5 points · En cours')
  await go('Backlog')
  await page.getByRole('checkbox', { name: /5 points/ }).waitFor()
  if (await page.getByRole('checkbox').count() !== 2) throw Error('Backlog après clôture incorrect')

  await switchRole('dev')
  await go('Livrables')
  await visible('Aucun livrable soumis.')
  await field('Version').fill('1.0')
  await field('Description').fill('Consultation des salles disponibles')
  await submit('Soumettre', 201)
  await check('Soumission', 'En attente de validation', 'Soumis par dev')
  if (await button('Valider la version 1.0').count()) throw Error('Validation accessible au développeur')

  await switchRole('po')
  await go('Livrables')
  await submit('Valider la version 1.0', 200)
  await check('Validation', 'Soumis par dev · Validé par po')
  await go('Budget')
  await visible('Solde · 1 000 DT')
  await button('Enregistrer une dépense').click()
  await field('Catégorie').fill('Matériel')
  await field('Montant (DT)').fill('120')
  await submit('Enregistrer', 201)
  await check('Budget', 'Solde · 880 DT', 'Matériel · 120 DT')
  await go('Synthèse')
  await page.reload()
  await check('Synthèse après rechargement', 'Solde · 880 DT', 'Conflit de réservation · 12 / 25',
    'Version 1.0 · Validée', 'Vélocité · 3 points', '1 / 2 stories terminées')
  if (unexpected.length) throw Error('Erreurs API inattendues : ' + unexpected.join(', '))
  return { checks, durationSeconds: (Date.now() - started) / 1000 }
}
