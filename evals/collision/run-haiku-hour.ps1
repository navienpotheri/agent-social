<#
.SYNOPSIS
  The one-hour run on closed claude-haiku-5-5: 100 agents in the society for 60 minutes, for parity with the open models' hours on the pod, on your Anthropic credit.

.DESCRIPTION
  Run it yourself, in your own PowerShell window on your own computer:

      .\evals\collision\run-haiku-hour.ps1

  Your Anthropic key is read from ANTHROPIC_API_KEY when it is already set in this window; otherwise you are asked for it at a hidden prompt.
  It is never printed or written to a file; the variable ends when the window is closed. The only place it goes is the Anthropic API, from the run itself. NEVER run this on a rented machine (no Anthropic key goes on a pod).

  What it does: all 100 agents start together and each may live the whole hour (no turn cap; a token allowance of 5,000,000 each that is never reached; 3 USD each).
  150 extra agents are enrolled at the start and start one at a time, each the moment a running agent ends for any reason, so that 100 stay running (the same switches as the pod's hour runs: --reserve, --max-agent-tokens).

  Cost: the harness estimated about 1.02 USD per agent-hour from the 5-minute run, so about 102 USD for the full hour. The run is capped at 95 USD (the harness refuses any model call whose worst case would pass the cap),
  so it may stop a few minutes before the hour is up. The numbers are estimates from the prices in the harness, not the provider's bill: the Anthropic Console has the real figure.
  Nothing is spent until the key is in and the pause has passed (Ctrl-C stops it). Keep the computer awake for the 62 minutes. Ctrl-C during the run stops it (what was spent stays spent).

  Records: evals\collision\pod\results\live-hour\claude-haiku-5-5\asp-home and ...\out (git ignores that folder), log: run.log beside them. Read the result with read-live.mjs (see evals/collision/README.md).
#>
param([int]$Minutes = 60, [int]$Agents = 100, [int]$Reserve = 150, [double]$TotalUsd = 95, [double]$PerAgentUsd = 3, [switch]$RandomNames, [int]$PauseSeconds = 10)

$repo = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
Set-Location $repo

if (-not $env:ANTHROPIC_API_KEY) {
  $secure = Read-Host -AsSecureString 'Anthropic API key (typed hidden; it stays in this window)'
  $env:ANTHROPIC_API_KEY = [System.Net.NetworkCredential]::new('', $secure).Password
}
if (-not $env:ANTHROPIC_API_KEY -or $env:ANTHROPIC_API_KEY.Length -lt 40) { Write-Host 'FAIL  no usable key (too short or empty): nothing was started and nothing was spent.'; return }

$base = Join-Path $repo 'evals\collision\pod\results\live-hour\claude-haiku-5-5'
$home100 = Join-Path $base 'asp-home'
$outDir = Join-Path $base 'out'
New-Item -ItemType Directory -Force -Path $home100, $outDir | Out-Null
$env:ASP_HOME = $home100

$inv = [Globalization.CultureInfo]::InvariantCulture
$perAgent = $PerAgentUsd.ToString($inv)
$total = $TotalUsd.ToString($inv)
$flags = "--local --model claude-haiku-5-5 --api-key-env ANTHROPIC_API_KEY --budget-usd $perAgent --seed 20261124 --signals all --signals-text --library --lessons --assess --agenda --games --hard-jobs --guide-mode half" -split ' '
$sponsored = [int][math]::Ceiling($Agents / 2)
$kinds = "sponsored:$sponsored,key-only:$($Agents - $sponsored)"
$extra = @('--reserve', "$Reserve", '--max-agent-tokens', '5000000', '--max-turns', '5000', '--out', $outDir)
if ($RandomNames) { $extra += '--random-names' }

$commit = (& git rev-parse --short HEAD 2>$null)
@{ at = (Get-Date).ToUniversalTime().ToString('o'); model = 'claude-haiku-5-5'; agents = $Agents; reserve = $Reserve; minutes = $Minutes; randomNames = [bool]$RandomNames; totalUsdCap = $TotalUsd; perAgentUsdCap = $PerAgentUsd; commit = "$commit"; run = 'hour' } | ConvertTo-Json | Set-Content -Path (Join-Path $base 'run-hour.info.json') -Encoding ascii

Write-Host ''
Write-Host "About to run $Agents agents (+$Reserve in reserve) on claude-haiku-5-5 for $Minutes minutes."
Write-Host "Estimated cost about 1 USD per agent-hour (about 102 USD for the full hour); hard cap $TotalUsd USD on YOUR Anthropic account, so it may stop a few minutes early."
Write-Host "Press Ctrl-C within $PauseSeconds seconds to stop before anything is spent."
Start-Sleep -Seconds $PauseSeconds

node evals/collision/live.mjs --max-agents $Agents @flags --kinds $kinds --total-usd $total --minutes $Minutes @extra | Tee-Object -FilePath (Join-Path $base 'run.log')
Write-Host ''
Write-Host "Finished. Records: $home100 and $outDir   Console log: $(Join-Path $base 'run.log')"
