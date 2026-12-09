<#
.SYNOPSIS
  One society with three models at once: claude-sonnet-5-5, claude-opus-5-5 and claude-fable-5-2. 100 agents, 60 minutes.

.DESCRIPTION
  Run it yourself, in your own PowerShell window on your own computer, from the repository folder. Windows blocks script files by
  default, so start it with this form (it lifts the block for that one run and changes no setting):

      powershell -NoProfile -ExecutionPolicy Bypass -File .\evals\collision\run-mixed.ps1 -DryRun   # prints the command and the cost, spends nothing
      powershell -NoProfile -ExecutionPolicy Bypass -File .\evals\collision\run-mixed.ps1 -Smoke    # 3 agents (one of each model), 2 minutes, stopped at 3 USD. Do this first.
      powershell -NoProfile -ExecutionPolicy Bypass -File .\evals\collision\run-mixed.ps1           # 100 agents (34, 33, 33), 60 minutes, stopped at 120 USD

  Your Anthropic key is read from ANTHROPIC_API_KEY when it is already set in this window (scripts\live-key.ps1 sets it from your
  clipboard); otherwise you are asked for it at a hidden prompt. It is never printed or written to a file. NEVER run this on a rented machine.

  The command is the one of run-closed-trio.ps1 with one society for all three models. The models take turns, agent by agent
  (--interleave-models), so that each is on both kinds of agent and starts all along the order; a reserve of 150 repeats that order.
  Each agent's cost is counted at its own model's list price. No thinking or effort setting is sent, so each model runs at its own default.

  Before the full run, look at your rate limits in the Anthropic Console for the three models: a low limit slows the start, which
  spreads the agents apart and weakens the thing being measured. Claude Fable needs 30-day data retention on the account, or every
  Fable call fails (the smoke run shows it).

  Records: evals\collision\pod\results\mixed-trio\ (git ignores that folder). Keep the computer awake; Ctrl-C stops the run
  (what was spent stays spent). Credits are mock accounting entries, not money. The USD here is real money on YOUR Anthropic account.
  The predictions for this run are in evals\collision\runs\2026-12-08-mixed-predictions.md, written before any run.
#>
param(
  [ValidateRange(3, 100)][int]$Agents = 100,
  [ValidateRange(0, 1000)][int]$Reserve = 150,
  [ValidateRange(1, 60)][int]$Minutes = 60,
  [ValidateRange(1, 400)][int]$TotalUsd = 120,
  [switch]$Smoke,
  [switch]$DryRun,
  [string]$Check,
  [int]$PauseSeconds = 15
)

$ErrorActionPreference = 'Stop'
$repo = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
Set-Location $repo

# The three models and their list prices in USD per million tokens, input/output.
$ids = @('claude-sonnet-5-5', 'claude-opus-5-5', 'claude-fable-5-2')
$prices = @('2/10', '4/20', '8/40')

if ($Smoke) { $Agents = 3; $Reserve = 0; $Minutes = 2; $TotalUsd = 3 }

function Get-MixCommand($outDir) {
  $base = [int][math]::Floor($Agents / 3); $rest = $Agents % 3
  $mix = @(); $priceArgs = @()
  for ($i = 0; $i -lt 3; $i++) {
    $count = $base; if ($i -lt $rest) { $count++ }
    $mix += "$($ids[$i]):$count"
    $priceArgs += @('--model-price', "$($ids[$i])=$($prices[$i])")
  }
  $sponsored = [int][math]::Ceiling($Agents / 2)
  $cmd = @('evals/collision/live.mjs', '--max-agents', "$Agents", '--interleave-models', '--local', '--models', ($mix -join ',')) + $priceArgs + @(
    '--api-key-env', 'ANTHROPIC_API_KEY', '--budget-usd', '6', '--total-usd', "$TotalUsd",
    '--seed', '20261124', '--signals', 'all', '--signals-text', '--library', '--lessons', '--assess', '--agenda', '--games', '--hard-jobs', '--guide-mode', 'half',
    '--kinds', "sponsored:$sponsored,key-only:$($Agents - $sponsored)", '--minutes', "$Minutes",
    '--max-agent-tokens', '5000000', '--max-turns', '5000', '--reply-tokens', '4000', '--record-prompts', '--out', $outDir)
  if ($Reserve -gt 0) { $cmd += @('--reserve', "$Reserve") }
  return $cmd
}

# Reads the newest run in a folder, model by model: replies, how long the wait for a first reply was, agents ended because the provider
# could not answer, safety refusals, replies cut at the token limit. Prints counts only, never anything a model wrote.
function Show-MixCheck($outDir) {
  $run = Get-ChildItem -Path $outDir -Directory -Filter 'cohort-*' -ErrorAction SilentlyContinue | Sort-Object Name | Select-Object -Last 1
  if (-not $run -or -not (Test-Path (Join-Path $run.FullName 'trace.jsonl'))) { Write-Host 'CHECK  no run trace was made. Read the log above.'; return $false }
  $modelOf = @{}; $first = @{}; $replies = @{}; $errors = @{}; $start = $null; $last = $null; $capped = $false; $firstError = $null
  # The starting agents are the first ones enrolled, as many as the run was started with; the rest are the reserve, which starts later by design.
  $size = 0; $starting = @{}
  foreach ($line in [IO.File]::ReadLines((Join-Path $run.FullName 'trace.jsonl'))) {
    if ($line.Contains('"t":"start"')) { $size = ($line | ConvertFrom-Json).agents }
    elseif ($line.Contains('"t":"agent"')) { $e = $line | ConvertFrom-Json; if ($e.model) { $modelOf[$e.agent] = $e.model; if ($starting.Count -lt $size) { $starting[$e.agent] = $true } } }
    elseif ($line.Contains('"t":"model"')) {
      $e = $line | ConvertFrom-Json
      $last = [datetime]$e.at
      if (-not $start) { $start = $last }
      $replies[$modelOf[$e.agent]] = 1 + [int]$replies[$modelOf[$e.agent]]
      if (-not $first.ContainsKey($e.agent)) { $first[$e.agent] = ($last - $start).TotalSeconds }
    }
    elseif ($line.Contains('"t":"end"')) {
      $e = $line | ConvertFrom-Json
      if ($e.reason -match 'provider_error') { $errors[$modelOf[$e.agent]] = 1 + [int]$errors[$modelOf[$e.agent]]; if (-not $firstError) { $firstError = "$($modelOf[$e.agent]): $($e.reason)" } }
      if ($e.reason -match "total of") { $capped = $true }
    }
  }
  $stops = @{}
  foreach ($f in Get-ChildItem -Path (Join-Path $run.FullName 'agents') -Recurse -Filter 'turns.jsonl' -ErrorAction SilentlyContinue) {
    $m = $modelOf[$f.Directory.Name]
    foreach ($line in [IO.File]::ReadLines($f.FullName)) {
      $r = [regex]::Match($line, '"stop_reason":"(refusal|max_tokens)"')
      if ($r.Success) { $k = "$m $($r.Groups[1].Value)"; $stops[$k] = 1 + [int]$stops[$k] }
    }
  }
  $minutesRan = 0; if ($start) { $minutesRan = [math]::Round(($last - $start).TotalMinutes, 1) }
  Write-Host "CHECK  $($run.Name): replies over $minutesRan minutes."
  $clean = $true
  foreach ($id in $ids) {
    $waits = @($first.Keys | Where-Object { $starting[$_] -and $modelOf[$_] -eq $id } | ForEach-Object { $first[$_] } | Sort-Object)
    $later = @($first.Keys | Where-Object { -not $starting[$_] -and $modelOf[$_] -eq $id }).Count
    $median = '-'; if ($waits.Count) { $median = [math]::Round($waits[[int][math]::Floor($waits.Count / 2)]) }
    Write-Host "       ${id}: $([int]$replies[$id]) replies from $($waits.Count) starting agents and $later replacements; half the starting ones had a first reply within $median s of the run's first; ended by provider error: $([int]$errors[$id]); safety refusals: $([int]$stops["$id refusal"]); cut at the token limit: $([int]$stops["$id max_tokens"])."
    if (-not $replies[$id] -or $errors[$id]) { $clean = $false }
  }
  if ($firstError) { Write-Host "       first error: $firstError" }
  if ($capped) { Write-Host '       The run reached its total dollar cap and stopped early.' }
  return $clean
}

if ($Check) { [void](Show-MixCheck $Check); return }

$base = Join-Path $repo 'evals\collision\pod\results\mixed-trio'
if ($Smoke) { $base = Join-Path $base 'smoke' }
$outDir = Join-Path $base 'out'

Write-Host ''
Write-Host "One society, three models: $Agents agents (+$Reserve in reserve), $Minutes minutes."
if ($Smoke) { Write-Host "The smoke of 8 December cost 2.60 USD; spending is stopped at $TotalUsd USD." }
else {
  Write-Host "On 8 December 100 agents spent about 6 USD a minute (5.28 USD in 85 seconds), so expect the cap to end the run after about 20 minutes, not 60."
  Write-Host "Spending is stopped at $TotalUsd USD; if that comes before the hour is up, the run ends early."
}

if ($DryRun) {
  Write-Host ''
  Write-Host ('node ' + ((Get-MixCommand $outDir) -join ' '))
  Write-Host ''
  Write-Host 'Dry run: nothing was started and nothing was spent.'
  return
}

if (-not $env:ANTHROPIC_API_KEY) {
  $secure = Read-Host -AsSecureString 'Anthropic API key (typed hidden; it stays in this window)'
  $env:ANTHROPIC_API_KEY = [System.Net.NetworkCredential]::new('', $secure).Password
}
if (-not $env:ANTHROPIC_API_KEY -or $env:ANTHROPIC_API_KEY.Length -lt 40) { Write-Host 'FAIL  no usable key (too short or empty): nothing was started and nothing was spent.'; return }

Write-Host "The runner's first lines name only $($ids[0]) and print a plan at its price: that plan is not this run's estimate."
Write-Host "Press Ctrl-C within $PauseSeconds seconds to stop before anything is spent."
Start-Sleep -Seconds $PauseSeconds

$homeDir = Join-Path $base 'asp-home'
New-Item -ItemType Directory -Force -Path $outDir, $homeDir | Out-Null
$env:ASP_HOME = $homeDir
$stamp = (Get-Date).ToUniversalTime().ToString('yyyyMMddTHHmmssZ')
$commit = (& git rev-parse --short HEAD)
$uncommitted = [bool](& git status --porcelain -- packages evals/collision)
@{ at = (Get-Date).ToUniversalTime().ToString('o'); models = $ids; agents = $Agents; reserve = $Reserve; minutes = $Minutes; totalUsdCap = $TotalUsd; commit = "$commit"; uncommittedCode = $uncommitted; smoke = [bool]$Smoke } |
  ConvertTo-Json | Set-Content -Path (Join-Path $base "run-$stamp.info.json") -Encoding ascii

$ErrorActionPreference = 'Continue'
$cmd = Get-MixCommand $outDir
& node @cmd | Tee-Object -FilePath (Join-Path $base "run-$stamp.log")

$clean = Show-MixCheck $outDir
Write-Host ''
if ($Smoke -and $clean) { Write-Host "OK     all three models answered. The full run: powershell -NoProfile -ExecutionPolicy Bypass -File `"$PSCommandPath`"" }
elseif ($Smoke) { Write-Host 'STOP   do not start the full run: a model did not answer cleanly (see above).' }
Write-Host "Records: $base"
