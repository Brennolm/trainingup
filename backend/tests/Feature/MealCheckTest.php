<?php

namespace Tests\Feature;

use App\Models\DietPlan;
use App\Models\Food;
use App\Models\User;
use App\Services\DietPlanGenerator;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\Concerns\DietFixtures;
use Tests\TestCase;

/** SPEC 6.4 Dieta → Hoje (phase 10.7): "comi / não comi" per meal and day. */
class MealCheckTest extends TestCase
{
    use DietFixtures, RefreshDatabase;

    private DietPlan $plan;

    private User $user;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seedDietBase();
        $this->plan = app(DietPlanGenerator::class)->generate($this->dietQuestionnaire());
        $this->user = $this->plan->user;
        $this->actingAs($this->user)->fromSpa();
    }

    private function mealId(int $position = 0): int
    {
        return $this->plan->days()->first()->meals[$position]->id;
    }

    public function test_saves_changes_and_clears_a_check(): void
    {
        $meal = $this->mealId();
        $url = "/api/meal-checks/2026-12-05/{$meal}";

        $this->putJson($url, ['status' => 'eaten'])->assertOk()
            ->assertJsonPath('data', ['date' => '2026-12-05', 'meal_id' => $meal, 'meal_name' => 'Café da manhã', 'status' => 'eaten']);
        // The offline queue may send it again: still one check, the last answer wins.
        $this->putJson($url, ['status' => 'eaten'])->assertOk();
        $this->putJson($url, ['status' => 'skipped'])->assertOk()->assertJsonPath('data.status', 'skipped');
        $this->assertDatabaseCount('meal_checks', 1);

        $this->putJson($url, ['status' => null])->assertOk()->assertJsonPath('data', null);
        $this->putJson($url, ['status' => null])->assertOk();
        $this->assertDatabaseCount('meal_checks', 0);
    }

    public function test_validates_status_and_date(): void
    {
        $meal = $this->mealId();
        $this->putJson("/api/meal-checks/2026-12-05/{$meal}", ['status' => 'maybe'])->assertJsonValidationErrors('status');
        $this->putJson("/api/meal-checks/2026-12-05/{$meal}", [])->assertJsonValidationErrors('status');
        $this->putJson("/api/meal-checks/05-12-2026/{$meal}", ['status' => 'eaten'])->assertJsonValidationErrors('date');
        $future = now()->addDays(3)->toDateString();
        $this->putJson("/api/meal-checks/{$future}/{$meal}", ['status' => 'eaten'])->assertJsonValidationErrors('date');
    }

    public function test_meals_of_other_people_are_not_found(): void
    {
        $theirs = app(DietPlanGenerator::class)->generate($this->dietQuestionnaire());
        $meal = $theirs->days()->first()->meals[0]->id;

        $this->actingAs($this->user)->fromSpa()
            ->putJson("/api/meal-checks/2026-12-05/{$meal}", ['status' => 'eaten'])->assertNotFound();
        $this->putJson('/api/meal-checks/2026-12-05/999999', ['status' => 'eaten'])->assertNotFound();
        $this->assertDatabaseCount('meal_checks', 0);
    }

    public function test_lists_the_checks_of_a_period(): void
    {
        $today = now()->toDateString();
        $old = now()->subDays(90)->toDateString();
        $this->putJson("/api/meal-checks/{$today}/{$this->mealId(1)}", ['status' => 'eaten'])->assertOk();
        $this->putJson("/api/meal-checks/{$today}/{$this->mealId(0)}", ['status' => 'skipped'])->assertOk();
        $this->putJson("/api/meal-checks/{$old}/{$this->mealId(0)}", ['status' => 'eaten'])->assertOk();

        $this->getJson('/api/meal-checks')->assertOk()->assertJsonCount(2, 'data')
            ->assertJsonPath('data.0.meal_name', 'Almoço');
        $this->getJson("/api/meal-checks?from={$old}&to={$old}")->assertOk()->assertJsonCount(1, 'data')
            ->assertJsonPath('data.0.date', $old);
        $this->getJson('/api/meal-checks?from=ontem')->assertJsonValidationErrors('from');

        $this->actingAs(User::factory()->create())->fromSpa()->getJson('/api/meal-checks')->assertOk()->assertJsonCount(0, 'data');
    }

    public function test_export_includes_and_deleting_the_account_removes_diet_data(): void
    {
        $this->putJson("/api/meal-checks/2026-12-05/{$this->mealId()}", ['status' => 'eaten'])->assertOk();
        $this->postJson('/api/my-foods', [
            'name' => 'Barra', 'portion_g' => 40, 'kcal' => 152, 'protein_g' => 12, 'fat_g' => 4.8, 'carbs_g' => 14,
        ])->assertCreated();

        $this->getJson('/api/profile/export')->assertOk()
            ->assertJsonPath('diet_plans.0.source', 'generated')
            ->assertJsonPath('own_foods.0.name', 'Barra')
            ->assertJsonPath('meal_checks.0.status', 'eaten');

        $foods = Food::count();
        $this->deleteJson('/api/profile', ['password' => 'senha1234'])->assertOk();
        $this->assertDatabaseCount('diet_plans', 0);
        $this->assertDatabaseCount('diet_plan_items', 0);
        $this->assertDatabaseCount('meal_checks', 0);
        $this->assertSame($foods - 1, Food::count());
    }
}
