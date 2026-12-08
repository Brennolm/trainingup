<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * Phase 9 (SPEC 5.8): body weight (one per day) and body measurements, with the list of
     * measurements kept by the admin. Values are always metric (kg, cm; SPEC 2.3).
     */
    public function up(): void
    {
        Schema::create('measurement_types', function (Blueprint $table) {
            $table->id();
            $table->string('slug', 60)->unique();
            $table->string('name', 40);
            $table->unsignedSmallInteger('sort_order');
            $table->boolean('is_active')->default(true);
            $table->timestamps();
        });

        Schema::create('body_weights', function (Blueprint $table) {
            $table->id();
            $table->foreignId('user_id')->constrained()->cascadeOnDelete();
            $table->date('measured_on');
            $table->decimal('weight_kg', 5, 2);
            $table->timestamps();

            $table->unique(['user_id', 'measured_on']);
        });

        Schema::create('body_measurements', function (Blueprint $table) {
            $table->id();
            $table->foreignId('user_id')->constrained()->cascadeOnDelete();
            // Types are never deleted (only deactivated), so the history keeps its names.
            $table->foreignId('measurement_type_id')->constrained()->restrictOnDelete();
            $table->date('measured_on');
            $table->decimal('value_cm', 5, 1);
            $table->timestamps();

            $table->unique(['user_id', 'measurement_type_id', 'measured_on'], 'body_measurements_user_type_day_unique');
            $table->index(['user_id', 'measured_on']);
        });

        // Initial list (SPEC 5.8).
        $now = now();
        $types = ['cintura' => 'Cintura', 'pescoco' => 'Pescoço', 'braco' => 'Braço', 'peito' => 'Peito', 'quadril' => 'Quadril', 'coxa' => 'Coxa'];
        $rows = [];
        foreach ($types as $slug => $name) {
            $rows[] = [
                'slug' => $slug, 'name' => $name, 'sort_order' => count($rows) + 1, 'is_active' => true,
                'created_at' => $now, 'updated_at' => $now,
            ];
        }
        DB::table('measurement_types')->insert($rows);
    }

    public function down(): void
    {
        Schema::dropIfExists('body_measurements');
        Schema::dropIfExists('body_weights');
        Schema::dropIfExists('measurement_types');
    }
};
