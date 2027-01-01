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

function Install-Dementia($installer,$version) {
    $proc = Start-Process $installer.FullName -ArgumentList "/S /D=$dir" -PassThru -Wait
    if ($proc.ExitCode -ne 0 -or !(Test-Path $exe)) { throw "Setup failed $($proc.ExitCode)" }
    Get-Item $exe | Format-List Name,Length,VersionInfo
    if ((Get-Item $exe).VersionInfo.ProductVersion -ne $version) { throw 'Installed version mismatch' }
    # The NSIS bootstrap itself can be 32-bit. Inspect the installed PE.
    $bytes = [IO.File]::ReadAllBytes($exe)
    $pe = [BitConverter]::ToInt32($bytes, 0x3c)
    if ([BitConverter]::ToUInt16($bytes, $pe + 4) -ne 0x8664) { throw 'Expected x64 executable' }
    Write-Host "Installed PE x64, version $version"
    Get-AuthenticodeSignature $exe | Format-List Status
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
    Install-Dementia (Get-Item baseline/*_0.0.1_*-setup.exe) '0.0.1'
    node tests/windows.mjs $exe write
    if (!(Test-DementiaKey) -or @(Get-ChildItem "$records\*.note").Count -lt 2) { throw 'Key or note missing' }
    if (Get-ChildItem "$records\*.note" | Select-String -SimpleMatch 'Kaffee','Einkauf Samstag') { throw 'Plaintext note' }
    $before = Get-DementiaManifest
    node tests/windows.mjs $exe read
    if ((Get-DementiaManifest) -ne $before) { throw 'Restart changed records' }

    Install-Dementia (Get-Item artifacts/*-setup.exe) (Get-Content src-tauri/tauri.conf.json -Raw | ConvertFrom-Json).version
    node tests/windows.mjs $exe update
    if ((Get-DementiaManifest) -ne $before) { throw 'Update changed records' }

    $languages = New-WinUserLanguageList 'fr-FR'
    $languages.Add('de-DE')
    Set-WinUserLanguageList $languages -Force
    Set-Culture 'de-AT'
    Get-WinUserLanguageList | Format-List LanguageTag

    $failed = @()
    try { node tests/windows.mjs $exe language } catch { $failed += 'language' }
    if ((Get-DementiaManifest) -ne $before) { throw 'Language switch changed records' }

    cmdkey.exe "/delete:$key"
    if (Test-DementiaKey) { throw 'Test credential still present' }
    node tests/windows.mjs $exe missing
    if ((Test-DementiaKey) -or (Get-DementiaManifest) -ne $before) { throw 'Reinitialized existing profile' }
    Write-Host 'Offline restart, NSIS upgrade, missing key and record hashes OK'

    Move-Item $records "$env:RUNNER_TEMP\missing-key-library"
    try {
        node tests/windows.mjs $exe shoppingList
        node tests/windows.mjs $exe addApples
        node tests/windows.mjs $exe findApples
    } catch { $failed += 'shoppingList' }
    $fixture = "$env:RUNNER_TEMP\New Section 1.one"
    curl.exe -fsSL --retry 3 'https://raw.githubusercontent.com/msiemens/onenote.rs/10dc1644ebfb12d057bbe8a47513e0757cf05e8b/crates/parser/tests/samples/New%20Section%201.one' -o $fixture
    $hash = 'e9ec2cc5e234681a3d701145aefcf0c19aea4d2981929da227d103d2dc44aff9'
    if ((Get-FileHash $fixture).Hash -ne $hash) { throw 'Unexpected OneNote sample' }
    $document = "$env:RUNNER_TEMP\OneWithFileData.one"
    curl.exe -fsSL --retry 3 'https://raw.githubusercontent.com/msiemens/onenote.rs/10dc1644ebfb12d057bbe8a47513e0757cf05e8b/crates/parser/tests/samples/onenote-2016/OneWithFileData.one' -o $document
    $docHash = '26ec59da7bb81c48e8f41554d06d381b53f88166727eed231baa665d9833266e'
    if ((Get-FileHash $document).Hash -ne $docHash) { throw 'Unexpected OneNote document' }
    foreach ($phase in 'project\','pairing','media','capture','onenote','ocr') {
        if (Test-Path $records) { Move-Item $records "$env:RUNNER_TEMP\before-$phase" }
        try {
            node tests/windows.mjs $exe $phase
            if ($phase -eq 'media') {
                Move-Item $records "$env:RUNNER_TEMP\before-restore"
                node tests/windows.mjs $exe restore
            }
            if ($phase -eq 'onenote') {
                if ((Get-FileHash $fixture).Hash -ne $hash -or (Get-FileHash $document).Hash -ne $docHash) { throw 'OneNote source changed' }
                if (Get-ChildItem "$records\*.note" | Select-String -SimpleMatch 'Test Page','Windows-Import') { throw 'Plaintext import' }
            }
            if ($phase -eq 'ocr') { node tests/windows.mjs $exe offlineOCR }
        } catch { $failed += $phase }
    }
    if ($failed) { throw "Failed suites $failed" }
} finally {
    Remove-ItemProperty $policy -Name 'dementia.exe'
}
