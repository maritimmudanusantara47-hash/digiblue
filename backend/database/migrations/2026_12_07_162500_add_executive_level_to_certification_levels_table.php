<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

return new class extends Migration {
    public function up(): void
    {
        DB::table('certification_levels')
            ->where('code', 'NAT')
            ->update(['order_index' => 4]);

        DB::table('certification_levels')
            ->where('code', 'SGL')
            ->update(['order_index' => 5]);

        $exists = DB::table('certification_levels')->where('code', 'EXE')->exists();

        if (!$exists) {
            DB::table('certification_levels')->insert([
                'code'                          => 'EXE',
                'name'                          => 'Executive and Leaders',
                'description'                   => 'Program sertifikasi eksekutif internasional CBEc. (Exec.) khusus untuk Senior Executives dan Leaders.',
                'is_field_trip_required'        => false,
                'is_critical_thinking_required' => false,
                'order_index'                   => 3,
                'is_active'                     => true,
                'created_at'                    => now(),
                'updated_at'                    => now(),
            ]);
        } else {
            DB::table('certification_levels')
                ->where('code', 'EXE')
                ->update([
                    'name'        => 'Executive and Leaders',
                    'order_index' => 3,
                    'is_active'   => true,
                    'updated_at'  => now(),
                ]);
        }
    }

    public function down(): void
    {
        // Biarkan record aman jika sudah memiliki relasi kursus
        $hasCourses = DB::table('courses')
            ->whereIn('certification_level_id', function ($q) {
                $q->select('id')->from('certification_levels')->where('code', 'EXE');
            })
            ->exists();

        if (!$hasCourses) {
            DB::table('certification_levels')->where('code', 'EXE')->delete();
        }

        DB::table('certification_levels')->where('code', 'NAT')->update(['order_index' => 3]);
        DB::table('certification_levels')->where('code', 'SGL')->update(['order_index' => 4]);
    }
};
