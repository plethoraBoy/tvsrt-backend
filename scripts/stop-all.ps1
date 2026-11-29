$names = @('skyview-api-gateway', 'skyview-catalog-service', 'rust-backend')
foreach ($name in $names) {
    $procs = Get-Process -Name $name -ErrorAction SilentlyContinue
    foreach ($proc in $procs) {
        Stop-Process -Id $proc.Id -Force
        Write-Output "stopped $name pid=$($proc.Id)"
    }
}
