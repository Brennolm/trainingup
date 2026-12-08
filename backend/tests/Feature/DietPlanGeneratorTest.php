<?php

namespace Tests\Feature;

use App\Models\DietPlan;
use App\Models\Food;
use App\Models\FoodGroup;
use App\Models\HealthScreening;
use App\Models\MealTemplate;
use App\Services\DietCalculator;
use App\Services\DietPlanGenerator;
use App\Services\DietPortions;
use App\Support\DietRules;
use App\Support\MealTemplateRules;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\Concerns\DietFixtures;
use Tests\TestCase;

/** SPEC 5.3: generating the diet plan (phase 10.4) and its quantities. */
class DietPlanGeneratorTest extends TestCase
{
    use DietFixtures, RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seedDietBase();
    }

    /** Meals for a one-off template, with the given targets. */
    private function meals(array $template, array $targets, array $answers = []): array
    {
        $q = $this->dietQuestionnaire(answers: $answers);

        return app(DietPlanGenerator::class)->meals(
            new MealTemplate(['meals' => $template]),
            $targets,
            FoodGroup::where('is_active', true)->get()->keyBy('slug'),
            DietRules::allowedByGroup($q),
        );
    }

    /** @return list<array{0: string, 1: float}> [slug, grams] of each item */
    private function picked(array $meal): array
    {
        return array_map(fn ($i) => [$i['food']->slug, $i['grams']], $meal['items']);
    }

    public function test_sizes_protein_to_the_target_and_fills_calories_with_carbohydrate(): void
    {
        $meals = $this->meals([['name' => 'Almoço', 'kcal_pct' => 100, 'slots' => [
            ['group' => 'grains', 'food' => null], ['group' => 'proteins', 'food' => null],
            ['group' => 'vegetables', 'food' => null], ['group' => 'fats', 'food' => 'azeite'],
        ]]], ['kcal' => 600, 'protein_g' => 60]);

        // Fixed: salad 100 g (20 kcal, 1 g protein), olive oil 5 g (45 kcal). Protein: 59 g → 196.7 g
        // of chicken → 200 g (300 kcal). Rice fills 600 − 365 = 235 kcal → 235 g → 240 g.
        $this->assertSame([['arroz', 240.0], ['frango', 200.0], ['salada', 100.0], ['azeite', 5.0]], $this->picked($meals[0]));
    }

    public function test_protein_and_carbohydrate_stay_within_their_portions(): void
    {
        $meals = $this->meals([['name' => 'Almoço', 'kcal_pct' => 100, 'slots' => [
            ['group' => 'grains', 'food' => null], ['group' => 'proteins', 'food' => null],
        ]]], ['kcal' => 3000, 'protein_g' => 200]);
        // At most 2 portions of protein (200 g) and 4 of carbohydrate (400 g).
        $this->assertSame([['arroz', 400.0], ['frango', 200.0]], $this->picked($meals[0]));

        $meals = $this->meals([['name' => 'Café', 'kcal_pct' => 100, 'slots' => [
            ['group' => 'breads', 'food' => null], ['group' => 'proteins', 'food' => 'ovo'],
        ]]], ['kcal' => 100, 'protein_g' => 5]);
        // At least half a portion: one bread and one egg, even with little room.
        $this->assertSame([['pao', 50.0], ['ovo', 50.0]], $this->picked($meals[0]));
    }

    public function test_snacks_scale_and_the_day_varies_and_carries_over(): void
    {
        $meals = $this->meals([
            ['name' => 'Lanche 1', 'kcal_pct' => 50, 'slots' => [['group' => 'fruits', 'food' => null]]],
            ['name' => 'Lanche 2', 'kcal_pct' => 50, 'slots' => [['group' => 'fruits', 'food' => null]]],
        ], ['kcal' => 300, 'protein_g' => 0]);

        // Lanche 1: 150 kcal → banana × 1.5 → 2 whole units (200 kcal). Lanche 2 gets what is left
        // (100 kcal) and another fruit: apple × 2 (the most a snack scales) = 200 g.
        $this->assertSame([['banana', 200.0]], $this->picked($meals[0]));
        $this->assertSame([['maca', 200.0]], $this->picked($meals[1]));
    }

    public function test_restrictions_and_foods_the_person_does_not_eat(): void
    {
        $template = [['name' => 'Café', 'kcal_pct' => 100, 'slots' => [
            ['group' => 'breads', 'food' => null], ['group' => 'proteins', 'food' => 'ovo'], ['group' => 'fats', 'food' => 'manteiga'],
        ]]];
        $targets = ['kcal' => 500, 'protein_g' => 20];
        $slugs = fn ($meals) => array_column($this->picked($meals[0]), 0);

        $this->assertSame(['pao', 'ovo', 'manteiga'], $slugs($this->meals($template, $targets)));
        // Vegan: no egg (preferred food falls back to the group's first allowed), no butter.
        $this->assertSame(['pao', 'tofu', 'azeite'], $slugs($this->meals($template, $targets, ['diet_restrictions' => ['vegan']])));
        // Gluten and lactose free: tapioca for the bread, olive oil for the butter.
        $this->assertSame(['tapioca', 'ovo', 'azeite'], $slugs($this->meals($template, $targets, [
            'diet_restrictions' => ['gluten_free', 'lactose_free'],
        ])));
        $this->assertSame(['tapioca', 'frango', 'manteiga'], $slugs($this->meals($template, $targets, [
            'excluded_foods' => [$this->foods['pao']->id, $this->foods['ovo']->id],
        ])));
        // Vegetarian keeps eggs and drops meat.
        $this->assertSame(['tapioca', 'ovo', 'manteiga'], $slugs($this->meals($template, $targets, [
            'diet_restrictions' => ['vegetarian'], 'excluded_foods' => [$this->foods['pao']->id],
        ])));
    }

    public function test_slots_without_any_food_and_inactive_groups_are_skipped(): void
    {
        $this->groups['fats']->update(['is_active' => false]);
        $this->foods['salada']->update(['is_active' => false]);

        $meals = $this->meals([['name' => 'Almoço', 'kcal_pct' => 100, 'slots' => [
            ['group' => 'grains', 'food' => null], ['group' => 'vegetables', 'food' => null], ['group' => 'fats', 'food' => null],
        ]]], ['kcal' => 300, 'protein_g' => 0]);

        $this->assertSame([['arroz', 300.0]], $this->picked($meals[0]));
    }

    public function test_fixed_foods_grow_when_the_carbohydrate_is_capped(): void
    {
        $slots = [
            ['group' => 'grains', 'food' => null], ['group' => 'proteins', 'food' => null],
            ['group' => 'vegetables', 'food' => null], ['group' => 'fats', 'food' => 'azeite'],
        ];
        // 3000 kcal in one meal: rice and chicken hit their caps, salad and olive oil double.
        $meals = $this->meals([['name' => 'Almoço', 'kcal_pct' => 100, 'slots' => $slots]], ['kcal' => 3000, 'protein_g' => 200]);
        $this->assertSame([['arroz', 400.0], ['frango', 200.0], ['salada', 200.0], ['azeite', 10.0]], $this->picked($meals[0]));
    }

    public function test_the_whole_day_ends_close_to_the_target(): void
    {
        $q = $this->dietQuestionnaire();
        $built = app(DietPlanGenerator::class)->build($q);
        $targets = $built['days']['all']['targets'];

        $kcal = 0;
        $protein = 0;
        foreach ($built['days']['all']['meals'] as $meal) {
            foreach ($meal['items'] as $item) {
                $n = $item['food']->nutrientsFor($item['grams']);
                $kcal += $n['kcal'];
                $protein += $n['protein_g'];
            }
        }
        $this->assertSame(app(DietCalculator::class)->calculate($q)['kcal'], $targets['kcal']);
        $this->assertEqualsWithDelta($targets['kcal'], $kcal, $targets['kcal'] * 0.05);
        $this->assertEqualsWithDelta($targets['protein_g'], $protein, $targets['protein_g'] * 0.1);
        $this->assertSame(['Café da manhã', 'Almoço', 'Jantar'], array_column($built['days']['all']['meals'], 'name'));
    }

    public function test_generates_and_saves_the_plan(): void
    {
        $user = $this->dietQuestionnaire()->user;

        $response = $this->actingAs($user)->fromSpa()->postJson('/api/diet-plans/generate')
            ->assertCreated()
            ->assertJsonPath('data.source', 'generated')
            ->assertJsonPath('data.is_active', true)
            ->assertJsonPath('data.template_version', 1)
            ->assertJsonPath('data.training_weekdays', ['mon', 'wed', 'fri'])
            ->assertJsonPath('data.calculation.bmr', 1755)
            ->assertJsonCount(1, 'data.days')
            ->assertJsonPath('data.days.0.day_type', 'all')
            ->assertJsonPath('data.days.0.targets.protein_g', 160)
            ->assertJsonPath('data.days.0.meals.0.name', 'Café da manhã')
            ->assertJsonPath('data.days.0.meals.0.items.1.food.slug', 'ovo')
            ->assertJsonPath('data.days.0.meals.0.items.1.group_name', 'Proteínas');
        $this->assertArrayNotHasKey('days', $response->json('data.calculation'));

        $plan = $user->dietPlans()->sole();
        $this->assertSame(MealTemplate::currentFor(3)->id, $plan->meal_template_id);
        $this->assertSame($user->currentQuestionnaire()->id, $plan->questionnaire_id);
        $this->assertSame($this->groups['proteins']->id, $plan->days[0]->meals[0]->items[1]->food_group_id);

        // Generating again keeps the previous plan as history.
        $this->actingAs($user)->fromSpa()->postJson('/api/diet-plans/generate')->assertCreated();
        $this->assertSame(2, $user->dietPlans()->count());
        $this->assertSame(1, $user->dietPlans()->where('is_active', true)->count());
        $this->assertFalse($plan->refresh()->is_active);
    }

    public function test_training_and_rest_days(): void
    {
        $user = $this->dietQuestionnaire(answers: ['diet_split' => 'training_rest'])->user;

        $this->actingAs($user)->fromSpa()->postJson('/api/diet-plans/generate')
            ->assertCreated()
            ->assertJsonCount(2, 'data.days')
            ->assertJsonPath('data.days.0.day_type', 'training')
            ->assertJsonPath('data.days.1.day_type', 'rest')
            ->assertJsonPath('data.days.0.targets.kcal', 2124)
            ->assertJsonPath('data.days.0.targets.protein_g', 160)
            ->assertJsonPath('data.days.1.targets.protein_g', 160);
    }

    public function test_refuses_without_a_finished_questionnaire_when_blocked_or_without_the_notice(): void
    {
        $draft = $this->dietQuestionnaire(answers: ['completed_at' => null]);
        $this->actingAs($draft->user)->fromSpa()->postJson('/api/diet-plans/generate')
            ->assertConflict()->assertJsonPath('code', 'questionnaire_incomplete');

        $blocked = $this->dietQuestionnaire(screening: HealthScreening::BLOCKED);
        $this->actingAs($blocked->user)->fromSpa()->postJson('/api/diet-plans/generate')
            ->assertConflict()->assertJsonPath('code', 'screening_blocked');

        $noNotice = $this->dietQuestionnaire(answers: ['disclaimer_accepted_at' => null]);
        $this->actingAs($noNotice->user)->fromSpa()->postJson('/api/diet-plans/generate')
            ->assertConflict()->assertJsonPath('code', 'disclaimer_required');

        $this->assertSame(0, DietPlan::count());
    }

    public function test_rounding_to_real_quantities(): void
    {
        $egg = $this->foods['ovo']; // by unit, 50 g
        $this->assertSame(50.0, DietPortions::round($egg, 10));
        $this->assertSame(100.0, DietPortions::round($egg, 80));
        $this->assertSame(100.0, DietPortions::round($egg, 130, 100)); // at most 2 units
        $oil = $this->foods['azeite'];
        $this->assertSame(5.0, DietPortions::round($oil, 1));
        $this->assertSame(15.0, DietPortions::round($oil, 13));
        $this->assertSame(30.0, DietPortions::round($oil, 27.6));
        $rice = $this->foods['arroz'];
        $this->assertSame(130.0, DietPortions::round($rice, 126));
        $this->assertSame(300.0, DietPortions::round($rice, 340, 300));

        // Swap: same calories (100 g of rice = 100 kcal → 200 g of potato at 50 kcal/100 g).
        $this->assertSame(200.0, DietPortions::equivalent($rice, 100, $this->foods['batata']));
        // 1 bread (150 kcal) = 1.5 bananas → whole units: 2.
        $this->assertSame(200.0, DietPortions::equivalent($this->foods['pao'], 50, $this->foods['banana']));
        $this->assertSame(300.0, DietPortions::equivalent($this->foods['pao'], 50, $this->foods['maca']));
    }

    public function test_the_real_templates_and_food_base_generate_for_every_number_of_meals(): void
    {
        Food::query()->delete();
        FoodGroup::query()->delete();
        MealTemplate::query()->delete();
        $this->artisan('foods:import')->assertSuccessful();
        foreach (json_decode(file_get_contents(database_path('data/meal-templates.json')), true) as $t) {
            MealTemplate::saveVersion($t['meals_per_day'], MealTemplateRules::validate($t['meals_per_day'], $t['meals']), null);
        }

        foreach ([3, 4, 5, 6] as $meals) {
            foreach ([[], ['vegan'], ['vegetarian', 'gluten_free', 'lactose_free']] as $restrictions) {
                $q = $this->dietQuestionnaire(answers: ['meals_per_day' => $meals, 'diet_restrictions' => $restrictions, 'diet_split' => 'training_rest']);
                $built = app(DietPlanGenerator::class)->build($q);
                foreach ($built['days'] as $day) {
                    $this->assertCount($meals, $day['meals']);
                    foreach ($day['meals'] as $meal) {
                        $this->assertNotEmpty($meal['items'], "{$meals} meals, ".implode(',', $restrictions).": {$meal['name']} is empty");
                        foreach ($meal['items'] as $item) {
                            $this->assertTrue(DietRules::allows($item['food'], $q));
                            $this->assertGreaterThan(0, $item['grams']);
                        }
                    }
                }
            }
        }

        // High targets (3,710 kcal) in 4 meals still end close to the calories (carbohydrate capped → fixed
        // foods grow). With only 3 meals such a target falls short: see DECISIONS.
        $q = $this->dietQuestionnaire(answers: ['meals_per_day' => 4, 'weight_kg' => 95, 'height_cm' => 188,
            'goal' => 'gain_muscle', 'goal_pace' => 'moderate', 'work_activity' => 'standing', 'training_days' => ['mon', 'tue', 'thu', 'fri', 'sat']]);
        $day = app(DietPlanGenerator::class)->build($q)['days']['all'];
        $kcal = collect($day['meals'])->flatMap(fn ($m) => $m['items'])->sum(fn ($i) => $i['food']->nutrientsFor($i['grams'])['kcal']);
        $this->assertGreaterThan(3000, $day['targets']['kcal']);
        $this->assertEqualsWithDelta($day['targets']['kcal'], $kcal, $day['targets']['kcal'] * 0.05);
    }
}
