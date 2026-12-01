# Arranca el MVP con PlacApi sin escribir la llave en ningún archivo.
#
#   npm run iniciar
#
# - Pide la llave oculta (no se ve al escribirla ni queda en el historial).
# - Genera un código de acceso nuevo para la página en cada arranque.
# - Todas las variables viven solo en este proceso y se borran al cerrar.
# - El servidor escucha solo en 127.0.0.1: otros equipos de la red no lo ven.

$ErrorActionPreference = 'Stop'
Set-Location (Split-Path -Parent $PSScriptRoot)

function Leer-Secreto([string]$texto) {
  $seguro = Read-Host -Prompt $texto -AsSecureString
  $ptr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($seguro)
  try { return [Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr) }
  finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr) }
}

function Nuevo-Codigo {
  $alfabeto = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'.ToCharArray()
  $bytes = New-Object byte[] 12
  [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
  $c = -join ($bytes | ForEach-Object { $alfabeto[$_ % $alfabeto.Length] })
  return '{0}-{1}-{2}' -f $c.Substring(0, 4), $c.Substring(4, 4), $c.Substring(8, 4)
}

$variables = 'VEHICLE_PROVIDER', 'PLACAPI_API_KEY', 'APP_ACCESS_CODE', 'POC_ALLOW_PRODUCTION', 'AUTHORIZED_PLATES',
  'ALLOW_REFERENCE_PLATE', 'PLACAPI_CREDIT_BUDGET'

try {
  Write-Host ''
  Write-Host 'Modo de datos:'
  Write-Host '  1) Sandbox de PlacApi (gratis, placas de prueba)'
  Write-Host '  2) Real (gasta créditos, solo placas autorizadas)'
  Write-Host '  3) Simulado (sin PlacApi)'
  $modo = Read-Host 'Elige 1, 2 o 3'

  switch ($modo) {
    '1' { $env:VEHICLE_PROVIDER = 'placapi-sandbox' }
    '2' { $env:VEHICLE_PROVIDER = 'placapi-live' }
    '3' { $env:VEHICLE_PROVIDER = 'simulated' }
    default { throw 'Opción no válida.' }
  }

  if ($env:VEHICLE_PROVIDER -ne 'simulated') {
    $llave = Leer-Secreto 'Pega la llave de PlacApi (no se verá)'
    if ([string]::IsNullOrWhiteSpace($llave)) { throw 'No se ingresó la llave.' }
    $env:PLACAPI_API_KEY = $llave.Trim()
    Remove-Variable llave
    $codigo = Nuevo-Codigo
    $env:APP_ACCESS_CODE = $codigo
  }

  if ($env:VEHICLE_PROVIDER -eq 'placapi-live') {
    $placas = (Read-Host 'Placas autorizadas, separadas por coma (ej. ABC123,XOS43H)').ToUpper().Replace(' ', '')
    if ([string]::IsNullOrWhiteSpace($placas)) { throw 'Debes indicar al menos una placa.' }
    $env:AUTHORIZED_PLATES = $placas
    if ($placas.Split(',') -contains 'XOS43H') { $env:ALLOW_REFERENCE_PLATE = 'si-es-mi-vehiculo' }
    $presupuesto = Read-Host 'Créditos máximos para esta prueba (Enter = 26)'
    if ([string]::IsNullOrWhiteSpace($presupuesto)) { $presupuesto = '26' }
    $env:PLACAPI_CREDIT_BUDGET = $presupuesto
    $ok = Read-Host "Cada informe gasta hasta 13 créditos y el tope total es $presupuesto. Escribe SI para continuar"
    if ($ok -cne 'SI') { throw 'Cancelado. No se gastó nada.' }
    $env:POC_ALLOW_PRODUCTION = 'si-autorizado-por-escrito'
  }

  Write-Host ''
  Write-Host 'Revisando dependencias...'
  # Instala lo que falte si package.json cambió (rápido si ya está todo).
  npm install --no-audit --no-fund
  if ($LASTEXITCODE -ne 0) { throw 'No se pudieron instalar las dependencias.' }

  Write-Host ''
  Write-Host 'Compilando...'
  npm run build
  if ($LASTEXITCODE -ne 0) { throw 'La compilación falló.' }

  Write-Host ''
  Write-Host '=================================================='
  Write-Host ' Abre  http://localhost:3000'
  if ($codigo) { Write-Host " Código de acceso:  $codigo" }
  Write-Host ' Para detener: Ctrl+C'
  Write-Host '=================================================='
  Write-Host ''
  npx next start -H 127.0.0.1 -p 3000
}
finally {
  foreach ($v in $variables) { Remove-Item "Env:$v" -ErrorAction SilentlyContinue }
}
