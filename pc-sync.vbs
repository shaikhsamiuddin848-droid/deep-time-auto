' Deep Time Auto: PC sync, started every 30 min by the Windows task "Deep Time Sync" (hidden, no window).
' Runs `node projects/deep-time-auto/cloud.mjs sync`: engine update + voice / AI renders on the PC while the
' AI33_API_KEY / KAGGLE_* repo secrets are missing. Log: projects\deep-time-auto\cloud\sync.log (appended, restarted past 2 MB).
Set fso = CreateObject("Scripting.FileSystemObject")
auto = fso.GetParentFolderName(WScript.ScriptFullName)
root = fso.GetParentFolderName(fso.GetParentFolderName(auto))
logf = auto & "\cloud\sync.log"
' keep the log small: start a new one past 2 MB
If fso.FileExists(logf) Then
  If fso.GetFile(logf).Size > 2000000 Then fso.DeleteFile logf
End If
cmd = "cmd /c cd /d """ & root & """ && echo ===== %date% %time% >> """ & logf & """ && node projects\deep-time-auto\cloud.mjs sync >> """ & logf & """ 2>&1"
CreateObject("WScript.Shell").Run cmd, 0, True
