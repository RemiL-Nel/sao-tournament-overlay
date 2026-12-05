@echo off
chcp 65001 >nul
title SAO Tournament Overlay
cd /d "%~dp0"
where node >nul 2>nul || (echo Node.js est introuvable. Installe-le depuis https://nodejs.org puis relance. & pause & exit /b 1)
start "" "http://localhost:7700/control.html"
node server.js %*
pause
