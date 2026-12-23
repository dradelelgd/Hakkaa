Hakkaa - build
==============
Double-click build.bat. It builds:
  out\Hakkaa-vX.exe  (needs Go:  https://go.dev/dl/)
  out\Hakkaa-vX.apk  (needs Android SDK + JDK 17, e.g. from Visual Studio/MAUI or Android Studio)
The version number comes from VERSION at the top of web\app.js.
The first APK build downloads Gradle once (needs internet).
Keep android\hakkaa.jks - it signs the APK so updates install over the old version.
