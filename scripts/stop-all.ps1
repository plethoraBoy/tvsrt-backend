$names = @(
    'skyview-api-gateway', 'skyview-identity-service', 'skyview-orders-service',
    'skyview-catalog-service', 'skyview-kitchen-service', 'skyview-payments-service',
    'skyview-billing-service', 'skyview-inventory-service', 'skyview-restaurant-service',
    'skyview-customers-service', 'skyview-reporting-service',
    'skyview-notifications-service', 'skyview-platform-service'
)
foreach ($name in $names) {
    $procs = Get-Process -Name $name -ErrorAction SilentlyContinue
    if ($procs) { $procs | Stop-Process -Force; Write-Output "stopped $name" }
}
