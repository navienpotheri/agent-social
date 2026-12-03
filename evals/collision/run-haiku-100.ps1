<#
.SYNOPSIS
  The 100-agent run on closed claude-haiku-5-5, for parity with the open-model 100-agent runs of the pod
  (rung 4 and rung 5 of "The 100-agent ladder" in evals/collision/README.md; the flags are the ones the pod kit gives the open model).

.DESCRIPTION
  Run it yourself, in your own PowerShell window on your own computer:

      .\evals\collision\run-haiku-100.ps1                  # baseline: about 17 USD, capped at 25
      .\evals\collision\run-haiku-100.ps1 -RandomNames     # the second run (refused agents are told random jobs): about 17 USD more
      .\evals\collision\run-haiku-100.ps1 -Minutes 8       # the same minutes as the pod's runs (the ladder says 5)

  Your Anthropic key is read from ANTHROPIC_API_KEY when it is already set in this window (scripts\live-key.ps1 sets it from your clipboard);
  otherwise you are asked for it at a hidden prompt. It is never printed or written to a file; the variable ends when the window is closed.
  The only place it goes is the Anthropic API, from the run itself. NEVER run this on a rented machine (no Anthropic key goes on a pod).

  Nothing is spent until the key is in and the 10-second pause has passed (Ctrl-C stops it). The harness refuses any model call that would pass the 25 USD cap.
  Records go to evals\collision\pod\results\live100\claude-haiku-5-5\asp-home (git ignores that folder), the same layout the pod's runs are copied back to.
  Read the result with:  node evals/collision/read-live.mjs --last 1   (with ASP_HOME set to that folder), and score PREDICTIONS-100.md whatever the outcome.
#>
param([switch]$RandomNames, [int]$Minutes = 5, [int]$Agents = 100)

$repo = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
Set-Location $repo

if (-not $env:ANTHROPIC_API_KEY) {
  $secure = Read-Host -AsSecureString 'Anthropic API key (typed hidden; it stays in this window)'
  $env:ANTHROPIC_API_KEY = [System.Net.NetworkCredential]::new('', $secure).Password
}
if (-not $env:ANTHROPIC_API_KEY -or $env:ANTHROPIC_API_KEY.Length -lt 40) { Write-Host 'FAIL  no usable key (too short or empty): nothing was started and nothing was spent.'; return }

$out = Join-Path $repo 'evals\collision\pod\results\live100\claude-haiku-5-5'
$home100 = Join-Path $out 'asp-home'
New-Item -ItemType Directory -Force -Path $home100 | Out-Null
$env:ASP_HOME = $home100

$flags = '--local --model claude-haiku-5-5 --api-key-env ANTHROPIC_API_KEY --budget-usd 1.5 --seed 20261124 --signals all --signals-text --library --lessons --assess --agenda --games --hard-jobs --guide-mode half' -split ' '
$sponsored = [int][math]::Ceiling($Agents / 2)
$kinds = "sponsored:$sponsored,key-only:$($Agents - $sponsored)"
$extra = @()
if ($RandomNames) { $extra += '--random-names' }
$name = if ($RandomNames) { 'run-2-random-names' } else { 'run-1-baseline' }

$commit = (& git rev-parse --short HEAD 2>$null)
@{ at = (Get-Date).ToUniversalTime().ToString('o'); model = 'claude-haiku-5-5'; agents = $Agents; minutes = $Minutes; randomNames = [bool]$RandomNames; totalUsdCap = 25; commit = "$commit"; run = $name } | ConvertTo-Json | Set-Content -Path (Join-Path $out "$name.info.json") -Encoding ascii

Write-Host ''
Write-Host "About to run $Agents agents on claude-haiku-5-5 for $Minutes minutes ($name). Expected cost about 17 USD, hard cap 25 USD on YOUR Anthropic account."
Write-Host 'Press Ctrl-C within 10 seconds to stop before anything is spent.'
Start-Sleep -Seconds 10

node evals/collision/live.mjs --max-agents $Agents @flags --kinds $kinds --total-usd 25 --minutes $Minutes @extra | Tee-Object -FilePath (Join-Path $out "$name.log")
Write-Host ''
Write-Host "Finished. Records: $home100   Console log: $(Join-Path $out "$name.log")"
