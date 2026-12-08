<?php

namespace Tests\Feature;

use App\Models\DietPlan;
use App\Models\Food;
use App\Models\HealthScreening;
use App\Models\User;
use App\Services\DietPlanGenerator;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\Concerns\DietFixtures;
use Tests\TestCase;

/** Dieta → Meu plano: current plan, switching, swaps (10.5) and the manual plan (10.6). */
class DietPlanManagementTest extends TestCase
{
    use DietFixtures, RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seedDietBase();
    }

    private function generated(array $answers = []): DietPlan
    {
        return app(DietPlanGenerator::class)->generate($this->dietQuestionnaire(answers: $answers));
    }

    /** The plan's item with this food in the given meal. */
    private function item(DietPlan $plan, string $slug, int $meal = 1)
    {
        return $plan->days()->first()->meals[$meal]->items->firstWhere('food_id', $this->foods[$slug]->id);
    }

    public function test_current_plan_and_the_plans_to_switch_to(): void
    {
        $user = User::factory()->create();
        $this->actingAs($user)->fromSpa()->getJson('/api/diet-plans/current')->assertOk()->assertJsonPath('data', null);

        $plan = $this->generated();
        $user = $plan->user;
        $this->actingAs($user)->fromSpa()->getJson('/api/diet-plans/current')
            ->assertOk()->assertJsonPath('data.id', $plan->id)
            ->assertJsonPath('data.days.0.meals.1.items.0.food.name', 'Arroz');

        $this->actingAs($user)->fromSpa()->putJson('/api/diet-plans/manual', ['days' => [
            ['day_type' => 'all', 'meals' => [['name' => 'Almoço', 'items' => [['food_id' => $this->foods['arroz']->id, 'grams' => 150]]]]],
        ]])->assertOk()->assertJsonPath('data.source', 'manual');

        $this->actingAs($user)->fromSpa()->getJson('/api/diet-plans')->assertOk()
            ->assertJsonCount(2, 'data')
            ->assertJsonPath('data.0.source', 'generated')
            ->assertJsonPath('data.0.is_active', false)
            ->assertJsonPath('data.1.source', 'manual')
            ->assertJsonPath('data.1.is_active', true);

        $this->actingAs($user)->fromSpa()->postJson("/api/diet-plans/{$plan->id}/activate")
            ->assertOk()->assertJsonPath('data.source', 'generated');
        $this->assertSame(1, $user->dietPlans()->where('is_active', true)->count());

        $other = User::factory()->create();
        $this->actingAs($other)->fromSpa()->postJson("/api/diet-plans/{$plan->id}/activate")->assertNotFound();
    }

    public function test_swap_offers_the_same_group_with_equal_calories(): void
    {
        $plan = $this->generated();
        $user = $plan->user;
        $rice = $this->item($plan, 'arroz');

        $response = $this->actingAs($user)->fromSpa()->getJson("/api/diet-plan-items/{$rice->id}/alternatives")->assertOk();
        $this->assertSame(['batata'], array_column(array_column($response->json('data'), 'food'), 'slug'));
        // Same calories: rice is 100 kcal/100 g, potato 50 → twice the grams.
        $this->assertEquals($rice->grams * 2, $response->json('data.0.grams'));

        $this->actingAs($user)->fromSpa()->patchJson("/api/diet-plan-items/{$rice->id}", ['food_id' => $this->foods['frango']->id])
            ->assertUnprocessable()->assertJsonValidationErrors('food_id');

        $this->actingAs($user)->fromSpa()->patchJson("/api/diet-plan-items/{$rice->id}", ['food_id' => $this->foods['batata']->id])
            ->assertOk()->assertJsonPath('data.days.0.meals.1.items.0.food.slug', 'batata');
        $this->assertEquals($rice->grams * 2, $rice->refresh()->grams);
    }

    public function test_swap_respects_the_answers_and_the_owner(): void
    {
        $plan = $this->generated(['diet_restrictions' => ['vegetarian']]);
        $user = $plan->user;
        $protein = $this->item($plan, 'ovo');

        // Lunch protein is the egg (meat is out); tofu is the only other option.
        $alternatives = $this->actingAs($user)->fromSpa()->getJson("/api/diet-plan-items/{$protein->id}/alternatives")->json('data');
        $this->assertSame(['tofu'], array_column(array_column($alternatives, 'food'), 'slug'));

        $this->actingAs(User::factory()->create())->fromSpa()
            ->getJson("/api/diet-plan-items/{$protein->id}/alternatives")->assertNotFound();
    }

    public function test_manual_plan_with_one_day_and_targets(): void
    {
        $user = $this->dietQuestionnaire()->user;
        $own = $user->ownFoods()->create([
            'source' => Food::USER, 'name' => 'Barra de proteína', 'kcal' => 380, 'protein_g' => 30, 'fat_g' => 12, 'carbs_g' => 35,
            'contains' => [], 'measure' => 'porção', 'measure_plural' => 'porções', 'measure_g' => 40, 'label_portion_g' => 40,
        ]);
        $taco = Food::create(['source' => Food::TACO, 'taco_number' => 999, 'name' => 'Pastel', 'kcal' => 300, 'protein_g' => 8, 'fat_g' => 20, 'carbs_g' => 25, 'contains' => []]);

        $this->actingAs($user)->fromSpa()->putJson('/api/diet-plans/manual', ['days' => [
            ['day_type' => 'all', 'meals' => [
                ['name' => ' Café ', 'items' => [['food_id' => $own->id, 'grams' => 40], ['food_id' => $taco->id, 'grams' => 80.25]]],
                ['name' => 'Almoço', 'items' => [['food_id' => $this->foods['arroz']->id, 'grams' => 150]]],
            ]],
        ]])->assertOk()
            ->assertJsonPath('data.source', 'manual')
            ->assertJsonPath('data.days.0.day_type', 'all')
            ->assertJsonPath('data.days.0.targets.kcal', 1931)
            ->assertJsonPath('data.days.0.meals.0.name', 'Café')
            ->assertJsonPath('data.days.0.meals.0.items.0.food.is_own', true)
            ->assertJsonPath('data.days.0.meals.0.items.1.grams', 80.3)
            ->assertJsonPath('data.days.0.meals.0.items.1.group_id', null)
            ->assertJsonPath('data.calculation.kcal', 1931)
            ->assertJsonPath('data.training_weekdays', ['mon', 'wed', 'fri']);

        // Saving again replaces the days of the same manual plan.
        $this->actingAs($user)->fromSpa()->putJson('/api/diet-plans/manual', ['days' => [
            ['day_type' => 'all', 'meals' => [['name' => 'Jantar', 'items' => [['food_id' => $this->foods['arroz']->id, 'grams' => 100]]]]],
        ]])->assertOk()->assertJsonCount(1, 'data.days.0.meals');
        $this->assertSame(1, $user->dietPlans()->count());
    }

    public function test_manual_plan_with_training_and_rest_days(): void
    {
        $user = $this->dietQuestionnaire()->user;
        $meal = [['name' => 'Almoço', 'items' => [['food_id' => $this->foods['arroz']->id, 'grams' => 150]]]];

        $this->actingAs($user)->fromSpa()->putJson('/api/diet-plans/manual', ['days' => [
            ['day_type' => 'rest', 'meals' => $meal], ['day_type' => 'training', 'meals' => $meal],
        ]])->assertOk()
            ->assertJsonPath('data.days.0.day_type', 'training')
            ->assertJsonPath('data.days.0.targets.kcal', 2124)
            ->assertJsonPath('data.days.1.day_type', 'rest');

        foreach ([[['all'], ['rest']], [['training']], [['all'], ['all']]] as $types) {
            $this->actingAs($user)->fromSpa()->putJson('/api/diet-plans/manual', [
                'days' => array_map(fn ($t) => ['day_type' => $t[0], 'meals' => $meal], $types),
            ])->assertUnprocessable()->assertJsonValidationErrors('days'.(count($types) === 2 && $types[0] === $types[1] ? '.0.day_type' : ''));
        }
    }

    public function test_manual_plan_refuses_foods_of_other_people_and_inactive_ones(): void
    {
        $user = $this->dietQuestionnaire()->user;
        $theirs = User::factory()->create()->ownFoods()->create([
            'source' => Food::USER, 'name' => 'Deles', 'kcal' => 100, 'protein_g' => 1, 'fat_g' => 1, 'carbs_g' => 1, 'contains' => [],
        ]);
        $this->foods['batata']->update(['is_active' => false]);

        foreach ([$theirs->id, $this->foods['batata']->id, 999999] as $id) {
            $this->actingAs($user)->fromSpa()->putJson('/api/diet-plans/manual', ['days' => [
                ['day_type' => 'all', 'meals' => [['name' => 'Almoço', 'items' => [['food_id' => $id, 'grams' => 100]]]]],
            ]])->assertUnprocessable()->assertJsonValidationErrors('days');
        }
        $this->assertSame(0, DietPlan::count());
    }

    public function test_people_blocked_or_without_answers_have_no_targets(): void
    {
        $meal = ['day_type' => 'all', 'meals' => [['name' => 'Almoço', 'items' => [['food_id' => $this->foods['arroz']->id, 'grams' => 150]]]]];

        $blocked = $this->dietQuestionnaire(screening: HealthScreening::BLOCKED)->user;
        $this->actingAs($blocked)->fromSpa()->getJson('/api/diet-plans/targets')->assertOk()->assertJsonPath('data', null);
        $this->actingAs($blocked)->fromSpa()->putJson('/api/diet-plans/manual', ['days' => [$meal]])
            ->assertOk()->assertJsonPath('data.days.0.targets', null)->assertJsonPath('data.calculation', null);

        $nobody = User::factory()->create();
        $this->actingAs($nobody)->fromSpa()->getJson('/api/diet-plans/targets')->assertOk()->assertJsonPath('data', null);
        $this->actingAs($nobody)->fromSpa()->putJson('/api/diet-plans/manual', ['days' => [$meal]])
            ->assertOk()->assertJsonPath('data.days.0.targets', null)->assertJsonPath('data.training_weekdays', []);
    }

    public function test_targets_for_the_manual_plan_editor(): void
    {
        $user = $this->dietQuestionnaire()->user;

        $this->actingAs($user)->fromSpa()->getJson('/api/diet-plans/targets')->assertOk()
            ->assertJsonPath('data.all.kcal', 1931)
            ->assertJsonPath('data.training.kcal', 2124)
            ->assertJsonPath('data.rest.protein_g', 160)
            ->assertJsonPath('data.training_weekdays', ['mon', 'wed', 'fri']);

        // A reassessment draft does not take the targets away: the last completed answers count.
        $this->dietQuestionnaire($user, ['completed_at' => null, 'weight_kg' => null]);
        $this->actingAs($user)->fromSpa()->getJson('/api/diet-plans/targets')->assertOk()->assertJsonPath('data.all.kcal', 1931);
    }
}
