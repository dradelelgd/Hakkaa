@echo off
setlocal EnableDelayedExpansion
cd /d "%~dp0"
title Hakkaa - Build
echo ============================================
echo   Hakkaa build  (Windows EXE + Android APK)
echo ============================================
if not exist out mkdir out

rem ---- read version from web\app.js ----
for /f tokens^=2^ delims^=^" %%v in ('findstr /c:"const VERSION" web\app.js') do set VER=%%v
if "%VER%"=="" set VER=1
echo Version: %VER%
echo.

rem ---- copy shared UI into both projects ----
if exist windows\web rmdir /s /q windows\web
xcopy /e /i /q /y web windows\web >nul
if not exist android\app\src\main\assets mkdir android\app\src\main\assets
xcopy /e /i /q /y web android\app\src\main\assets >nul

rem ================= Windows EXE (needs Go) =================
echo [1/2] Building Windows EXE...
where go >nul 2>nul
if errorlevel 1 (
  if exist "C:\Program Files\Go\bin\go.exe" set "PATH=C:\Program Files\Go\bin;%PATH%"
)
where go >nul 2>nul
if errorlevel 1 (
  echo   Go is not installed - skipping EXE.
  echo   Install it once from https://go.dev/dl/  then run build.bat again.
) else (
  pushd windows
  set GOOS=windows
  set GOARCH=amd64
  go build -ldflags "-H=windowsgui -s -w" -o "..\out\Hakkaa-v%VER%.exe" .
  if errorlevel 1 (echo   EXE build FAILED.) else (echo   OK: out\Hakkaa-v%VER%.exe)
  popd
)
echo.

rem ================= Android APK (needs JDK 17+ and Android SDK) =================
echo [2/2] Building Android APK...
set "SDK=%ANDROID_HOME%"
if "%SDK%"=="" set "SDK=%ANDROID_SDK_ROOT%"
if "%SDK%"=="" if exist "%LOCALAPPDATA%\Android\Sdk" set "SDK=%LOCALAPPDATA%\Android\Sdk"
if "%SDK%"=="" if exist "C:\Program Files (x86)\Android\android-sdk" set "SDK=C:\Program Files (x86)\Android\android-sdk"
if "%SDK%"=="" (
  echo   Android SDK not found - skipping APK.
  goto done
)
if "%JAVA_HOME%"=="" (
  for /d %%j in ("C:\Program Files\Microsoft\jdk-*" "C:\Program Files\Eclipse Adoptium\jdk-*" "C:\Program Files\Java\jdk-*" "C:\Program Files\Android\Android Studio\jbr") do if exist "%%~j\bin\java.exe" set "JAVA_HOME=%%~j"
)
if "%JAVA_HOME%"=="" (
  echo   Java JDK not found - skipping APK.
  goto done
)
echo   SDK : %SDK%
echo   JDK : %JAVA_HOME%
rem Gradle/Java can't handle non-English folder names (e.g. Arabic),
rem so the Android project is built from a temp folder with a plain path.
set "BT=%TEMP%\HakkaaBuild"
echo   Build folder: %BT%
robocopy android "%BT%" /MIR /XD build .gradle /NFL /NDL /NJH /NJS /NP >nul
set "P=%SDK:\=\\%"
set "P=!P::=\:!"
> "%BT%\local.properties" echo sdk.dir=!P!
set "OUTDIR=%CD%\out"
pushd "%BT%"
call gradlew.bat assembleRelease
if errorlevel 1 (
  echo   APK build FAILED.
) else (
  copy /y app\build\outputs\apk\release\app-release.apk "%OUTDIR%\Hakkaa-v%VER%.apk" >nul
  echo   OK: out\Hakkaa-v%VER%.apk
)
popd

:done
echo.
echo Done. Files are in the "out" folder.
pause
