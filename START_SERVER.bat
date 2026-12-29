@echo off
title SafeBrowser - DHIC Reading Hub Proctor Server
color 0B
cls

echo ===============================================================================
echo                DHIC READING HUB - CENTRAL COMPUTING FACILITY
echo                  SafeBrowser Remote Viewing ^& AI Proctor Server
echo ===============================================================================
echo.

:: Check Node.js
where node >nul 2>nul
if %errorlevel% neq 0 (
    color 0C
    echo [ERROR] Node.js is not installed or not in your PATH!
    echo Please install Node.js from: https://nodejs.org/
    echo.
    pause
    exit /b 1
)

:: Display Local Network IP addresses for Tablet Configuration
echo [NETWORK] Scanning local IP addresses for tablet connection...
for /f "tokens=2 delims=:" %%a in ('ipconfig ^| findstr /c:"IPv4 Address"') do (
    set "IP=%%a"
    call echo    ^> Local Network IP: %%IP: =%%
)
echo.
echo [PORT] Server listening on port: 38840
echo [DASHBOARD] http://localhost:38840
echo [TABLET WS] ws://^<YOUR-LAN-IP^>:38840/ws
echo [TABLET APK] http://^<YOUR-LAN-IP^>:38840/download/SafeBrowser.apk
echo.
echo ===============================================================================
echo Starting SafeBrowser Node.js Server... (Press Ctrl+C to stop)
echo ===============================================================================
echo.

cd /d "%~dp0server"
node server.js

if %errorlevel% neq 0 (
    echo.
    echo [WARNING] Server stopped with error code %errorlevel%.
    pause
)
