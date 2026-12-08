<?php

namespace Tests\Concerns;

use App\Models\Food;
use App\Models\FoodGroup;
use App\Models\HealthScreening;
use App\Models\MealTemplate;
use App\Models\Questionnaire;
use App\Models\User;

/** A small food base with round numbers, a 3-meal template and questionnaires for diet tests. */
trait DietFixtures
{
    /** @var array<string, FoodGroup> */
    protected array $groups = [];

    /** @var array<string, Food> */
    protected array $foods = [];

    protected function seedDietBase(): void
    {
        foreach ([
            ['breads', 'Pães', 'carb'], ['grains', 'Arroz e tubérculos', 'carb'], ['proteins', 'Proteínas', 'protein'],
            ['vegetables', 'Verduras', 'fixed'], ['fruits', 'Frutas', 'fixed'], ['fats', 'Gorduras', 'fixed'],
        ] as $i => [$slug, $name, $role]) {
            $this->groups[$slug] = FoodGroup::create(['slug' => $slug, 'name' => $name, 'role' => $role, 'sort_order' => $i + 1]);
        }

        // slug => [group, kcal, protein, fat, carbs, portion, by_unit measure_g, contains]
        $foods = [
            'pao' => ['breads', 300, 8, 3, 58, 50, 50, ['gluten']],
            'tapioca' => ['breads', 340, 0, 10, 64, 50, null, []],
            'arroz' => ['grains', 100, 2, 0, 22, 100, null, []],
            'batata' => ['grains', 50, 1, 0, 12, 200, null, []],
            'frango' => ['proteins', 150, 30, 3, 0, 100, null, ['meat']],
            'ovo' => ['proteins', 140, 13, 10, 1, 50, 50, ['egg']],
            'tofu' => ['proteins', 70, 7, 4, 2, 100, null, []],
            'salada' => ['vegetables', 20, 1, 0, 4, 100, null, []],
            'banana' => ['fruits', 100, 1, 0, 25, 100, 100, []],
            'maca' => ['fruits', 50, 0, 0, 14, 100, null, []],
            'azeite' => ['fats', 900, 0, 100, 0, 5, null, []],
            'manteiga' => ['fats', 750, 0, 85, 0, 5, null, ['dairy', 'lactose']],
        ];
        $order = 0;
        foreach ($foods as $slug => [$group, $kcal, $p, $f, $c, $portion, $unit, $contains]) {
            $this->foods[$slug] = Food::create([
                'slug' => $slug, 'source' => Food::TACO, 'name' => ucfirst($slug), 'category' => 'Teste',
                'food_group_id' => $this->groups[$group]->id, 'sort_order' => ++$order,
                'kcal' => $kcal, 'protein_g' => $p, 'fat_g' => $f, 'carbs_g' => $c,
                'portion_g' => $portion, 'measure' => $unit ? 'unidade' : null, 'measure_plural' => $unit ? 'unidades' : null,
                'measure_g' => $unit, 'by_unit' => $unit !== null, 'contains' => $contains,
            ]);
        }

        MealTemplate::saveVersion(3, [
            ['name' => 'Café da manhã', 'kcal_pct' => 25, 'slots' => [
                ['group' => 'breads', 'food' => null], ['group' => 'proteins', 'food' => 'ovo'], ['group' => 'fruits', 'food' => null],
            ]],
            ['name' => 'Almoço', 'kcal_pct' => 40, 'slots' => [
                ['group' => 'grains', 'food' => null], ['group' => 'proteins', 'food' => null],
                ['group' => 'vegetables', 'food' => null], ['group' => 'fats', 'food' => 'azeite'],
            ]],
            ['name' => 'Jantar', 'kcal_pct' => 35, 'slots' => [
                ['group' => 'grains', 'food' => null], ['group' => 'proteins', 'food' => null],
                ['group' => 'vegetables', 'food' => null], ['group' => 'fruits', 'food' => null],
            ]],
        ], null);
    }

    protected function dietQuestionnaire(?User $user = null, array $answers = [], string $screening = HealthScreening::CLEAR): Questionnaire
    {
        $user ??= User::factory()->create(['password' => 'senha1234', 'birth_date' => now()->subYears(35)->subMonth()->toDateString()]);
        $q = $user->questionnaires()->create([
            'version' => ($user->questionnaires()->max('version') ?? 0) + 1,
            'sex' => 'male', 'height_cm' => 180, 'weight_kg' => 80, 'work_activity' => 'sedentary',
            'goal' => 'lose_fat', 'goal_pace' => 'moderate',
            'experience' => 'beginner', 'training_days' => ['mon', 'wed', 'fri'], 'session_minutes' => 60,
            'training_location' => 'gym', 'equipment' => [], 'injuries' => [],
            'wants_cardio' => false, 'cardio_preference' => null,
            'diet_restrictions' => [], 'excluded_foods' => [], 'meals_per_day' => 3, 'diet_split' => 'single',
            'completed_at' => now(), 'disclaimer_accepted_at' => $screening === HealthScreening::CLEAR ? now() : null,
            ...$answers,
        ]);
        $q->healthScreening()->create(['answers' => ['par_q' => array_fill(0, 7, false), 'pregnant_or_lactating' => null, 'conditions' => []], 'result' => $screening]);

        return $q->load('healthScreening');
    }
}
