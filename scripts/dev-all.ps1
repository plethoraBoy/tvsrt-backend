$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$envFile = Join-Path $root '.env'

if (Test-Path $envFile) {
    foreach ($line in Get-Content $envFile) {
        if ($line -match '^\s*([A-Z][A-Z0-9_]*)=(.*)$') {
            $key = $Matches[1]
            $value = $Matches[2].Trim().Trim('"', "'")
            [Environment]::SetEnvironmentVariable($key, $value, 'Process')
        }
    }
}

if (-not [Environment]::GetEnvironmentVariable('DATABASE_URL', 'Process')) {
    throw 'DATABASE_URL must be set in the environment or .env before starting services.'
}

[Environment]::SetEnvironmentVariable('AUTO_MIGRATE', 'false', 'Process')
[Environment]::SetEnvironmentVariable('PORT', '4000', 'Process')
[Environment]::SetEnvironmentVariable('API_GATEWAY_PORT', '8000', 'Process')
[Environment]::SetEnvironmentVariable('LEGACY_BACKEND_URL', 'http://127.0.0.1:4000', 'Process')
[Environment]::SetEnvironmentVariable('SERVICE_CATALOG_URL', 'http://127.0.0.1:8003', 'Process')
[Environment]::SetEnvironmentVariable('EXTRACTED_SERVICES', 'catalog', 'Process')

$logs = Join-Path $root '.logs'
New-Item -ItemType Directory -Force -Path $logs | Out-Null

function Start-ServiceProcess($name, $arguments, $workingDirectory, $logName) {
    $out = Join-Path $logs "$logName.out"
    $err = Join-Path $logs "$logName.err"
    $proc = Start-Process -FilePath 'cargo' -ArgumentList $arguments -WorkingDirectory $workingDirectory `
        -RedirectStandardOutput $out -RedirectStandardError $err -PassThru
    Write-Output "$name pid=$($proc.Id) log=$out"
}

Start-ServiceProcess 'monolith' @('run') (Join-Path $root 'rust-backend') 'monolith'
[Environment]::SetEnvironmentVariable('PORT', '8003', 'Process')
Start-ServiceProcess 'catalog' @('run', '-p', 'skyview-catalog-service') $root 'catalog'
[Environment]::SetEnvironmentVariable('PORT', '8000', 'Process')
Start-ServiceProcess 'gateway' @('run', '-p', 'skyview-api-gateway') $root 'gateway'
Write-Output 'Use scripts/health-check.ps1 to verify readiness.'
