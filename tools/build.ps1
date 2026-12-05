<#
.SYNOPSIS
  Build (or pull) and smoke-test a target from Windows PowerShell.
.EXAMPLE
  .\tools\build.ps1 -Target hwsec
  .\tools\build.ps1 -Target banking -Pull
#>
param(
  [ValidateSet('base', 'banking', 'hwsec', 'hackathon', 'full')]
  [string]$Target = 'base',
  [switch]$Pull,
  [switch]$NoTest
)
$ErrorActionPreference = 'Stop'
$Image = "ghcr.io/kennethlei1492/multi-purpose-docker:$Target"
$Root = Split-Path -Parent $PSScriptRoot

if ($Pull) {
  docker pull $Image
} else {
  $env:DOCKER_BUILDKIT = '1'
  docker buildx build --target $Target -t $Image --load $Root
}
if ($LASTEXITCODE -ne 0) { throw "build failed" }

if (-not $NoTest) {
  docker run --rm $Image /opt/mpd/scripts/smoke-test.sh $Target
  if ($LASTEXITCODE -ne 0) { throw "smoke test failed" }
}
Write-Host "Ready: $Image"
