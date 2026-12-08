<?php

use App\Models\MealTemplate;
use App\Services\FoodImporter;
use App\Support\MealTemplateRules;
use Illuminate\Database\Migrations\Migration;

return new class extends Migration
{
    /**
     * Loads the food base (TACO + reviewed groups) and version 1 of each meal template once per
     * environment (production runs it in deploy:finalize). After that, the admin panel is the
     * source of truth. Tests start empty and use the files explicitly (FoodBaseTest).
     */
    public function up(): void
    {
        if (app()->runningUnitTests()) {
            return;
        }

        app(FoodImporter::class)->import(
            database_path('data/food-groups.csv'),
            database_path('data/taco.csv'),
            database_path('data/foods.csv'),
        );

        $templates = json_decode((string) file_get_contents(database_path('data/meal-templates.json')), true, flags: JSON_THROW_ON_ERROR);
        foreach ($templates as $t) {
            if (! MealTemplate::currentFor($t['meals_per_day'])) {
                MealTemplate::saveVersion($t['meals_per_day'], MealTemplateRules::validate($t['meals_per_day'], $t['meals']), null);
            }
        }
    }

    public function down(): void
    {
        // Data stays: foods and templates may already have been edited in the admin.
    }
};
