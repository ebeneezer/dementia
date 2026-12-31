param([int]$AppId, [string]$Filename)
# Automate only the owned Windows Save As dialog in the disposable test profile.
$ErrorActionPreference = 'Stop'
if ($env:RUNNER_ENVIRONMENT -ne 'github-hosted' -or $env:DEMENTIA_LOCAL_ONLY -ne '1' -or
    (Get-Process -Id $AppId).Path -ne "$env:RUNNER_TEMP\Dementia\dementia.exe") { throw 'Unexpected process' }
Add-Type -AssemblyName UIAutomationClient,UIAutomationTypes
$root = [System.Windows.Automation.AutomationElement]::RootElement
$owned = [System.Windows.Automation.PropertyCondition]::new(
    [System.Windows.Automation.AutomationElement]::ProcessIdProperty, $AppId)
for ($n = 0; $n -lt 100; ++$n) {
    $dialog = $root.FindAll([System.Windows.Automation.TreeScope]::Children, $owned) |
        Where-Object { $_.Current.ClassName -eq '#32770' } | Select-Object -First 1
    if ($dialog) {
        $items = $dialog.FindAll([System.Windows.Automation.TreeScope]::Descendants, [System.Windows.Automation.Condition]::TrueCondition)
        $edit = $items | Where-Object { $_.Current.AutomationId -eq '1001' } | Select-Object -First 1
        $id = if ($Filename -eq 'cancel') { '2' } else { '1' }
        $button = $items | Where-Object { $_.Current.AutomationId -eq $id } | Select-Object -First 1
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
throw 'Save As dialog unavailable'
