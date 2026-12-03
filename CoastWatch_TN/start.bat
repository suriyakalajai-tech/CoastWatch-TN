@echo off
setlocal
cd /d "%~dp0"

echo ================================================
echo   CoastWatch TN - Academic Demonstration
echo ================================================
echo.

where py >nul 2>nul
if %errorlevel%==0 (
    py -3 --version
    if errorlevel 1 goto use_python
    py -3 server.py
    goto finished
)

:use_python
where python >nul 2>nul
if %errorlevel%==0 (
    python --version
    if errorlevel 1 goto no_python
    python server.py
    goto finished
)

:no_python
echo ERROR: Python 3.10 or newer was not found.
echo Install Python from https://www.python.org/downloads/
echo During installation, enable "Add Python to PATH".
pause
exit /b 1

:finished
echo.
echo CoastWatch TN server stopped.
pause
endlocal
