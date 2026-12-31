# Zero-dependency local HTTP server + CORS image proxy for WrapUp Studio
# Usage: powershell -ExecutionPolicy Bypass -File start-server.ps1

param(
    [int]$Port = 8765
)

$Root = Split-Path -Parent $MyInvocation.MyCommand.Path
$Prefix = "http://localhost:$Port/"

$AllowedHosts = @(
    "covers.openlibrary.org",
    "archive.org",
    "books.google.com",
    "books.googleusercontent.com",
    "is1-ssl.mzstatic.com",
    "is2-ssl.mzstatic.com",
    "is3-ssl.mzstatic.com",
    "is4-ssl.mzstatic.com",
    "is5-ssl.mzstatic.com"
)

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

                $HostAllowed = $false
                foreach ($h in $AllowedHosts) {
                    if ($Uri.Host -eq $h -or $Uri.Host.EndsWith(".$h")) {
                        $HostAllowed = $true
                        break
                    }
                }
                if (-not $HostAllowed) {
                    $Res.StatusCode = 403
                    $Res.Close()
                    continue
                }

                $WebClient = New-Object System.Net.WebClient
                $WebClient.Headers.Add("User-Agent", "WrapUpStudio/1.0")
                $Bytes = $WebClient.DownloadData($TargetUrl)
                $ContentType = $WebClient.ResponseHeaders["Content-Type"]
                if (-not $ContentType) { $ContentType = "image/jpeg" }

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
