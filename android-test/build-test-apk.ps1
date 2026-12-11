[CmdletBinding()]
param(
    [string] $SdkRoot,
    [string] $JavaHome,
    [switch] $SkipPrepareAssets
)

$ErrorActionPreference = 'Stop'
$nativeProject = [IO.Path]::GetFullPath($PSScriptRoot)
$repositoryRoot = [IO.Directory]::GetParent($nativeProject).FullName
$stageRoot = Join-Path $nativeProject '.build'
$nativeBuild = Join-Path $stageRoot 'native'
$assets = Join-Path $stageRoot 'assets'
$outputDirectory = Join-Path $repositoryRoot '.tmp/android-test'
$oldJavaHome = $env:JAVA_HOME

function Invoke-BuildTool {
    param([string] $Executable, [string[]] $ToolArguments)
    & $Executable @ToolArguments
    if ($LASTEXITCODE -ne 0) { throw "Build tool failed ($LASTEXITCODE): $([IO.Path]::GetFileName($Executable))" }
}

try {
    if (!$SdkRoot) {
        $SdkRoot = $env:ANDROID_SDK_ROOT
        if (!$SdkRoot) { $SdkRoot = $env:ANDROID_HOME }
        if (!$SdkRoot) { $SdkRoot = Join-Path $env:LOCALAPPDATA 'Android/Sdk' }
    }
    $SdkRoot = [IO.Path]::GetFullPath($SdkRoot)
    $buildTools = Join-Path $SdkRoot 'build-tools/34.0.0'
    $androidJar = Join-Path $SdkRoot 'platforms/android-34/android.jar'
    foreach ($required in @('aapt.exe', 'zipalign.exe', 'lib/d8.jar', 'lib/apksigner.jar')) {
        if (!(Test-Path -LiteralPath (Join-Path $buildTools $required) -PathType Leaf)) { throw "Install Android SDK Build Tools 34.0.0. Missing: $required" }
    }
    if (!(Test-Path -LiteralPath $androidJar -PathType Leaf)) { throw 'Install Android SDK Platform 34.' }

    if (!$JavaHome) {
        $javaCompiler = Get-Command javac.exe -ErrorAction Stop
        $JavaHome = [IO.Directory]::GetParent([IO.Directory]::GetParent($javaCompiler.Source).FullName).FullName
    }
    $JavaHome = [IO.Path]::GetFullPath($JavaHome)
    $java = Join-Path $JavaHome 'bin/java.exe'
    $javac = Join-Path $JavaHome 'bin/javac.exe'
    $jar = Join-Path $JavaHome 'bin/jar.exe'
    $keytool = Join-Path $JavaHome 'bin/keytool.exe'
    foreach ($required in @($java, $javac, $jar, $keytool)) {
        if (!(Test-Path -LiteralPath $required -PathType Leaf)) { throw "A complete JDK is required. Missing: $required" }
    }
    # Process only: do not modify the user's Java configuration.
    $env:JAVA_HOME = $JavaHome

    if (!$SkipPrepareAssets) {
        $node = (Get-Command node.exe -ErrorAction Stop).Source
        # Use the Windows certificate store; do not disable HTTPS validation.
        Invoke-BuildTool $node @('--use-system-ca', (Join-Path $nativeProject 'prepare-assets.mjs'))
    }
    if (!(Test-Path -LiteralPath (Join-Path $assets 'web-app/phone-test.html') -PathType Leaf)) {
        throw 'Phone assets are missing. Run node --use-system-ca android-test/prepare-assets.mjs first.'
    }

    # Clean only the derived native build folder. The separately prepared assets stay intact.
    $checkedNativeBuild = [IO.Path]::GetFullPath($nativeBuild)
    $checkedStageRoot = [IO.Path]::GetFullPath($stageRoot).TrimEnd('\') + '\'
    if (!$checkedNativeBuild.StartsWith($checkedStageRoot, [StringComparison]::OrdinalIgnoreCase) -or
        $checkedNativeBuild -ne (Join-Path $stageRoot 'native')) { throw 'Unexpected native build directory.' }
    if (Test-Path -LiteralPath $checkedNativeBuild) { Remove-Item -LiteralPath $checkedNativeBuild -Recurse -Force }
    $generated = Join-Path $nativeBuild 'generated'
    $classes = Join-Path $nativeBuild 'classes'
    $dex = Join-Path $nativeBuild 'dex'
    foreach ($directory in @($generated, $classes, $dex, $outputDirectory)) {
        New-Item -ItemType Directory -Path $directory -Force | Out-Null
    }

    $drawable = Join-Path $nativeProject 'res/drawable'
    New-Item -ItemType Directory -Path $drawable -Force | Out-Null
    $logoSource = Join-Path $repositoryRoot 'web-app/echo-reader-logo.jpeg'
    $logoTarget = Join-Path $drawable 'echo_reader_logo.jpeg'
    if (!(Test-Path -LiteralPath $logoTarget) -or (Get-FileHash -LiteralPath $logoSource).Hash -ne (Get-FileHash -LiteralPath $logoTarget).Hash) {
        Copy-Item -LiteralPath $logoSource -Destination $logoTarget -Force
    }

    $aapt = Join-Path $buildTools 'aapt.exe'
    $unsigned = Join-Path $nativeBuild 'unsigned.apk'
    $aligned = Join-Path $nativeBuild 'aligned.apk'
    $classesJar = Join-Path $nativeBuild 'classes.jar'
    $apk = Join-Path $outputDirectory 'EchoReader-Test.apk'
    Write-Host 'Packaging local reader assets...'
    Invoke-BuildTool $aapt @('package', '-f', '-m', '-J', $generated, '-M', (Join-Path $nativeProject 'AndroidManifest.xml'), '-S', (Join-Path $nativeProject 'res'), '-A', $assets, '-I', $androidJar, '-F', $unsigned, '-0', 'mp3', '-0', 'mpeg', '-0', 'woff2', '-0', 'wasm')

    Write-Host 'Compiling the phone reader and native voices...'
    $sourceFiles = @(Get-ChildItem -LiteralPath (Join-Path $nativeProject 'src'), $generated -Recurse -Filter '*.java' | ForEach-Object { $_.FullName })
    # Explicit parameter names avoid the SDK34 D8 bug reading JDK21's unnamed
    # synthetic constructor parameters in anonymous WebView callback classes.
    Invoke-BuildTool $javac (@('--release', '8', '-parameters', '-encoding', 'UTF-8', '-classpath', $androidJar, '-d', $classes) + $sourceFiles)
    Invoke-BuildTool $jar @('cf', $classesJar, '-C', $classes, '.')
    Invoke-BuildTool $java @('-cp', (Join-Path $buildTools 'lib/d8.jar'), 'com.android.tools.r8.D8', '--lib', $androidJar, '--min-api', '26', '--output', $dex, $classesJar)
    Push-Location -LiteralPath $dex
    try { Invoke-BuildTool $aapt @('add', $unsigned, 'classes.dex') }
    finally { Pop-Location }
    Invoke-BuildTool (Join-Path $buildTools 'zipalign.exe') @('-p', '-f', '4', $unsigned, $aligned)

    # A separate local debug key: never reuse or require the store release key.
    $debugKey = Join-Path $outputDirectory 'debug.keystore'
    if (!(Test-Path -LiteralPath $debugKey -PathType Leaf)) {
        Invoke-BuildTool $keytool @('-genkeypair', '-keystore', $debugKey, '-storepass', 'android', '-keypass', 'android', '-alias', 'androiddebugkey', '-keyalg', 'RSA', '-keysize', '2048', '-validity', '10000', '-dname', 'CN=EchoReader Test, O=EchoReader, C=ZA')
    }
    $signer = Join-Path $buildTools 'lib/apksigner.jar'
    Invoke-BuildTool $java @('-jar', $signer, 'sign', '--ks', $debugKey, '--ks-pass', 'pass:android', '--key-pass', 'pass:android', '--ks-key-alias', 'androiddebugkey', '--out', $apk, $aligned)
    Invoke-BuildTool $java @('-jar', $signer, 'verify', '--verbose', $apk)
    Invoke-BuildTool (Join-Path $buildTools 'zipalign.exe') @('-c', '-p', '4', $apk)
    Write-Host ('APK: ' + $apk)
    Write-Host ('Size: ' + [Math]::Round((Get-Item -LiteralPath $apk).Length / 1MB, 2) + ' MiB')
    Write-Host ('SHA256: ' + (Get-FileHash -LiteralPath $apk -Algorithm SHA256).Hash)
} finally {
    $env:JAVA_HOME = $oldJavaHome
}
