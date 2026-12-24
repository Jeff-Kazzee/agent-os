# Run with PowerShell 7 on Windows, using a disposable local parent.
# All changes stay in a new owner-only test folder. Retain it for inspection.
param(
  [Parameter(Mandatory)][string]$Manager,
  [Parameter(Mandatory)][string]$Previous,
  [Parameter(Mandatory)][string]$Parent
)
$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $false
if (!$IsWindows) { throw 'Windows required' }
$node = (Get-Command node.exe -CommandType Application).Source
$Manager = (Get-Item -LiteralPath $Manager).FullName
$Previous = (Get-Item -LiteralPath $Previous).FullName
$Parent = (Get-Item -LiteralPath $Parent).FullName
$me = [Security.Principal.WindowsIdentity]::GetCurrent().User
function New-TestFolder([string]$Path, [string]$Inheritance) {
  if (Test-Path -LiteralPath $Path) { throw 'Refusing an existing test directory' }
  $acl = [Security.AccessControl.DirectorySecurity]::new()
  $acl.SetAccessRuleProtection($true,$false)
  $acl.AddAccessRule([Security.AccessControl.FileSystemAccessRule]::new(
    $me,'FullControl',$Inheritance,'None','Allow'))
  [IO.FileSystemAclExtensions]::Create([IO.DirectoryInfo]::new($Path),$acl)
}
$dir = Join-Path $Parent ('approval trial ' + [guid]::NewGuid())
New-TestFolder $dir 'ContainerInherit,ObjectInherit'
$target = Join-Path $dir "Workspace & user's data"
$core = Join-Path $target 'core'
$pointer = Join-Path $core 'active.json'
$foreign = Join-Path $core '.next-unrelated'
function Read-TestResult([string]$Program,[string]$Verb) {
  $result = & $node $Program $Verb $target
  if ($LASTEXITCODE) { throw "Unexpected failure in $Verb" }
  return ($result | ConvertFrom-Json)
}
function Confirm-Refusal([string]$Verb,[string]$Path,[string]$Reason) {
  $result = & $node $Manager $Verb $Path 2>&1 | Out-String
  if (!$LASTEXITCODE -or $result -notmatch $Reason) { throw "Unexpected $Verb result $result" }
}
function Confirm-LockedSwitch([string]$Verb) {
  $before = (Get-FileHash -LiteralPath $pointer).Hash
  $handle = [IO.File]::Open($pointer,'Open','Read','ReadWrite')
  try { Confirm-Refusal $Verb $target 'rename' }
  finally { $handle.Dispose() }
  if ((Get-FileHash -LiteralPath $pointer).Hash -ne $before) { throw 'Changed pointer' }
  $pending = @(Get-ChildItem -LiteralPath $core -Force -Filter '.next-*')
  if ($pending.Count -ne 1 -or $pending[0].FullName -ne $foreign -or
      [IO.File]::ReadAllText($foreign) -ne 'preserve') { throw 'Staging file mismatch' }
  if (Test-Path -LiteralPath (Join-Path $core 'updating')) { throw 'Stale lock' }
  Write-Output "PASS locked $Verb retained active version and unrelated file, no staging residue"
}
$restricted = Join-Path $dir 'no inheritance'
New-TestFolder $restricted 'None'
$bad = Join-Path $restricted 'product'
Confirm-Refusal 'install' $bad 'permissions refused \(inheritance\)'
if (Test-Path -LiteralPath $bad) { throw 'Created files before preflight' }
$plan = Read-TestResult $Manager 'preflight'
if (!$plan.ready -or (Test-Path -LiteralPath $target)) { throw 'Preflight wrote files' }
$old = Read-TestResult $Previous 'install'
if ($old.active -eq $plan.release) { throw 'Two distinct releases required' }
[IO.File]::WriteAllText($foreign,'preserve')
Confirm-LockedSwitch 'update'
$up = Read-TestResult $Manager 'update'
if ($up.active -ne $plan.release -or $up.previous -ne $old.active) { throw 'Upgrade failed' }
Confirm-LockedSwitch 'rollback'
$back = Read-TestResult $Manager 'rollback'
if ($back.active -ne $old.active -or $back.previous -ne $plan.release) { throw 'Rollback failed' }
# Narrow the ACL of one disposable runtime file. Do not change the parent or any real profile.
$file = Join-Path $core ('releases\' + $old.active + '\public\focus.js')
$acl = [Security.AccessControl.FileSecurity]::new()
$acl.SetAccessRuleProtection($true,$false)
$acl.AddAccessRule([Security.AccessControl.FileSystemAccessRule]::new($me,'Read','Allow'))
Set-Acl -LiteralPath $file -AclObject $acl
$descriptor = (Get-Acl -LiteralPath $file).Sddl
$before = (Get-FileHash -LiteralPath $pointer).Hash
foreach ($verb in 'preflight','update','rollback') {
  Confirm-Refusal $verb $target 'permissions refused \(access\)'
}
if ((Get-FileHash -LiteralPath $pointer).Hash -ne $before -or
   (Get-Acl -LiteralPath $file).Sddl -ne $descriptor -or
   (Test-Path -LiteralPath (Join-Path $core 'updating'))) { throw 'Unexpected write on refusal' }
Write-Output 'PASS read-only preflight, inheritance and runtime ACL drift, upgrade and rollback'
