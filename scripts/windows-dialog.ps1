param([int]$AppId, [string]$Filename)
# Automate only the owned Windows Save As dialog in the disposable test profile.
$ErrorActionPreference = 'Stop'
if ($env:RUNNER_ENVIRONMENT -ne 'github-hosted' -or $env:DEMENTIA_LOCAL_ONLY -ne '1' -or
    (Get-Process -Id $AppId).Path -ne "$env:RUNNER_TEMP\Dementia\dementia.exe") { throw 'Unexpected process' }
Add-Type -AssemblyName UIAutomationClient,UIAutomationTypes
# UI Automation can place owned modal windows beneath the main app.
# Enumerate the actual dialog handles and filter by process before use.
Add-Type -TypeDefinition @'
using System;
using System.Text;
using System.Runtime.InteropServices;
public static class DementiaDialog {
    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    static extern IntPtr FindWindowEx(IntPtr parent, IntPtr after, string cls, string name);
    [DllImport("user32.dll")]
    static extern uint GetWindowThreadProcessId(IntPtr handle, out uint pid);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    static extern IntPtr SendMessage(IntPtr control, uint message, IntPtr param, StringBuilder value);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    public static extern bool PostMessage(IntPtr control, uint message, IntPtr param, IntPtr value);
    public static string Text(IntPtr edit, string name) {
        var buffer = new StringBuilder(512);
        SendMessage(edit, 0x000D, (IntPtr)buffer.Capacity, buffer); // WM_GETTEXT
        if (buffer.Length > 0 && !String.IsNullOrEmpty(name))
            SendMessage(edit, 0x000C, IntPtr.Zero, new StringBuilder(name)); // WM_SETTEXT
        return buffer.ToString();
    }
    public static IntPtr Find(uint owner) {
        IntPtr h = IntPtr.Zero;
        while ((h = FindWindowEx(IntPtr.Zero, h, "#32770", null)) != IntPtr.Zero) {
            uint pid;
            GetWindowThreadProcessId(h, out pid);
            if (pid == owner) return h;
        }
        return IntPtr.Zero;
    }
}
'@
for ($n = 0; $n -lt 65; ++$n) {
    $handle = [DementiaDialog]::Find($AppId)
    if ($handle -ne [IntPtr]::Zero) {
        $dialog = [System.Windows.Automation.AutomationElement]::FromHandle($handle)
        $items = $dialog.FindAll([System.Windows.Automation.TreeScope]::Descendants, [System.Windows.Automation.Condition]::TrueCondition)
        $edit = $items | Where-Object { $_.Current.ClassName -eq 'Edit' -and $_.Current.AutomationId -in '1001','1148' } | Select-Object -First 1
        $id = if ($Filename -eq 'cancel') { '2' } else { '1' }
        $button = $items | Where-Object { $_.Current.ClassName -eq 'Button' -and $_.Current.AutomationId -eq $id } | Select-Object -First 1
        if ($edit.Current.NativeWindowHandle -and $button.Current.NativeWindowHandle) {
            $path = ''
            if ($id -eq '1') {
                if ($Filename -notmatch '^[a-zA-Z0-9_-]+[.][a-z]+$') { throw 'Unexpected filename' }
                $path = Join-Path $env:RUNNER_TEMP $Filename
            }
            $suggestion = [DementiaDialog]::Text($edit.Current.NativeWindowHandle, $path)
            if ($suggestion) {
                Write-Host "Dateivorschlag $suggestion"
                if ($id -eq '1') {
                    Start-Sleep -Milliseconds 250
                    $actual = [DementiaDialog]::Text($edit.Current.NativeWindowHandle, '')
                    if ($actual -ne $path) { throw "Filename edit failed. Value $actual" }
                }
                $buttonName = $button.Current.Name
                # BM_CLICK on the dialog's own Save or Cancel button.
                if (![DementiaDialog]::PostMessage($button.Current.NativeWindowHandle, 0x00F5, 0, 0)) { throw 'Dialog button' }
                if ($id -eq '1') {
                    for ($check = 0; $check -lt 30; ++$check) {
                        if (Test-Path -LiteralPath $path) { break }
                        Start-Sleep -Milliseconds 200
                    }
                    if (!(Test-Path -LiteralPath $path)) {
                        $found = Get-ChildItem -Path $env:RUNNER_TEMP,$env:USERPROFILE,$env:GITHUB_WORKSPACE -Recurse -File -ErrorAction SilentlyContinue |
                            Where-Object { $_.Name -match '^(note[.]|original[.]|test[_.]|Dementia-)' -and $_.LastWriteTime -gt (Get-Date).AddSeconds(-30) } | Select-Object -First 10 -ExpandProperty FullName
                        $window = [DementiaDialog]::Find($AppId)
                        throw "Save button $buttonName, suggested $suggestion. Matching files $found. Dialog handle $window"
                    }
                }
                exit 0
            }
        }
    }
    Start-Sleep -Milliseconds 150
}
if ($items) {
    $controls = $items | ForEach-Object { "$($_.Current.ClassName)/$($_.Current.AutomationId)" }
    throw "File controls unavailable. Found $controls"
}
throw 'Save As window unavailable'
