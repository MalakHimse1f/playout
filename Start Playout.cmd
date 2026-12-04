@echo off
setlocal
where node >nul 2>&1
if errorlevel 1 (
  echo Playout needs Node.js 22 or later. Install it from https://nodejs.org then reopen this launcher.
  pause
  exit /b 1
)
node -e "process.exit(Number(process.versions.node.split('.')[0]) >= 22 ? 0 : 1)"
if errorlevel 1 (
  echo This launcher found an older version of Node.js. Install Node.js 22 or later and try again.
  pause
  exit /b 1
)
pushd "%~dp0" || exit /b 1
node bin\playout.js serve --open %*
set "PLAYOUT_EXIT=%ERRORLEVEL%"
popd
if not "%PLAYOUT_EXIT%"=="0" pause
exit /b %PLAYOUT_EXIT%
