@echo off
setlocal
cd /d "%~dp0"

echo ==============================================
echo        Personal AI Companion - Windows
echo ==============================================

if not exist .env (
  copy .env.example .env >nul
  echo.
  echo A new .env file has been created.
  echo Add your OpenAI API key, app password, and session secret.
  echo Then run this file again.
  start notepad .env
  pause
  exit /b 1
)

findstr /C:"replace_with_your_openai_api_key" .env >nul
if not errorlevel 1 (
  echo Your .env file still contains the example API key placeholder.
  echo Edit .env, save your real settings, and run this file again.
  start notepad .env
  pause
  exit /b 1
)
findstr /C:"replace_with_a_long_private_password" .env >nul
if not errorlevel 1 (
  echo Set APP_PASSWORD in .env before starting the app.
  start notepad .env
  pause
  exit /b 1
)

findstr /C:"replace_with_a_long_random_secret" .env >nul
if not errorlevel 1 (
  echo Set SESSION_SECRET in .env before starting the app.
  start notepad .env
  pause
  exit /b 1
)

if not exist node_modules (
  echo Installing project dependencies...
  call npm install
  if errorlevel 1 (
    echo.
    echo Dependency installation failed. Check your internet connection and Node.js installation.
    pause
    exit /b 1
  )
)

for /f "tokens=1,* delims==" %%A in ('findstr /b "PORT=" .env') do set "APP_PORT=%%B"
if not defined APP_PORT set "APP_PORT=3000"
start "" powershell -NoProfile -Command "param($Port) Start-Sleep -Seconds 3; Start-Process ('http://127.0.0.1:' + $Port)" -Port %APP_PORT%
call npm start
pause
