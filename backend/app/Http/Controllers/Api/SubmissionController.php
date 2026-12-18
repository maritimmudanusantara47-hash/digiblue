<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\StudentSubmission;
use App\Models\CourseContent;
use App\Models\QuizQuestion;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class SubmissionController extends Controller
{
    /** Assessor/Admin: List semua submission yang perlu dinilai */
    public function index(Request $request): JsonResponse
    {
        $query = StudentSubmission::with(['user', 'content.section.course', 'gradedBy'])
            ->whereHas('content', function ($c) {
                $c->whereIn('content_type', ['essay_task', 'oral_video_task', 'critical_thinking', 'mcq_quiz', 'field_study', 'essay_presentation']);
            })
            ->where(function ($q) {
                $q->whereHas('content', fn($c) => $c->where('content_type', '!=', 'field_study'))
                  ->orWhere('essay_text', '!=', 'not_attending');
            })
            ->orderByDesc('created_at');

        // Filter by graded/pending status
        if ($request->filled('status')) {
            $status = $request->status;
            if ($status === 'graded') {
                $query->whereNotNull('score');
            } elseif ($status === 'pending') {
                $query->whereNull('score');
            } else {
                $query->where('status', $status);
            }
        }

        if ($request->filled('content_type')) {
            $query->whereHas('content', fn($c) => $c->where('content_type', $request->content_type));
        }

        $perPage     = min((int) $request->input('per_page', 20), 100);
        $submissions = $query->paginate($perPage);

        return response()->json(['data' => $submissions]);
    }

    /** Student: List submission milik user sendiri */
    public function mySubmissions(Request $request): JsonResponse
    {
        $submissions = StudentSubmission::with(['content'])
            ->where('user_id', $request->user()->id)
            ->get();

        return response()->json(['data' => $submissions]);
    }

    /** Peserta: Submit jawaban kuis, esai, atau video */
    public function store(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'content_id'     => 'required|exists:course_contents,id',
            'enrollment_id'  => 'nullable|exists:enrollments,id',
            'essay_text'     => 'nullable|string',
            'video_url'      => 'nullable|url',
            'file_share_url' => 'nullable|string|max:1000',
            'file'           => 'nullable|file|mimes:pdf,docx,doc,ppt,pptx,jpg,jpeg,png,webp|max:20480',
            // Frontend bisa pakai 'quiz_answers' atau 'mcq_answers'
            'quiz_answers'   => 'nullable|array',
            'mcq_answers'    => 'nullable|array',
        ]);

        $content = CourseContent::with('section.course')->findOrFail($validated['content_id']);
        $user    = $request->user();

        // Verifikasi kepemilikan kursus: User wajib terdaftar dan aktif di kursus yang memiliki konten ini
        $courseId = $content->section->course_id ?? null;
        if ($courseId) {
            $isStaff = in_array($user->role ?? '', ['admin', 'assessor']) || (method_exists($user, 'hasAnyRole') && $user->hasAnyRole(['admin', 'assessor']));
            if (!$isStaff) {
                if (!$user->hasVerifiedEmail()) {
                    return response()->json([
                        'message'          => 'Email Anda belum diverifikasi. Silakan lakukan verifikasi email Anda terlebih dahulu untuk mengumpulkan tugas.',
                        'email_unverified' => true,
                    ], 403);
                }

                $isEnrolled = \App\Models\Enrollment::where('user_id', $user->id)
                    ->where('course_id', $courseId)
                    ->whereIn('status', ['active', 'completed'])
                    ->exists();

                if (!$isEnrolled) {
                    return response()->json([
                        'message' => __('api.belum_terdaftar_kursus', ['default' => 'Kamu belum terdaftar atau kursus ini belum aktif pada akun kamu.']),
                    ], 403);
                }
            }
        }

        // Cek sudah pernah submit — untuk MCQ boleh retry jika belum lulus
        $existing = StudentSubmission::where('user_id', $user->id)
            ->where('content_id', $content->id)->first();

        if ($existing) {
            // PDF Module & Video: jika sudah ditandai, kembalikan data existing tanpa error
            if (in_array($content->content_type, ['pdf_module', 'video_embed'])) {
                return response()->json([
                    'message' => __('api.materi_ini_sudah_ditandai'),
                    'data'    => $existing,
                ], 200);
            }

            // MCQ: kalau sudah lulus (score >= 70) tidak boleh retry
            if ($content->content_type === 'mcq_quiz' && ($existing->score ?? 0) >= 70) {
                return response()->json([
                    'message' => __('api.kamu_sudah_lulus_kuis'),
                    'data'    => $existing,
                ], 409);
            }
            // MCQ & Field Study (jika ditolak/belum lulus): boleh retry — hapus submission lama
            if ($content->content_type === 'mcq_quiz' || ($content->content_type === 'field_study' && $existing->score !== null && $existing->score < 70)) {
                $existing->delete();
            } else {
                return response()->json([
                    'message' => __('api.kamu_sudah_pernah_mengumpulkan'),
                    'data'    => $existing,
                ], 409);
            }
        }

        $score         = null;
        $status        = 'submitted';
        $correctCount  = null;
        $mcqAnswersLog = null;

        // Normalisasi quiz_answers / mcq_answers → format { question_id: option_id }
        $quizAnswers = $validated['quiz_answers'] ?? $validated['mcq_answers'] ?? null;

        // quiz_answers dari frontend: [{question_id: X, option_id: Y}, ...]
        if (is_array($quizAnswers) && isset($quizAnswers[0]) && is_array($quizAnswers[0])) {
            $normalized = [];
            foreach ($quizAnswers as $a) {
                if (isset($a['question_id'], $a['option_id'])) {
                    $normalized[$a['question_id']] = $a['option_id'];
                }
            }
            $quizAnswers = $normalized;
        }

        // Jika MCQ: hitung skor otomatis
        if ($content->content_type === 'mcq_quiz' && !empty($quizAnswers)) {
            [$score, $correctCount] = $this->autoGradeMcq($quizAnswers);
            $status                 = 'graded';
            $mcqAnswersLog          = $quizAnswers;
        }

        // Jika Field Study:
        // - not_attending: langsung selesai (siswa memilih tidak ikut)
        // - attending: wajib melampirkan bukti dokumentasi (file/foto atau link) dan menunggu verifikasi admin/asesor
        $isFieldStudyNotAttending = $content->content_type === 'field_study' && ($validated['essay_text'] ?? '') === 'not_attending';
        if ($content->content_type === 'field_study') {
            if ($isFieldStudyNotAttending) {
                $score  = 100;
                $status = 'graded';
            } else {
                if (!$request->hasFile('file') && empty($validated['file_share_url'])) {
                    return response()->json([
                        'message' => 'Silakan unggah bukti dokumentasi (foto/PDF) atau tautan dokumentasi Field Study terlebih dahulu.',
                    ], 422);
                }
                $score  = null;
                $status = 'submitted';
            }
        }

        // Jika PDF Module / Video: peserta menandai telah selesai mempelajari materi
        if (in_array($content->content_type, ['pdf_module', 'video_embed'])) {
            $score  = 100;
            $status = 'graded';
        }

        $fileShareUrl = $validated['file_share_url'] ?? null;
        if ($request->hasFile('file')) {
            $path = $request->file('file')->store('submissions/' . $user->id, 'public');
            $fileShareUrl = url('storage/' . $path);
        }

        $submission = StudentSubmission::create([
            'user_id'          => $user->id,
            'content_id'       => $content->id,
            'essay_text'       => $validated['essay_text'] ?? (in_array($content->content_type, ['pdf_module', 'video_embed']) ? 'completed_reading' : null),
            'video_url'        => $validated['video_url'] ?? null,
            'file_share_url'   => $fileShareUrl,
            'mcq_answers_json' => $mcqAnswersLog,
            'correct_count'    => $correctCount,
            'score'            => $score,
            'status'           => $status,
            'graded_at'        => (in_array($content->content_type, ['pdf_module', 'video_embed']) || $isFieldStudyNotAttending) ? now() : null,
        ]);

        // Notifikasi ke Asesor & Admin jika tugas butuh penilaian (Esai, Video, Critical Thinking, Essay Presentation, atau Bukti Field Study)
        if (in_array($content->content_type, ['essay_task', 'oral_video_task', 'critical_thinking', 'essay_presentation']) || ($content->content_type === 'field_study' && !$isFieldStudyNotAttending)) {
            try {
                $taskTypeLabel = match ($content->content_type) {
                    'oral_video_task'    => 'Video Ujian Lisan',
                    'critical_thinking'  => 'Tugas Berpikir Kritis',
                    'essay_presentation' => 'Essay Presentation',
                    'field_study'        => 'Bukti Kehadiran Field Study',
                    default              => 'Tugas Esai',
                };
                $courseTitle = $content->section->course->title ?? 'Kursus';
                $notifService = app(\App\Services\NotificationService::class);
                $notifTitle = "Tugas Baru: {$taskTypeLabel}";
                $notifMsg = "Peserta {$user->name} mengumpulkan {$content->title} pada kursus {$courseTitle}.";
                $notifService->notifyAssessors($notifTitle, $notifMsg, 'new_submission', '/assessor/submissions', 'pen-to-square');
                $notifService->notifyAdmins($notifTitle, $notifMsg, 'new_submission', '/assessor/submissions', 'pen-to-square');
            } catch (\Throwable $e) {
                \Illuminate\Support\Facades\Log::warning("Notification trigger new_submission error: " . $e->getMessage());
            }
        }

        $responseData = $submission->toArray();
        if ($content->content_type === 'mcq_quiz') {
            $responseData['correct_count'] = $correctCount;
            $questions = QuizQuestion::where('content_id', $content->id)->count();
            $responseData['total_questions'] = $questions;
        }

        $message = match ($content->content_type) {
            'mcq_quiz'    => "Kuis selesai! Skor kamu: {$score}",
            'pdf_module'  => 'Modul berhasil ditandai selesai dipelajari!',
            'video_embed' => 'Video materi berhasil ditandai selesai ditonton!',
            'field_study' => $isFieldStudyNotAttending
                ? 'Pilihan tidak mengikuti Field Study berhasil dicatat.'
                : 'Bukti kehadiran Field Study berhasil dikirim. Menunggu verifikasi admin/asesor.',
            default       => 'Tugas berhasil dikumpulkan. Tunggu penilaian dari asesor.',
        };

        // Cek apakah dengan submission ini kursus sudah 100% selesai untuk auto-issue sertifikat
        $enrollment = \App\Models\Enrollment::where('user_id', $user->id)
            ->where('course_id', $content->section->course_id ?? 0)
            ->first();
        if ($enrollment) {
            app(\App\Services\CertificateService::class)->autoIssueCertificateIfEligible($enrollment);
        }

        return response()->json([
            'message' => $message,
            'data'    => $responseData,
        ], 201);
    }

    /** Peserta / Admin: Hapus submission (misalnya membatalkan tanda selesai baca modul) */
    public function destroy(Request $request, int $id): JsonResponse
    {
        $user = $request->user();

        $submission = StudentSubmission::where('id', $id)
            ->where(function ($q) use ($user) {
                if (!in_array($user->role, ['admin', 'assessor'])) {
                    $q->where('user_id', $user->id);
                }
            })
            ->firstOrFail();

        $submission->delete();

        return response()->json([
            'message' => __('api.tanda_selesai_berhasil_dibatalkan'),
        ]);
    }

    public function show(Request $request, int $id): JsonResponse
    {
        $user = $request->user();

        $submission = StudentSubmission::with(['user', 'content', 'gradedBy'])
            ->where('id', $id)
            ->where(function ($q) use ($user) {
                $isStaff = in_array($user->role ?? '', ['admin', 'assessor']) || (method_exists($user, 'hasAnyRole') && $user->hasAnyRole(['admin', 'assessor']));
                if (!$isStaff) {
                    $q->where('user_id', $user->id);
                }
            })
            ->firstOrFail();

        return response()->json(['data' => $submission]);
    }

    /** Assessor/Admin: Beri nilai pada esai / video */
    public function grade(Request $request, int $id): JsonResponse
    {
        $submission = StudentSubmission::with(['content.section'])->findOrFail($id);

        $maxScore = ($submission->content && $submission->content->max_score > 0)
            ? (int) $submission->content->max_score
            : 100;

        $validated = $request->validate([
            'score'             => "required|numeric|min:0|max:{$maxScore}",
            'assessor_feedback' => 'nullable|string|max:2000',
        ]);

        $submission->update([
            'score'             => $validated['score'],
            'assessor_feedback' => $validated['assessor_feedback'] ?? null,
            'graded_by'         => $request->user()->id,
            'graded_at'         => now(),
            'status'            => 'graded',
        ]);

        // Kirim notifikasi ke Peserta bahwa tugasnya telah dinilai
        try {
            $courseSlug = $submission->content->section->course->slug ?? '';
            $courseTitle = $submission->content->section->course->title ?? 'Kursus';
            $contentTitle = $submission->content->title ?? 'Tugas';
            $scoreText = $validated['score'];
            $feedbackText = !empty($validated['assessor_feedback']) ? " Catatan penilai: \"{$validated['assessor_feedback']}\"" : "";
            $actionUrl = $courseSlug ? "/student/courses/{$courseSlug}" : "/student/dashboard";

            app(\App\Services\NotificationService::class)->send(
                $submission->user_id,
                "Tugas Dinilai: {$contentTitle}",
                "Tugas modul '{$contentTitle}' ({$courseTitle}) telah dinilai dengan nilai {$scoreText}.{$feedbackText}",
                'submission_graded',
                $actionUrl,
                'pencil-1'
            );
        } catch (\Throwable $e) {
            \Illuminate\Support\Facades\Log::warning("Notification trigger submission_graded error: " . $e->getMessage());
        }

        // Auto-issue sertifikat jika semua tugas peserta kini sudah dinilai dan eligible
        $courseId = $submission->content->section->course_id ?? 0;
        $enrollment = \App\Models\Enrollment::where('user_id', $submission->user_id)
            ->where('course_id', $courseId)
            ->first();
        if ($enrollment) {
            // Jika submission adalah bukti Field Study, sinkronkan status attended_field_trip sesuai hasil verifikasi (>= 70 disetujui)
            if ($submission->content->content_type === 'field_study') {
                $enrollment->update([
                    'attended_field_trip' => (float) $validated['score'] >= 70,
                ]);
                $enrollment->refresh();
            }
            app(\App\Services\CertificateService::class)->autoIssueCertificateIfEligible($enrollment);
        }

        return response()->json([
            'message' => __('api.penilaian_berhasil_disimpan'),
            'data'    => $submission->fresh(['user', 'gradedBy']),
        ]);
    }

    /** Hitung skor MCQ otomatis berdasarkan bobot tiap soal — returns [score, correctCount] */
    private function autoGradeMcq(array $answers): array
    {
        if (empty($answers)) return [0, 0];

        $questionIds = array_keys($answers);
        $questions   = QuizQuestion::with('options')->whereIn('id', $questionIds)->get();

        $totalWeight  = $questions->sum('weight_score');
        $earnedWeight = 0;
        $correctCount = 0;

        foreach ($questions as $question) {
            $selectedOptionId = $answers[$question->id] ?? null;
            if (! $selectedOptionId) continue;

            $correctOption = $question->options->firstWhere('is_correct', true);
            if ($correctOption && (int)$selectedOptionId === $correctOption->id) {
                $earnedWeight += $question->weight_score;
                $correctCount++;
            }
        }

        if ($totalWeight === 0) return [0, 0];

        // Konversi ke skala 100
        $score = round(($earnedWeight / $totalWeight) * 100, 2);
        return [$score, $correctCount];
    }
}
