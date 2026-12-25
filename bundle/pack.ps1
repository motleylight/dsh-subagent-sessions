# Build only the runtime files. The Desktop plugin manager reads the tarball directly.
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot

$manifest = Get-Content -LiteralPath (Join-Path $root 'package.json') -Raw -Encoding UTF8 | ConvertFrom-Json
foreach ($field in 'scripts','devDependencies') { $manifest.PSObject.Properties.Remove($field) }
$filename = "$($manifest.name)-$($manifest.version).tgz"
$target = Join-Path $root $filename
if (Test-Path -LiteralPath $target) { throw "Refusing to overwrite $target" }
$stage = Join-Path ([IO.Path]::GetTempPath()) ('dsh-bundle-' + [guid]::NewGuid().ToString('N'))
[void][IO.Directory]::CreateDirectory((Join-Path $stage 'locale'))
[IO.File]::WriteAllText((Join-Path $stage 'package.json'), ($manifest | ConvertTo-Json -Depth 10) + "`n", [Text.UTF8Encoding]::new($false))
foreach ($name in 'index.js','client.js','LICENSE','LICENSE.zod.txt','LICENSE.markdown.txt','cordis.patch.yml','locale\zh.json','locale\en.json') {
    [IO.File]::Copy((Join-Path $root $name),(Join-Path $stage $name))
}
[IO.File]::Copy((Join-Path $PSScriptRoot 'README.md'),(Join-Path $stage 'README.md'))
Push-Location -LiteralPath $stage
try {
    & npm.cmd pack --offline --ignore-scripts --pack-destination $root
    if ($LASTEXITCODE -ne 0) {throw 'npm pack failed'}
} finally {
    Pop-Location
    if ((Split-Path -Parent (Resolve-Path -LiteralPath $stage).Path) -eq [IO.Path]::GetTempPath().TrimEnd('\', '/') -and (Split-Path -Leaf $stage) -match '^dsh-bundle-[a-f0-9]{32}$') {Remove-Item -LiteralPath $stage -Recurse -Force}
}
Get-FileHash -LiteralPath $target -Algorithm SHA256
