# Run in ordinary PowerShell 7. No package installation, network or administrator rights.
[CmdletBinding()]
param([switch]$LiveHome,[switch]$CheckOnly)
$ErrorActionPreference = 'Stop'
if (!$IsWindows -or $PSVersionTable.PSVersion.Major -lt 7) { throw 'Use PowerShell 7 on Windows.' }
$me = [Security.Principal.WindowsIdentity]::GetCurrent()
if ([Security.Principal.WindowsPrincipal]::new($me).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
  throw 'Use a normal user session.'
}
$node = (Get-Command node.exe -CommandType Application).Source
& $node -e "const [a,b]=process.versions.node.split('.').map(Number);if(a<22||a===22&&b<13)process.exit(1);require('node:sqlite')"
if ($LASTEXITCODE) { throw 'Node.js 22.13 or newer with SQLite is required.' }
$browser = @("$env:ProgramFiles\Google\Chrome\Application\chrome.exe",
  "$env:ProgramFiles\Microsoft\Edge\Application\msedge.exe",
  "$([Environment]::GetFolderPath('ProgramFilesX86'))\Microsoft\Edge\Application\msedge.exe",
  "$([Environment]::GetFolderPath('ProgramFilesX86'))\Google\Chrome\Application\chrome.exe")
if (!($browser | Where-Object { Test-Path -LiteralPath $_ -PathType Leaf })) { throw 'Chrome or Edge is required.' }
$source = Split-Path -Parent $PSScriptRoot
$version = (Get-Content -Raw -LiteralPath (Join-Path $source 'package.json') | ConvertFrom-Json).version
if ($version -notmatch '^\d+\.\d+\.\d+$') { throw 'Unexpected version' }
$parent = Join-Path $env:LOCALAPPDATA 'Agent OS Desktop'
$target = Join-Path $parent 'Workspace'
$manager = Join-Path $parent "agent-os-$version.mjs"
$shortcutName = if ($LiveHome) { 'Agent OS Desktop - Home.lnk' } else { 'Agent OS Desktop.lnk' }
$linkPath = Join-Path ([Environment]::GetFolderPath('Programs')) $shortcutName
if ($CheckOnly) {
  & $node --check (Join-Path $source 'tools/build.mjs')
  if ($LASTEXITCODE) { throw 'Invalid build script.' }
  Write-Output "Desktop prerequisites found for $version. No installation changes made."
  return
}
if ((Test-Path -LiteralPath $parent) -or (Test-Path -LiteralPath $linkPath)) {
  throw 'Existing installation or shortcut found. See README.md for updates or Recover a partial first desktop install.'
}
$acl = [Security.AccessControl.DirectorySecurity]::new()
$acl.SetAccessRuleProtection($true,$false)
$acl.AddAccessRule([Security.AccessControl.FileSystemAccessRule]::new(
  $me.User,'FullControl','ContainerInherit,ObjectInherit','None','Allow'))
[IO.FileSystemAclExtensions]::Create([IO.DirectoryInfo]::new($parent),$acl)
& $node (Join-Path $source 'tools/build.mjs') $manager
if ($LASTEXITCODE) { throw 'Build failed.' }
foreach ($verb in 'preflight','install','preflight') {
  & $node $manager $verb $target
  if ($LASTEXITCODE) { throw "Failed $verb. Stop and inspect $parent." }
}
$shortcut = (New-Object -ComObject WScript.Shell).CreateShortcut($linkPath)
$shortcut.TargetPath = $node
$shortcut.Arguments = '"' + $manager + '" desktop "' + $target + '"'
if ($LiveHome) { $shortcut.Arguments += ' --live' }
$shortcut.WorkingDirectory = $parent
$shortcut.WindowStyle = 7
$shortcut.Description = 'Agent OS desktop workspace'
$shortcut.Save()
Write-Output "Installed $linkPath"
