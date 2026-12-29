export function generateLocalRelayScripts(allowedOrigin: string): {
  ps1Content: string;
  batContent: string;
  port: number;
} {
  const port = 3001;
  const safeOrigin = allowedOrigin.replace(/'/g, "''");

  const ps1Content = `# Account Manager - Relais Local Windows MT5 (Port ${port})
# Permet aux terminaux MT5 sur ce PC de communiquer avec l'interface web Account Manager.
$ErrorActionPreference = "Stop"
$Port = ${port}
$Prefix = "http://127.0.0.1:$Port/"
$AllowedOrigin = '${safeOrigin}'

Add-Type -AssemblyName System.Web.Extensions
$JsonSerializer = New-Object System.Web.Script.Serialization.JavaScriptSerializer
$JsonSerializer.MaxJsonLength = 10485760

$Listener = New-Object System.Net.HttpListener
$Listener.Prefixes.Add($Prefix)
$Listener.Start()

$Inbox = New-Object System.Collections.ArrayList
$CommandsByToken = @{}
$HudByToken = @{}
$PollTokens = New-Object 'System.Collections.Generic.HashSet[string]'
$LastLogAt = [DateTime]::MinValue

Write-Host "==================================================================" -ForegroundColor Cyan
Write-Host "  Account Manager - Relais Local MT5 actif sur $Prefix" -ForegroundColor Green
Write-Host "  1. Dans MT5 : Outils -> Options -> Expert Advisors" -ForegroundColor White
Write-Host "     Ajoutez l'URL : http://127.0.0.1:$Port" -ForegroundColor Yellow
Write-Host "  2. Laissez cette fenetre ouverte pendant vos tests." -ForegroundColor White
Write-Host "==================================================================" -ForegroundColor Cyan

function Set-CorsHeaders($Response, $Origin) {
    if ($Origin -and (
        $Origin -eq $AllowedOrigin -or
        $Origin -match '^https?://(localhost|127\.0\.0\.1)(:\d+)?$' -or
        $Origin -match '^https://ais-(dev|pre)-[a-z0-9-]+\.[a-z0-9-]+\.run\.app$'
    )) {
        $Response.Headers.Add("Access-Control-Allow-Origin", $Origin)
    } elseif ($AllowedOrigin) {
        $Response.Headers.Add("Access-Control-Allow-Origin", $AllowedOrigin)
    }
    $Response.Headers.Add("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
    $Response.Headers.Add("Access-Control-Allow-Headers", "Content-Type, X-Bridge-Token, Access-Control-Request-Private-Network")
    $Response.Headers.Add("Access-Control-Allow-Private-Network", "true")
}

function Write-JsonResponse($Response, [int]$StatusCode, $Obj) {
    $Response.StatusCode = $StatusCode
    $Response.ContentType = "application/json; charset=utf-8"
    $Json = $JsonSerializer.Serialize($Obj)
    $Bytes = [System.Text.Encoding]::UTF8.GetBytes($Json)
    $Response.ContentLength64 = $Bytes.Length
    $Response.OutputStream.Write($Bytes, 0, $Bytes.Length)
    $Response.OutputStream.Close()
}

try {
    while ($Listener.IsListening) {
        $Context = $Listener.GetContext()
        $Req = $Context.Request
        $Res = $Context.Response
        $Origin = $Req.Headers["Origin"]
        $Path = $Req.Url.AbsolutePath

        Set-CorsHeaders $Res $Origin

        if ($Req.HttpMethod -eq "OPTIONS") {
            $Res.StatusCode = 204
            $Res.OutputStream.Close()
            continue
        }

        $BodyText = ""
        if ($Req.HasEntityBody) {
            $Reader = New-Object System.IO.StreamReader($Req.InputStream, [System.Text.Encoding]::UTF8)
            $BodyText = $Reader.ReadToEnd().Replace([char]0, "").Trim()
            $Reader.Close()
        }

        if ($Path -eq "/relay/health" -and $Req.HttpMethod -eq "GET") {
            Write-JsonResponse $Res 200 @{
                ok = $true
                port = $Port
                queuedInbox = $Inbox.Count
                activeTokens = $PollTokens.Count
            }
            continue
        }

        if ($Path -eq "/relay/sync" -and $Req.HttpMethod -eq "POST") {
            if ($BodyText.Length -gt 0) {
                try {
                    $Incoming = $JsonSerializer.DeserializeObject($BodyText)
                    if ($Incoming.ContainsKey("commandsToDispatch") -and $Incoming["commandsToDispatch"] -ne $null) {
                        foreach ($Group in $Incoming["commandsToDispatch"]) {
                            $Tok = [string]$Group["token"]
                            if (-not [string]::IsNullOrWhiteSpace($Tok)) {
                                if (-not $CommandsByToken.ContainsKey($Tok)) {
                                    $CommandsByToken[$Tok] = New-Object System.Collections.ArrayList
                                }
                                foreach ($Cmd in $Group["commands"]) {
                                    [void]$CommandsByToken[$Tok].Add($Cmd)
                                }
                            }
                        }
                    }
                    if ($Incoming.ContainsKey("hudByToken") -and $Incoming["hudByToken"] -ne $null) {
                        foreach ($HudGroup in $Incoming["hudByToken"]) {
                            $HudTok = [string]$HudGroup["token"]
                            if (-not [string]::IsNullOrWhiteSpace($HudTok) -and $HudGroup["ea_hud"] -ne $null) {
                                $HudByToken[$HudTok] = $HudGroup["ea_hud"]
                            }
                        }
                    }
                } catch {}
            }

            $EventsOut = @($Inbox.ToArray())
            $Inbox.Clear()
            $TokensOut = @()
            foreach ($t in $PollTokens) { $TokensOut += $t }
            $PollTokens.Clear()

            Write-JsonResponse $Res 200 @{
                ok = $true
                events = $EventsOut
                pollTokens = $TokensOut
            }
            continue
        }

        if ($Path -eq "/api/bridge/commands" -and $Req.HttpMethod -eq "GET") {
            $Token = [string]$Req.Headers["X-Bridge-Token"]
            if ([string]::IsNullOrWhiteSpace($Token)) {
                Write-JsonResponse $Res 401 @{ error = "Jeton Bridge manquant" }
                continue
            }
            $Token = $Token.Trim()
            [void]$PollTokens.Add($Token)

            $OutCmds = @()
            if ($CommandsByToken.ContainsKey($Token) -and $CommandsByToken[$Token].Count -gt 0) {
                $OutCmds = @($CommandsByToken[$Token].ToArray())
                $CommandsByToken[$Token].Clear()
                Write-Host ("[{0}] Commandes envoyees vers MT5 : {1}" -f (Get-Date -Format "HH:mm:ss"), $OutCmds.Count) -ForegroundColor Cyan
            }
            $HudOut = $null
            if ($HudByToken.ContainsKey($Token)) {
                $HudOut = $HudByToken[$Token]
            }
            Write-JsonResponse $Res 200 @{ commands = $OutCmds; ea_hud = $HudOut }
            continue
        }

        if (($Path -eq "/api/bridge/heartbeat" -or $Path -eq "/api/bridge/report" -or $Path -eq "/api/bridge/master-signal") -and $Req.HttpMethod -eq "POST") {
            $Token = [string]$Req.Headers["X-Bridge-Token"]
            if ([string]::IsNullOrWhiteSpace($Token)) {
                Write-JsonResponse $Res 401 @{ error = "Jeton Bridge manquant" }
                continue
            }
            $Token = $Token.Trim()
            [void]$PollTokens.Add($Token)

            $ParsedBody = @{}
            if ($BodyText.Length -gt 0) {
                try {
                    $ParsedBody = $JsonSerializer.DeserializeObject($BodyText)
                } catch {
                    Write-JsonResponse $Res 400 @{ error = "JSON invalide" }
                    continue
                }
            }

            if ($Inbox.Count -ge 200) {
                $Inbox.RemoveAt(0)
            }
            [void]$Inbox.Add(@{
                method = $Req.HttpMethod
                path = $Path
                token = $Token
                body = $ParsedBody
                receivedAt = (Get-Date).ToUniversalTime().ToString("o")
            })

            $Now = Get-Date
            if ($Path -ne "/api/bridge/heartbeat" -or ($Now - $LastLogAt).TotalSeconds -ge 5) {
                $LastLogAt = $Now
                $ShortTok = if ($Token.Length -gt 12) { $Token.Substring(0, 12) + "..." } else { $Token }
                Write-Host ("[{0}] MT5 -> {1} ({2})" -f (Get-Date -Format "HH:mm:ss"), $Path, $ShortTok) -ForegroundColor Green
            }

            $HbResp = @{ ok = $true; relayed = $true }
            if ($HudByToken.ContainsKey($Token)) {
                $HbResp["ea_hud"] = $HudByToken[$Token]
            }
            Write-JsonResponse $Res 200 $HbResp
            continue
        }

        Write-JsonResponse $Res 404 @{ error = "Route inconnue sur le relais local" }
    }
} finally {
    if ($Listener.IsListening) {
        $Listener.Stop()
    }
    $Listener.Close()
}
`;

  const encodedPs1 = Buffer.from(ps1Content, 'utf16le').toString('base64');
  const batContent = [
    '@echo off',
    'chcp 65001 >nul',
    'title Account Manager - Relais Local MT5 (127.0.0.1:3001)',
    `powershell -NoProfile -ExecutionPolicy Bypass -EncodedCommand ${encodedPs1}`,
    'pause',
    '',
  ].join('\r\n');

  return { ps1Content, batContent, port };
}

export function generateWindowsLocalStartBat(): string {
  return [
    '@echo off',
    'chcp 65001 >nul',
    'title Account Manager - Serveur Local PC (Port 3000)',
    'cd /d "%~dp0"',
    'echo Installation / verification des dependances...',
    'call npm install',
    'echo Demarrage du serveur local sur http://127.0.0.1:3000 ...',
    'start "" http://127.0.0.1:3000',
    'call npm run dev',
    'pause',
    '',
  ].join('\r\n');
}
