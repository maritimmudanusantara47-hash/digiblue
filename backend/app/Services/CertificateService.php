<?php

namespace App\Services;

use App\Models\Certificate;
use App\Models\Enrollment;
use Illuminate\Support\Str;
use SimpleSoftwareIO\QrCode\Facades\QrCode;

class CertificateService
{
    /**
     * Dapatkan kode track 3 huruf sesuai peminatan/kursus
     * - Foundation: null
     * - Blue Business Development (BizDev): BZD
     * - Blue Carbon: BCB
     * - Blue Community Development: BCD
     * - Blue Circular Economy: BCE
     * - Blue Data Intelligence: BDI
     * - Blue Energy: BEC
     * - Blue Farming: BFM
     * - Blue Finance: BFN
     * - Blue Food: BFD
     * - Blue Shipping: BSP
     * - Blue Tourism: BTR
     * - Blue Port: BPT
     * - Executive / Lainnya: EXEC
     */
    public function getTrackCode(?\App\Models\Course $course): ?string
    {
        if (!$course) {
            return null;
        }

        $title = strtolower($course->title ?? '');
        $slug = strtolower($course->slug ?? '');
        $levelCode = strtolower($course->certificationLevel->code ?? '');

        if ($levelCode === 'fnd' || str_contains($slug, 'foundation') || str_contains($title, 'foundation')) {
            return null;
        }

        if (in_array($levelCode, ['exe', 'exec'], true) || str_contains($slug, 'executive') || str_contains($title, 'executive') || str_contains($title, 'exec.')) {
            return 'EXEC';
        }

        if (str_contains($slug, 'business') || str_contains($title, 'business') || str_contains($slug, 'bizdev') || str_contains($title, 'bizdev')) {
            return 'BZD';
        }
        if (str_contains($slug, 'carbon') || str_contains($title, 'carbon')) {
            return 'BCB';
        }
        if (str_contains($slug, 'community') || str_contains($title, 'community')) {
            return 'BCD';
        }
        if (str_contains($slug, 'circular') || str_contains($title, 'circular')) {
            return 'BCE';
        }
        if (str_contains($slug, 'data') || str_contains($title, 'data')) {
            return 'BDI';
        }
        if (str_contains($slug, 'energy') || str_contains($title, 'energy')) {
            return 'BEC';
        }
        if (str_contains($slug, 'farming') || str_contains($title, 'farming')) {
            return 'BFM';
        }
        if (str_contains($slug, 'finance') || str_contains($title, 'finance')) {
            return 'BFN';
        }
        if (str_contains($slug, 'food') || str_contains($title, 'food')) {
            return 'BFD';
        }
        if (str_contains($slug, 'shipping') || str_contains($title, 'shipping')) {
            return 'BSP';
        }
        if (str_contains($slug, 'tourism') || str_contains($title, 'tourism')) {
            return 'BTR';
        }
        if (str_contains($slug, 'port') || str_contains($title, 'port')) {
            return 'BPT';
        }

        return null;
    }

    /**
     * Generate dual serial numbers sesuai pola Digibluecamp:
     * - Foundation:     CBEC/ID/{BULAN_ROMAWI}/{TAHUN}{URUTAN_4_DIGIT} (URL: CBECID{BULAN_ROMAWI}{TAHUN}{URUTAN}{3_RANDOM_CHARS})
     * - Specialization: CBEC/{TRACK}/ID/{BULAN_ROMAWI}/{TAHUN}{URUTAN_4_DIGIT} (URL: CBEC{TRACK}ID{BULAN_ROMAWI}{TAHUN}{URUTAN}{3_RANDOM_CHARS})
     */
    public function generateSerialNumbers(int $sequence, ?\DateTimeInterface $date = null, ?string $trackCode = null): array
    {
        $date = $date ?? now();
        $year = $date->format('Y');
        $monthRoman = $this->toRoman((int) $date->format('n'));
        $seq = str_pad($sequence, 4, '0', STR_PAD_LEFT);
        $randomKey = strtoupper(Str::random(3));

        if (!empty($trackCode)) {
            $serialNumber = "CBEC/{$trackCode}/ID/{$monthRoman}/{$year}{$seq}";
            $serialUrlKey = "CBEC{$trackCode}ID{$monthRoman}{$year}{$seq}{$randomKey}";
        } else {
            $serialNumber = "CBEC/ID/{$monthRoman}/{$year}{$seq}";
            $serialUrlKey = "CBECID{$monthRoman}{$year}{$seq}{$randomKey}";
        }

        return [
            'serial_number' => $serialNumber,
            'serial_url_key' => $serialUrlKey,
        ];
    }

    /**
     * Generate Registration Number untuk sertifikat CBETC (Training Course / Field Study / Critical Thinking)
     * Format:
     * - Foundation:     CBETC{seq3}{month2}{year4}          contoh: CBETC001062026 atau CBETC112112025
     * - Specialization: CBETC{TRACK}{seq3}{month2}{year4}    contoh: CBETCBZD001052026, CBETCBSP001032026, CBETCBCB001112025, CBETCEXE001062026
     */
    public function generateCbetcRegNo(int $sequence, ?\DateTimeInterface $date = null, ?string $trackCode = null): string
    {
        $date = $date ?? now();
        $year = $date->format('Y');
        $month = $date->format('m');
        $seq = str_pad($sequence, 3, '0', STR_PAD_LEFT);

        if (!empty($trackCode)) {
            return "CBETC{$trackCode}{$seq}{$month}{$year}";
        }

        return "CBETC{$seq}{$month}{$year}";
    }

    /**
     * Dapatkan CBETC Reg No untuk model Certificate
     * Mendukung custom date (dinamis sesuai tanggal cetak/terbit)
     */
    public function getCbetcRegNoForCertificate(Certificate $cert, ?\DateTimeInterface $customDate = null): string
    {
        $course = $cert->enrollment?->course;
        $trackCode = $this->getTrackCode($course);
        $issueDate = $customDate ?? ($cert->date_of_issue ? new \DateTime($cert->date_of_issue) : now());

        $seq = 1;
        $year = $issueDate->format('Y');

        if (preg_match('/' . $year . '(\d+)$/', $cert->serial_number, $ym)) {
            $seq = (int) $ym[1];
        } elseif (preg_match('/(\d{3,4})$/', $cert->serial_number, $matches)) {
            $seq = (int) $matches[1];
        }

        return $this->generateCbetcRegNo($seq, $issueDate, $trackCode);
    }

    /**
     * Dapatkan sequence berikutnya (nomor urut peserta selanjutnya per tahun dan track)
     * Dimulai dari default 0 peserta (sehingga peserta pertama adalah 1 / 0001 / 001)
     * Setiap ganti tahun, hitungan otomatis reset ke 0 lagi.
     */
    public function getNextSequence(?int $year = null, ?string $trackCode = null): int
    {
        $year = $year ?? (int) date('Y');

        $serials = Certificate::whereNotNull('serial_number')
            ->where('serial_number', 'like', "%{$year}%")
            ->pluck('serial_number');

        $maxSeq = 0;

        foreach ($serials as $sn) {
            $sn = trim((string) $sn);
            if (empty($sn)) {
                continue;
            }

            // Validasi kecocokan track
            if (!empty($trackCode)) {
                // Spesialisasi: harus memiliki /{trackCode}/ID/
                if (!preg_match('#/' . preg_quote($trackCode, '#') . '/ID/#i', $sn)) {
                    continue;
                }
            } else {
                // Foundation: format harus CBEC/ID/
                if (!preg_match('#^CBEC/ID/#i', $sn)) {
                    continue;
                }
            }

            // Pola: {year}(\d+) di akhir nomor seri
            if (preg_match('/' . $year . '(\d{1,6})$/', $sn, $matches)) {
                $seqVal = (int) $matches[1];
                if ($seqVal > $maxSeq) {
                    $maxSeq = $seqVal;
                }
            }
        }

        return $maxSeq + 1;
    }

    /**
     * Convert integer bulan ke angka Romawi
     */
    private function toRoman(int $month): string
    {
        $map = [
            1 => 'I',
            2 => 'II',
            3 => 'III',
            4 => 'IV',
            5 => 'V',
            6 => 'VI',
            7 => 'VII',
            8 => 'VIII',
            9 => 'IX',
            10 => 'X',
            11 => 'XI',
            12 => 'XII',
        ];

        return $map[$month] ?? 'I';
    }

    /**
     * Generate QR Code PNG dan simpan ke storage
     * Return: path relatif file QR
     */
    public function generateQrCode(string $serialUrlKey): string
    {
        $verificationUrl = config('app.tbe_base_url', 'https://theblueeconomist.org')
            . "/certification/{$serialUrlKey}";

        $qrPath = "certificates/qr/{$serialUrlKey}.png";

        QrCode::format('png')
            ->size(300)
            ->errorCorrection('H')
            ->generate($verificationUrl, storage_path("app/public/{$qrPath}"));

        return $qrPath;
    }

    /**
     * Check apakah peserta memenuhi syarat untuk terbit sertifikat (100% tuntas)
     */
    public function isEligibleForCertificate(Enrollment $enrollment): array
    {
        $course = $enrollment->course;
        $level = $course?->certificationLevel;

        if (!$course) {
            return ['eligible' => false, 'reason' => 'Kursus tidak ditemukan.'];
        }

        // Ambil semua konten wajib dalam kursus ini
        $allSections = $course->sections()->with('contents')->get();
        $allContents = $allSections->flatMap->contents;

        if ($allContents->isEmpty()) {
            return ['eligible' => false, 'reason' => 'Kursus belum memiliki konten materi.'];
        }

        $user = $enrollment->user;
        $submissions = $user->submissions()
            ->whereIn('content_id', $allContents->pluck('id'))
            ->get()
            ->keyBy('content_id');

        $isFieldTripAttended = (bool) $enrollment->attended_field_trip;

        foreach ($allContents as $content) {
            // Jika konten ini adalah field_study:
            if ($content->content_type === 'field_study') {
                // Kehadiran bersifat opsional.
                // Jika hadir (attended_field_trip = true), peserta berhak atas sertifikat field study tambahan dan modul critical thinking dibebaskan.
                // Jika tidak hadir, modul critical thinking wajib dikerjakan dan peserta tidak mendapatkan sertifikat field study.
                continue;
            }

            // Jika konten ini adalah critical_thinking:
            if ($content->content_type === 'critical_thinking') {
                if ($isFieldTripAttended) {
                    continue; // Peserta ikut field study, dibebaskan dari modul critical thinking
                }
                // Jika tidak ikut field study, critical thinking WAJIB dikerjakan & dinilai
                $sub = $submissions->get($content->id);
                if (!$sub || $sub->score === null) {
                    return [
                        'eligible' => false,
                        'reason' => 'Modul Critical Thinking belum diselesaikan atau belum dinilai.',
                    ];
                }
                continue;
            }

            // Untuk semua tipe konten lainnya (pdf_module, video_embed, mcq_quiz, essay_task, oral_video_task):
            $sub = $submissions->get($content->id);
            if (!$sub) {
                return [
                    'eligible' => false,
                    'reason' => "Materi '{$content->title}' belum diselesaikan.",
                ];
            }

            if ($sub->score === null) {
                return [
                    'eligible' => false,
                    'reason' => "Tugas '{$content->title}' masih menunggu penilaian assessor.",
                ];
            }

            // Untuk MCQ, pastikan lulus (skor >= 70)
            if ($content->content_type === 'mcq_quiz' && (float) $sub->score < 70) {
                return [
                    'eligible' => false,
                    'reason' => "Kuis '{$content->title}' belum mencapai nilai kelulusan minimal (70).",
                ];
            }
        }

        // Cek apakah enrollment terikat pada Batch tertentu
        if ($enrollment->batch_id) {
            $batch = $enrollment->batch ?? \App\Models\CourseBatch::find($enrollment->batch_id);
            if ($batch && $batch->certificate_issue_date) {
                $releaseDate = \Carbon\Carbon::parse($batch->certificate_issue_date)->startOfDay();
                if (now()->startOfDay()->lt($releaseDate)) {
                    return [
                        'eligible' => false,
                        'coursework_completed' => true,
                        'scheduled_release_date' => $batch->certificate_issue_date->toDateString(),
                        'batch_name' => $batch->batch_name,
                        'reason' => "Seluruh materi & tugas telah tuntas! Sertifikat resmi untuk {$batch->batch_name} dijadwalkan terbit pada " . $releaseDate->locale('id')->isoFormat('D MMMM Y') . '.',
                    ];
                }
            }
        }

        return ['eligible' => true, 'reason' => null];
    }

    /**
     * Otomatis terbitkan sertifikat jika enrollment sudah eligible (100% selesai)
     */
    public function autoIssueCertificateIfEligible(Enrollment $enrollment): ?Certificate
    {
        // Jika sudah punya sertifikat, kembalikan sertifikat existing
        $existing = Certificate::where('enrollment_id', $enrollment->id)->first();
        if ($existing) {
            return $existing;
        }

        $eligibility = $this->isEligibleForCertificate($enrollment);
        if (!$eligibility['eligible']) {
            return null;
        }

        // Hitung rata-rata nilai submission untuk menentukan grade
        $course = $enrollment->course;
        $avgScore = (float) ($enrollment->user->submissions()
            ->whereHas('content', function ($q) use ($course) {
                $q->whereHas('section', fn($s) => $s->where('course_id', $course->id));
            })
            ->whereNotNull('score')
            ->avg('score') ?? 85);

        $grade = 'Standard';
        if ($avgScore >= 90) {
            $grade = 'Excellent';
        } elseif ($avgScore >= 75) {
            $grade = 'Good';
        }

        // Tentukan tanggal terbit sertifikat:
        // - Untuk batch: gunakan tanggal resmi certificate_issue_date dari batch jika diset admin
        // - Untuk self-paced: otomatis mengikuti kapan menyelesaikan task (now())
        $dateObj = now();
        if ($enrollment->batch_id) {
            $batch = $enrollment->batch ?? \App\Models\CourseBatch::find($enrollment->batch_id);
            if ($batch && $batch->certificate_issue_date) {
                $dateObj = \Carbon\Carbon::parse($batch->certificate_issue_date);
            }
        }

        $year = (int) $dateObj->format('Y');
        $trackCode = $this->getTrackCode($course);
        $sequence = $this->getNextSequence($year, $trackCode);
        $serials = $this->generateSerialNumbers($sequence, $dateObj, $trackCode);

        $certificate = Certificate::create([
            'enrollment_id' => $enrollment->id,
            'user_id' => $enrollment->user_id,
            'serial_number' => $serials['serial_number'],
            'serial_url_key' => $serials['serial_url_key'],
            'grade' => $grade,
            'date_of_issue' => $dateObj->toDateString(),
            'place_of_issue' => 'Jakarta, Indonesia',
            'sync_status' => 'pending',
        ]);

        $enrollment->update(['status' => 'completed']);

        // Notifikasi ke Peserta & Admin bahwa sertifikat resmi telah terbit
        try {
            $user = $enrollment->user;
            $courseTitle = $course->title ?? 'Kursus Kompetensi';
            $notifService = app(NotificationService::class);
            $notifService->send(
                $enrollment->user_id,
                "Selamat! Sertifikat Resmi Anda Telah Terbit",
                "Sertifikat kompetensi '{$courseTitle}' (No: {$serials['serial_number']}) telah resmi diterbitkan. Anda kini dapat mengunduhnya.",
                'certificate_issued',
                '/student/certificates',
                'certificate-badge-1'
            );
            $notifService->notifyAdmins(
                "Sertifikat Baru Diterbitkan",
                "Sertifikat {$serials['serial_number']} ({$courseTitle}) otomatis terbit untuk peserta {$user->name}.",
                'certificate_issued',
                '/admin/certificates',
                'certificate-badge-1'
            );
        } catch (\Throwable $e) {
            \Illuminate\Support\Facades\Log::warning("Notification trigger certificate_issued error: " . $e->getMessage());
        }

        // Sinkronisasi otomatis ke The Blue Economist via Queue Job (asinkron)
        try {
            \App\Jobs\SyncCertificateToTBEJob::dispatch($certificate);
        } catch (\Throwable $e) {
            try {
                app(TheBlueEconomistService::class)->syncCertificate($certificate);
            } catch (\Throwable $ex) {
                \Illuminate\Support\Facades\Log::warning("Auto-sync certificate {$certificate->id} ke TBE gagal: " . $ex->getMessage());
            }
        }

        return $certificate;
    }

    /**
     * Default curriculum data for certificates of completion (Field Study / Critical Thinking)
     */
    public function defaultCurriculum(): array
    {
        return [
            'foundation' => [
                'title' => 'CURRICULUM STRUCTURE',
                'modules' => [
                    [
                        'no' => 1,
                        'title' => 'Integrated Blue Economy and Ocean Governance',
                        'topics' => [
                            'Integrated frameworks and global principles of blue economy governance',
                            'Cross-sector coordination among fisheries, energy, and maritime industries',
                            'Inclusive and transparent governance models for sustainable ocean management',
                            'Best practices in policy implementation and stakeholder collaboration',
                            'Indonesia\'s role in global ocean governance initiatives',
                        ],
                        'hours' => '5',
                    ],
                    [
                        'no' => 2,
                        'title' => 'Blue Industry and ESG Alignment',
                        'topics' => [
                            'ESG (Environmental, Social, and Governance) principles in marine-based sectors',
                            'Sustainability standards and responsible business frameworks in blue industries',
                            'ESG-driven innovations across fisheries, aquaculture, shipping, and tourism',
                            'Risk management and sustainability reporting mechanisms',
                            'Investment trends and opportunities in ESG-aligned blue enterprises',
                        ],
                        'hours' => '5',
                    ],
                    [
                        'no' => 3,
                        'title' => 'Blue Ecosystem and Resources Valuation',
                        'topics' => [
                            'Assessment of key ecosystem services in marine and coastal environments',
                            'Valuation methods to quantify the economic and ecological benefits of blue ecosystems',
                            'Natural capital accounting into sustainable ocean policies and strategies',
                            'Real-world examples of ecosystem-based management and valuation',
                            'Valuation outcomes to inform blue economy investment and conservation planning',
                        ],
                        'hours' => '5',
                    ],
                    [
                        'no' => 4,
                        'title' => 'Blue Economy Field Study',
                        'topics' => [
                            'Practical insights into sustainable marine and coastal resource management through direct field observation, case studies, and applied learning activities',
                            'Systems thinking for sustainable marine and coastal development',
                            'Problem-solving for real-world blue economy challenges',
                        ],
                        'hours' => '15',
                    ],
                ],
                'total_hours' => '30',
                'total_credits' => '1.5 ECTS',
            ],
        ];
    }

    /**
     * Dapatkan data kurikulum untuk kursus tertentu (dengan penyesuaian Field Study / Critical Thinking)
     */
    public function getCurriculumForCourse(?\App\Models\Course $course, string $type = 'field_study'): array
    {
        $currPath = storage_path('app/cert_curriculum.json');
        $allCurriculum = file_exists($currPath)
            ? json_decode(file_get_contents($currPath), true)
            : $this->defaultCurriculum();

        $courseSlug = $course->slug ?? 'foundation';
        $courseTitle = strtolower($course->title ?? '');
        $isFoundation = str_contains($courseSlug, 'foundation') || str_contains($courseTitle, 'foundation');

        $currKey = $isFoundation ? 'foundation' : $courseSlug;
        $curriculum = $allCurriculum[$currKey] ?? ($allCurriculum['foundation'] ?? $this->defaultCurriculum()['foundation']);

        // Jika tipe Critical Thinking, sesuaikan judul modul ke-4
        if ($type === 'critical_thinking' && isset($curriculum['modules'][3])) {
            $curriculum['modules'][3]['title'] = 'Blue Economy Critical Thinking';
        }

        return $curriculum;
    }

    /**
     * Generate format nama file download PDF yang rapi dan konsisten:
     * - Competence:          Certificate-Competence-{CourseName}-{UserName}-{SerialNumber}.pdf
     * - Field Study:         Certificate-Completion-Field-Study-{CourseName}-{UserName}-{RegNo}.pdf
     * - Critical Thinking:   Certificate-Completion-Critical-Thinking-{CourseName}-{UserName}-{RegNo}.pdf
     * - Executive Completion: Certificate-Completion-Executive-{UserName}-{RegNo}.pdf
     */
    public function generateCertificateFileName(Certificate $cert, ?string $type = null, ?string $code = null): string
    {
        $course = $cert->enrollment?->course;
        $courseTitle = $course?->title ?? '';
        $courseSlug = $course?->slug ?? '';
        $levelCode = strtolower($course?->certificationLevel?->code ?? '');
        $userName = $cert->user?->name ?? 'Peserta';

        $cleanCourse = 'Foundation';
        $combined = strtolower($courseSlug . ' ' . $courseTitle);
        if (str_contains($combined, 'foundation')) {
            $cleanCourse = 'Foundation';
        } elseif (in_array($levelCode, ['exe', 'exec'], true) || str_contains($combined, 'executive') || str_contains($combined, 'exec.')) {
            $cleanCourse = 'Executive';
        } else {
            $specMap = [
                'blue-business-development' => 'Blue-Business-Development',
                'blue-carbon' => 'Blue-Carbon',
                'blue-community-development' => 'Blue-Community-Development',
                'blue-circular-economy' => 'Blue-Circular-Economy',
                'blue-data-intelligence' => 'Blue-Data-Intelligence',
                'blue-energy' => 'Blue-Energy',
                'blue-farming' => 'Blue-Farming',
                'blue-finance' => 'Blue-Finance',
                'blue-food' => 'Blue-Food',
                'blue-port' => 'Blue-Port',
                'blue-shipping' => 'Blue-Shipping',
                'blue-tourism' => 'Blue-Tourism',
            ];

            $matched = null;
            foreach ($specMap as $k => $v) {
                if (str_contains($combined, $k) || str_contains($combined, str_replace('-', ' ', $k))) {
                    $matched = $v;
                    break;
                }
            }

            if ($matched) {
                $cleanCourse = $matched;
            } elseif (!empty($courseSlug)) {
                $cleanCourse = trim(preg_replace('/[^a-zA-Z0-9]+/', '-', ucwords(str_replace(['blue-', '-'], ['Blue ', ' '], $courseSlug))), '-');
            } else {
                $cleanCourse = 'Specialization';
            }
        }

        $cleanUser = trim(preg_replace('/[^a-zA-Z0-9]+/', '-', $userName), '-');
        if (empty($cleanUser)) {
            $cleanUser = 'Peserta';
        }

        if (empty($code)) {
            if (in_array($type, ['field_study', 'critical_thinking', 'executive_completion'], true)) {
                $code = $this->getCbetcRegNoForCertificate($cert);
            } else {
                $code = $cert->serial_number ?? '';
            }
        }

        $cleanCode = trim(preg_replace('/[^a-zA-Z0-9]+/', '-', $code), '-');
        $codeSuffix = !empty($cleanCode) ? "-{$cleanCode}" : '';

        if ($type === 'executive_completion') {
            return "Certificate-Completion-Executive-{$cleanUser}{$codeSuffix}.pdf";
        }

        if ($type === 'field_study') {
            return "Certificate-Completion-Field-Study-{$cleanCourse}-{$cleanUser}{$codeSuffix}.pdf";
        }

        if ($type === 'critical_thinking') {
            return "Certificate-Completion-Critical-Thinking-{$cleanCourse}-{$cleanUser}{$codeSuffix}.pdf";
        }

        return "Certificate-Competence-{$cleanCourse}-{$cleanUser}{$codeSuffix}.pdf";
    }

    /**
     * Deteksi apakah kursus/sertifikat termasuk level Executive
     */
    public function isExecutiveCertificate(Certificate $cert): bool
    {
        $course = $cert->enrollment?->course;
        $courseTitle = strtolower($course->title ?? '');
        $courseSlug = strtolower($course->slug ?? '');
        $levelName = strtolower($course->certificationLevel->name ?? '');
        $levelCode = strtolower($course->certificationLevel->code ?? '');
        $serial = strtoupper($cert->serial_number ?? '');

        return in_array($levelCode, ['exe', 'exec'], true)
            || str_contains($levelName, 'executive')
            || str_contains($courseSlug, 'executive')
            || str_contains($courseTitle, 'executive')
            || str_contains($courseTitle, 'exec.')
            || str_contains($serial, '/EXEC/');
    }

    /**
     * Render PDF Certificate of Competence (Foundation, Specialization, atau Executive)
     */
    public function renderCompetencePdf(Certificate $cert): \Barryvdh\DomPDF\PDF
    {
        $verificationUrl = config('app.tbe_base_url', 'https://theblueeconomist.org')
            . "/certification/{$cert->serial_url_key}";

        $qrSvg = (string) QrCode::format('svg')->size(140)->generate($verificationUrl);
        $qrImageBase64 = base64_encode($qrSvg);

        $course = $cert->enrollment?->course;
        $level = $course?->certificationLevel;
        $courseTitle = $course->title ?? '';
        $courseSlug = $course->slug ?? '';
        $levelName = $level->name ?? '';
        $levelCode = $level->code ?? '';

        $isFoundation = str_contains(strtolower($courseTitle), 'foundation')
            || str_contains(strtolower($courseSlug), 'foundation')
            || str_contains(strtolower($levelName), 'foundation')
            || strtolower($levelCode) === 'fnd'
            || strtolower($levelCode) === 'foundation';

        $isExecutive = !$isFoundation && $this->isExecutiveCertificate($cert);

        if ($isExecutive && view()->exists('certificates.template_executive')) {
            $frontPath = resource_path('images/template_executive_front.png');
            $backPath = resource_path('images/template_executive_back.png');
            $layoutPath = storage_path('app/cert_layout.json');
            $layout = file_exists($layoutPath) ? json_decode(file_get_contents($layoutPath), true) : [];

            return \Barryvdh\DomPDF\Facade\Pdf::loadView('certificates.template_executive', [
                'certificate' => $cert,
                'user' => $cert->user,
                'course' => $course,
                'level' => $level,
                'qrImageBase64' => $qrImageBase64,
                'templateBase64' => file_exists($frontPath) ? base64_encode(file_get_contents($frontPath)) : null,
                'templateBackBase64' => file_exists($backPath) ? base64_encode(file_get_contents($backPath)) : null,
                'layout' => $layout,
            ])->setPaper('a4', 'landscape');
        }

        $frontTemplateName = $isFoundation ? 'template_foundation.png' : 'template_CBEc.png';
        $templatePath = file_exists(resource_path("images/{$frontTemplateName}"))
            ? resource_path("images/{$frontTemplateName}")
            : (file_exists(resource_path('images/template_CBEc.png'))
                ? resource_path('images/template_CBEc.png')
                : resource_path('images/cbectemplate.jpg'));
        $templateBase64 = file_exists($templatePath)
            ? base64_encode(file_get_contents($templatePath))
            : null;

        $specBackPath = resource_path("images/template_cbec_back_{$courseSlug}.png");
        $hasCustomBackTemplate = false;

        if (!$isFoundation && file_exists($specBackPath)) {
            $templateBackPath = $specBackPath;
            $hasCustomBackTemplate = true;
        } else {
            $templateBackPath = resource_path('images/template_back.png');
        }

        $templateBackBase64 = file_exists($templateBackPath)
            ? base64_encode(file_get_contents($templateBackPath))
            : null;

        return \Barryvdh\DomPDF\Facade\Pdf::loadView('certificates.template', [
            'certificate' => $cert,
            'user' => $cert->user,
            'course' => $course,
            'level' => $level,
            'qrImageBase64' => $qrImageBase64,
            'templateBase64' => $templateBase64,
            'templateBackBase64' => $templateBackBase64,
            'hasCustomBackTemplate' => $hasCustomBackTemplate,
        ])->setPaper('a4', 'landscape');
    }

    /**
     * Tentukan teks tanggal partisipasi untuk Certificate of Completion (Executive):
     * 1. Override eksplisit (misal dari Template Designer / query param)
     * 2. Jadwal Batch (start_date - end_date / in_class_learning_date - certificate_issue_date)
     * 3. Default text dari cert_layout.json (exec_comp_date_participation.default_text)
     * 4. Fallback dari date_of_issue sertifikat
     */
    public function resolveParticipationDateForCertificate(Certificate $cert, ?string $override = null, ?array $layout = null): string
    {
        if (!empty(trim((string) $override))) {
            return trim((string) $override);
        }

        $enrollment = $cert->enrollment;
        $batch = $enrollment?->batch;
        if (!$batch && $enrollment?->batch_id) {
            $batch = \App\Models\CourseBatch::find($enrollment->batch_id);
        }

        if ($batch) {
            $start = $batch->start_date ?: $batch->in_class_learning_date;
            $end = $batch->end_date ?: $batch->certificate_issue_date;

            if ($start && $end) {
                $s = \Carbon\Carbon::parse($start);
                $e = \Carbon\Carbon::parse($end);

                if ($s->format('Y-m') === $e->format('Y-m')) {
                    return $s->format('d') . ' - ' . $e->format('d F Y');
                }
                if ($s->format('Y') === $e->format('Y')) {
                    return $s->format('d F') . ' - ' . $e->format('d F Y');
                }

                return $s->format('d F Y') . ' - ' . $e->format('d F Y');
            }

            if ($start) {
                $s = \Carbon\Carbon::parse($start);
                $e = \Carbon\Carbon::parse($cert->date_of_issue ?? now());

                return ($s->format('Y') === $e->format('Y'))
                    ? $s->format('d F') . ' - ' . $e->format('d F Y')
                    : $s->format('d F Y') . ' - ' . $e->format('d F Y');
            }
        }

        $layoutDefault = trim((string) ($layout['exec_comp_date_participation']['default_text'] ?? ''));
        if (!empty($layoutDefault)) {
            return $layoutDefault;
        }

        $issueCarbon = \Carbon\Carbon::parse($cert->date_of_issue ?? now());
        $startFallback = $issueCarbon->copy()->subDays(16);

        return ($startFallback->format('Y-m') === $issueCarbon->format('Y-m'))
            ? $startFallback->format('d') . ' - ' . $issueCarbon->format('d F Y')
            : $startFallback->format('d F') . ' - ' . $issueCarbon->format('d F Y');
    }

    /**
     * Render PDF Certificate of Completion untuk Executive & Leaders
     */
    public function renderExecutiveCompletionPdf(Certificate $cert, array $options = []): \Barryvdh\DomPDF\PDF
    {
        $layoutPath = storage_path('app/cert_layout.json');
        $layout = file_exists($layoutPath) ? json_decode(file_get_contents($layoutPath), true) : [];

        $frontPath = resource_path('images/template_executive_completion_front.png');
        $backPath = resource_path('images/template_executive_completion_back.png');

        $participationDate = $this->resolveParticipationDateForCertificate(
            $cert,
            $options['participation_date'] ?? null,
            $layout
        );

        $customDate = !empty($options['date']) ? new \DateTime($options['date']) : null;
        $regNo = !empty($options['reg_no'])
            ? (string) $options['reg_no']
            : $this->getCbetcRegNoForCertificate($cert, $customDate);

        return \Barryvdh\DomPDF\Facade\Pdf::loadView('certificates.template_executive_completion', [
            'certificate' => $cert,
            'user' => $cert->user,
            'course' => $cert->enrollment?->course,
            'level' => $cert->enrollment?->course?->certificationLevel,
            'regNo' => $regNo,
            'templateFrontBase64' => file_exists($frontPath) ? base64_encode(file_get_contents($frontPath)) : null,
            'templateBackBase64' => file_exists($backPath) ? base64_encode(file_get_contents($backPath)) : null,
            'layout' => $layout,
            'participationDate' => $participationDate,
            'dateIssueText' => $options['date_issue_text'] ?? null,
        ])->setPaper('a4', 'landscape');
    }
}
