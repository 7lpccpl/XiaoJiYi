$ErrorActionPreference = 'Stop'

$projectRoot = (Resolve-Path "$PSScriptRoot\..").Path
$javaHome = "$projectRoot\.tools\jdk21"
if (-not (Test-Path "$javaHome\bin\java.exe")) {
  throw "Project JDK 21 not found: $javaHome"
}

$sdkRoot = $env:ANDROID_SDK_ROOT
if (-not $sdkRoot) {
  $sdkRoot = "$env:LOCALAPPDATA\Android\Sdk"
}
if (-not (Test-Path "$sdkRoot\platform-tools\adb.exe")) {
  throw "Android SDK not found: $sdkRoot"
}

$localPnpm = "$projectRoot\node_modules\.bin\pnpm.cmd"
$externalPnpm = 'D:\environment\Alice\tools\node_modules\.bin\pnpm.cmd'
if (Test-Path $localPnpm) {
  $pnpm = $localPnpm
} elseif (Test-Path $externalPnpm) {
  $pnpm = $externalPnpm
} else {
  throw 'pnpm.cmd not found.'
}

$env:JAVA_HOME = $javaHome
$env:ANDROID_SDK_ROOT = $sdkRoot
$env:ANDROID_HOME = $sdkRoot
$env:Path = "$javaHome\bin;$sdkRoot\platform-tools;$sdkRoot\cmdline-tools\latest\bin;$env:Path"

Push-Location $projectRoot
try {
  & $pnpm build:android
  if ($LASTEXITCODE -ne 0) {
    throw "Android web build failed with exit code $LASTEXITCODE"
  }
  & "$projectRoot\android\gradlew.bat" -p "$projectRoot\android" assembleDebug
  if ($LASTEXITCODE -ne 0) {
    throw "Android Gradle build failed with exit code $LASTEXITCODE"
  }
  Write-Output "APK: $projectRoot\android\app\build\outputs\apk\debug\app-debug.apk"
} finally {
  Pop-Location
}
