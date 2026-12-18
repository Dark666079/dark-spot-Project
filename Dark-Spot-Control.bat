@echo off
setlocal EnableExtensions
cd /d "%~dp0"
title Dark Spot Server Control

echo ========================================
echo       DARK SPOT - SERVER CONTROL
echo ========================================
echo.

where node >nul 2>nul
if errorlevel 1 (
  echo Node.js is not installed or is not in PATH.
  echo Install Node.js 22 or newer, then run this file again.
  pause
  exit /b 1
)

for /f "tokens=1 delims=." %%V in ('node -p "process.versions.node"') do set "NODE_MAJOR=%%V"
if not defined NODE_MAJOR (
  echo Could not detect the Node.js version.
  pause
  exit /b 1
)
if %NODE_MAJOR% LSS 22 (
  echo Node.js 22 or newer is required. Detected:
  node --version
  pause
  exit /b 1
)

if not exist ".env" (
  echo Creating private local settings...
  node -e "const c=require('crypto'),f=require('fs');f.writeFileSync('.env','SESSION_SECRET='+c.randomBytes(48).toString('hex')+'\r\nOWNER_SETUP_TOKEN='+c.randomBytes(48).toString('hex')+'\r\n',{flag:'wx'});"
  if errorlevel 1 (
    echo Could not create .env. Check folder permissions.
    pause
    exit /b 1
  )
  echo Private settings created. Keep .env secret and never upload it.
)

if not exist "OWNER-SETUP-KEY.txt" (
  node -e "const f=require('fs'),s=f.readFileSync('.env','utf8'),m=s.match(/^OWNER_SETUP_TOKEN=(.+)$/m);if(!m)process.exit(1);f.writeFileSync('OWNER-SETUP-KEY.txt',m[1].trim()+'\r\n',{flag:'wx'});"
  if errorlevel 1 (
    echo Could not prepare the first-owner setup key.
    pause
    exit /b 1
  )
  echo First-owner key saved to OWNER-SETUP-KEY.txt. Keep it private.
)

node -e "for(const p of ['express','express-session','socket.io','bcryptjs','helmet','express-rate-limit','better-sqlite3'])require.resolve(p)" >nul 2>nul
if errorlevel 1 (
  echo Installing missing project packages. Please wait...
  call npm install --no-audit --no-fund
  if errorlevel 1 (
    echo Package installation failed.
    pause
    exit /b 1
  )
)

echo Checking project files...
call npm run check
if errorlevel 1 (
  echo.
  echo A project syntax check failed. The server was not started.
  pause
  exit /b 1
)

echo.
echo Starting the local control panel...
start "Dark Spot Control" cmd /k "cd /d ""%~dp0"" && node launcher\launcher.js"
powershell -NoProfile -ExecutionPolicy Bypass -Command "$deadline=(Get-Date).AddSeconds(20); $ready=$false; while((Get-Date) -lt $deadline){ try { $client=[System.Net.Sockets.TcpClient]::new(); $client.Connect('127.0.0.1',4317); $client.Close(); $ready=$true; break } catch { Start-Sleep -Milliseconds 300 } }; if($ready){ Start-Process 'http://127.0.0.1:4317' } else { Write-Host 'Launcher did not start. Check the Dark Spot Control window for the error.'; exit 1 }"
if errorlevel 1 pause
