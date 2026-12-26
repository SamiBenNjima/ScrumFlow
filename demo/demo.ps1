param(
    [Parameter(Mandatory)]
    [ValidateSet('Start', 'Reset', 'Restore', 'Explore', 'Workspace')]
    [string]$Action
)

$ErrorActionPreference = 'Stop'
Set-Location (Join-Path $PSScriptRoot '..')
$demo = @('-p', 'scrumflow-demo', '-f', 'compose.yaml', '-f', 'demo/compose.yaml')
$regular = @('-p', 'scrumflow', '-f', 'compose.yaml')
$workspace = @('-p', 'scrumflow-workspace', '-f', 'compose.yaml', '-f', 'demo/workspace.yaml')

function Invoke-Compose {
    docker compose @args
    if ($LASTEXITCODE -ne 0) { throw "Échec de Docker Compose ($LASTEXITCODE)." }
}

if ($Action -ne 'Workspace') {
    Invoke-Compose @workspace stop
}
if ($Action -eq 'Restore') {
    Invoke-Compose @demo down
    Invoke-Compose @regular up -d --wait --wait-timeout 240
    return
}

if ($Action -in 'Start', 'Explore', 'Workspace') {
    Invoke-Compose @regular build
    Invoke-Compose @regular stop
}
Invoke-Compose @demo down
if ($Action -eq 'Workspace') {
    Invoke-Compose @workspace up -d --wait --wait-timeout 240
    $loaded = docker compose @workspace exec -T postgres psql -U planning -d planning -Atc "SELECT count(*) FROM projects WHERE id='00000110-0000-4000-8000-000000000001'"
    if ($LASTEXITCODE -ne 0) { throw 'Impossible de vérifier le portefeuille.' }
    if ($loaded -eq '0') {
        Get-Content -Encoding UTF8 demo/portfolio.sql,demo/finance-history.sql,demo/portail-reports.sql | docker compose @workspace exec -T postgres psql -U planning -d planning
        if ($LASTEXITCODE -ne 0) { throw 'Échec du chargement du portefeuille fictif.' }
    }
    Write-Host 'Espace persistant prêt sur http://localhost:8180'
    return
}
Invoke-Compose @demo up -d --no-build --wait --wait-timeout 240
if ($Action -eq 'Explore') {
    Get-Content -Encoding UTF8 demo/portfolio.sql,demo/finance-history.sql,demo/portail-reports.sql | docker compose @demo exec -T postgres psql -U planning -d planning
    if ($LASTEXITCODE -ne 0) { throw 'Échec du chargement du portefeuille fictif.' }
}
Write-Host 'Démo prête sur http://localhost:8180'
