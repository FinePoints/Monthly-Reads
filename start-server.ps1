# Zero-dependency local HTTP server + CORS image proxy for WrapUp Studio
# Usage: powershell -ExecutionPolicy Bypass -File start-server.ps1

param(
    [int]$Port = 8765
)

$Root = Split-Path -Parent $MyInvocation.MyCommand.Path
$Prefix = "http://localhost:$Port/"

function Test-IsPublicHost {
    param([string]$HostName)
    if (-not $HostName) { return $false }
    $h = $HostName.ToLower()
    if ($h -eq "localhost" -or $h.EndsWith(".local") -or $h.EndsWith(".internal")) { return $false }
    try {
        $addrs = [System.Net.Dns]::GetHostAddresses($HostName)
        foreach ($ip in $addrs) {
            if ([System.Net.IPAddress]::IsLoopback($ip)) { return $false }
            $bytes = $ip.GetAddressBytes()
            if ($bytes.Length -eq 4) {
                # Block 10.0.0.0/8, 127.0.0.0/8, 169.254.0.0/16, 172.16.0.0/12, 192.168.0.0/16, 0.0.0.0/8
                if ($bytes[0] -eq 10 -or $bytes[0] -eq 127 -or $bytes[0] -eq 0) { return $false }
                if ($bytes[0] -eq 169 -and $bytes[1] -eq 254) { return $false }
                if ($bytes[0] -eq 192 -and $bytes[1] -eq 168) { return $false }
                if ($bytes[0] -eq 172 -and $bytes[1] -ge 16 -and $bytes[1] -le 31) { return $false }
            }
        }
        return ($addrs.Length -gt 0)
    } catch {
        return $false
    }
}

$MimeTypes = @{
    ".html" = "text/html; charset=utf-8"
    ".css"  = "text/css; charset=utf-8"
    ".js"   = "application/javascript; charset=utf-8"
    ".json" = "application/json; charset=utf-8"
    ".png"  = "image/png"
    ".jpg"  = "image/jpeg"
    ".jpeg" = "image/jpeg"
    ".svg"  = "image/svg+xml"
    ".webp" = "image/webp"
}

$Listener = New-Object System.Net.HttpListener
$Listener.Prefixes.Add($Prefix)
$Listener.Start()

Write-Host "WrapUp Studio running at $Prefix" -ForegroundColor Green
Write-Host "Press Ctrl+C to stop."

try {
    while ($Listener.IsListening) {
        $Context = $Listener.GetContext()
        $Req = $Context.Request
        $Res = $Context.Response
        $Path = $Req.Url.AbsolutePath

        try {
            if ($Path -eq "/api/proxy-image") {
                $TargetUrl = $Req.QueryString["url"]
                $Uri = $null
                if (-not [System.Uri]::TryCreate($TargetUrl, [System.UriKind]::Absolute, [ref]$Uri) -or
                    ($Uri.Scheme -ne "https" -and $Uri.Scheme -ne "http")) {
                    $Res.StatusCode = 400
                    $Res.Close()
                    continue
                }

                if (-not (Test-IsPublicHost $Uri.Host)) {
                    $Res.StatusCode = 403
                    $Res.Close()
                    continue
                }

                $WebClient = New-Object System.Net.WebClient
                $WebClient.Headers.Add("User-Agent", "Mozilla/5.0 (compatible; MonthlyReads/1.0)")
                $Bytes = $WebClient.DownloadData($TargetUrl)
                $ContentType = $WebClient.ResponseHeaders["Content-Type"]
                if (-not $ContentType -or -not $ContentType.ToLower().StartsWith("image/")) {
                    $Res.StatusCode = 415
                    $Res.Close()
                    continue
                }

                $Res.ContentType = $ContentType
                $Res.Headers.Add("Access-Control-Allow-Origin", "*")
                $Res.Headers.Add("Cache-Control", "public, max-age=86400")
                $Res.ContentLength64 = $Bytes.Length
                $Res.OutputStream.Write($Bytes, 0, $Bytes.Length)
                $Res.Close()
                continue
            }

            if ($Path -eq "/") { $Path = "/index.html" }
            $SafeRel = $Path.TrimStart("/").Replace("/", [System.IO.Path]::DirectorySeparatorChar)
            $FullPath = [System.IO.Path]::GetFullPath((Join-Path $Root $SafeRel))

            if (-not $FullPath.StartsWith($Root, [System.StringComparison]::OrdinalIgnoreCase) -or
                -not (Test-Path $FullPath -PathType Leaf)) {
                $Res.StatusCode = 404
                $Res.Close()
                continue
            }

            $Ext = [System.IO.Path]::GetExtension($FullPath).ToLower()
            $Res.ContentType = if ($MimeTypes.ContainsKey($Ext)) { $MimeTypes[$Ext] } else { "application/octet-stream" }
            $Res.Headers.Add("Cache-Control", "no-store, no-cache, must-revalidate")
            $Res.Headers.Add("Pragma", "no-cache")
            $Bytes = [System.IO.File]::ReadAllBytes($FullPath)
            $Res.ContentLength64 = $Bytes.Length
            $Res.OutputStream.Write($Bytes, 0, $Bytes.Length)
            $Res.Close()
        } catch {
            try {
                $Res.StatusCode = 500
                $Res.Close()
            } catch {}
        }
    }
} finally {
    $Listener.Stop()
}
