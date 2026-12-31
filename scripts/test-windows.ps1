# The profile and credential are disposable only on a fresh hosted runner.
$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $true
if ($env:RUNNER_ENVIRONMENT -ne 'github-hosted' -or $env:RUNNER_OS -ne 'Windows' -or $env:DEMENTIA_LOCAL_ONLY -ne '1') {
    throw 'Isolated Windows CI profile required'
}
$bundle = 'io.github.ebeneezer.dementia'
$key = "$bundle.local.v1"
$records = "$env:LOCALAPPDATA\$bundle\records"
$dir = "$env:RUNNER_TEMP\Dementia"
$exe = "$dir\dementia.exe"
function Test-DementiaKey {
    return [bool](cmdkey.exe /list | Select-String -SimpleMatch $key)
}
if ((Test-Path $records) -or (Test-Path $dir) -or (Test-DementiaKey)) { throw 'Profile in use' }

function Install-Dementia($installer) {
    $proc = Start-Process $installer.FullName -ArgumentList "/S /D=$dir" -PassThru -Wait
    if ($proc.ExitCode -ne 0 -or !(Test-Path $exe)) { throw "Setup failed $($proc.ExitCode)" }
    Get-Item $exe | Format-List Name,Length,VersionInfo
}
function Get-DementiaManifest {
    return (Get-ChildItem $records -File | Sort-Object Name | ForEach-Object {
        "$($_.Name) $((Get-FileHash $_.FullName).Hash)"
    }) -join "`n"
}

# A hosted runner runs elevated, so WebView2 ignores environment flags.
# Scope automation to this executable and remove it even on a failed assertion.
$policy = 'HKLM:\SOFTWARE\Policies\Microsoft\Edge\WebView2\AdditionalBrowserArguments'
if (!(Test-Path $policy)) { New-Item $policy -Force | Out-Null }
New-ItemProperty $policy -Name 'dementia.exe' -PropertyType String -Value '--remote-debugging-port=9222 --host-resolver-rules="MAP * ~NOTFOUND, EXCLUDE *.localhost" --disable-background-networking' | Out-Null
try {
    Install-Dementia (Get-Item baseline/*_0.0.1_*-setup.exe)
    node tests/windows.mjs $exe write
    if (!(Test-DementiaKey) -or @(Get-ChildItem "$records\*.note").Count -lt 2) { throw 'Key or note missing' }
    $before = Get-DementiaManifest
    node tests/windows.mjs $exe read
    if ((Get-DementiaManifest) -ne $before) { throw 'Restart changed records' }

    Install-Dementia (Get-Item artifacts/*-setup.exe)
    node tests/windows.mjs $exe update
    if ((Get-DementiaManifest) -ne $before) { throw 'Update changed records' }

    cmdkey.exe "/delete:$key"
    if (Test-DementiaKey) { throw 'Test credential still present' }
    node tests/windows.mjs $exe missing
    if ((Test-DementiaKey) -or (Get-DementiaManifest) -ne $before) { throw 'Reinitialized existing profile' }
    Write-Host 'Offline restart, NSIS upgrade, missing key and record hashes OK'

    Move-Item $records "$env:RUNNER_TEMP\missing-key-library"
    Set-WinUserLanguageList 'de-DE' -Force
    Set-Culture 'de-AT'
    node tests/windows.mjs $exe shoppingList
    node tests/windows.mjs $exe addApples
    node tests/windows.mjs $exe findApples
    Move-Item $records "$env:RUNNER_TEMP\shopping-library"
    node tests/windows.mjs $exe project
} finally {
    Remove-ItemProperty $policy -Name 'dementia.exe'
}
