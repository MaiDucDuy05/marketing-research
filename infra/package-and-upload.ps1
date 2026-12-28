param(
  [string]$BucketName = "",
  [string]$Region = "ap-southeast-1",
  [string]$PostgresContainer = "ninhbinh_postgis",
  [string]$PostgresUser = "mr_user",
  [string]$PostgresDb = "ninhbinh_mr",
  [switch]$SkipDbDump,
  [switch]$SkipFrontendBuild,
  [switch]$SkipUpload
)

$ErrorActionPreference = "Stop"
$RepoRoot = Split-Path -Parent $PSScriptRoot
$OutDir = Join-Path $RepoRoot "deploy-artifacts"
New-Item -ItemType Directory -Path $OutDir -Force | Out-Null

# Read VITE_WEMAP_TOKEN from .env without printing it
$WeMapToken = ""
$EnvFile = Join-Path $RepoRoot ".env"
if (Test-Path $EnvFile) {
  foreach ($line in Get-Content $EnvFile -Encoding UTF8) {
    if ($line -match '^\s*VITE_WEMAP_TOKEN\s*=\s*(.+?)\s*$') {
      $WeMapToken = $Matches[1].Trim('"').Trim("'")
      break
    }
  }
}

# 1. Dump live PostGIS database (compressed custom format)
$DumpPath = Join-Path $OutDir "ninhbinh_mr.dump"
if (-not $SkipDbDump) {
  Write-Host "[1/3] Dumping PostGIS database '$PostgresDb' from container '$PostgresContainer'..." -ForegroundColor Cyan
  docker exec $PostgresContainer pg_dump -U $PostgresUser -d $PostgresDb -Fc --no-owner --no-privileges -f /tmp/ninhbinh_mr.dump
  if ($LASTEXITCODE -ne 0) { throw "pg_dump failed!" }
  docker cp "${PostgresContainer}:/tmp/ninhbinh_mr.dump" $DumpPath
  if ($LASTEXITCODE -ne 0) { throw "docker cp dump failed!" }
  docker exec $PostgresContainer rm -f /tmp/ninhbinh_mr.dump | Out-Null
  $DumpMb = [math]::Round((Get-Item $DumpPath).Length / 1MB, 2)
  Write-Host "      Dump saved: $DumpPath ($DumpMb MB)" -ForegroundColor Green
} else {
  Write-Host "[1/3] Skipping DB dump." -ForegroundColor Yellow
}

# 2. Build frontend locally (avoids OOM on EC2 t3.micro 1 GB RAM)
$BundlePath = Join-Path $OutDir "frontend-dist.tar.gz"
if (-not $SkipFrontendBuild) {
  if ([string]::IsNullOrWhiteSpace($WeMapToken)) {
    throw "VITE_WEMAP_TOKEN not found in .env! Please set it before building frontend."
  }
  Write-Host "[2/3] Building frontend locally with VITE_API_URL=same-origin..." -ForegroundColor Cyan
  Push-Location (Join-Path $RepoRoot "frontend")
  try {
    $env:VITE_API_URL = "same-origin"
    $env:VITE_WEMAP_TOKEN = $WeMapToken
    npm run build
    if ($LASTEXITCODE -ne 0) { throw "Frontend build failed!" }
  } finally {
    Remove-Item Env:VITE_API_URL -ErrorAction SilentlyContinue
    Remove-Item Env:VITE_WEMAP_TOKEN -ErrorAction SilentlyContinue
    Pop-Location
  }

  if (Test-Path $BundlePath) { Remove-Item $BundlePath -Force }
  tar -czf $BundlePath -C (Join-Path $RepoRoot "frontend\dist") .
  if ($LASTEXITCODE -ne 0) { throw "tar bundle failed!" }
  $BundleMb = [math]::Round((Get-Item $BundlePath).Length / 1MB, 2)
  Write-Host "      Frontend bundle saved: $BundlePath ($BundleMb MB)" -ForegroundColor Green
} else {
  Write-Host "[2/3] Skipping frontend build." -ForegroundColor Yellow
}

# 3. Upload artifacts to private S3 bucket
if (-not $SkipUpload) {
  if ([string]::IsNullOrWhiteSpace($BucketName)) {
    throw "Please pass -BucketName <s3_bucket_name> from 'terraform output -raw s3_bucket_name' (or use -SkipUpload)."
  }
  Write-Host "[3/3] Uploading artifacts to s3://$BucketName/ ..." -ForegroundColor Cyan
  if (Test-Path $DumpPath) {
    aws s3 cp $DumpPath "s3://$BucketName/ninhbinh_mr.dump" --region $Region
    if ($LASTEXITCODE -ne 0) { throw "Upload dump failed!" }
  }
  if (Test-Path $BundlePath) {
    aws s3 cp $BundlePath "s3://$BucketName/frontend-dist.tar.gz" --region $Region
    if ($LASTEXITCODE -ne 0) { throw "Upload frontend bundle failed!" }
  }
  Write-Host "      Upload complete!" -ForegroundColor Green
} else {
  Write-Host "[3/3] Skipping S3 upload (-SkipUpload)." -ForegroundColor Yellow
}
