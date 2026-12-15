# SPDX-License-Identifier: AGPL-3.0-only
# Only new, empty files below the diagnostic's private working directory.
# Compare Windows defaults with an explicit user owner and a private DACL.
using namespace System.Security.AccessControl
using namespace System.Security.Principal
$ErrorActionPreference = 'Stop'
if ($PWD.Provider.Name -ne 'FileSystem' -or
    (Split-Path -Leaf $PWD.Path) -notmatch '^json-quality-rewrite-[a-zA-Z0-9]{6}$') {
    throw 'Expected an isolated rewrite diagnostic directory.'
}
$identity = [WindowsIdentity]::GetCurrent()
$user = $identity.User
$admins = [SecurityIdentifier]::new([WellKnownSidType]::BuiltinAdministratorsSid, $null)
$volume = Get-Volume -FilePath $PWD.Path -ErrorAction Stop
function Read-ScratchAccess([IO.FileInfo] $File) {
    $binary = [IO.FileSystemAclExtensions]::GetAccessControl($File).GetSecurityDescriptorBinaryForm()
    return [RawSecurityDescriptor]::new($binary, 0)
}

function Get-RuleBytes([RawAcl] $Rules) {
    $bytes = [byte[]]::new($Rules.BinaryLength)
    $Rules.GetBinaryForm($bytes, 0)
    return [Convert]::ToBase64String($bytes)
}

function Measure-RewriteFixture([string] $case) {
    $file = [IO.FileInfo]::new((Join-Path $PWD.Path "$case/source.json"))
    if ($case -eq 'reapplied') {
        [IO.File]::Open($file.FullName, 'CreateNew').Dispose()
    } elseif ($case -eq 'owner') {
        # Preserve default inheritance. An otherwise empty FileSecurity
        # descriptor can create a protected file with no access rules.
        [IO.File]::Open($file.FullName, 'CreateNew').Dispose()
        $security = [IO.FileSystemAclExtensions]::GetAccessControl($file, [AccessControlSections]::Owner)
        $security.SetOwner($user)
        [IO.FileSystemAclExtensions]::SetAccessControl($file, $security)
    } elseif ($case -in 'protected', 'private', 'private-reapplied') {
        $security = [FileSecurity]::new()
        if ($case -ne 'protected') { $security.SetOwner($user) }
        $security.SetAccessRuleProtection($true, $false)
        $security.AddAccessRule([FileSystemAccessRule]::new($user, 'FullControl', 'Allow'))
        [IO.FileSystemAclExtensions]::Create(
            $file, 'CreateNew', 'FullControl', 'None', 4096, 'None', $security
        ).Dispose()
    }
    # For the two extra controls, ask Windows to reapply the file's own
    # rules, then compare the individual fields used by the native writer.
    $before = Read-ScratchAccess $file
    if ($case -in 'reapplied', 'private-reapplied') {
        $security = [FileSecurity]::new()
        $security.SetSecurityDescriptorBinaryForm(
            [IO.FileSystemAclExtensions]::GetAccessControl($file).GetSecurityDescriptorBinaryForm(),
            [AccessControlSections]::Access)
        [IO.FileSystemAclExtensions]::SetAccessControl($file, $security)
    }
    $after = Read-ScratchAccess $file
    $acl = [IO.FileSystemAclExtensions]::GetAccessControl($file)
    $owner = $acl.GetOwner([SecurityIdentifier])
    $rules = $acl.GetAccessRules($true, $true, [SecurityIdentifier])
    [ordered]@{
        name = $case
        autoBefore = $before.ControlFlags.HasFlag([ControlFlags]::DiscretionaryAclAutoInherited)
        autoAfter = $after.ControlFlags.HasFlag([ControlFlags]::DiscretionaryAclAutoInherited)
        sameOwner = $before.Owner.Equals($after.Owner)
        sameGroup = $before.Group.Equals($after.Group)
        sameRules = (Get-RuleBytes $before.DiscretionaryAcl) -ceq (Get-RuleBytes $after.DiscretionaryAcl)
        sameProtection = $before.ControlFlags.HasFlag([ControlFlags]::DiscretionaryAclProtected) -eq $acl.AreAccessRulesProtected
        userOwned = $owner.Equals($user)
        adminOwned = $owner.Equals($admins)
        protected = $acl.AreAccessRulesProtected
        inherited = @($rules | Where-Object IsInherited).Count -gt 0
        userOnly = ($rules.Count -eq 1 -and $rules[0].IdentityReference.Equals($user) -and
            $rules[0].AccessControlType -eq 'Allow' -and $rules[0].FileSystemRights -eq 'FullControl')
    }
}
$rows = foreach ($case in 'ordinary', 'owner', 'protected', 'private', 'reapplied', 'private-reapplied') {
    try {
        Measure-RewriteFixture $case
    } catch {
        # A host may permit normal creation but refuse explicit ownership.
        [ordered]@{ name = $case; outcome = 'incomplete' }
    }
}
# Account names, SIDs, ACL entries, paths and volume identifiers stay private.
[ordered]@{
    ntfs = $volume.FileSystemType -eq 'NTFS'
    administrator = [WindowsPrincipal]::new($identity).IsInRole($admins)
    defaultOwnerIsUser = $identity.Owner.Equals($user)
    defaultOwnerIsAdmins = $identity.Owner.Equals($admins)
    sameVolumeAsCheckout = $volume.UniqueId -eq (Get-Volume -FilePath $PSScriptRoot -ErrorAction Stop).UniqueId
    files = $rows
} | ConvertTo-Json -Compress
