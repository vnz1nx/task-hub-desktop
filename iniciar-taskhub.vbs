Set WshShell = CreateObject("WScript.Shell")
WshShell.CurrentDirectory = "C:\Users\marco\task-hub"
WshShell.Run """C:\Users\marco\task-hub\node_modules\electron\dist\electron.exe"" .", 0, False
