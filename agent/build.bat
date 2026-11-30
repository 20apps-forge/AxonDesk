@echo off
REM AxonDesk Desktop Agent — One-Click Nuitka Standalone Build (dist\AxonDesk.exe)
setlocal

cd /d "%~dp0"

if not exist venv (
    python -m venv venv
)
call venv\Scripts\activate.bat

python -m pip install --upgrade pip
pip install -r requirements.txt nuitka ordered-set zstandard

python -m nuitka ^
    --onefile ^
    --assume-yes-for-downloads ^
    --windows-console-mode=disable ^
    --include-package=websockets ^
    --include-package=psutil ^
    --include-package=pystray ^
    --include-package=PIL ^
    --output-dir=dist ^
    --output-filename=AxonDesk.exe ^
    agent.py

if errorlevel 1 (
    echo Build failed with exit code %errorlevel%.
    exit /b %errorlevel%
)

echo Built standalone executable: %~dp0dist\AxonDesk.exe
endlocal
