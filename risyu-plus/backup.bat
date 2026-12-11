@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo Risyu+ バックアップ
call npm run backup
echo.
pause
