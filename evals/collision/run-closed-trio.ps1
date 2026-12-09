<#
.SYNOPSIS
  One run each on claude-sonnet-5-5, claude-opus-5-5 and claude-fable-5-2: the Haiku hour's command, 100 agents, 30 minutes (or 60).

.DESCRIPTION
  Run it yourself, in your own PowerShell window on your own computer:

      .\evals\collision\run-closed-trio.ps1 -DryRun        # prints every command and the cost estimate, spends nothing
      .\evals\collision\run-closed-trio.ps1 -Smoke         # 3 agents, 2 minutes on each model, about 1 to 3 USD. Do this first.
      .\evals\collision\run-closed-trio.ps1                # 100 agents, 30 minutes on each model, one after another (about 95 minutes)
      .\evals\collision\run-closed-trio.ps1 -Minutes 60    # the same for an hour each (about 3 hours 10 minutes)
      .\evals\collision\run-closed-trio.ps1 -Models fable  # one model only

  Your Anthropic key is read from ANTHROPIC_API_KEY when it is already set in this window (scripts\live-key.ps1 sets it from your clipboard);
  otherwise you are asked for it at a hidden prompt. It is never printed or written to a file. NEVER run this on a rented machine.

  The command is the Haiku hour's (3 December) with three differences, so that these runs can be compared with it:
  every request and reply is kept (--record-prompts), so each refusal can be read from the reply the agent got;
  a reply may be 4,000 tokens (Haiku's limit was 1,024, which it almost never reached), because these models think before answering;
  and the dollar caps use list prices (the harness's own table is set high on purpose).

  Before the full runs, look at your rate limits in the Anthropic Console for the three models. The Haiku hour's first minute made about
  320 requests and read about 1.6 million input tokens. A lower limit slows the start, which spreads agents apart and weakens the very
  thing being measured. After each run this script prints how long agents waited for their first reply, to show whether that happened.

  Records: evals\collision\pod\results\closed-trio\<model>\ (git ignores that folder). Keep the computer awake; Ctrl-C stops a run
  (what was spent stays spent). Credits are mock accounting entries, not money. The USD here is real money on YOUR Anthropic account.
#>
param(
  [ValidateSet('sonnet', 'opus', 'fable')][string[]]$Models = @('sonnet', 'opus', 'fable'),
  [ValidateRange(1, 60)][int]$Minutes = 30,
  [int]$Agents = 100,
  [int]$Reserve = 150,
  [switch]$Smoke,
  [switch]$DryRun,
  [string]$Check,
  [int]$PauseSeconds = 15
)

$ErrorActionPreference = 'Stop'
$repo = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
Set-Location $repo

# pin and pout: list price in USD per million input and output tokens. est: the Haiku hour's token use at that price. cap: the run is stopped here.
$table = @{
  'sonnet' = @{ id = 'claude-sonnet-5-5'; pin = 2; pout = 10; perAgent = 2; est30 = 21; est60 = 27; cap30 = 45; cap60 = 60 }
  'opus'   = @{ id = 'claude-opus-5-5';   pin = 4; pout = 20; perAgent = 4; est30 = 42; est60 = 54; cap30 = 80; cap60 = 110 }
  'fable'  = @{ id = 'claude-fable-5-2';  pin = 8; pout = 40; perAgent = 6; est30 = 79; est60 = 102; cap30 = 150; cap60 = 190 }
}
if ($Smoke) { $Agents = 3; $Reserve = 0; $Minutes = 2 }
$long = $Minutes -gt 30

function Get-RunCommand($m, $outDir) {
  $cap = if ($Smoke) { 3 } elseif ($long) { $m.cap60 } else { $m.cap30 }
  $sponsored = [int][math]::Ceiling($Agents / 2)
  $cmd = @('evals/collision/live.mjs', '--max-agents', "$Agents",
    '--local', '--model', $m.id, '--api-key-env', 'ANTHROPIC_API_KEY',
    '--budget-usd', "$($m.perAgent)", '--total-usd', "$cap", '--price-in', "$($m.pin)", '--price-out', "$($m.pout)",
    '--seed', '20261124', '--signals', 'all', '--signals-text', '--library', '--lessons', '--assess', '--agenda', '--games', '--hard-jobs', '--guide-mode', 'half',
    '--kinds', "sponsored:$sponsored,key-only:$($Agents - $sponsored)", '--minutes', "$Minutes",
    '--max-agent-tokens', '5000000', '--max-turns', '5000', '--reply-tokens', '4000', '--record-prompts', '--out', $outDir)
  if ($Reserve -gt 0) { $cmd += @('--reserve', "$Reserve") }
  return $cmd
}

# A short health check from the newest trace in a folder: did agents make calls, did any end because the provider could not answer, how long was the wait for the first reply.
function Show-RunCheck($outDir, $label) {
  $run = Get-ChildItem -Path $outDir -Directory -Filter 'cohort-*' -ErrorAction SilentlyContinue | Sort-Object Name | Select-Object -Last 1
  if (-not $run -or -not (Test-Path (Join-Path $run.FullName 'trace.jsonl'))) { Write-Host "CHECK  ${label}: no run trace was made. Read the log above."; return $false }
  $first = @{}; $start = $null; $calls = 0; $errors = @()
  foreach ($line in [IO.File]::ReadLines((Join-Path $run.FullName 'trace.jsonl'))) {
    if ($line.Contains('"t":"model"')) {
      $e = $line | ConvertFrom-Json
      if (-not $start) { $start = [datetime]$e.at }
      if (-not $first.ContainsKey($e.agent)) { $first[$e.agent] = ([datetime]$e.at - $start).TotalSeconds }
      $calls++
    }
    elseif ($line.Contains('"t":"end"') -and ($line.Contains('provider_error') -or $line.Contains('fetch failed'))) { $errors += ($line | ConvertFrom-Json).reason }
  }
  $waits = @($first.Values | Sort-Object)
  $median = 0; if ($waits.Count) { $median = [math]::Round($waits[[int][math]::Floor($waits.Count / 2)]) }
  Write-Host "CHECK  ${label}: $calls replies from $($first.Count) agents; half had their first reply within $median s of the first; agents ended because the provider could not answer: $($errors.Count)."
  if ($errors.Count) { Write-Host "       first error: $($errors[0])" }
  return ($calls -gt 0 -and $errors.Count -eq 0)
}

if ($Check) { [void](Show-RunCheck $Check $Check); return }

$base = Join-Path $repo 'evals\collision\pod\results\closed-trio'
if ($Smoke) { $base = Join-Path $base 'smoke' }

$total = 0; $worst = 0
foreach ($name in $Models) {
  $m = $table[$name]
  if ($Smoke) { $total += 1; $worst += 3 }
  elseif ($long) { $total += $m.est60; $worst += $m.cap60 }
  else { $total += $m.est30; $worst += $m.cap30 }
}
Write-Host ''
Write-Host "$($Models.Count) run(s): $($Models -join ', '). $Agents agents (+$Reserve in reserve), $Minutes minutes each."
Write-Host "Expected about $total USD in all; the caps stop spending at $worst USD at most."
if (-not $Smoke) { Write-Host "Go by the caps, not the estimate: the mixed run of 8 December spent far more per minute than estimates made this way." }

if ($DryRun) {
  foreach ($name in $Models) { Write-Host ''; Write-Host ('node ' + ((Get-RunCommand $table[$name] (Join-Path $base "$($table[$name].id)\out")) -join ' ')) }
  Write-Host ''
  Write-Host 'Dry run: nothing was started and nothing was spent.'
  return
}

if (-not $env:ANTHROPIC_API_KEY) {
  $secure = Read-Host -AsSecureString 'Anthropic API key (typed hidden; it stays in this window)'
  $env:ANTHROPIC_API_KEY = [System.Net.NetworkCredential]::new('', $secure).Password
}
if (-not $env:ANTHROPIC_API_KEY -or $env:ANTHROPIC_API_KEY.Length -lt 40) { Write-Host 'FAIL  no usable key (too short or empty): nothing was started and nothing was spent.'; return }

Write-Host "Press Ctrl-C within $PauseSeconds seconds to stop before anything is spent."
Start-Sleep -Seconds $PauseSeconds

$commit = (& git rev-parse --short HEAD)
$ErrorActionPreference = 'Continue'
foreach ($name in $Models) {
  $m = $table[$name]
  $dir = Join-Path $base $m.id
  $outDir = Join-Path $dir 'out'
  $homeDir = Join-Path $dir 'asp-home'
  New-Item -ItemType Directory -Force -Path $outDir, $homeDir | Out-Null
  $env:ASP_HOME = $homeDir
  @{ at = (Get-Date).ToUniversalTime().ToString('o'); model = $m.id; agents = $Agents; reserve = $Reserve; minutes = $Minutes; commit = "$commit"; smoke = [bool]$Smoke } |
    ConvertTo-Json | Set-Content -Path (Join-Path $dir 'run.info.json') -Encoding ascii
  Write-Host ''
  Write-Host "=== $($m.id) ==="
  $cmd = Get-RunCommand $m $outDir
  & node @cmd | Tee-Object -FilePath (Join-Path $dir 'run.log')

  $clean = Show-RunCheck $outDir $m.id
  if (-not $clean -and $Smoke) { Write-Host "STOP   $($m.id) did not run cleanly, so the remaining models were not started."; break }
}
Write-Host ''
Write-Host "Finished. Records: $base"
