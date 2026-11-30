@echo off
REM AxonDesk one-click build -> AxonDesk.exe (Nuitka, onefile, no console window optional)
setlocal

if not exist venv (
    python -m venv venv
)
call venv\Scripts\activate.bat

pip install -r requirements.txt nuitka ordered-set zstandard

python -m nuitka ^
    --onefile ^
    --assume-yes-for-downloads ^
    --windows-console-mode=disable ^
    --include-package=psutil ^
    --include-package=websockets ^
    --output-filename=AxonDesk.exe ^
    agent.py

endlocal
