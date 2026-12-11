# daily-log collector: the agent sessions and the Git work of 1 day on this machine.
#
# The mod runs this script with exec (1 run for each refresh) and parses the JSON that it prints:
#   { sessions: [...], folders: [{ folder, top }], repos: [...] }
# It reads only the start and the end of each session file: some lines of a Claude Code session
# are larger than 1 MB. It runs `git log` only in a repository whose reflogs changed in the day.
param(
  [long]$Start,          # start of the day, Unix ms
  [long]$End,            # end of the day, Unix ms
  [string]$Today = "0",  # "1": also read the uncommitted changes (Git keeps no past working-tree state)
  [string]$Folders = ""  # base64 of a JSON array of more folders to check (the repo-launcher repositories)
)
$ErrorActionPreference = 'SilentlyContinue'
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
$OutputEncoding = [System.Text.UTF8Encoding]::new($false)

$startDt = [DateTimeOffset]::FromUnixTimeMilliseconds($Start).LocalDateTime
$endDt = [DateTimeOffset]::FromUnixTimeMilliseconds($End).LocalDateTime
$userHome = [Environment]::GetFolderPath('UserProfile')

# The first (or the last) string value of a JSON key in a line, decoded. A regex, not a JSON parse:
# the lines can be very large, and only a few keys are necessary.
function Get-Str([string]$text, [string]$name, [switch]$Last) {
  if (-not $text) { return $null }
  $ms = [regex]::Matches($text, '"' + $name + '":"((?:[^"\\]|\\.)*)"')
  if ($ms.Count -eq 0) { return $null }
  $raw = if ($Last) { $ms[$ms.Count - 1].Groups[1].Value } else { $ms[0].Groups[1].Value }
  try { return [string](ConvertFrom-Json ('"' + $raw + '"')) } catch { return $raw }
}

function To-Ms([string]$iso, [datetime]$fallback) {
  if ($iso) { try { return [DateTimeOffset]::Parse($iso).ToUnixTimeMilliseconds() } catch {} }
  return ([DateTimeOffset]$fallback).ToUnixTimeMilliseconds()
}

$sessions = [System.Collections.Generic.List[object]]::new()

# --- Claude Code: ~/.claude/projects/<project>/<session>.jsonl (subagents are in subfolders) ---
$claudeRoot = Join-Path $userHome '.claude/projects'
if (Test-Path -LiteralPath $claudeRoot) {
  foreach ($dir in Get-ChildItem -LiteralPath $claudeRoot -Directory) {
    foreach ($f in Get-ChildItem -LiteralPath $dir.FullName -File -Filter '*.jsonl') {
      if ($f.LastWriteTime -lt $startDt) { continue }
      $head = (Get-Content -LiteralPath $f.FullName -TotalCount 16 -Encoding utf8) -join "`n"
      $tail = @(Get-Content -LiteralPath $f.FullName -Tail 80 -Encoding utf8)
      $title = $null; $prompt = $null; $prs = @(); $lastTs = $null; $cwd = $null; $branch = $null
      foreach ($line in $tail) {
        if ($line.StartsWith('{"type":"ai-title"')) { $v = Get-Str $line 'aiTitle'; if ($v) { $title = $v }; continue }
        if ($line.StartsWith('{"type":"last-prompt"')) { $v = Get-Str $line 'lastPrompt'; if ($v) { $prompt = $v }; continue }
        if ($line.StartsWith('{"type":"pr-link"')) { $v = Get-Str $line 'prUrl'; if ($v -and $prs -notcontains $v) { $prs += $v }; continue }
        # The keys of the line itself come after "message", so the last match is the line's own key.
        $m = [regex]::Matches($line, '"timestamp":"(\d{4}-\d\d-\d\dT[^"]*)"')
        if ($m.Count) { $lastTs = $m[$m.Count - 1].Groups[1].Value }
        $v = Get-Str $line 'cwd' -Last; if ($v) { $cwd = $v }
        $v = Get-Str $line 'gitBranch' -Last; if ($v) { $branch = $v }
      }
      if (-not $cwd) { $cwd = Get-Str $head 'cwd' }
      if (-not $branch) { $branch = Get-Str $head 'gitBranch' }
      $entry = Get-Str $head 'entrypoint'
      $sessions.Add([pscustomobject]@{
          agent    = 'claude'
          id       = $f.BaseName
          file     = $f.FullName
          cwd      = $cwd
          branch   = $branch
          start    = To-Ms (Get-Str $head 'timestamp') $f.CreationTime
          end      = To-Ms $lastTs $f.LastWriteTime
          title    = $title
          prompt   = $prompt
          prs      = @($prs)
          headless = [bool]($entry -like 'sdk*')
        })
    }
  }
}

# --- Codex: ~/.codex/sessions/YYYY/MM/DD/rollout-*.jsonl; names in session_index.jsonl ---
$codexHome = if ($env:CODEX_HOME) { $env:CODEX_HOME } else { Join-Path $userHome '.codex' }
$codexRoot = Join-Path $codexHome 'sessions'
if (Test-Path -LiteralPath $codexRoot) {
  $names = @{}
  $index = Join-Path $codexHome 'session_index.jsonl'
  if (Test-Path -LiteralPath $index) {
    foreach ($l in Get-Content -LiteralPath $index -Encoding utf8) {
      $i = Get-Str $l 'id'; $n = Get-Str $l 'thread_name'
      if ($i -and $n) { $names[$i] = $n }
    }
  }
  foreach ($f in Get-ChildItem -LiteralPath $codexRoot -Recurse -File -Filter 'rollout-*.jsonl') {
    if ($f.LastWriteTime -lt $startDt) { continue }
    $head = @(Get-Content -LiteralPath $f.FullName -TotalCount 40 -Encoding utf8)
    $meta = $head[0]
    $id = Get-Str $meta 'id'
    $source = if ($meta -match '"source":"(\w+)"') { $Matches[1] } elseif ($meta -match '"source":\{"subagent"') { 'subagent' } else { $null }
    $first = $null
    foreach ($l in $head) { if ($l -match '"type":"user_message"') { $first = Get-Str $l 'message'; break } }
    $lastTs = $null
    foreach ($l in @(Get-Content -LiteralPath $f.FullName -Tail 30 -Encoding utf8)) {
      if ($l -match '^\{"timestamp":"([^"]*)"') { $lastTs = $Matches[1] }
    }
    $sessions.Add([pscustomobject]@{
        agent    = 'codex'
        id       = $id
        file     = $f.FullName
        cwd      = Get-Str $meta 'cwd'
        branch   = $null
        start    = To-Ms (Get-Str $meta 'timestamp') $f.CreationTime
        end      = To-Ms $lastTs $f.LastWriteTime
        title    = if ($id) { $names[$id] } else { $null }
        prompt   = $first
        prs      = @()
        headless = [bool]((Get-Str $meta 'originator') -eq 'codex_exec' -or $source -eq 'exec' -or $source -eq 'subagent')
      })
  }
}

# --- Git: the folders to check are the session folders and the given folders ---
$extra = @()
if ($Folders) {
  try { $extra = @(ConvertFrom-Json ([Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($Folders)))) } catch {}
}
$folderList = @(@($extra) + @($sessions | ForEach-Object { $_.cwd }) | Where-Object { $_ } | Sort-Object -Unique)

# Stage 1: the checkout (top), the shared .git folder (common) and the checkout's own .git folder.
$resolved = @($folderList | ForEach-Object -ThrottleLimit 8 -Parallel {
    $f = $_
    if (-not (Test-Path -LiteralPath $f)) { return [pscustomobject]@{ folder = $f; top = $null } }
    $o = @(git -C $f rev-parse --path-format=absolute --show-toplevel --git-common-dir --absolute-git-dir 2>$null)
    if ($LASTEXITCODE -eq 0 -and $o.Count -ge 3) { [pscustomobject]@{ folder = $f; top = $o[0]; common = $o[1]; gitdir = $o[2] } }
    else { [pscustomobject]@{ folder = $f; top = $null } }
  })

# Stage 2: 1 item for each repository (common), with each of its checkouts.
$since = ([DateTimeOffset]$startDt).ToString('yyyy-MM-ddTHH:mm:sszzz')
$until = ([DateTimeOffset]$endDt).ToString('yyyy-MM-ddTHH:mm:sszzz')
$groups = @($resolved | Where-Object { $_.top } | Group-Object common)
$repos = @($groups | ForEach-Object -ThrottleLimit 8 -Parallel {
    $start = $using:startDt; $sinceArg = "--since=$($using:since)"; $untilArg = "--until=$($using:until)"; $today = $using:Today
    $checkouts = @($_.Group | Sort-Object top -Unique)
    $common = $checkouts[0].common
    $main = $checkouts[0].top
    # A commit, a checkout or a branch change writes a reflog: no reflog of the day means no commit of the day.
    $times = @()
    foreach ($p in @((Join-Path $common 'logs/HEAD')) + @($checkouts | ForEach-Object { Join-Path $_.gitdir 'logs/HEAD' })) {
      $i = Get-Item -LiteralPath $p -Force; if ($i) { $times += $i.LastWriteTime }
    }
    Get-ChildItem -LiteralPath (Join-Path $common 'logs/refs/heads') -Recurse -File -Force | ForEach-Object { $times += $_.LastWriteTime }
    $active = @($times | Where-Object { $_ -ge $start }).Count -gt 0
    $email = $null; $log = $null
    if ($active) {
      $email = (git -C $main config user.email 2>$null | Select-Object -First 1)
      if ($email) {
        $log = (git -c core.quotepath=false -C $main log --exclude=refs/stash --all --no-merges -F "--author=$email" $sinceArg $untilArg '--format=%x1e%h%x1f%at%x1f%S%x1f%s' --shortstat 2>$null) -join "`n"
      }
    }
    $items = foreach ($c in $checkouts) {
      $dirty = $null
      if ($today -eq '1') {
        $total = 0; $fresh = 0; $files = @()
        foreach ($l in @(git -c core.quotepath=false -C $c.top status --porcelain=v1 --untracked-files=normal 2>$null)) {
          if ($l.Length -lt 4) { continue }
          $total++
          $p = $l.Substring(3); if ($p -match ' -> ') { $p = ($p -split ' -> ')[-1] }
          $p = $p.Trim('"')
          $it = Get-Item -LiteralPath (Join-Path $c.top $p) -Force
          if ($it -and $it.LastWriteTime -ge $start) { $fresh++ }
          if ($files.Count -lt 30) { $files += $l }
        }
        $dirty = [pscustomobject]@{ total = $total; today = $fresh; files = @($files) }
      }
      [pscustomobject]@{ top = $c.top; branch = (git -C $c.top branch --show-current 2>$null | Select-Object -First 1); dirty = $dirty }
    }
    [pscustomobject]@{
      common    = $common
      main      = $main
      remote    = (git -C $main config --get remote.origin.url 2>$null | Select-Object -First 1)
      email     = $email
      active    = $active
      log       = $log
      checkouts = @($items)
    }
  })

[pscustomobject]@{
  sessions = @($sessions)
  folders  = @($resolved | ForEach-Object { [pscustomobject]@{ folder = $_.folder; top = $_.top } })
  repos    = $repos
} | ConvertTo-Json -Depth 8 -Compress
