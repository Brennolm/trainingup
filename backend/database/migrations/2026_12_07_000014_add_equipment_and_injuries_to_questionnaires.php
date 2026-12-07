<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * SPEC 6.3 step 5: equipment available (beyond what the location always has) and injuries or
     * limitations. Null = not answered yet (questionnaires completed before phase 8.3).
     */
    public function up(): void
    {
        Schema::table('questionnaires', function (Blueprint $table) {
            $table->json('equipment')->nullable()->after('training_location');
            $table->json('injuries')->nullable()->after('equipment');
        });
    }

    public function down(): void
    {
        Schema::table('questionnaires', function (Blueprint $table) {
            $table->dropColumn(['equipment', 'injuries']);
        });
    }
};
