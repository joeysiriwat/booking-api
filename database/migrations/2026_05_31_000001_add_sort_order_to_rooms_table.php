<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration {
    public function up(): void
    {
        Schema::table('rooms', function (Blueprint $table) {
            // ลำดับการแสดงผล: เลขน้อย = อยู่บน
            $table->unsignedInteger('sort_order')->default(0)->after('id')->index();
        });

        // ตั้งค่า sort_order เริ่มต้นจาก id ปัจจุบัน (เก่าสุดอยู่บน)
        DB::table('rooms')->orderBy('id')->get()->each(function ($room, $index) {
            DB::table('rooms')->where('id', $room->id)->update([
                'sort_order' => ($index + 1) * 10,  // เว้นช่วงเผื่อแทรกกลาง: 10, 20, 30, ...
            ]);
        });
    }

    public function down(): void
    {
        Schema::table('rooms', function (Blueprint $table) {
            $table->dropColumn('sort_order');
        });
    }
};
