param([switch]$Integration)
$ErrorActionPreference='Stop'
Push-Location $PSScriptRoot
try {
 $node=(Get-Command node.exe).Source
 if ([int](& $node -p 'process.versions.node.split(".")[0]') -lt 22) {throw 'Node >= 22 requis'}
 $exe=$env:FLASHSTUDIO_BIN
 if (!$exe) {$exe='C:\Program Files\Flashforge\Flash Studio Desktop\flash studio.exe'}
 if (!(Test-Path -LiteralPath $exe)) {throw 'Définir FLASHSTUDIO_BIN'}
 & npm.cmd ci --ignore-scripts --no-audit --no-fund
 if ($LASTEXITCODE) {throw 'npm ci'}
 $old=$env:FLASH_TEST
 try {
 if ($Integration) {$env:FLASH_TEST='1'}
 & $node --test '*.test.mjs'
 if ($LASTEXITCODE) {throw 'Tests extensions'}
 } finally {$env:FLASH_TEST=$old}
 $server=Join-Path $PSScriptRoot 'server.mjs'
 $config=@{command=$node;args=@('--max-old-space-size=6144',$server)}
 @{mcpServers=@{flashforge=$config}} | ConvertTo-Json -Depth 6
 "[mcp_servers.flashforge]`ncommand = '$node'`nargs = ['--max-old-space-size=6144', '$server']"
} finally {Pop-Location}
