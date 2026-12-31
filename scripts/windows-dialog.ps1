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
using System.Runtime.InteropServices;
public static class DementiaDialog {
    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    static extern IntPtr FindWindowEx(IntPtr parent, IntPtr after, string cls, string name);
    [DllImport("user32.dll")]
    static extern uint GetWindowThreadProcessId(IntPtr handle, out uint pid);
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
        if ($edit -and $button) {
            $value = $edit.GetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern)
            Write-Host "Dateivorschlag $($value.Current.Value)"
            if ($id -eq '1') {
                if ($Filename -notmatch '^[a-zA-Z0-9_-]+\.[a-z]+$') { throw 'Unexpected filename' }
                $value.SetValue((Join-Path $env:RUNNER_TEMP $Filename))
            }
            $button.GetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern).Invoke()
            exit 0
        }
    }
    Start-Sleep -Milliseconds 150
}
if ($items) {
    $controls = $items | ForEach-Object { "$($_.Current.ClassName)/$($_.Current.AutomationId)" }
    throw "File controls unavailable. Found $controls"
}
throw 'Save As window unavailable'\n