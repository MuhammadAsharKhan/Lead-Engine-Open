@echo off
setlocal
title Lead Engine
cd /d "%~dp0"

echo ==========================================
echo   Lead Engine - starting API + dashboard
echo ==========================================
echo.

where node >nul 2>&1
if errorlevel 1 (
  echo [x] Node.js was not found on PATH. Install Node 24 from https://nodejs.org and try again.
  pause
  exit /b 1
)

if not exist ".env" (
    echo [x] .env is missing. Copy .env.example to .env and fill in MONGODB_URI,
  echo     FIREBASE_PROJECT_ID and SCRAPER_USER_AGENT first. Also copy the VITE_FIREBASE_*
  echo     block into web/.env for the dashboard.
  pause
  exit /b 1
)

if not exist "node_modules" (
  echo [*] Installing dependencies - this runs once.
  call npm install
  if errorlevel 1 (
    echo [x] npm install failed. Fix the error above and run this file again.
    pause
    exit /b 1
  )
)

powershell -NoProfile -Command "try { $r=Invoke-WebRequest -UseBasicParsing 'http://localhost:5173' -TimeoutSec 2; if($r.StatusCode -eq 200){ exit 0 } } catch {}; exit 1"
if not errorlevel 1 (
  echo [*] Lead Engine is already running. Opening the dashboard...
  start "" "http://localhost:5173"
  ping -n 4 127.0.0.1 >nul
  exit /b 0
)

echo [*] Starting the API and dashboard in a new window...
start "Lead Engine servers" cmd /k npm run dev

echo [*] Waiting for the dashboard on http://localhost:5173 ...
powershell -NoProfile -ExecutionPolicy Bypass -Command "$ok=$false; for($i=0; $i -lt 60; $i++){ try { $r=Invoke-WebRequest -UseBasicParsing 'http://localhost:5173' -TimeoutSec 2; if($r.StatusCode -eq 200){ $ok=$true; break } } catch {} ; Start-Sleep -Seconds 2 }; if($ok){ exit 0 } else { exit 1 }"
if errorlevel 1 (
  echo [!] The dashboard did not answer yet. Check the "Lead Engine servers" window for errors.
  echo     If MongoDB is not running, the API will stop; start MongoDB and run this file again.
) else (
  start "" "http://localhost:5173"
)

powershell -NoProfile -Command "try { $r = Invoke-WebRequest -UseBasicParsing 'http://localhost:4000/api/health' -TimeoutSec 5; Write-Host '[ok] API health:' $r.StatusCode $r.Content } catch { Write-Host '[!] API is not healthy - check MongoDB and the servers window.' }"

echo.
echo Dashboard: http://localhost:5173
echo API:       http://localhost:4000/api/health
echo Close the "Lead Engine servers" window to stop everything.
echo.
exit /b 0
