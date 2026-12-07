<?php

use App\Services\ExerciseImporter;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * Safety note per exercise (e.g. "use a firm table"), and the bodyweight pulling exercises
     * added to the base so a home workout without equipment never gets an empty "Puxar" day.
     * The import only adds slugs that do not exist yet; admin edits stay.
     */
    public function up(): void
    {
        Schema::table('exercises', function (Blueprint $table) {
            $table->string('caution', 200)->nullable()->after('contraindications');
        });

        if (! app()->runningUnitTests()) {
            app(ExerciseImporter::class)->import(database_path('data/exercises.csv'));
        }
    }

    public function down(): void
    {
        Schema::table('exercises', function (Blueprint $table) {
            $table->dropColumn('caution');
        });
    }
};
