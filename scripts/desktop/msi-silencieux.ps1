<#
.SYNOPSIS
  Vérifie le .msi de Grammaria en mode silencieux (#100) : installation par machine,
  lancement, mise à jour par un second .msi, désinstallation. En administrateur, sur un
  poste sans Grammaria (runner windows-latest de build-desktop). -Precedente : -Msi est
  une release antérieure au lot 0.11.0 (sans hôte natif ni stratégies, et qui peut
  s'installer sous LocalAppData après NSIS, #181) : seul le .msi du lot est vérifié en entier. Sortie non nulle
  au premier échec ; journaux msiexec dans -Journaux.
.EXAMPLE
  .\msi-silencieux.ps1 -Msi .\Grammaria_0.11.0-1_x64_fr-FR.msi -MiseAJour .\Grammaria_0.11.0-2_x64_fr-FR.msi
#>
param(
  [Parameter(Mandatory)][string]$Msi,
  [Parameter(Mandatory)][string]$MiseAJour,
  [string]$Journaux = "$env:TEMP\grammaria-msi",
  [switch]$Precedente
)
$ErrorActionPreference = 'Stop'
New-Item -ItemType Directory -Force -Path $Journaux | Out-Null
$dossier = Join-Path $env:ProgramFiles 'Grammaria'
$exe = Join-Path $dossier 'grammaria.exe'
$hote = 'fr.willisback.grammaria'
$cles = @("HKLM:\SOFTWARE\Mozilla\NativeMessagingHosts\$hote",
          "HKLM:\SOFTWARE\Google\Chrome\NativeMessagingHosts\$hote",
          "HKLM:\SOFTWARE\Microsoft\Edge\NativeMessagingHosts\$hote")
$strategies = 'HKLM:\Software\Policies\Grammaria'

function Assert-Condition([bool]$Condition, [string]$Message) {
  if (-not $Condition) { throw "ÉCHEC : $Message" }
  Write-Output "OK : $Message"
}
function Invoke-Msiexec([string]$Etape, [string[]]$Arguments) {
  $journal = Join-Path $Journaux "$Etape.log"
  $p = Start-Process msiexec.exe -Wait -PassThru -ArgumentList ($Arguments + @('/qn', '/norestart', '/l*v', "`"$journal`""))
  Assert-Condition ($p.ExitCode -in 0, 3010) "$Etape : code $($p.ExitCode) (journal $journal)"
}
function Get-Installation {
  @(Get-ItemProperty 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\*' -ErrorAction SilentlyContinue |
    Where-Object DisplayName -eq 'Grammaria')
}
function Test-Installe([switch]$Complet) {
  Assert-Condition ((Get-Installation).Count -eq 1) "une seule installation : $((Get-Installation).DisplayVersion)"
  if (-not $Complet) { return }
  Assert-Condition (Test-Path $exe) "$exe présent"
  foreach ($cle in $cles) {
    $manifeste = (Get-ItemProperty $cle -ErrorAction SilentlyContinue).'(default)'
    Assert-Condition ($manifeste -and (Test-Path $manifeste)) "$cle -> $manifeste"
  }
  $s = Get-ItemProperty $strategies -ErrorAction SilentlyContinue
  Assert-Condition ($s.DemarrageSession -eq 1 -and $s.MisesAJour -eq 0) 'stratégies DemarrageSession=1 et MisesAJour=0'
}
$donnees = Join-Path $env:APPDATA 'fr.willisback.grammaria'


Invoke-Msiexec 'installation' @('/i', "`"$((Resolve-Path $Msi).Path)`"", 'AUTOSTART=1', 'NOUPDATE=1')
Test-Installe -Complet:(-not $Precedente)
$avant = (Get-Installation).DisplayVersion

function Test-Lancement {
  $app = Start-Process $exe -PassThru
  Start-Sleep -Seconds 10
  Assert-Condition (-not $app.HasExited) 'Grammaria toujours lancé après 10 s'
  Stop-Process -Id $app.Id -Force
  Assert-Condition (Test-Path $donnees) "données du compte dans $donnees"
}
if (-not $Precedente) { Test-Lancement }

Invoke-Msiexec 'mise-a-jour' @('/i', "`"$((Resolve-Path $MiseAJour).Path)`"", 'AUTOSTART=1', 'NOUPDATE=1')
Test-Installe -Complet
Test-Lancement
Assert-Condition ((Get-Installation).DisplayVersion -ne $avant) "version $avant remplacée par $((Get-Installation).DisplayVersion)"

Invoke-Msiexec 'desinstallation' @('/x', "`"$((Resolve-Path $MiseAJour).Path)`"")
Assert-Condition (-not (Test-Path $dossier)) "$dossier supprimé"
foreach ($cle in $cles + $strategies) { Assert-Condition (-not (Test-Path $cle)) "$cle supprimée" }
Assert-Condition ((Get-Installation).Count -eq 0) 'plus aucune installation inscrite'
Write-Output 'Toutes les vérifications du .msi silencieux sont passées.'
