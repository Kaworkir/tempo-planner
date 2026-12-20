$ErrorActionPreference = 'Stop'

# Всегда запускаем команды из корня проекта, независимо от текущей папки PowerShell.
$projectRoot = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
Set-Location -LiteralPath $projectRoot

# Expo Doctor проверяет .expo через Git. Убедимся, что правило есть в корневом .gitignore.
$gitignorePath = Join-Path $projectRoot '.gitignore'
if (-not (Test-Path -LiteralPath $gitignorePath)) {
  Set-Content -LiteralPath $gitignorePath -Value @('node_modules/', '.expo/', 'dist/', 'web-build/', 'android/', 'ios/') -Encoding utf8
} else {
  $ignoreLines = @(Get-Content -LiteralPath $gitignorePath)
  if (-not ($ignoreLines | Where-Object { $_.Trim() -eq '.expo/' })) {
    Add-Content -LiteralPath $gitignorePath -Value '.expo/'
  }
}

# Git for Windows не обязателен для сборки. Expo Doctor умеет проверять
# .gitignore и в окружении без Git; главное — наличие правила .expo/ выше.
if (-not (Get-Command git -ErrorAction SilentlyContinue)) {
  Write-Host 'Git не найден — продолжаю без него. Для APK он не требуется.' -ForegroundColor Yellow
  # EAS CLI can operate without Git. Set this before login/configure/build so
  # the user does not need to remember the variable in each PowerShell session.
  $env:EAS_NO_VCS = '1'
  $env:EAS_PROJECT_ROOT = $projectRoot
}

Write-Host "tempo. — проверка и сборка Android APK" -ForegroundColor Cyan

if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
  throw 'Node.js не найден. Установи Node.js 22.13+ и открой терминал заново.'
}

$nodeVersion = [version](node -p "process.versions.node")
if ($nodeVersion -lt [version]'22.13.0') {
  throw "Нужен Node.js 22.13 или новее. Текущая версия: $nodeVersion"
}

if (-not (Get-Command npm -ErrorAction SilentlyContinue)) {
  throw 'npm не найден. Переустанови Node.js с npm.'
}

Write-Host "Node.js $nodeVersion найден. Устанавливаю зависимости..." -ForegroundColor Green
npm install
if ($LASTEXITCODE -ne 0) { throw 'npm install завершился с ошибкой.' }

Write-Host 'Проверяю проект...' -ForegroundColor Cyan
npm run check
if ($LASTEXITCODE -ne 0) { throw 'Проверки не пройдены. Исправь ошибки выше перед сборкой.' }

# Запускаем все проверки Expo Doctor. В некоторых окружениях Windows без Git
# его единственная ошибка — ложное сообщение о .expo/, хотя правило есть в .gitignore.
$doctorOutput = & npx expo-doctor@latest 2>&1
$doctorExitCode = $LASTEXITCODE
$doctorOutput | ForEach-Object { Write-Host $_ }

if ($doctorExitCode -ne 0) {
  $doctorText = ($doctorOutput | Out-String)
  # Удаляем ANSI-цвета перед разбором вывода. Не анализируем символ ✖:
  # в Windows PowerShell он иногда отображается как mojibake (например, тЬЦ).
  $doctorText = [regex]::Replace($doctorText, '\x1B\[[0-?]*[ -/]*[@-~]', '')
  $gitAvailable = $null -ne (Get-Command git -ErrorAction SilentlyContinue)
  $ignoreLines = @(Get-Content -LiteralPath $gitignorePath)
  $hasExpoIgnore = [bool]($ignoreLines | Where-Object { $_.Trim() -eq '.expo/' })

  # Парсим итоговую сводку Doctor, а не декоративные маркеры ошибок.
  # Пример вывода: "19/20 checks passed. 1 checks failed."
  $summaryMatch = [regex]::Match(
    $doctorText,
    '(?is)(\d+)\s*/\s*(\d+)\s+checks?\s+passed\b.*?(\d+)\s+checks?\s+failed\b'
  )
  $summaryIsSingleFailure = $false
  if ($summaryMatch.Success) {
    $passedCount = [int]$summaryMatch.Groups[1].Value
    $totalCount = [int]$summaryMatch.Groups[2].Value
    $failedCount = [int]$summaryMatch.Groups[3].Value
    $summaryIsSingleFailure = ($failedCount -eq 1 -and ($passedCount + $failedCount) -eq $totalCount)
  }

  # Разрешаем продолжить только в одном строго определённом случае:
  # Git отсутствует, .expo/ точно записан в .gitignore, Doctor сообщает ровно
  # об одной неудачной проверке, и это именно известная проверка .expo/.
  $knownExpoWarning = $doctorText -match '(?i)The \.expo directory is not ignored by Git\.'
  $commonSetupCheck = $doctorText -match '(?i)Check for common project setup issues'
  $onlyMissingGitIgnoreWarning = (
    -not $gitAvailable -and
    $hasExpoIgnore -and
    $summaryIsSingleFailure -and
    $knownExpoWarning -and
    $commonSetupCheck
  )

  if ($onlyMissingGitIgnoreWarning) {
    Write-Host 'Expo Doctor: единственная неудачная проверка — .expo/ без Git. Правило .expo/ присутствует в .gitignore; остальные проверки пройдены. Продолжаю сборку.' -ForegroundColor Yellow
  } else {
    throw 'Expo Doctor обнаружил ошибки конфигурации. Проверь вывод выше; сборка остановлена.'
  }
}

Write-Host 'Войди в аккаунт Expo. Если аккаунт ещё не привязан, EAS попросит настроить проект.' -ForegroundColor Yellow
npx eas-cli@latest login
if ($LASTEXITCODE -ne 0) { throw 'Не удалось войти в Expo.' }

npx eas-cli@latest build:configure
if ($LASTEXITCODE -ne 0) { throw 'Не удалось настроить EAS Build.' }

Write-Host 'Запускаю облачную сборку APK...' -ForegroundColor Cyan
npm run build:android:apk
if ($LASTEXITCODE -ne 0) { throw 'EAS Build завершился с ошибкой.' }

Write-Host 'Команда сборки отправлена. Ссылка на APK появится в результате EAS Build.' -ForegroundColor Green
