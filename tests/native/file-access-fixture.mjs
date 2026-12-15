// SPDX-License-Identifier: AGPL-3.0-only
import { execFileSync } from "node:child_process";
import { join } from "node:path";

// Use the host's security APIs as the oracle, independently of the addon.
function windowsFileAccess(path, protect = false) {
  const inspect = [
    "$ErrorActionPreference = 'Stop'",
    "$file = [IO.FileInfo]::new($env:JSON_QUALITY_TEST_FILE)",
    "$sections = [Security.AccessControl.AccessControlSections]'Owner, Group, Access'",
    "$acl = $file.GetAccessControl($sections)",
    ...(protect
      ? [
          "$acl.SetAccessRuleProtection($true, $true)",
          "$file.SetAccessControl($acl)",
          "$acl = $file.GetAccessControl($sections)",
        ]
      : []),
    "$acl.GetSecurityDescriptorSddlForm($sections)",
  ];
  return execFileSync(
    join(
      process.env.SystemRoot,
      "System32",
      "WindowsPowerShell",
      "v1.0",
      "powershell.exe",
    ),
    ["-NoProfile", "-NonInteractive", "-Command", inspect.join("\n")],
    {
      env: { ...process.env, JSON_QUALITY_TEST_FILE: path },
      encoding: "utf8",
      windowsHide: true,
      timeout: 30000,
    },
  ).trim();
}

function linuxFileAccess(path, set = false, kind = "access") {
  // A normal POSIX ACL with one named user and an explicit mask.
  const program = [
    "import os, struct, sys",
    "path = sys.argv[1]",
    "kind = sys.argv[2]",
    "name = 'system.posix_acl_' + kind",
    ...(set
      ? [
          "named = os.getuid() + (2 if kind == 'default' else 1)",
          "entries = [(1, 6, 0xffffffff), (2, 4, named), (4, 0, 0xffffffff), (16, 4, 0xffffffff), (32, 0, 0xffffffff)]",
          "os.setxattr(path, name, struct.pack('<I', 2) + b''.join(struct.pack('<HHI', *entry) for entry in entries))",
        ]
      : []),
    "print(os.getxattr(path, name).hex())",
  ];
  return execFileSync(
    "python3",
    ["-I", "-B", "-c", program.join("\n"), path, kind],
    { encoding: "utf8", timeout: 30000 },
  ).trim();
}

export const fileAccess =
  process.platform === "win32" ? windowsFileAccess : linuxFileAccess;
