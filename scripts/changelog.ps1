$changeLogFolderPath = "./changelog"

if (-not (Test-Path -Path $changeLogFolderPath)) {
    New-Item -Path $changeLogFolderPath -ItemType Directory | Out-Null
}

auto-changelog --output "$changeLogFolderPath/$(Get-Date -Format 'yyyyMMdd_HHmmss')" --template keepachangelog
