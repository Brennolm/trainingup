<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * Workout plans (SPEC 4, 5.5): generated from the questionnaire (8.3) or built by hand (8.4).
     * One active plan per user; older ones stay as read-only history (SPEC 5.10).
     */
    public function up(): void
    {
        Schema::create('workout_plans', function (Blueprint $table) {
            $table->id();
            $table->foreignId('user_id')->constrained()->cascadeOnDelete();
            $table->string('source', 20); // generated | manual
            $table->boolean('is_active')->default(true);
            // Generated plans: the answers and the template version they were built from.
            $table->foreignId('questionnaire_id')->nullable()->constrained()->nullOnDelete();
            $table->foreignId('workout_template_id')->nullable()->constrained()->nullOnDelete();
            // {type, sessions, minutes, intensity, days} or null when the person doesn't want cardio.
            $table->json('cardio')->nullable();
            $table->timestamps();

            $table->index(['user_id', 'is_active']);
        });

        Schema::create('workout_plan_days', function (Blueprint $table) {
            $table->id();
            $table->foreignId('workout_plan_id')->constrained()->cascadeOnDelete();
            $table->unsignedTinyInteger('position');
            $table->string('name', 40);
            $table->string('weekday', 3)->nullable(); // mon…sun
            $table->timestamps();
        });

        Schema::create('workout_plan_exercises', function (Blueprint $table) {
            $table->id();
            $table->foreignId('workout_plan_day_id')->constrained()->cascadeOnDelete();
            // Exercises are only deactivated, never deleted (docs/DECISIONS.md).
            $table->foreignId('exercise_id')->constrained()->restrictOnDelete();
            $table->unsignedTinyInteger('position');
            $table->unsignedTinyInteger('sets');
            $table->unsignedTinyInteger('reps_min');
            $table->unsignedTinyInteger('reps_max');
            $table->unsignedSmallInteger('rest_seconds');
            $table->timestamps();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('workout_plan_exercises');
        Schema::dropIfExists('workout_plan_days');
        Schema::dropIfExists('workout_plans');
    }
};
