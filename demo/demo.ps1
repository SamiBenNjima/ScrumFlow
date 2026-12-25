param(
    [Parameter(Mandatory)]
    [ValidateSet('Start', 'Reset', 'Restore')]
    [string]$Action
)

$ErrorActionPreference = 'Stop'
Set-Location (Join-Path $PSScriptRoot '..')
$demo = @('-p', 'scrumflow-demo', '-f', 'compose.yaml', '-f', 'demo/compose.yaml')
$regular = @('-p', 'scrumflow', '-f', 'compose.yaml')

function Invoke-Compose {
    docker compose @args
    if ($LASTEXITCODE -ne 0) { throw "Échec de Docker Compose ($LASTEXITCODE)." }
}

if ($Action -eq 'Restore') {
    Invoke-Compose @demo down
    Invoke-Compose @regular up -d --wait --wait-timeout 240
    return
}

if ($Action -eq 'Start') {
    Invoke-Compose @regular build
    Invoke-Compose @regular stop
}
Invoke-Compose @demo down
Invoke-Compose @demo up -d --no-build --wait --wait-timeout 240
Write-Host 'Démo prête sur http://localhost:8180'
