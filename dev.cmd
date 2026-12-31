@echo off
rem Runs Django management commands inside the project virtualenv.
rem Usage:  dev                 (starts the dev server)
rem         dev check
rem         dev migrate
rem         dev seed_judge
rem         dev test
rem         dev shell
setlocal
cd /d "%~dp0"

set "PY=.venv\Scripts\python.exe"

if not exist "%PY%" (
  echo [dev] Virtual environment missing. Set it up first:
  echo     py -m venv .venv
  echo     .venv\Scripts\python -m pip install -r requirements.txt
  exit /b 1
)

if "%~1"=="" (
  call npm run build
  if errorlevel 1 exit /b 1
  "%PY%" scripts\build_locales.py
  if errorlevel 1 exit /b 1
  "%PY%" manage.py runserver
) else (
  if not exist "static\js\app.js" (
    echo [dev] Frontend bundle missing, building it now...
    call npm run build
    if errorlevel 1 exit /b 1
  )
  "%PY%" manage.py %*
)
