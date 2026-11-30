$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$envFile = Join-Path $root '.env'

if (Test-Path $envFile) {
    foreach ($line in Get-Content $envFile) {
        if ($line -match '^\s*([A-Z][A-Z0-9_]*)=(.*)$') {
            [Environment]::SetEnvironmentVariable($Matches[1], $Matches[2].Trim().Trim('"', "'"), 'Process')
        }
    }
}
if (-not [Environment]::GetEnvironmentVariable('DATABASE_URL', 'Process')) {
    throw 'DATABASE_URL must be set in the environment or .env before starting services.'
}

$services = @(
    @{ name = 'identity'; port = 8001; package = 'skyview-identity-service' },
    @{ name = 'orders'; port = 8002; package = 'skyview-orders-service' },
    @{ name = 'catalog'; port = 8003; package = 'skyview-catalog-service' },
    @{ name = 'kitchen'; port = 8004; package = 'skyview-kitchen-service' },
    @{ name = 'payments'; port = 8005; package = 'skyview-payments-service' },
    @{ name = 'billing'; port = 8006; package = 'skyview-billing-service' },
    @{ name = 'inventory'; port = 8007; package = 'skyview-inventory-service' },
    @{ name = 'restaurant'; port = 8008; package = 'skyview-restaurant-service' },
    @{ name = 'customers'; port = 8009; package = 'skyview-customers-service' },
    @{ name = 'reporting'; port = 8010; package = 'skyview-reporting-service' },
    @{ name = 'notifications'; port = 8011; package = 'skyview-notifications-service' },
    @{ name = 'platform'; port = 8012; package = 'skyview-platform-service' }
)
foreach ($svc in $services) {
    [Environment]::SetEnvironmentVariable("SERVICE_$($svc.name.ToUpper())_URL", "http://127.0.0.1:$($svc.port)", 'Process')
}
[Environment]::SetEnvironmentVariable('API_GATEWAY_PORT', '8000', 'Process')

$logs = Join-Path $root '.logs'
New-Item -ItemType Directory -Force -Path $logs | Out-Null

function Start-ServiceProcess($name, $arguments, $logName) {
    $out = Join-Path $logs "$logName.out"
    $err = Join-Path $logs "$logName.err"
    $proc = Start-Process -FilePath 'cargo' -ArgumentList $arguments -WorkingDirectory $root `
        -RedirectStandardOutput $out -RedirectStandardError $err -PassThru
    Write-Output "$name pid=$($proc.Id) log=$out"
}

foreach ($svc in $services) {
    [Environment]::SetEnvironmentVariable('PORT', $svc.port, 'Process')
    Start-ServiceProcess $svc.name @('run', '-p', $svc.package) $svc.name
}
[Environment]::SetEnvironmentVariable('PORT', '8000', 'Process')
Start-ServiceProcess 'gateway' @('run', '-p', 'skyview-api-gateway') 'gateway'
Write-Output 'Use scripts/health-check.ps1 to verify readiness.'
