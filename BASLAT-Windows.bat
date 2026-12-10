@echo off
cd /d "%~dp0"
echo BILFEN Duvar baslatiliyor... Bu pencereyi KAPATMAYIN.
where py >nul 2>nul && (set PY=py) || (set PY=python)
start "" http://localhost:8080/modules/01-yuz-ifadesi/
%PY% -m http.server 8080
pause
