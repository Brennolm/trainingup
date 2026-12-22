<?php

namespace Tests\Feature;

use App\Models\AppSetting;
use App\Models\HealthScreening;
use App\Models\User;
use App\Models\WorkoutPlan;
use App\Services\DietPlanGenerator;
use App\Support\Settings;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Cache;
use Tests\Concerns\DietFixtures;
use Tests\TestCase;

/** Phase 12 (SPEC 5.10): reassessment notice, plan history and going back to an old plan. */
class ReassessmentTest extends TestCase
{
    use DietFixtures, RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seedDietBase();
    }

    private function reassessment(User $user): array
    {
        return $this->actingAs($user)->fromSpa()->getJson('/api/reassessment')->assertOk()->json('data');
    }

    private function workoutPlan(User $user, int $questionnaireId, bool $active = true): WorkoutPlan
    {
        $user->workoutPlans()->update(['is_active' => false]);
        $plan = $user->workoutPlans()->create(['source' => 'generated', 'is_active' => $active, 'questionnaire_id' => $questionnaireId]);
        $plan->days()->create(['position' => 0, 'name' => 'A', 'weekday' => 'mon']);

        return $plan;
    }

    public function test_nothing_without_a_generated_plan_or_when_blocked(): void
    {
        $q = $this->dietQuestionnaire();
        $this->assertFalse($this->reassessment($q->user)['due']);

        $blocked = $this->dietQuestionnaire(screening: HealthScreening::BLOCKED);
        $this->workoutPlan($blocked->user, $blocked->id);
        $this->travel(5)->weeks();
        $this->assertFalse($this->reassessment($blocked->user)['due']);
    }

    public function test_due_four_weeks_after_the_last_generated_plan(): void
    {
        $q = $this->dietQuestionnaire();
        $this->workoutPlan($q->user, $q->id);

        $this->travel(27)->days();
        $status = $this->reassessment($q->user);
        $this->assertFalse($status['due']);
        $this->assertSame(now()->subDays(27)->toDateString(), $status['plan_date']);

        $this->travel(1)->days();
        $this->assertSame(['time'], $this->reassessment($q->user)['reasons']);

        // A new plan (the diet, here) starts the count again.
        app(DietPlanGenerator::class)->generate($q);
        $this->assertFalse($this->reassessment($q->user)['due']);
    }

    public function test_due_when_the_weight_moved_three_kg_since_the_plan(): void
    {
        $q = $this->dietQuestionnaire(); // 80 kg
        $user = $q->user;
        // Logged before the plan: ignored.
        $user->bodyWeights()->create(['measured_on' => now()->subDays(3)->toDateString(), 'weight_kg' => 70]);
        $this->workoutPlan($user, $q->id);
        $this->assertFalse($this->reassessment($user)['due']);

        $this->travel(5)->days();
        $user->bodyWeights()->create(['measured_on' => now()->toDateString(), 'weight_kg' => 77.6]);
        $status = $this->reassessment($user);
        $this->assertFalse($status['due']);
        $this->assertEquals(-2.4, $status['weight_change_kg']);

        $this->travel(1)->days();
        $user->bodyWeights()->create(['measured_on' => now()->toDateString(), 'weight_kg' => 76.9]);
        $status = $this->reassessment($user);
        $this->assertSame(['weight'], $status['reasons']);
        $this->assertEquals(-3.1, $status['weight_change_kg']);
    }

    public function test_the_limits_come_from_the_admin_parameters(): void
    {
        AppSetting::create(['key' => 'reassessment.weeks', 'value' => 2]);
        AppSetting::create(['key' => 'reassessment.weight_change_kg', 'value' => 1]);
        Cache::forget('app_settings');
        $this->assertSame(2.0, Settings::get('reassessment.weeks'));

        $q = $this->dietQuestionnaire();
        $this->workoutPlan($q->user, $q->id);
        $q->user->bodyWeights()->create(['measured_on' => now()->toDateString(), 'weight_kg' => 81]);
        $this->assertSame(['weight'], $this->reassessment($q->user)['reasons']);

        $this->travel(2)->weeks();
        $this->assertSame(['time', 'weight'], $this->reassessment($q->user)['reasons']);
    }

    public function test_workout_history_and_going_back_to_an_old_plan(): void
    {
        $q = $this->dietQuestionnaire();
        $user = $q->user;
        $old = $this->workoutPlan($user, $q->id);
        $this->travel(1)->days();
        $new = $this->workoutPlan($user, $q->id);

        $this->actingAs($user)->fromSpa()->getJson('/api/workout-plans/history')->assertOk()
            ->assertJsonCount(2, 'data')
            ->assertJsonPath('data.0.id', $new->id)
            ->assertJsonPath('data.0.is_active', true)
            ->assertJsonPath('data.1.id', $old->id)
            ->assertJsonPath('data.1.day_names', ['A']);

        $this->actingAs($user)->fromSpa()->getJson("/api/workout-plans/{$old->id}")->assertOk()
            ->assertJsonPath('data.id', $old->id)->assertJsonPath('data.is_active', false);

        $this->actingAs($user)->fromSpa()->postJson("/api/workout-plans/{$old->id}/activate")->assertOk();
        // The switcher offers the active generated plan, not the newest.
        $this->actingAs($user)->fromSpa()->getJson('/api/workout-plans')->assertOk()
            ->assertJsonCount(1, 'data')->assertJsonPath('data.0.id', $old->id)->assertJsonPath('data.0.is_active', true);

        $other = User::factory()->create();
        $this->actingAs($other)->fromSpa()->getJson("/api/workout-plans/{$old->id}")->assertNotFound();
        $this->actingAs($other)->fromSpa()->getJson('/api/workout-plans/history')->assertOk()->assertJsonCount(0, 'data');
    }

    public function test_diet_history_and_going_back_to_an_old_plan(): void
    {
        $q = $this->dietQuestionnaire();
        $user = $q->user;
        $old = app(DietPlanGenerator::class)->generate($q);
        $new = app(DietPlanGenerator::class)->generate($q);

        $response = $this->actingAs($user)->fromSpa()->getJson('/api/diet-plans/history')->assertOk()
            ->assertJsonCount(2, 'data')
            ->assertJsonPath('data.0.id', $new->id)
            ->assertJsonPath('data.1.id', $old->id)
            ->assertJsonPath('data.1.is_active', false)
            ->assertJsonPath('data.1.days.0.day_type', 'all')
            ->assertJsonPath('data.1.days.0.meals_count', 3);
        $this->assertGreaterThan(0, $response->json('data.1.days.0.kcal'));

        $this->actingAs($user)->fromSpa()->getJson("/api/diet-plans/{$old->id}")->assertOk()
            ->assertJsonPath('data.id', $old->id)->assertJsonPath('data.days.0.meals.0.items.0.food.slug', fn ($v) => $v !== null);

        $this->actingAs($user)->fromSpa()->postJson("/api/diet-plans/{$old->id}/activate")->assertOk();
        $this->actingAs($user)->fromSpa()->getJson('/api/diet-plans')->assertOk()
            ->assertJsonPath('data.0.id', $old->id)->assertJsonPath('data.0.is_active', true);

        $other = User::factory()->create();
        $this->actingAs($other)->fromSpa()->getJson("/api/diet-plans/{$old->id}")->assertNotFound();
    }
}
