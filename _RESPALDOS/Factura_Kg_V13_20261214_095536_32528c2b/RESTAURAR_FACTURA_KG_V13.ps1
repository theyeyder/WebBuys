[CmdletBinding()]
param([Parameter(Mandatory=$true)][string]$RutaWebBuys)
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version 2.0
$base = (Resolve-Path -LiteralPath $RutaWebBuys).Path
$manifest = Get-Content -LiteralPath (Join-Path $PSScriptRoot 'manifest.json') -Raw | ConvertFrom-Json
function Hash([string]$path) { (Get-FileHash -LiteralPath $path -Algorithm SHA256).Hash.ToLowerInvariant() }
# Ejecutar desde el respaldo, no desde el paquete descargado.
$restore = @()
foreach ($f in $manifest.files) {
    $source = Join-Path $PSScriptRoot $f.path
    $target = Join-Path $base $f.path
    if (-not (Test-Path -LiteralPath $source -PathType Leaf) -or (Hash $source) -ne $f.before) { throw "Respaldo invalido: $($f.path). No se modifico nada." }
    if (-not (Test-Path -LiteralPath $target -PathType Leaf)) { throw "Archivo faltante: $($f.path). No se modifico nada." }
    $h = Hash $target
    if ($h -eq $f.after) { $restore += $f }
    elseif ($h -ne $f.before) { throw "Hay cambios posteriores en $($f.path). No se modifico nada." }
}
if ($restore.Count -eq 0) { Write-Host 'Los archivos ya estan restaurados.' -ForegroundColor Green; exit 0 }
# Conservar tambien la version instalada antes de revertir.
$undo = Join-Path $PSScriptRoot ('antes_de_restaurar_' + [Guid]::NewGuid().ToString('N'))
foreach ($f in $restore) {
    $dest = Join-Path $undo $f.path
    New-Item -ItemType Directory -Path (Split-Path -Parent $dest) -Force | Out-Null
    Copy-Item -LiteralPath (Join-Path $base $f.path) -Destination $dest -Force
    if ((Hash $dest) -ne $f.after) { throw "No se verifico la copia previa: $($f.path). No se modifico nada." }
}
$attempted = @()
try {
    foreach ($f in $restore) {
        $attempted += $f
        Copy-Item -LiteralPath (Join-Path $PSScriptRoot $f.path) -Destination (Join-Path $base $f.path) -Force
        if ((Hash (Join-Path $base $f.path)) -ne $f.before) { throw "No se verifico: $($f.path)" }
        Write-Host "Restaurado: $($f.path)" -ForegroundColor Green
    }
} catch {
    $reason = $_.Exception.Message
    $failed = @()
    foreach ($f in $attempted) {
        try {
            Copy-Item -LiteralPath (Join-Path $undo $f.path) -Destination (Join-Path $base $f.path) -Force
            if ((Hash (Join-Path $base $f.path)) -ne $f.after) { throw 'Hash incorrecto' }
        } catch { $failed += $f.path }
    }
    if ($failed.Count -gt 0) { throw "Restauracion interrumpida. Revisar: $($failed -join ', '). Copia: $undo. Error: $reason" }
    throw "Restauracion interrumpida; se repuso la version instalada. Error: $reason"
}
Write-Host 'RESTAURACION COMPLETADA. Se restauraron los archivos de codigo. No se restauraron datos de PostgreSQL.' -ForegroundColor Green
