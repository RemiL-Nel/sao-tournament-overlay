@echo off
chcp 65001 >nul
title SAO Tournament Overlay (reseau local)
cd /d "%~dp0"
where node >nul 2>nul || (echo Node.js est introuvable. Installe-le depuis https://nodejs.org puis relance. & pause & exit /b 1)
echo Le panneau sera accessible depuis ton telephone / ta tablette (meme Wi-Fi).
echo Si Windows demande l'autorisation du pare-feu, accepte pour les reseaux prives.
node server.js --lan
pause
