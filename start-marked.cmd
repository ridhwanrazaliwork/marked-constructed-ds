@echo off
title Marked
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0run-marked.ps1" %*
if errorlevel 1 pause
