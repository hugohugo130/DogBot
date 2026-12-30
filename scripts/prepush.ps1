param(
    [switch]$s
)

$ErrorActionPreference = "Stop"

# ─────────────────────────────────────────────────────────────
# 1. Spinner 執行器（改進：用 try/finally 保護 cursor；用 ExitCode 判定）
# ─────────────────────────────────────────────────────────────
function Invoke-Spinner {
    [CmdletBinding()]
    param(
        [Parameter(Mandatory = $true)][scriptblock]$ScriptBlock,
        [Parameter()][string]$Message = "Loading...",
        [Parameter()][string]$CompleteMessage = $null,
        [switch]$Simple
    )

    $cursorWasVisible = $null
    $usingSpinner = $false

    if (-not $Simple) {
        try {
            if (-not [Console]::IsOutputRedirected -and [Console]::CursorVisible) {
                $cursorWasVisible = [Console]::CursorVisible
                [Console]::CursorVisible = $false
                $usingSpinner = $true
            }
        }
        catch {
            if ($null -ne $cursorWasVisible) {
                try { [Console]::CursorVisible = $cursorWasVisible } catch { }
                $cursorWasVisible = $null
            }
            $usingSpinner = $false
        }
    }

    # fallback / -s：省略過程，直接執行並回傳結果
    if (-not $usingSpinner) {
        try {
            $result = & $ScriptBlock 2>$null 3>$null 4>$null 5>$null 6>$null
        }
        catch {
            $result = $false
        }
        return $result
    }

    $frames = @("⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏")

    try {
        $job = Start-ThreadJob -ScriptBlock $ScriptBlock
        $i = 0
        while ($job.State -in "Running", "NotStarted") {
            Write-Host ("`r" + [char]27 + "[K" + "$($frames[$i]) $Message") -NoNewline
            $i = ($i + 1) % $frames.Count
            Start-Sleep -Milliseconds 80
        }

        try {
            $result = Receive-Job -Job $job -Wait -AutoRemoveJob -ErrorAction Stop
        }
        catch {
            # job 內拋異常 → 視為失敗
            $result = $false
        }
    }
    finally {
        if ($null -ne $cursorWasVisible) {
            try { [Console]::CursorVisible = $cursorWasVisible } catch { }
        }
    }

    Write-Host ("`r" + [char]27 + "[K") -NoNewline
    if ($CompleteMessage) { Write-Host $CompleteMessage }

    return $result
}

# ─────────────────────────────────────────────────────────────
# 2. 任務建構器：以後新增/修改任務只要動這裡
# ─────────────────────────────────────────────────────────────
function New-PrePushTask {
    param(
        [Parameter(Mandatory)][string]$Name,
        [Parameter(Mandatory)][scriptblock]$Script,
        [string]$Message,
        [switch]$Optional,
        [switch]$Parallel
    )
    [pscustomobject]@{
        Name     = $Name
        Message  = if ($Message) { $Message } else { $Name }
        Script   = $Script
        Optional = [bool]$Optional
        Parallel = [bool]$Parallel
    }
}

# ─────────────────────────────────────────────────────────────
# 3. 並行批次執行器：Parallel 任務全部同時啟動，收集後才判定。
#    回傳與輸入任務同序的結果（Passed / Details）。
# ─────────────────────────────────────────────────────────────
function Invoke-ParallelBatch {
    [CmdletBinding()]
    param(
        [Parameter(Mandatory)][AllowEmptyCollection()][System.Collections.IEnumerable]$Tasks,
        [switch]$Simple
    )

    $entries = @()
    foreach ($task in $Tasks) {
        $entry = [pscustomobject]@{
            Task     = $task
            Job      = $null
            JobError = $false
        }
        try {
            $entry.Job = Start-ThreadJob -ScriptBlock $task.Script
        }
        catch {
            $entry.JobError = $true
        }
        $entries += $entry
    }

    $cursorWasVisible = $null
    if (-not $Simple) {
        try {
            if (-not [Console]::IsOutputRedirected -and [Console]::CursorVisible) {
                $cursorWasVisible = [Console]::CursorVisible
                [Console]::CursorVisible = $false
            }
        }
        catch {
            $cursorWasVisible = $null
        }
    }

    try {
        $frames = @("⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏")
        $i = 0
        while ($entries | Where-Object { $_.Job -and ($_.Job.State -in @("Running", "NotStarted")) }) {
            if (-not $Simple) {
                Write-Host ("`r" + [char]27 + "[K" + "$($frames[$i]) Running parallel checks ($($entries.Count) checks)") -NoNewline
                $i = ($i + 1) % $frames.Count
            }
            Start-Sleep -Milliseconds 100
        }
    }
    finally {
        if ($null -ne $cursorWasVisible) {
            try { [Console]::CursorVisible = $cursorWasVisible } catch { }
        }
    }

    if (-not $Simple) {
        Write-Host ("`r" + [char]27 + "[K") -NoNewline
    }

    $results = @()
    foreach ($entry in $entries) {
        $passed = $false
        $details = @()
        if (-not $entry.JobError -and $entry.Job) {
            try {
                $raw = Receive-Job -Job $entry.Job -Wait -AutoRemoveJob -ErrorAction Stop
                $lastValue = @($raw) | Select-Object -Last 1
                if ($lastValue -is [pscustomobject] -and ($lastValue.PSObject.Properties.Name -contains 'Passed')) {
                    $passed = [bool]$lastValue.Passed
                    if ($lastValue.PSObject.Properties.Name -contains 'Details' -and $lastValue.Details) {
                        $details = @($lastValue.Details)
                    }
                }
                else {
                    $passed = ($lastValue -eq $true)
                }
            }
            catch {
                $passed = $false
                try { Remove-Job -Job $entry.Job -Force -ErrorAction SilentlyContinue } catch { }
            }
        }
        $results += [pscustomobject]@{
            Task    = $entry.Task
            Passed  = $passed
            Details = $details
        }
    }

    return $results
}

# ─────────────────────────────────────────────────────────────
# 4. 任務清單 —— 要 required 就「不加」-Optional，要 optional 就「加上」-Optional；
#    要並行就「加上」-Parallel（目前 4 項全部並行）
# ─────────────────────────────────────────────────────────────
$tasks = @(
    New-PrePushTask -Name "tsc" -Message "Type checking (tsc)" -Parallel -Script {
        if (-not (Test-Path -LiteralPath "./node_modules/typescript/bin/tsc" -PathType Leaf)) {
            return $false
        }
        $null = & node ./node_modules/typescript/bin/tsc --noEmit -p ./jsconfig.json 2>&1
        $LASTEXITCODE -eq 0
    }

    New-PrePushTask -Name "eslint" -Message "Linting (ESLint)" -Parallel -Script {
        if (-not (Test-Path -LiteralPath "./node_modules/eslint/bin/eslint.js" -PathType Leaf)) {
            return $false
        }
        $null = & node ./node_modules/eslint/bin/eslint.js . --cache 2>&1
        $LASTEXITCODE -eq 0
    }

    New-PrePushTask -Name "debug options" -Message "Checking if Debug vars are false" -Parallel -Script {
        try { $root = (git rev-parse --show-toplevel 2>$null) } catch { }
        if (-not $root) {
            return [pscustomobject]@{ Passed = $false; Details = @() }
        }
        $root = $root.Trim()

        $pattern = '(^|[^A-Za-z0-9_])DEBUG[[:space:]]*=[[:space:]]*[^[:space:];]*'
        $hits = & git -C $root grep -n -E --untracked $pattern -- '*.js' '*.mjs' '*.cjs' '*.ts' '*.mts' '*.cts' 2>$null
        if ($LASTEXITCODE -gt 1) {
            return [pscustomobject]@{ Passed = $false; Details = @() }
        }

        $invalid = @()
        if ($LASTEXITCODE -eq 0 -and $hits) {
            foreach ($hit in @($hits)) {
                if ($hit -match '^(?<file>.+?):(?<line>\d+):(?<text>.*)$') {
                    $valueText = $Matches['text']
                    if ($valueText -cmatch '\bDEBUG\s*=\s*(?<val>[^;\s]*)') {
                        $value = $Matches['val'].Trim()
                        if ($value -cnotmatch 'false\b') {
                            $invalid += [PSCustomObject]@{
                                File  = $Matches['file']
                                Line  = $Matches['line']
                                Value = $value
                                Text  = $valueText
                            }
                        }
                    }
                }
            }
        }

        if ($invalid.Count -gt 0) {
            return [pscustomobject]@{ Passed = $false; Details = $invalid }
        }
        return $true
    }

    New-PrePushTask -Name "working tree clean" -Message "Checking if working tree is clean" -Optional -Parallel -Script {
        try { $root = (git rev-parse --show-toplevel 2>$null) } catch { }
        if (-not $root) {
            return [pscustomobject]@{ Passed = $false; Details = @() }
        }
        $root = $root.Trim()

        $hits = & git -C $root status --porcelain=v1 -uall 2>$null
        if ($LASTEXITCODE -ne 0) {
            return [pscustomobject]@{ Passed = $false; Details = @() }
        }

        $invalid = @()
        foreach ($hit in @($hits)) {
            if ($hit -match '^(?<status>..) (?<path>.*)$') {
                $path = $Matches['path']
                # rename/copy 格式為 "old -> new"，只保留新路徑
                if ($path -match ' -> (?<new>.*)$') {
                    $path = $Matches['new']
                }
                $invalid += [PSCustomObject]@{
                    File   = $path
                    Status = $Matches['status']
                }
            }
        }

        if ($invalid.Count -gt 0) {
            return [pscustomobject]@{ Passed = $false; Details = $invalid }
        }
        return $true
    }

    New-PrePushTask -Name "pretest" -Message "Running pretests" -Optional -Parallel -Script {
        if (-not (Test-Path -LiteralPath "./check_circular_dependencies.js" -PathType Leaf)) {
            return $false
        }
        $output = & node ./check_circular_dependencies.js -s 2>&1 | Out-String

        # exit code 正常，且沒有非空白輸出 = 通過
        ($LASTEXITCODE -eq 0) -and [string]::IsNullOrWhiteSpace($output)
    }
)

# ─────────────────────────────────────────────────────────────
# 4b. 失敗明細輸出：依 Details 形狀分流（DEBUG 違規 / 工作樹變更）
# ─────────────────────────────────────────────────────────────
function Write-TaskFailureDetails {
    [CmdletBinding()]
    param(
        [Parameter(Mandatory)][object[]]$Details
    )
    if (-not $Details -or $Details.Count -eq 0) {
        return
    }
    $first = $Details[0]
    if ($first -is [pscustomobject] -and ($first.PSObject.Properties.Name -contains 'Line')) {
        Write-Host "Found $($Details.Count) invalid 'DEBUG =' assignment(s):"
        foreach ($d in $Details) {
            Write-Host ("  {0}:{1}  {2}" -f $d.File, $d.Line, $d.Text)
        }
        return
    }
    if ($first -is [pscustomobject] -and ($first.PSObject.Properties.Name -contains 'Status')) {
        Write-Host "Found $($Details.Count) uncommitted/untracked change(s):"
        foreach ($d in $Details) {
            Write-Host ("  [{0}] {1}" -f $d.Status, $d.File)
        }
        return
    }
    foreach ($d in $Details) {
        Write-Host ("  {0}" -f $d)
    }
}

# ─────────────────────────────────────────────────────────────
# 5. 執行器
# ─────────────────────────────────────────────────────────────
$requiredFailed = [System.Collections.Generic.List[string]]::new()
$optionalFailed = [System.Collections.Generic.List[string]]::new()

# -s 或 CursorVisible 無法使用時走簡約模式；否則維持原本的 spinner 與詳細輸出
$simpleMode = $false
if ($s) {
    $simpleMode = $true
}
else {
    try {
        if ([Console]::IsOutputRedirected -or (-not [Console]::CursorVisible)) {
            $simpleMode = $true
        }
    }
    catch {
        $simpleMode = $true
    }
}

$total = $tasks.Count
$parallelTasks = @($tasks | Where-Object { $_.Parallel })
$sequentialTasks = @($tasks | Where-Object { -not $_.Parallel })

# 啟動時僅執行一次：同步 package-lock.json（不屬任何任務，不並行、不重複執行）
$null = & npm install --package-lock-only 2>&1
if ($LASTEXITCODE -ne 0) {
    if ($simpleMode) {
        Write-Host "npm install --package-lock-only failed"
    }
    else {
        Write-Host "❌ npm install --package-lock-only failed" -ForegroundColor Red
    }
    exit 1
}

if ($parallelTasks.Count -gt 0) {
    $batchResults = @(Invoke-ParallelBatch -Tasks $parallelTasks -Simple:$simpleMode)
    foreach ($batchResult in $batchResults) {
        $task = $batchResult.Task
        $idx = $tasks.IndexOf($task) + 1
        $passed = $batchResult.Passed
        $label = if ($task.Optional) { "Optional" } else { "Required" }

        if ($simpleMode) {
            $status = if ($passed) { "ok" } else { "FAIL" }
            Write-Host "$($task.Name) ... $status"
        }
        if (-not $passed -and $batchResult.Details -and $batchResult.Details.Count -gt 0 -and -not $simpleMode) {
            Write-TaskFailureDetails -Details $batchResult.Details
        }
        if (-not $simpleMode) {
            if ($passed) {
                Write-Host "✅ Pass ($label) ($idx/$total) - $($task.Name)"
            }
            elseif ($task.Optional) {
                # 終端機可能會吃掉 [⚠️] 後面的空格 (U+26A0 U+FE0F)
                # 所以再補一個空格
                Write-Host "⚠️  Skip ($label) ($idx/$total) - $($task.Name)"
            }
            else {
                Write-Host "❌ Fail ($label) ($idx/$total) - $($task.Name)"
            }
        }
        if (-not $passed) {
            if ($task.Optional) {
                $optionalFailed.Add($task.Name)
            }
            else {
                $requiredFailed.Add($task.Name)
            }
        }
    }
}

foreach ($task in $sequentialTasks) {
    $idx = $tasks.IndexOf($task) + 1
    $label = if ($task.Optional) { "Optional" } else { "Required" }

    if ($simpleMode) {
        Write-Host "$($task.Name) ... " -NoNewline
    }

    $result = Invoke-Spinner -Message "$($task.Message) [$idx/$total]" -ScriptBlock $task.Script -Simple:$simpleMode
    $lastValue = @($result) | Select-Object -Last 1
    $passed = $false
    $details = @()
    if ($lastValue -is [pscustomobject] -and ($lastValue.PSObject.Properties.Name -contains 'Passed')) {
        $passed = [bool]$lastValue.Passed
        if ($lastValue.PSObject.Properties.Name -contains 'Details' -and $lastValue.Details) {
            $details = @($lastValue.Details)
        }
    }
    else {
        $passed = ($lastValue -eq $true)
    }

    if (-not $passed -and $details.Count -gt 0 -and -not $simpleMode) {
        Write-TaskFailureDetails -Details $details
    }

    if ($simpleMode) {
        $status = if ($passed) { "ok" } else { "FAIL" }
        Write-Host $status
    }
    elseif ($passed) {
        Write-Host "✅ Pass ($label) ($idx/$total) - $($task.Name)"
    }
    elseif ($task.Optional) {
        # 終端機可能會吃掉 [⚠️] 後面的空格 (U+26A0 U+FE0F)
        # 所以再補一個空格
        Write-Host "⚠️  Skip ($label) ($idx/$total) - $($task.Name)"
    }
    else {
        Write-Host "❌ Fail ($label) ($idx/$total) - $($task.Name)"
    }

    if (-not $passed) {
        if ($task.Optional) {
            $optionalFailed.Add($task.Name)
        }
        else {
            $requiredFailed.Add($task.Name)
        }
    }
}

# ─────────────────────────────────────────────────────────────
# 6. 匯總
# ─────────────────────────────────────────────────────────────

Write-Host ""

if ($simpleMode) {
    if ($requiredFailed.Count -gt 0) {
        Write-Host "FAIL"
        exit 1
    }

    Write-Host "PASS"
    exit 0
}

if ($requiredFailed.Count -gt 0) {
    Write-Host "❌ Prepush FAILED" -ForegroundColor Red
    foreach ($n in $requiredFailed) { Write-Host "   [required] $n" -ForegroundColor Red }
    foreach ($n in $optionalFailed) { Write-Host "   [optional] $n" -ForegroundColor Yellow }
    exit 1
}

if ($optionalFailed.Count -gt 0) {
    # 終端機可能會吃掉 [⚠️] 後面的空格 (U+26A0 U+FE0F)
    # 所以再補一個空格
    Write-Host "⚠️  Prepush passed with optional failures: $($optionalFailed -join ', ')" -ForegroundColor Yellow
}

Write-Host "✅ Prepush PASSED" -ForegroundColor Green
exit 0
