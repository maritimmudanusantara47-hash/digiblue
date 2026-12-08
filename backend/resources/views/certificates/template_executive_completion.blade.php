<!DOCTYPE html>
<html lang="id">
<head>
    <meta charset="UTF-8">
    <title>Certificate of Completion – {{ $user->name }}</title>
    <style>
        @if(file_exists(resource_path('fonts/PinyonScript-Regular.ttf')))
        @font-face {
            font-family: 'Pinyon Script';
            font-style: normal;
            font-weight: normal;
            src: url("{{ str_replace('\\', '/', resource_path('fonts/PinyonScript-Regular.ttf')) }}") format("truetype");
        }
        @endif

        * { margin: 0; padding: 0; box-sizing: border-box; }
        @page { margin: 0; size: 297mm 210mm landscape; }

        html, body {
            margin: 0;
            padding: 0;
            width: 297mm;
            height: 210mm;
            font-family: 'DejaVu Sans', Arial, Helvetica, sans-serif;
            background: #051633;
            -webkit-print-color-adjust: exact;
        }

        .cert-page {
            width: 297mm;
            height: 210mm;
            max-height: 210mm;
            position: relative;
            overflow: hidden;
            background: #051633;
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

        .exec-comp-name {
            position: absolute;
            left: 24mm;
            right: 24mm;
            text-align: center;
            font-family: 'Pinyon Script', 'Times-Italic', 'DejaVu Serif', Georgia, serif;
            font-style: normal;
            font-weight: normal;
            color: #edd076;
            white-space: nowrap;
            overflow: hidden;
            z-index: 3;
        }

        .exec-comp-part-date {
            position: absolute;
            left: 0;
            right: 0;
            text-align: center;
            font-family: 'DejaVu Sans', Arial, Helvetica, sans-serif;
            font-weight: bold;
            color: #ffffff;
            background: transparent;
            z-index: 3;
        }

        .exec-comp-issue-date {
            position: absolute;
            left: 0;
            right: 0;
            text-align: center;
            font-family: 'DejaVu Sans', Arial, Helvetica, sans-serif;
            font-weight: normal;
            color: #ffffff;
            background: transparent;
            z-index: 3;
        }

        .exec-comp-back-text {
            position: absolute;
            font-family: 'DejaVu Sans', Arial, Helvetica, sans-serif;
            font-weight: normal;
            color: #ffffff;
            background: transparent;
            white-space: nowrap;
            z-index: 3;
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

        $nTop    = $L['exec_comp_recipient_name']['top'] ?? 73.5;
        $nLeft   = $L['exec_comp_recipient_name']['left'] ?? 0;
        $nBaseFs = $L['exec_comp_recipient_name']['font_size'] ?? 34.0;
        $nameStr = trim($user->name ?? '');
        $nameLen = mb_strlen($nameStr);
        $nFs = ($nameLen > 42) ? min($nBaseFs, 23.0) : (($nameLen > 32) ? min($nBaseFs, 27.0) : (($nameLen > 24) ? min($nBaseFs, 30.5) : $nBaseFs));

        $pTop  = $L['exec_comp_date_participation']['top'] ?? 139.5;
        $pLeft = $L['exec_comp_date_participation']['left'] ?? 0;
        $pFs   = $L['exec_comp_date_participation']['font_size'] ?? 10.5;

        $iTop  = $L['exec_comp_date_issue']['top'] ?? 150.8;
        $iLeft = $L['exec_comp_date_issue']['left'] ?? 0;
        $iFs   = $L['exec_comp_date_issue']['font_size'] ?? 10.5;

        $bnTop  = $L['exec_comp_back_name']['top'] ?? 18.6;
        $bnLeft = $L['exec_comp_back_name']['left'] ?? 23.0;
        $bnFs   = $L['exec_comp_back_name']['font_size'] ?? 10.0;

        $brTop  = $L['exec_comp_back_reg_no']['top'] ?? 24.4;
        $brLeft = $L['exec_comp_back_reg_no']['left'] ?? 47.8;
        $brFs   = $L['exec_comp_back_reg_no']['font_size'] ?? 10.0;

        $backRegNo = $regNo ?? ($certificate->serial_number ?? '');

        $rawPartDate = trim((string) ($participationDate ?? '21 May - 06 June 2026'));
        $partDateDisplay = preg_match('/^on\s+/i', $rawPartDate) ? $rawPartDate : "on {$rawPartDate}";

        if (!empty($dateIssueText ?? null)) {
            $issueDateDisplay = trim((string) $dateIssueText);
        } else {
            $issueCarbon = \Carbon\Carbon::parse($certificate->date_of_issue ?? now());
            $placeRaw = $certificate->place_of_issue ?? 'Jakarta';
            $placeShort = trim(explode(',', $placeRaw)[0]) ?: 'Jakarta';
            $issueDateDisplay = $placeShort . ', ' . $issueCarbon->format('d F Y');
        }

        if (empty($templateFrontBase64)) {
            $tplFile = resource_path('images/template_executive_completion_front.png');
            if (file_exists($tplFile)) {
                $templateFrontBase64 = base64_encode(file_get_contents($tplFile));
            }
        }
        if (empty($templateBackBase64)) {
            $tplBackFile = resource_path('images/template_executive_completion_back.png');
            if (file_exists($tplBackFile)) {
                $templateBackBase64 = base64_encode(file_get_contents($tplBackFile));
            }
        }
    @endphp

    {{-- ==================== PAGE 1: EXECUTIVE COMPLETION FRONT ==================== --}}
    <div class="cert-page cert-page-front">
        @if($templateFrontBase64 ?? false)
            <img class="bg-template" src="data:image/png;base64,{{ $templateFrontBase64 }}" alt="Executive Completion Certificate Front">
        @endif

        <div class="overlay">
            {{-- Recipient Name --}}
            <div class="exec-comp-name" style="top: {{ $nTop }}mm; left: {{ 24 + $nLeft }}mm; right: {{ 24 - $nLeft }}mm; height: 14mm; line-height: 14mm; font-size: {{ $nFs }}pt;">
                {{ $nameStr }}
            </div>

            {{-- Date of Participation --}}
            <div class="exec-comp-part-date" style="top: {{ $pTop }}mm; left: {{ $pLeft }}mm; width: 297mm; font-size: {{ $pFs }}pt;">
                {{ $partDateDisplay }}
            </div>

            {{-- Place & Issue Date --}}
            <div class="exec-comp-issue-date" style="top: {{ $iTop }}mm; left: {{ $iLeft }}mm; width: 297mm; font-size: {{ $iFs }}pt;">
                {{ $issueDateDisplay }}
            </div>
        </div>
    </div>

    {{-- ==================== PAGE 2: EXECUTIVE COMPLETION BACK ==================== --}}
    @if($templateBackBase64 ?? false)
        <div class="cert-page cert-page-back">
            <img class="bg-template" src="data:image/png;base64,{{ $templateBackBase64 }}" alt="Executive Completion Certificate Back">

            <div class="overlay">
                <div class="exec-comp-back-text" style="top: {{ $bnTop }}mm; left: {{ $bnLeft }}mm; font-size: {{ $bnFs }}pt;">
                    {{ $nameStr }}
                </div>

                <div class="exec-comp-back-text" style="top: {{ $brTop }}mm; left: {{ $brLeft }}mm; font-size: {{ $brFs }}pt;">
                    {{ $backRegNo }}
                </div>
            </div>
        </div>
    @endif
</body>
</html>
