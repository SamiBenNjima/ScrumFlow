// Playwright CLI, session authentifiée dans l’espace Workspace.
async page => {
  const project = '00000110-0000-4000-8000-000000000001'
  const origin = 'http://localhost:8180'
  const results = []
  await page.goto(origin + '/summary?project=' + project)
  await page.getByRole('heading', { level: 1, name: 'Portail de formation' }).waitFor()
  const pages = [
    ['Synthèse', 'Prochains jalons'], ['Équipe', 'Disponibilité de l’équipe'],
    ['Parties prenantes', 'Académie Horizon · Client'], ['Backlog', 'Sprint actif'],
    ['Kanban', 'Exporter les certificats'], ['Rapports', 'Vélocité moyenne · 5,5 points'],
    ['Ressources', 'Salle Atlas'], ['Budget', 'Solde · 11 980 DT'],
    ['Risques', 'Accès aux données personnelles'], ['Livrables', /^File de validation \(\d+\)$/],
  ]
  for (const [name, expected] of pages) {
    await page.getByRole('link', { name, exact: true }).click()
    await page.getByRole('heading', { level: 1, name: 'Portail de formation' }).waitFor()
    await page.getByText(expected, { exact: true }).first().waitFor({ timeout: 8000 })
    if (new URL(page.url()).searchParams.get('project') !== project) throw Error('Projet incorrect : ' + name)
    results.push(name)
  }
  await page.goto(origin + '/summary')
  await page.getByRole('heading', { level: 1, name: 'Portail de formation' }).waitFor()
  await page.getByText('0 / 8 points terminés', { exact: true }).waitFor()
  return results
}
