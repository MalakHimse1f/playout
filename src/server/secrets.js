// Reads one secret from the OS credential store: the macOS Keychain, Windows Credential Manager or the Secret Service
// on Linux. Playout reads a connection (the Mobbin token, PL-196) here and only here: it never goes into a prompt, a
// command line, a project file, a report or a log. The secret comes back on stdout of a child process and stays in memory.
import { execFile } from 'node:child_process';

const TIMEOUT_MS = 8000;

// Windows: CredRead through PowerShell. The target name goes in as an environment variable, never in the script text.
const WINDOWS = `
$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @"
using System; using System.Runtime.InteropServices;
public static class PlayoutCred {
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
  public struct CREDENTIAL { public int Flags; public int Type; public string TargetName; public string Comment;
    public long LastWritten; public int CredentialBlobSize; public IntPtr CredentialBlob; public int Persist;
    public int AttributeCount; public IntPtr Attributes; public string TargetAlias; public string UserName; }
  [DllImport("advapi32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
  public static extern bool CredRead(string target, int type, int flags, out IntPtr cred);
  [DllImport("advapi32.dll")] public static extern void CredFree(IntPtr cred);
  public static string Read(string target) {
    IntPtr p; if (!CredRead(target, 1, 0, out p)) return null;
    try { var c = (CREDENTIAL)Marshal.PtrToStructure(p, typeof(CREDENTIAL));
      return c.CredentialBlobSize > 0 ? Marshal.PtrToStringUni(c.CredentialBlob, c.CredentialBlobSize / 2) : null; }
    finally { CredFree(p); } } }
"@
$v = [PlayoutCred]::Read($env:PLAYOUT_SECRET_NAME)
if ($v) { [Console]::Out.Write($v) }
`;

function run(file, args, env) {
  return new Promise((resolve) => {
    execFile(file, args, { timeout: TIMEOUT_MS, windowsHide: true, env: { ...process.env, ...env }, maxBuffer: 64 * 1024 }, (error, stdout) => {
      resolve(error ? null : String(stdout).replace(/\r?\n$/, '') || null);
    });
  });
}

/** The secret stored under `name`, or null when there is none (or the store cannot be read). Never throws. */
export async function readSecret(name, { platform = process.platform } = {}) {
  if (platform === 'darwin') return run('security', ['find-generic-password', '-s', name, '-w']);
  if (platform === 'win32') return run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', WINDOWS], { PLAYOUT_SECRET_NAME: name });
  return run('secret-tool', ['lookup', 'service', name]);
}

/** Where the person stores it, in their words. */
export const storeName = (platform = process.platform) =>
  platform === 'darwin' ? 'Keychain' : platform === 'win32' ? 'Windows Credential Manager' : 'the system keyring';
