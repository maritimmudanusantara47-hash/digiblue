<?php

namespace Tests\Feature;

use App\Models\Certificate;
use App\Models\CertificationLevel;
use App\Models\Course;
use App\Models\CourseBatch;
use App\Models\Enrollment;
use App\Models\User;
use App\Services\CertificateService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Laravel\Sanctum\Sanctum;
use Spatie\Permission\Models\Role;
use Tests\TestCase;

class ExecutiveCompletionCertificateTest extends TestCase
{
    use RefreshDatabase;

    public function test_executive_completion_pdf_renders_and_uses_batch_dates(): void
    {
        Role::firstOrCreate(['name' => 'student', 'guard_name' => 'web']);

        $exeLevel = CertificationLevel::firstOrCreate(
            ['code' => 'EXE'],
            [
                'name' => 'Executive and Leaders',
                'description' => 'Executive',
                'is_field_trip_required' => false,
                'is_critical_thinking_required' => false,
                'order_index' => 3,
                'is_active' => true,
            ]
        );

        $course = Course::create([
            'certification_level_id' => $exeLevel->id,
            'title' => 'Certified Blue Economist (Executive) - CBEc (Exec.)',
            'slug' => 'certified-blue-economist-executive',
            'description' => 'Executive course',
            'price' => 2500000,
            'is_active' => true,
            'order_index' => 1,
        ]);

        $batch = CourseBatch::create([
            'course_id' => $course->id,
            'batch_name' => 'Batch Exec I',
            'batch_code' => 'EXEC-01',
            'start_date' => '2026-05-21',
            'end_date' => '2026-06-06',
            'certificate_issue_date' => '2026-06-07',
            'is_active' => true,
        ]);

        $student = User::factory()->create([
            'name' => 'Dr. Andi Wijaya',
        ]);
        $student->assignRole('student');

        $enrollment = Enrollment::create([
            'user_id' => $student->id,
            'course_id' => $course->id,
            'batch_id' => $batch->id,
            'status' => 'completed',
        ]);

        $cert = Certificate::create([
            'enrollment_id' => $enrollment->id,
            'user_id' => $student->id,
            'serial_number' => 'CBEC/EXEC/ID/VI/20260001',
            'serial_url_key' => 'CBECEXECIDVI20260001XYZ',
            'grade' => 'Excellent',
            'date_of_issue' => '2026-06-07',
            'place_of_issue' => 'Jakarta, Indonesia',
            'sync_status' => 'pending',
        ]);

        /** @var CertificateService $certService */
        $certService = app(CertificateService::class);

        $partDate = $certService->resolveParticipationDateForCertificate($cert);
        $this->assertSame('21 May - 06 June 2026', $partDate);

        $pdf = $certService->renderExecutiveCompletionPdf($cert);
        $output = $pdf->output();
        $this->assertStringStartsWith('%PDF-', $output);

        Sanctum::actingAs($student);
        $res = $this->get("/api/v1/certificates/{$cert->id}/download?type=executive_completion");
        $res->assertStatus(200);
        $this->assertStringContainsString('application/pdf', (string) $res->headers->get('content-type'));
    }

    public function test_non_executive_student_cannot_download_executive_completion(): void
    {
        Role::firstOrCreate(['name' => 'student', 'guard_name' => 'web']);

        $fndLevel = CertificationLevel::firstOrCreate(
            ['code' => 'FND'],
            [
                'name' => 'Foundation Level',
                'description' => 'Foundation',
                'is_field_trip_required' => true,
                'is_critical_thinking_required' => true,
                'order_index' => 1,
                'is_active' => true,
            ]
        );

        $course = Course::create([
            'certification_level_id' => $fndLevel->id,
            'title' => 'Certified Blue Economist (CBEc) — Foundation Level',
            'slug' => 'certified-blue-economist-foundation',
            'description' => 'Foundation course',
            'price' => 500000,
            'is_active' => true,
            'order_index' => 1,
        ]);

        $student = User::factory()->create([
            'name' => 'Budi Santoso',
        ]);
        $student->assignRole('student');

        $enrollment = Enrollment::create([
            'user_id' => $student->id,
            'course_id' => $course->id,
            'status' => 'completed',
        ]);

        $cert = Certificate::create([
            'enrollment_id' => $enrollment->id,
            'user_id' => $student->id,
            'serial_number' => 'CBEC/ID/VI/20260001',
            'serial_url_key' => 'CBECIDVI20260001ABC',
            'grade' => 'Excellent',
            'date_of_issue' => '2026-06-07',
            'place_of_issue' => 'Jakarta, Indonesia',
            'sync_status' => 'pending',
        ]);

        Sanctum::actingAs($student);
        $res = $this->getJson("/api/v1/certificates/{$cert->id}/download?type=executive_completion");
        $res->assertStatus(403);
    }

    public function test_admin_template_designer_endpoints_support_executive_completion(): void
    {
        Role::firstOrCreate(['name' => 'admin', 'guard_name' => 'web']);

        $admin = User::factory()->create([
            'name' => 'Admin Test',
        ]);
        $admin->assignRole('admin');

        Sanctum::actingAs($admin);

        $imgRes = $this->getJson('/api/v1/admin/certificates/template/image');
        $imgRes->assertStatus(200);
        $this->assertNotEmpty($imgRes->json('data.executive_completion_front_base64'));
        $this->assertNotEmpty($imgRes->json('data.executive_completion_back_base64'));

        $pdfRes = $this->get('/api/v1/admin/certificates/0/download?type=executive_completion&sample=1&track=executive&name=Nama%20Lengkap&reg_no=CBETCEXE001062026&participation_date=21%20May%20-%2006%20June%202026&date_issue=Jakarta,%2007%20June%202026');
        $pdfRes->assertStatus(200);
        $this->assertStringContainsString('application/pdf', (string) $pdfRes->headers->get('content-type'));
    }
}
