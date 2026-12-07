<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * Workout templates (SPEC 5.5 item 3, 6.5): one per weekly frequency (2–6) and goal. Rows are
     * never edited: a change creates the next version, so plans keep the version they were built
     * from. The current template is the highest version.
     */
    public function up(): void
    {
        Schema::create('workout_templates', function (Blueprint $table) {
            $table->id();
            $table->unsignedTinyInteger('frequency');
            $table->string('goal', 20);
            $table->unsignedSmallInteger('version');
            // [{name, slots: [{pattern, muscle|null}, …]}, …], one day per weekly session.
            $table->json('days');
            $table->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamps();

            $table->unique(['frequency', 'goal', 'version']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('workout_templates');
    }
};
