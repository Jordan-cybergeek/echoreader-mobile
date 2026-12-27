[CmdletBinding()]
param(
    [string] $SdkRoot,
    [string] $JavaHome,
    [string] $GradleTask = 'assembleRelease'
)

$ErrorActionPreference = 'Stop'
$nativeProject = [IO.Path]::GetFullPath($PSScriptRoot)
$repositoryRoot = [IO.Directory]::GetParent($nativeProject).FullName
$outputDirectory = Join-Path $repositoryRoot '.tmp/android-live'
$oldJavaHome = $env:JAVA_HOME
$oldAndroidHome = $env:ANDROID_HOME
$oldAndroidSdkRoot = $env:ANDROID_SDK_ROOT

try {
    if (!$SdkRoot) {
        $SdkRoot = $env:ANDROID_SDK_ROOT
        if (!$SdkRoot) { $SdkRoot = $env:ANDROID_HOME }
        if (!$SdkRoot) { $SdkRoot = Join-Path $env:LOCALAPPDATA 'Android/Sdk' }
    }
    $SdkRoot = [IO.Path]::GetFullPath($SdkRoot)
    if (!(Test-Path -LiteralPath (Join-Path $SdkRoot 'platforms') -PathType Container)) {
        throw 'Install the Android SDK. Missing platforms folder in: ' + $SdkRoot
    }

    # Gradle 8.14 needs JDK 17 to 24. Android Studio's bundled JDK 21 is the safest choice.
    if (!$JavaHome) {
        $studioJdk = Join-Path $env:ProgramFiles 'Android/Android Studio/jbr'
        if (Test-Path -LiteralPath (Join-Path $studioJdk 'bin/java.exe') -PathType Leaf) { $JavaHome = $studioJdk }
    }
    if (!$JavaHome) { $JavaHome = $env:JAVA_HOME }
    if (!$JavaHome) {
        $javaCompiler = Get-Command javac.exe -ErrorAction Stop
        $JavaHome = [IO.Directory]::GetParent([IO.Directory]::GetParent($javaCompiler.Source).FullName).FullName
    }
    $JavaHome = [IO.Path]::GetFullPath($JavaHome)
    $java = Join-Path $JavaHome 'bin/java.exe'
    $keytool = Join-Path $JavaHome 'bin/keytool.exe'
    foreach ($required in @($java, $keytool)) {
        if (!(Test-Path -LiteralPath $required -PathType Leaf)) { throw "A complete JDK is required. Missing: $required" }
    }
    $env:JAVA_HOME = $JavaHome
    $env:ANDROID_HOME = $SdkRoot
    $env:ANDROID_SDK_ROOT = $SdkRoot

    $drawable = Join-Path $nativeProject 'res/drawable'
    New-Item -ItemType Directory -Path $drawable -Force | Out-Null
    $logoSource = Join-Path $repositoryRoot 'web-app/echo-reader-logo.jpeg'
    $logoTarget = Join-Path $drawable 'echo_reader_logo.jpeg'
    if (!(Test-Path -LiteralPath $logoTarget) -or (Get-FileHash -LiteralPath $logoSource).Hash -ne (Get-FileHash -LiteralPath $logoTarget).Hash) {
        Copy-Item -LiteralPath $logoSource -Destination $logoTarget -Force
    }

    New-Item -ItemType Directory -Path $outputDirectory -Force | Out-Null
    # A separate local debug key: never reuse the store release key.
    $debugKey = Join-Path $outputDirectory 'live.keystore'
    if (!(Test-Path -LiteralPath $debugKey -PathType Leaf)) {
        & $keytool @('-genkeypair', '-keystore', $debugKey, '-storepass', 'android', '-keypass', 'android', '-alias', 'echoreaderlive', '-keyalg', 'RSA', '-keysize', '2048', '-validity', '10000', '-dname', 'CN=EchoReader, O=EchoReader, C=ZA')
        if ($LASTEXITCODE -ne 0) { throw "Could not create the local signing key ($LASTEXITCODE)." }
    }

    Push-Location -LiteralPath $nativeProject
    try {
        Write-Host 'Building the live phone shell with Google Play Billing...'
        & (Join-Path $nativeProject 'gradlew.bat') $GradleTask '--console=plain'
        if ($LASTEXITCODE -ne 0) { throw "Gradle build failed ($LASTEXITCODE)." }
    }
    finally { Pop-Location }

    $apkDirectory = Join-Path $nativeProject 'build/outputs/apk/release'
    $builtApk = Get-ChildItem -LiteralPath $apkDirectory -Filter '*.apk' -File -ErrorAction SilentlyContinue |
        Sort-Object LastWriteTime -Descending | Select-Object -First 1
    if (!$builtApk) { throw ('Gradle did not produce an APK in: ' + $apkDirectory) }
    $built = $builtApk.FullName
    $apk = Join-Path $outputDirectory 'EchoReader-Live.apk'
    Copy-Item -LiteralPath $built -Destination $apk -Force
    Write-Host ('APK: ' + $apk)
    Write-Host ('Size: ' + [Math]::Round((Get-Item -LiteralPath $apk).Length / 1MB, 2) + ' MiB')
    Write-Host ('SHA256: ' + (Get-FileHash -LiteralPath $apk -Algorithm SHA256).Hash)
} finally {
    $env:JAVA_HOME = $oldJavaHome
    $env:ANDROID_HOME = $oldAndroidHome
    $env:ANDROID_SDK_ROOT = $oldAndroidSdkRoot
}
