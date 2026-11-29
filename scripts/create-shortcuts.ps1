param(
  [string]$ExePath = "C:\Users\marco\task-hub\release\win-unpacked\TaskHub.exe",
  [string]$IconPath = "C:\Users\marco\task-hub\assets\icon.ico",
  [string]$AppUserModelId = "com.marco.taskhub"
)

$ErrorActionPreference = "Stop"

if (-not (Test-Path $ExePath)) {
  throw "Executavel nao encontrado em: $ExePath"
}

$desktopDir = [Environment]::GetFolderPath("Desktop")
$startMenuDir = Join-Path ([Environment]::GetFolderPath("Programs")) "TaskHub"
New-Item -ItemType Directory -Force -Path $startMenuDir | Out-Null

$targets = @(
  (Join-Path $desktopDir "TaskHub.lnk"),
  (Join-Path $startMenuDir "TaskHub.lnk")
)

$wsh = New-Object -ComObject WScript.Shell
foreach ($lnkPath in $targets) {
  $sc = $wsh.CreateShortcut($lnkPath)
  $sc.TargetPath = $ExePath
  $sc.WorkingDirectory = Split-Path $ExePath -Parent
  $sc.IconLocation = "$IconPath,0"
  $sc.Description = "TaskHub - Tarefas, Projetos e Agenda"
  $sc.Save()
}

# Define System.AppUserModel.ID no atalho do Menu Iniciar para notificacoes nativas do Windows 11
Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;

[ComImport, Guid("00021401-0000-0000-C000-000000000046")]
public class ShellLinkCom {}

[ComImport, InterfaceType(ComInterfaceType.InterfaceIsIUnknown), Guid("0000010b-0000-0000-C000-000000000046")]
public interface IPersistFile {
  void GetClassID(out Guid pClassID);
  [PreserveSig] int IsDirty();
  void Load([MarshalAs(UnmanagedType.LPWStr)] string pszFileName, uint dwMode);
  void Save([MarshalAs(UnmanagedType.LPWStr)] string pszFileName, [MarshalAs(UnmanagedType.Bool)] bool fRemember);
  void SaveCompleted([MarshalAs(UnmanagedType.LPWStr)] string pszFileName);
  void GetCurFile([MarshalAs(UnmanagedType.LPWStr)] out string ppszFileName);
}

[StructLayout(LayoutKind.Sequential, Pack = 4)]
public struct PROPERTYKEY {
  public Guid fmtid;
  public uint pid;
}

[StructLayout(LayoutKind.Explicit)]
public struct PROPVARIANT {
  [FieldOffset(0)] public ushort vt;
  [FieldOffset(8)] public IntPtr pwszVal;
}

[ComImport, InterfaceType(ComInterfaceType.InterfaceIsIUnknown), Guid("886D8EEB-8CF2-4446-8D02-CDBA1DBDCF99")]
public interface IPropertyStore {
  void GetCount(out uint cProps);
  void GetAt(uint iProp, out PROPERTYKEY pkey);
  void GetValue(ref PROPERTYKEY key, out PROPVARIANT pv);
  void SetValue(ref PROPERTYKEY key, ref PROPVARIANT pv);
  void Commit();
}

public static class ShortcutAppId {
  [DllImport("ole32.dll")]
  private static extern int PropVariantClear(ref PROPVARIANT pvar);

  public static void SetAppUserModelId(string shortcutPath, string appId) {
    var link = new ShellLinkCom();
    var pf = (IPersistFile)link;
    pf.Load(shortcutPath, 2); // STGM_READWRITE
    var store = (IPropertyStore)link;
    var key = new PROPERTYKEY {
      fmtid = new Guid("9F4C2855-9F79-4B39-A8D0-E1D42DE1D5F3"),
      pid = 5
    };
    var pv = new PROPVARIANT {
      vt = 31, // VT_LPWSTR
      pwszVal = Marshal.StringToCoTaskMemUni(appId)
    };
    try {
      store.SetValue(ref key, ref pv);
      store.Commit();
      pf.Save(shortcutPath, true);
    } finally {
      PropVariantClear(ref pv);
    }
  }
}
"@

foreach ($lnkPath in $targets) {
  [ShortcutAppId]::SetAppUserModelId($lnkPath, $AppUserModelId)
  Write-Output "Atalho criado e registrado: $lnkPath"
}
