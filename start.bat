@echo off
cd /d "%~dp0"
echo Starting motor-controler host at http://127.0.0.1:8080/ ...
start "motor-controler HTTP" /min cmd /c "python -m http.server 8080"
timeout /t 1 /nobreak >nul
start "" "http://127.0.0.1:8080/"
