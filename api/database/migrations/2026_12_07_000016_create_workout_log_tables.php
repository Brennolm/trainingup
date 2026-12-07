<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * Phase 8.4: target load of the manual plan. Phase 8.5: workout log (SPEC 4, 5.7). Sessions and
     * cardio logs use a UUID made by the app, so a session saved offline and sent twice (8.6) is
     * stored once.
     */
    public function up(): void
    {
        Schema::table('workout_plan_exercises', function (Blueprint $table) {
            $table->decimal('target_load_kg', 6, 2)->nullable()->after('rest_seconds');
        });

        Schema::create('workout_sessions', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignId('user_id')->constrained()->cascadeOnDelete();
            // The plan day it came from; the name is kept in case the plan changes later.
            $table->foreignId('workout_plan_day_id')->nullable()->constrained()->nullOnDelete();
            $table->string('name', 40)->nullable();
            $table->string('source', 20); // full | quick_check
            $table->dateTime('started_at');
            $table->dateTime('finished_at');
            $table->text('notes')->nullable();
            $table->timestamps();

            $table->index(['user_id', 'started_at']);
        });

        Schema::create('session_sets', function (Blueprint $table) {
            $table->id();
            $table->foreignUuid('workout_session_id')->constrained()->cascadeOnDelete();
            $table->foreignId('exercise_id')->constrained()->restrictOnDelete();
            $table->unsignedTinyInteger('exercise_position');
            $table->unsignedTinyInteger('set_number');
            $table->decimal('load_kg', 6, 2)->nullable(); // null = body weight
            $table->unsignedSmallInteger('reps');
            $table->boolean('completed');
            $table->timestamps();

            $table->index(['exercise_id', 'workout_session_id']);
        });

        Schema::create('cardio_logs', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignId('user_id')->constrained()->cascadeOnDelete();
            $table->foreignUuid('workout_session_id')->nullable()->constrained()->cascadeOnDelete();
            $table->date('performed_on');
            $table->string('type', 20);
            $table->unsignedSmallInteger('minutes');
            $table->timestamps();

            $table->index(['user_id', 'performed_on']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('cardio_logs');
        Schema::dropIfExists('session_sets');
        Schema::dropIfExists('workout_sessions');
        Schema::table('workout_plan_exercises', function (Blueprint $table) {
            $table->dropColumn('target_load_kg');
        });
    }
};
