@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo Risyu+ 復元（空のDBにだけ戻せます）
set /p FILE=バックアップファイルをこの窓にドラッグして、Enterを押してください: 
call npm run restore -- --file "%FILE:"=%" --production
echo.
pause
