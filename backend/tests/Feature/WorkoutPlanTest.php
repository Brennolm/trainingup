<?php

namespace Tests\Feature;

use App\Enums\Role;
use App\Models\Exercise;
use App\Models\HealthScreening;
use App\Models\Questionnaire;
use App\Models\User;
use App\Models\WorkoutPlan;
use App\Models\WorkoutTemplate;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

/** POST /api/workout-plans/generate ("Gerar meus planos", phase 8.3). */
class WorkoutPlanTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        foreach (['supino' => ['horizontal_push', 'chest'], 'agachamento' => ['squat', 'quadriceps'], 'rosca' => ['isolation', 'biceps']] as $slug => [$pattern, $muscle]) {
            Exercise::create([
                'slug' => $slug, 'name' => ucfirst($slug), 'primary_muscle' => $muscle, 'secondary_muscles' => [],
                'movement_pattern' => $pattern, 'equipment' => [], 'level' => 'beginner', 'contraindications' => [],
            ]);
        }
        $slots = [['pattern' => 'squat', 'muscle' => null], ['pattern' => 'horizontal_push', 'muscle' => 'chest'], ['pattern' => 'isolation', 'muscle' => 'biceps'], ['pattern' => 'core', 'muscle' => 'abs']];
        WorkoutTemplate::saveVersion(2, 'lose_fat', [['name' => 'A — Corpo inteiro', 'slots' => $slots], ['name' => 'B — Corpo inteiro', 'slots' => $slots]], null);
    }

    private function questionnaire(?User $user = null, array $answers = [], string $screening = HealthScreening::CLEAR): Questionnaire
    {
        $user ??= User::factory()->create(['password' => 'senha1234']);
        $q = $user->questionnaires()->create([
            'version' => 1,
            'sex' => 'female', 'height_cm' => 165, 'weight_kg' => 62, 'work_activity' => 'sedentary',
            'goal' => 'lose_fat', 'goal_pace' => 'moderate',
            'experience' => 'beginner', 'training_days' => ['tue', 'fri'], 'session_minutes' => 45,
            'training_location' => 'home', 'equipment' => ['dumbbell'], 'injuries' => ['knee'],
            'wants_cardio' => true, 'cardio_preference' => 'walking',
            'diet_restrictions' => [], 'meals_per_day' => 4, 'diet_split' => 'single',
            'completed_at' => now(), 'disclaimer_accepted_at' => $screening === HealthScreening::CLEAR ? now() : null,
            ...$answers,
        ]);
        $q->healthScreening()->create(['answers' => ['par_q' => array_fill(0, 7, false), 'pregnant_or_lactating' => false, 'conditions' => []], 'result' => $screening]);

        return $q;
    }

    public function test_generates_the_plan_from_the_questionnaire(): void
    {
        $user = $this->questionnaire()->user;

        $this->actingAs($user)->fromSpa()->postJson('/api/workout-plans/generate')
            ->assertCreated()
            ->assertJsonPath('data.source', 'generated')
            ->assertJsonPath('data.is_active', true)
            ->assertJsonPath('data.template_version', 1)
            ->assertJsonPath('data.days.0.name', 'A — Corpo inteiro')
            ->assertJsonPath('data.days.0.weekday', 'tue')
            ->assertJsonPath('data.days.1.weekday', 'fri')
            ->assertJsonPath('data.days.0.exercises.0.exercise.slug', 'agachamento')
            ->assertJsonPath('data.days.0.exercises.0.sets', 3)
            ->assertJsonPath('data.days.0.exercises.0.reps_min', 10)
            ->assertJsonPath('data.days.0.exercises.0.reps_max', 15)
            ->assertJsonPath('data.days.0.exercises.0.rest_seconds', 90)
            ->assertJsonCount(3, 'data.days.0.exercises')
            ->assertJsonPath('data.cardio', [
                'type' => 'walking', 'sessions' => 3, 'minutes' => 30, 'intensity' => 'moderate', 'days' => ['mon', 'wed', 'thu'],
            ]);

        $plan = $user->workoutPlans()->sole();
        $this->assertSame(WorkoutTemplate::currentFor(2, 'lose_fat')->id, $plan->workout_template_id);
        $this->assertSame($user->currentQuestionnaire()->id, $plan->questionnaire_id);
        $this->assertDatabaseCount('workout_plan_days', 2);
        $this->assertDatabaseCount('workout_plan_exercises', 6);
    }

    public function test_a_new_plan_sends_the_previous_one_to_history(): void
    {
        $user = $this->questionnaire()->user;
        $this->actingAs($user)->fromSpa()->postJson('/api/workout-plans/generate')->assertCreated();
        $first = $user->workoutPlans()->sole();

        $this->postJson('/api/workout-plans/generate')->assertCreated();

        $this->assertFalse($first->refresh()->is_active);
        $this->assertSame(1, $user->workoutPlans()->where('is_active', true)->count());
        $this->assertSame(2, $user->workoutPlans()->count());
    }

    public function test_refuses_without_a_completed_questionnaire(): void
    {
        $user = User::factory()->create();
        $this->actingAs($user)->fromSpa()->postJson('/api/workout-plans/generate')
            ->assertStatus(409)->assertJsonPath('code', 'questionnaire_incomplete');

        $this->questionnaire($user, ['completed_at' => null, 'disclaimer_accepted_at' => null]);
        $this->postJson('/api/workout-plans/generate')->assertStatus(409)->assertJsonPath('code', 'questionnaire_incomplete');

        $this->assertDatabaseCount('workout_plans', 0);
    }

    public function test_questionnaires_answered_before_equipment_and_injuries_must_answer_them_first(): void
    {
        $user = $this->questionnaire(answers: ['equipment' => null, 'injuries' => null])->user;

        $this->actingAs($user)->fromSpa()->postJson('/api/workout-plans/generate')
            ->assertStatus(409)
            ->assertJsonPath('code', 'questionnaire_incomplete')
            ->assertJsonPath('message', 'Conclua o questionário (com equipamentos e lesões) para gerar o plano de treino.');
    }

    public function test_refuses_when_the_screening_blocks_or_without_the_disclaimer(): void
    {
        $user = $this->questionnaire(screening: HealthScreening::BLOCKED)->user;
        $this->actingAs($user)->fromSpa()->postJson('/api/workout-plans/generate')
            ->assertStatus(409)->assertJsonPath('code', 'screening_blocked');

        $other = $this->questionnaire(answers: ['disclaimer_accepted_at' => null])->user;
        $this->actingAs($other)->fromSpa()->postJson('/api/workout-plans/generate')
            ->assertStatus(409)->assertJsonPath('code', 'disclaimer_required');

        $this->assertDatabaseCount('workout_plans', 0);
    }

    public function test_is_blocked_while_impersonating(): void
    {
        $user = $this->questionnaire()->user;
        $admin = User::factory()->create(['role' => Role::Admin]);
        $this->actingAs($admin)->fromSpa()
            ->postJson("/api/admin/users/{$user->id}/impersonate", ['reason' => 'Conferir o plano gerado'])->assertOk();

        $this->postJson('/api/workout-plans/generate')->assertForbidden();
        $this->assertDatabaseCount('workout_plans', 0);
    }

    public function test_admin_metrics_count_generated_plans(): void
    {
        $user = $this->questionnaire()->user;
        $this->actingAs($user)->fromSpa()->postJson('/api/workout-plans/generate')->assertCreated();
        $this->postJson('/api/workout-plans/generate')->assertCreated();

        $admin = User::factory()->create(['role' => Role::Admin]);
        $this->actingAs($admin)->getJson('/api/admin/metrics')->assertJsonPath('data.plans_generated', 2);
    }

    public function test_export_includes_the_plans_and_deleting_the_account_removes_them(): void
    {
        $user = $this->questionnaire()->user;
        $this->actingAs($user)->fromSpa()->postJson('/api/workout-plans/generate')->assertCreated();

        $this->getJson('/api/profile/export')
            ->assertJsonPath('workout_plans.0.source', 'generated')
            ->assertJsonPath('workout_plans.0.days.0.exercises.0.exercise', 'Agachamento')
            ->assertJsonPath('workout_plans.0.cardio.type', 'walking');

        $this->deleteJson('/api/profile', ['password' => 'senha1234'])->assertOk();
        $this->assertDatabaseCount('workout_plans', 0);
        $this->assertDatabaseCount('workout_plan_days', 0);
        $this->assertDatabaseCount('workout_plan_exercises', 0);
        $this->assertDatabaseCount('exercises', 3);
    }

    public function test_requires_a_verified_email(): void
    {
        $user = User::factory()->unverified()->create();

        $this->actingAs($user)->fromSpa()->postJson('/api/workout-plans/generate')->assertForbidden();
    }

    public function test_plans_keep_working_when_the_template_gets_a_new_version(): void
    {
        $user = $this->questionnaire()->user;
        $this->actingAs($user)->fromSpa()->postJson('/api/workout-plans/generate')->assertCreated();
        $slots = array_fill(0, 4, ['pattern' => 'squat', 'muscle' => null]);
        WorkoutTemplate::saveVersion(2, 'lose_fat', [['name' => 'A', 'slots' => $slots], ['name' => 'B', 'slots' => $slots]], null);

        $this->assertSame(1, WorkoutPlan::sole()->template->version);
    }
}
