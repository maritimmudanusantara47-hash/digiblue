<!DOCTYPE html>
<html lang="id">
<head>
    <meta charset="UTF-8">
    <title>Executive Certificate – {{ $user->name }}</title>
    <style>
        * { margin: 0; padding: 0; box-sizing: border-box; }
        @page { margin: 0; size: 297mm 210mm landscape; }

        html, body {
            margin: 0;
            padding: 0;
            width: 297mm;
            height: 210mm;
            font-family: 'DejaVu Sans', Arial, Helvetica, sans-serif;
            background: #ffffff;
            -webkit-print-color-adjust: exact;
        }

        .cert-page {
            width: 297mm;
            height: 210mm;
            max-height: 210mm;
            position: relative;
            overflow: hidden;
            page-break-inside: avoid;
            page-break-after: always;
            box-sizing: border-box;
        }

        .cert-page:last-child {
            page-break-after: avoid;
        }

        .bg-template {
            position: absolute;
            top: 0;
            left: 0;
            width: 297mm;
            height: 210mm;
            display: block;
            z-index: 1;
        }

        .overlay {
            position: absolute;
            top: 0;
            left: 0;
            width: 297mm;
            height: 210mm;
            z-index: 2;
        }

        .exec-serial {
            position: absolute;
            text-align: right;
            font-family: 'DejaVu Sans', Arial, Helvetica, sans-serif;
            color: #111827;
            font-weight: normal;
            z-index: 3;
        }

        .exec-name {
            position: absolute;
            left: 22mm;
            right: 22mm;
            text-align: center;
            font-family: 'Times-Italic', 'DejaVu Serif', Georgia, serif;
            font-style: italic;
            font-weight: normal;
            color: #b68635;
            white-space: nowrap;
            overflow: hidden;
            z-index: 3;
        }

        .exec-meta {
            position: absolute;
            text-align: center;
            font-family: 'DejaVu Serif', 'Times-Roman', Georgia, serif;
            color: #1f2937;
            line-height: 1.38;
            z-index: 3;
        }

        .exec-meta .meta-line {
            margin: 0;
            padding: 0;
            line-height: 1.38;
        }

        .exec-meta strong {
            font-weight: bold;
            color: #111827;
        }

        .exec-qr {
            position: absolute;
            background: #ffffff;
            padding: 0.6mm;
            box-sizing: border-box;
            z-index: 3;
        }

        .exec-qr-img {
            width: 100%;
            height: 100%;
            display: block;
        }
    </style>
</head>
<body>
    @php
        $L = $layout ?? [];
        if (empty($L)) {
            $layoutPath = storage_path('app/cert_layout.json');
            $L = file_exists($layoutPath) ? json_decode(file_get_contents($layoutPath), true) : [];
        }

        $sTop   = $L['exec_serial_no']['top'] ?? 10.8;
        $sRight = $L['exec_serial_no']['right'] ?? 11.0;
        $sWidth = $L['exec_serial_no']['width'] ?? 110;
        $sFs    = $L['exec_serial_no']['font_size'] ?? 10.0;

        $nTop  = $L['exec_recipient_name']['top'] ?? 65.5;
        $nLeft = $L['exec_recipient_name']['left'] ?? 0;
        $nBaseFs = $L['exec_recipient_name']['font_size'] ?? 28.0;
        $nameStr = trim($user->name ?? '');
        $nameLen = mb_strlen($nameStr);
        $nFs = ($nameLen > 42) ? min($nBaseFs, 20.5) : (($nameLen > 32) ? min($nBaseFs, 23.5) : (($nameLen > 24) ? min($nBaseFs, 26.0) : $nBaseFs));

        $mTop  = $L['exec_meta_block']['top'] ?? 130.0;
        $mLeft = $L['exec_meta_block']['left'] ?? 98.5;
        $mW    = $L['exec_meta_block']['width'] ?? 100;
        $mFs   = $L['exec_meta_block']['font_size'] ?? 9.5;

        $qlTop  = $L['exec_qr_left']['top'] ?? 147.2;
        $qlLeft = $L['exec_qr_left']['left'] ?? 67.5;
        $qSize  = $L['exec_qr_left']['size'] ?? 20.0;

        $qrTop  = $L['exec_qr_right']['top'] ?? 147.2;
        $qrLeft = $L['exec_qr_right']['left'] ?? 205.5;

        $issueCarbon = \Carbon\Carbon::parse($certificate->date_of_issue ?? now());
        $placeRaw = $certificate->place_of_issue ?? 'Jakarta';
        $placeShort = trim(preg_replace('/,\s*Indonesia$/i', '', $placeRaw)) ?: 'Jakarta';

        if (empty($templateBase64)) {
            $tplFile = resource_path('images/template_executive_front.png');
            if (file_exists($tplFile)) {
                $templateBase64 = base64_encode(file_get_contents($tplFile));
            }
        }
        if (empty($templateBackBase64)) {
            $tplBackFile = resource_path('images/template_executive_back.png');
            if (file_exists($tplBackFile)) {
                $templateBackBase64 = base64_encode(file_get_contents($tplBackFile));
            }
        }
    @endphp

    {{-- ==================== PAGE 1: EXECUTIVE FRONT ==================== --}}
    <div class="cert-page cert-page-front">
        @if($templateBase64 ?? false)
            <img class="bg-template" src="data:image/png;base64,{{ $templateBase64 }}" alt="Executive Certificate Front">
        @endif

        <div class="overlay">
            {{-- Serial Number --}}
            <div class="exec-serial" style="top: {{ $sTop }}mm; right: {{ $sRight }}mm; width: {{ $sWidth }}mm; font-size: {{ $sFs }}pt;">
                Certificate Serial No. &nbsp;{{ $certificate->serial_number }}
            </div>

            {{-- Recipient Name --}}
            <div class="exec-name" style="top: {{ $nTop }}mm; left: {{ 22 + $nLeft }}mm; right: {{ 22 - $nLeft }}mm; height: 12.5mm; line-height: 12.5mm; font-size: {{ $nFs }}pt;">
                {{ $nameStr }}
            </div>

            {{-- Grade, Date of Issue, Place of Issue (NO Date of Expiry for Executive) --}}
            <div class="exec-meta" style="top: {{ $mTop }}mm; left: {{ $mLeft }}mm; width: {{ $mW }}mm; font-size: {{ $mFs }}pt;">
                <div class="meta-line"><strong>Grade:</strong> {{ $certificate->grade ?? 'Excellent' }}</div>
                <div class="meta-line"><strong>Date of issue:</strong> {{ $issueCarbon->format('F d, Y') }}</div>
                <div class="meta-line"><strong>Place of issue:</strong> {{ $placeShort }}</div>
            </div>

            {{-- Left QR Code --}}
            @if($qrImageBase64 ?? false)
                <div class="exec-qr" style="top: {{ $qlTop }}mm; left: {{ $qlLeft }}mm; width: {{ $qSize }}mm; height: {{ $qSize }}mm;">
                    <img class="exec-qr-img" src="data:image/svg+xml;base64,{{ $qrImageBase64 }}" alt="QR Verification Left">
                </div>
            @endif

            {{-- Right QR Code --}}
            @if($qrImageBase64 ?? false)
                <div class="exec-qr" style="top: {{ $qrTop }}mm; left: {{ $qrLeft }}mm; width: {{ $qSize }}mm; height: {{ $qSize }}mm;">
                    <img class="exec-qr-img" src="data:image/svg+xml;base64,{{ $qrImageBase64 }}" alt="QR Verification Right">
                </div>
            @endif
        </div>
    </div>

    {{-- ==================== PAGE 2: EXECUTIVE BACK ==================== --}}
    @if($templateBackBase64 ?? false)
        <div class="cert-page cert-page-back">
            <img class="bg-template" src="data:image/png;base64,{{ $templateBackBase64 }}" alt="Executive Certificate Back">
        </div>
    @endif
</body>
</html>
