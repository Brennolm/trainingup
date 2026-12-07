<?php

use App\Models\WorkoutTemplate;
use App\Support\WorkoutTemplateRules;
use Illuminate\Database\Migrations\Migration;

return new class extends Migration
{
    /**
     * Creates version 1 of each template from database/data/workout-templates.json, once per
     * environment. After that, the admin panel is the source of truth. Tests start empty and use
     * the file explicitly (WorkoutTemplateTest).
     */
    public function up(): void
    {
        if (app()->runningUnitTests()) {
            return;
        }

        $templates = json_decode((string) file_get_contents(database_path('data/workout-templates.json')), true, flags: JSON_THROW_ON_ERROR);
        foreach ($templates as $t) {
            if (! WorkoutTemplate::currentFor($t['frequency'], $t['goal'])) {
                WorkoutTemplate::saveVersion($t['frequency'], $t['goal'], WorkoutTemplateRules::validate($t['frequency'], $t['days']), null);
            }
        }
    }

    public function down(): void
    {
        // Data stays: templates may already have new versions made in the admin.
    }
};
