param([int]$AppId, [string]$Filename)
# Automate only the owned Windows file dialog in the disposable test profile.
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
    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    public static extern bool PostMessage(IntPtr control, uint message, IntPtr param, IntPtr value);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    static extern IntPtr SendMessage(IntPtr control, uint message, IntPtr param, string text);
    [DllImport("user32.dll")]
    static extern bool IsChild(IntPtr parent, IntPtr child);
    public static bool SetFilename(IntPtr dialog, IntPtr edit, string name) {
        return IsChild(dialog, edit) && SendMessage(edit, 0x000C, IntPtr.Zero, name) != IntPtr.Zero;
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
        $id = if ($Filename -eq 'cancel') { '2' } else { '1' }
        $button = $items | Where-Object { $_.Current.ClassName -eq 'Button' -and $_.Current.AutomationId -eq $id } | Select-Object -First 1
        if ($Filename -eq 'onenote') {
            # The common item dialog exposes a native Edit without UIA ValuePattern.
            $inputBox = $items | Where-Object { $_.Current.ClassName -eq 'Edit' -and $_.Current.AutomationId -in ('1148','1001') -and $_.Current.NativeWindowHandle -and !$_.Current.IsOffscreen } | Select-Object -First 1
            $paths = '"{0}\New Section 1.one" "{0}\OneWithFileData.one"' -f $env:RUNNER_TEMP
            if (!$inputBox -or ![DementiaDialog]::SetFilename($handle, $inputBox.Current.NativeWindowHandle, $paths)) {
                Start-Sleep -Milliseconds 150
                continue
            }
            Start-Sleep -Milliseconds 200
        }
        if ($button.Current.NativeWindowHandle -and $button.Current.IsEnabled) {
            # Accept the suggested filename, including Explorer's hidden extension.
            if (![DementiaDialog]::PostMessage($button.Current.NativeWindowHandle, 0x00F5, 0, 0)) { throw 'Dialog button' }
            exit 0
        }
    }
    Start-Sleep -Milliseconds 150
}
throw 'File dialog unavailable'
