@echo off
rem One-click start for the Advanced AI models chat page (http://localhost:7860).
rem Options: -CreateShortcut  -SignIn  -Stop  -Rebuild  -NoBrowser  -MemoryGB N  -Cpus N  -PowerMode BestPerformance
rem          (see tools\start-ai.ps1)
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0tools\start-ai.ps1" %*
if errorlevel 1 pause
