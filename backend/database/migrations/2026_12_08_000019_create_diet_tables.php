<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * Phase 10 (SPEC 4, 5.2–5.4): food base, meal templates, diet plans and the daily meal check.
     * Quantities are grams; nutrients are per 100 g (SPEC 2.3).
     */
    public function up(): void
    {
        // Equivalence groups (SPEC 5.3). `role` says how the generator sizes the group's food:
        // carb = fills the meal's calories, protein = sized to the protein target, fixed = one portion.
        Schema::create('food_groups', function (Blueprint $table) {
            $table->id();
            $table->string('slug', 60)->unique();
            $table->string('name', 60)->unique();
            $table->string('role', 10);
            $table->unsignedSmallInteger('sort_order')->default(0);
            $table->boolean('is_active')->default(true);
            $table->timestamps();
        });

        Schema::create('foods', function (Blueprint $table) {
            $table->id();
            $table->string('slug', 120)->nullable()->unique(); // base foods only (templates point to it)
            $table->string('source', 10); // taco | admin | user
            $table->unsignedSmallInteger('taco_number')->nullable()->unique();
            // A person's own food (SPEC 5.4), visible only to them.
            $table->foreignId('owner_user_id')->nullable()->constrained('users')->cascadeOnDelete();
            $table->string('name', 120);
            $table->string('category', 60)->nullable(); // TACO category (shopping list sections)
            $table->foreignId('food_group_id')->nullable()->constrained()->nullOnDelete();
            $table->unsignedSmallInteger('sort_order')->default(0); // inside the group: first = default
            // Per 100 g.
            $table->decimal('kcal', 6, 1);
            $table->decimal('protein_g', 5, 1);
            $table->decimal('fat_g', 5, 1);
            $table->decimal('carbs_g', 5, 1);
            $table->decimal('fiber_g', 5, 1)->nullable();
            $table->decimal('sodium_mg', 7, 1)->nullable();
            // Reference portion of the equivalence group and the household measure shown with grams.
            $table->decimal('portion_g', 6, 1)->nullable();
            $table->string('measure', 40)->nullable();
            $table->string('measure_plural', 40)->nullable();
            $table->decimal('measure_g', 6, 1)->nullable();
            $table->boolean('by_unit')->default(false); // rounded to whole measures (1 egg, 2 slices)
            // Shopping list: raw grams ≈ cooked grams × raw_factor (cooked foods only).
            $table->decimal('raw_factor', 4, 2)->nullable();
            // What it contains, for the restrictions: meat, egg, dairy, lactose, gluten.
            $table->json('contains');
            // A person's own food: the label portion it was typed from.
            $table->decimal('label_portion_g', 6, 1)->nullable();
            $table->boolean('is_active')->default(true);
            $table->timestamps();

            $table->index(['owner_user_id', 'is_active']);
        });

        // SPEC 5.3 item 3: one template per number of meals, versioned like the workout templates.
        Schema::create('meal_templates', function (Blueprint $table) {
            $table->id();
            $table->unsignedTinyInteger('meals_per_day');
            $table->unsignedInteger('version');
            $table->json('meals'); // [{name, kcal_pct, slots: [{group, food}]}]
            $table->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamps();

            $table->unique(['meals_per_day', 'version']);
        });

        Schema::create('diet_plans', function (Blueprint $table) {
            $table->id();
            $table->foreignId('user_id')->constrained()->cascadeOnDelete();
            $table->string('source', 20); // generated | manual
            $table->boolean('is_active')->default(true);
            $table->foreignId('questionnaire_id')->nullable()->constrained()->nullOnDelete();
            $table->foreignId('meal_template_id')->nullable()->constrained()->nullOnDelete();
            // How the targets were calculated (SPEC 5.2), shown in the app; null without targets.
            $table->json('calculation')->nullable();
            // Weekdays with training (picks the day type and sizes the shopping list).
            $table->json('training_weekdays');
            $table->timestamps();

            $table->index(['user_id', 'is_active']);
        });

        Schema::create('diet_plan_days', function (Blueprint $table) {
            $table->id();
            $table->foreignId('diet_plan_id')->constrained()->cascadeOnDelete();
            $table->string('day_type', 10); // all | training | rest
            $table->unsignedSmallInteger('target_kcal')->nullable();
            $table->unsignedSmallInteger('target_protein_g')->nullable();
            $table->unsignedSmallInteger('target_fat_g')->nullable();
            $table->unsignedSmallInteger('target_carbs_g')->nullable();
            $table->timestamps();
        });

        Schema::create('diet_plan_meals', function (Blueprint $table) {
            $table->id();
            $table->foreignId('diet_plan_day_id')->constrained()->cascadeOnDelete();
            $table->unsignedTinyInteger('position');
            $table->string('name', 40);
            $table->timestamps();
        });

        Schema::create('diet_plan_items', function (Blueprint $table) {
            $table->id();
            $table->foreignId('diet_plan_meal_id')->constrained()->cascadeOnDelete();
            // Base foods are only deactivated; own foods go with their owner (and so do the plans).
            $table->foreignId('food_id')->constrained('foods')->cascadeOnDelete();
            // Generated plans: the template slot's group (swaps stay inside it).
            $table->foreignId('food_group_id')->nullable()->constrained()->nullOnDelete();
            $table->unsignedTinyInteger('position');
            $table->decimal('grams', 6, 1);
            $table->timestamps();
        });

        // SPEC 5.9/6.4: "comi / não comi" per meal and day (local date of the person).
        Schema::create('meal_checks', function (Blueprint $table) {
            $table->id();
            $table->foreignId('user_id')->constrained()->cascadeOnDelete();
            $table->date('checked_on');
            $table->foreignId('diet_plan_meal_id')->nullable()->constrained()->nullOnDelete();
            $table->string('meal_name', 40);
            $table->string('status', 10); // eaten | skipped
            $table->timestamps();

            $table->unique(['user_id', 'checked_on', 'diet_plan_meal_id']);
        });

        // SPEC 6.3 step 6: foods the person doesn't eat (ids of the base's group foods).
        Schema::table('questionnaires', function (Blueprint $table) {
            $table->json('excluded_foods')->nullable()->after('diet_restrictions');
        });
    }

    public function down(): void
    {
        Schema::table('questionnaires', fn (Blueprint $table) => $table->dropColumn('excluded_foods'));
        Schema::dropIfExists('meal_checks');
        Schema::dropIfExists('diet_plan_items');
        Schema::dropIfExists('diet_plan_meals');
        Schema::dropIfExists('diet_plan_days');
        Schema::dropIfExists('diet_plans');
        Schema::dropIfExists('meal_templates');
        Schema::dropIfExists('foods');
        Schema::dropIfExists('food_groups');
    }
};
