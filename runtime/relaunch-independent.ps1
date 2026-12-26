param([string]$NodeBinary, [string]$Helper, [string]$Desktop, [int]$Port = 9333)
$ErrorActionPreference = 'Stop'
Add-Type @'
using System;
using System.ComponentModel;
using System.Runtime.InteropServices;
using System.Text;
public static class PolyCoveIndependent {
  [StructLayout(LayoutKind.Sequential, CharSet=CharSet.Unicode)]
  struct STARTUPINFO { public int cb; public string reserved, desktop, title; public int x,y,cx,cy,xc,yc,fill,flags; public short show,reserved2; public IntPtr reservedPtr,input,output,error; }
  [StructLayout(LayoutKind.Sequential)]
  struct PROCESS_INFORMATION { public IntPtr process,thread; public uint pid,tid; }
  [DllImport("kernel32.dll")] static extern IntPtr GetCurrentProcess();
  [DllImport("kernel32.dll", SetLastError=true)] static extern bool IsProcessInJob(IntPtr p,IntPtr job,out bool inside);
  [DllImport("kernel32.dll", CharSet=CharSet.Unicode, SetLastError=true)] static extern bool CreateProcessW(string app,StringBuilder command,IntPtr pa,IntPtr ta,bool inherit,uint flags,IntPtr env,string cwd,ref STARTUPINFO si,out PROCESS_INFORMATION pi);
  [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr handle);
  public static uint Start(string app,string command) {
    bool inside;
    if(!IsProcessInJob(GetCurrentProcess(),IntPtr.Zero,out inside)) throw new Win32Exception();
    var si=new STARTUPINFO(); si.cb=Marshal.SizeOf(si);
    PROCESS_INFORMATION pi;
    uint flags=0x00000008|0x00000200|(inside?0x01000000u:0u);
    if(!CreateProcessW(app,new StringBuilder(command),IntPtr.Zero,IntPtr.Zero,false,flags,IntPtr.Zero,null,ref si,out pi)) throw new Win32Exception();
    CloseHandle(pi.process); CloseHandle(pi.thread); return pi.pid;
  }
}
'@
foreach ($value in @($NodeBinary, $Helper, $Desktop)) {
  if (-not [IO.Path]::IsPathRooted($value) -or $value.Contains('"') -or -not (Test-Path -LiteralPath $value -PathType Leaf)) { throw 'Invalid relaunch path' }
}
$command = '"' + $NodeBinary + '" "' + $Helper + '" "' + $Desktop + '" ' + $Port + ' --independent'
$childId = [PolyCoveIndependent]::Start($NodeBinary, $command)
Write-Output "Independent relaunch helper started: $childId"
