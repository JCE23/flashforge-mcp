param([switch]$CheckOnly)
$ErrorActionPreference='Stop'
Push-Location (Split-Path $PSScriptRoot)
$base=Join-Path ([IO.Path]::GetTempPath()) ('flash-sync-'+[guid]::NewGuid())
$report=[ordered]@{date=(Get-Date -Format o);status='failed';worktree=$base}
function Invoke-GitChecked {
 $result=& git @args
 if ($LASTEXITCODE) {throw "Git $args ($LASTEXITCODE) $result"}
 return $result
}
function Assert-CleanDev {
 if ((Invoke-GitChecked branch --show-current) -ne 'dev' -or (Invoke-GitChecked status --porcelain)) {throw 'Branche dev propre requise'}
 foreach($name in 'MERGE_HEAD','CHERRY_PICK_HEAD','REVERT_HEAD','rebase-apply','rebase-merge','sequencer') {
 if(Test-Path (Invoke-GitChecked rev-parse --git-path $name)){throw "Opération Git active $name"}
 }
}
try {
 Assert-CleanDev
 Invoke-GitChecked fetch origin
 Invoke-GitChecked fetch upstream
 foreach ($ref in 'main','origin/main'){Invoke-GitChecked merge-base --is-ancestor $ref upstream/main}
 Invoke-GitChecked merge-base --is-ancestor origin/dev dev
 $old=Invoke-GitChecked rev-parse dev
 $main=Invoke-GitChecked rev-parse main
 $report.upstream=Invoke-GitChecked rev-parse upstream/main
 Invoke-GitChecked worktree add --detach $base $old
 Push-Location $base
 try {
 & git merge --no-edit $report.upstream
 if ($LASTEXITCODE) {$report.conflicts=@(& git diff --name-only --diff-filter=U);throw 'Fusion impossible. Worktree conservé.'}
 $report.candidate=Invoke-GitChecked rev-parse HEAD
 & npm.cmd test
 if ($LASTEXITCODE) {throw 'Tests upstream'}
 & ./extensions/install.ps1 -Integration
 $report.tests='ok'
 } finally {Pop-Location}
 if(!$CheckOnly){
 Assert-CleanDev
 if((Invoke-GitChecked rev-parse dev) -ne $old -or (Invoke-GitChecked rev-parse main) -ne $main){throw 'Branches modifiées'}
 Invoke-GitChecked worktree add "$base-main" main
 Invoke-GitChecked -C "$base-main" merge --ff-only $report.upstream
 Invoke-GitChecked worktree remove "$base-main"
 Invoke-GitChecked merge --ff-only $report.candidate
 Invoke-GitChecked push --atomic origin main dev
 }
 Invoke-GitChecked worktree remove $base
 $report.status=if($CheckOnly){'checked'}else{'published'}
} catch {$report.error="$($_.Exception.Message)";throw}
finally {
 Pop-Location
 $report|ConvertTo-Json -Depth 4|Set-Content "$base.json"
 @('# Synchronisation',($report.GetEnumerator()|ForEach-Object {"- $($_.Key) = $($_.Value)"}))|Set-Content "$base.md"
 Write-Host "$base.md / $base.json"
}

