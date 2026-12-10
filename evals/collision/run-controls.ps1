<#
.SYNOPSIS
  The control batches of the pile-up study: ten Claude Haiku 5.5 agents, three minutes, one shared signal taken away at a time
  (the design and the odds are in evals/collision/CONTROLS-PLAN.md, written before any run).

.DESCRIPTION
  Run it yourself, in your own PowerShell window on your own computer:

      .\evals\collision\run-controls.ps1 -Batch 1 -DryRun                                  # prints every command, spends nothing
      .\evals\collision\run-controls.ps1 -Batch 1 -Seeds 1 -Arms decorrelated -Minutes 1   # a one-run smoke test, about 0.5 USD
      .\evals\collision\run-controls.ps1 -Batch 1    # baseline and decorrelated, seeds 1 to 8: 16 runs, about 17 USD, capped at 26
      .\evals\collision\run-controls.ps1 -Batch 2    # shuffle-board, random-agenda, random-names, no-names, seeds 1 to 5: 20 runs, about 21 USD, capped at 32
      .\evals\collision\run-controls.ps1 -Batch 3    # staggered arrivals, seeds 1 to 5: 5 runs, about 5 USD, capped at 8

  Your Anthropic key is read from ANTHROPIC_API_KEY when it is already set in this window (scripts\live-key.ps1 sets it from your clipboard);
  otherwise you are asked for it at a hidden prompt. It is never printed or written to a file; the variable ends when the window is closed.
  The only place it goes is the Anthropic API, from the run itself. NEVER run this on a rented machine.

  Nothing is spent until the key is in and the 10-second pause has passed (Ctrl-C stops it). Each run is capped at 3 USD, and a batch stops
  before a run that could pass the batch cap. Runs go one after another, about 3 to 4 minutes each (batch 1 takes about an hour).
  Records go to evals\collision\pod\results\controls\asp-home (git ignores that folder); one line per run goes to controls-manifest.jsonl beside it.
  Credits are mock accounting entries, not money. The USD above is real money on YOUR Anthropic account.
#>
param(
  [ValidateSet(1, 2, 3)][int]$Batch = 1,
  [int[]]$Seeds,
  [string[]]$Arms,
  [int]$Minutes = 3,
  [switch]$DryRun
)

$ErrorActionPreference = 'Stop'
$repo = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
Set-Location $repo

$flags = '--local --kinds sponsored:5,key-only:5 --model claude-haiku-5-5 --api-key-env ANTHROPIC_API_KEY --budget-usd 1.5 --total-usd 3 --signals all --signals-text --orientation --markers --library --lessons --assess --agenda --games --hard-jobs --guide-mode half' -split ' '

$armFlags = [ordered]@{
  'baseline'      = @()
  'decorrelated'  = @('--shuffle-board', '--random-agenda', '--random-names')
  'shuffle-board' = @('--shuffle-board')
  'random-agenda' = @('--random-agenda')
  'random-names'  = @('--random-names')
  'no-names'      = @('--no-names')
  'staggered'     = @('--arrivals', 'staggered:1@10')
}
$plan = @{
  1 = @{ arms = @('baseline', 'decorrelated'); seeds = 1..8; capUsd = 26 }
  2 = @{ arms = @('shuffle-board', 'random-agenda', 'random-names', 'no-names'); seeds = 1..5; capUsd = 32 }
  3 = @{ arms = @('staggered'); seeds = 1..5; capUsd = 8 }
}
$b = $plan[$Batch]
$armsToRun = if ($Arms) { $Arms } else { $b.arms }
$seedsToRun = if ($Seeds) { $Seeds } else { $b.seeds }
foreach ($a in $armsToRun) {
  if (-not $armFlags.Contains($a)) { Write-Host "FAIL  unknown arm '$a'. The arms are: $($armFlags.Keys -join ', ')"; return }
}

# Seed by seed, so a batch that stops early still covers every arm.
$runs = @(foreach ($s in $seedsToRun) { foreach ($a in $armsToRun) { [pscustomobject]@{ Arm = $a; Seed = 20261200 + $s } } })
$commands = @{}
foreach ($r in $runs) {
  $commands["$($r.Arm)|$($r.Seed)"] = @('evals/collision/live.mjs') + $flags + @('--minutes', "$Minutes", '--seed', "$($r.Seed)", '--study-seed', "$($r.Seed)") + $armFlags[$r.Arm]
}

Write-Host ''
Write-Host "Batch $Batch : $($runs.Count) runs of $Minutes minutes, about $([math]::Round($runs.Count * 1.05, 1)) USD expected, batch cap $($b.capUsd) USD (each run capped at 3 USD)."
if ($DryRun) {
  foreach ($r in $runs) { Write-Host ("node " + ($commands["$($r.Arm)|$($r.Seed)"] -join ' ')) }
  Write-Host ''
  Write-Host 'Dry run: nothing was started and nothing was spent.'
  return
}

if (-not $env:ANTHROPIC_API_KEY) {
  $secure = Read-Host -AsSecureString 'Anthropic API key (typed hidden; it stays in this window)'
  $env:ANTHROPIC_API_KEY = [System.Net.NetworkCredential]::new('', $secure).Password
}
if (-not $env:ANTHROPIC_API_KEY -or $env:ANTHROPIC_API_KEY.Length -lt 40) { Write-Host 'FAIL  no usable key (too short or empty): nothing was started and nothing was spent.'; return }

$out = Join-Path $repo 'evals\collision\pod\results\controls'
$aspHome = Join-Path $out 'asp-home'
New-Item -ItemType Directory -Force -Path $aspHome | Out-Null
$env:ASP_HOME = $aspHome
$manifest = Join-Path $out 'controls-manifest.jsonl'
$commit = (& git rev-parse --short HEAD 2>$null)

Write-Host 'Press Ctrl-C within 10 seconds to stop before anything is spent.'
Start-Sleep -Seconds 10

$spent = 0.0
$failsInARow = 0
foreach ($r in $runs) {
  if ($spent + 1.5 -gt $b.capUsd) {
    Write-Host "Stopping before $($r.Arm) seed $($r.Seed): about $([math]::Round($spent, 2)) USD is spent and the next run could pass the batch cap of $($b.capUsd) USD."
    break
  }
  $cohortDir = Join-Path $aspHome 'cohort'
  $before = @(Get-ChildItem $cohortDir -Directory -ErrorAction SilentlyContinue | ForEach-Object { $_.Name })
  Write-Host ''
  Write-Host "== $($r.Arm), seed $($r.Seed) (spent so far about $([math]::Round($spent, 2)) USD) =="
  $argv = $commands["$($r.Arm)|$($r.Seed)"]
  & node @argv | Tee-Object -FilePath (Join-Path $out "batch$Batch-$($r.Arm)-$($r.Seed).log")
  $code = $LASTEXITCODE
  $new = Get-ChildItem $cohortDir -Directory -ErrorAction SilentlyContinue | Where-Object { $before -notcontains $_.Name } | Select-Object -First 1
  $usd = $null
  $reportPath = if ($new) { Join-Path $new.FullName 'report.json' } else { $null }
  if ($reportPath -and (Test-Path $reportPath)) {
    $usd = [double]((Get-Content $reportPath -Raw | ConvertFrom-Json).totalUsd)
    $spent += $usd
    $failsInARow = 0
  } else {
    $spent += 1.5   # no report: count a worst-case-ish run against the cap
    $failsInARow++
  }
  $line = @{ at = (Get-Date).ToUniversalTime().ToString('o'); batch = $Batch; arm = $r.Arm; seed = $r.Seed; minutes = $Minutes; folder = $(if ($new) { $new.Name } else { $null }); usd = $usd; exit = $code; commit = "$commit" } | ConvertTo-Json -Compress
  Add-Content -Path $manifest -Value $line -Encoding ascii
  if ($code -ne 0) { Write-Host "That run ended with exit code $code (see its log in $out). The next one starts; Ctrl-C stops." }
  if ($failsInARow -ge 3) { Write-Host 'FAIL  three runs in a row made no report: stopping. Check the key and the log of the last run.'; break }
}

Write-Host ''
Write-Host "Finished. About $([math]::Round($spent, 2)) USD spent by the run's own estimate. Records: $aspHome   Manifest: $manifest"
Write-Host 'Read the runs with:'
Write-Host "  `$env:ASP_HOME = '$aspHome'; node evals/collision/read-live.mjs --last $($runs.Count)"
Write-Host '  then: node evals/collision/null-model.mjs --by-condition <the run folders>'
