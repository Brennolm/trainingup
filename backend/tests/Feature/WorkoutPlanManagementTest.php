<?php

namespace Tests\Feature;

use App\Models\Exercise;
use App\Models\User;
use App\Models\WorkoutPlan;
use App\Models\WorkoutPlanExercise;
use App\Models\WorkoutTemplate;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Str;
use Tests\TestCase;

/** Phase 8.4: "Meu plano" (current plan, swap, manual plan, switching). */
class WorkoutPlanManagementTest extends TestCase
{
    use RefreshDatabase;

    private User $user;

    /** @var array<string, Exercise> */
    private array $ex = [];

    protected function setUp(): void
    {
        parent::setUp();
        $make = fn (string $slug, string $pattern, string $muscle, array $extra = []) => $this->ex[$slug] = Exercise::create([
            'slug' => $slug, 'name' => Str::headline($slug), 'primary_muscle' => $muscle, 'secondary_muscles' => [],
            'movement_pattern' => $pattern, 'equipment' => [], 'level' => 'beginner', 'contraindications' => [], ...$extra,
        ]);
        $make('supino-halteres', 'horizontal_push', 'chest', ['equipment' => ['dumbbell']]);
        $make('flexao', 'horizontal_push', 'chest');
        $make('supino-barra', 'horizontal_push', 'chest', ['equipment' => ['barbell']]);
        $make('supino-ombro', 'horizontal_push', 'chest', ['contraindications' => ['shoulder']]);
        $make('mergulho', 'horizontal_push', 'triceps');
        $make('agachamento', 'squat', 'quadriceps');
        $make('inativo', 'horizontal_push', 'chest', ['is_active' => false]);

        $slots = [['pattern' => 'horizontal_push', 'muscle' => 'chest'], ['pattern' => 'squat', 'muscle' => null], ['pattern' => 'core', 'muscle' => 'abs'], ['pattern' => 'hinge', 'muscle' => null]];
        WorkoutTemplate::saveVersion(2, 'lose_fat', [['name' => 'A', 'slots' => $slots], ['name' => 'B', 'slots' => $slots]], null);

        $this->user = User::factory()->create();
        $q = $this->user->questionnaires()->create([
            'version' => 1, 'sex' => 'male', 'height_cm' => 178, 'weight_kg' => 80, 'work_activity' => 'sedentary',
            'goal' => 'lose_fat', 'goal_pace' => 'light', 'experience' => 'beginner', 'training_days' => ['mon', 'thu'],
            'session_minutes' => 30, 'training_location' => 'home', 'equipment' => ['dumbbell'], 'injuries' => ['shoulder'],
            'wants_cardio' => false, 'cardio_preference' => null, 'diet_restrictions' => [], 'meals_per_day' => 4,
            'diet_split' => 'single', 'completed_at' => now(), 'disclaimer_accepted_at' => now(),
        ]);
        $q->healthScreening()->create(['answers' => ['par_q' => array_fill(0, 7, false), 'pregnant_or_lactating' => null, 'conditions' => []], 'result' => 'clear']);
    }

    private function generated(): WorkoutPlan
    {
        $this->actingAs($this->user)->fromSpa()->postJson('/api/workout-plans/generate')->assertCreated();

        return $this->user->activeWorkoutPlan();
    }

    private function manualBody(array $overrides = []): array
    {
        return ['days' => [
            ['name' => 'Peito', 'weekday' => 'tue', 'exercises' => [
                ['exercise_id' => $this->ex['supino-barra']->id, 'sets' => 4, 'reps_min' => 6, 'reps_max' => 8, 'rest_seconds' => 150, 'target_load_kg' => 60.5],
                ['exercise_id' => $this->ex['mergulho']->id, 'sets' => 3, 'reps_min' => 10, 'reps_max' => 10, 'rest_seconds' => 90, 'target_load_kg' => null],
            ]],
            ['name' => 'Pernas', 'weekday' => null, 'exercises' => [
                ['exercise_id' => $this->ex['agachamento']->id, 'sets' => 5, 'reps_min' => 5, 'reps_max' => 5, 'rest_seconds' => 180],
            ]],
            ...$overrides,
        ]];
    }

    public function test_current_plan_is_null_until_one_exists(): void
    {
        $this->actingAs($this->user)->fromSpa()->getJson('/api/workout-plans/current')
            ->assertOk()->assertExactJson(['data' => null]);
    }

    public function test_current_plan_has_last_time_and_best_marks(): void
    {
        $plan = $this->generated();
        $exerciseId = $plan->days[0]->exercises[0]->exercise_id;
        foreach ([['2026-12-01 10:00', [[20, 12], [22, 10]]], ['2026-12-03 10:00', [[24, 8], [24, 6]]]] as [$at, $sets]) {
            $this->putJson('/api/workout-sessions/'.Str::uuid(), [
                'source' => 'full', 'started_at' => $at, 'finished_at' => $at,
                'exercises' => [['exercise_id' => $exerciseId, 'sets' => array_map(fn ($s) => ['load_kg' => $s[0], 'reps' => $s[1], 'completed' => true], $sets)]],
            ])->assertCreated();
        }

        $this->getJson('/api/workout-plans/current')
            ->assertJsonPath('data.days.0.exercises.0.last.sets', [['load_kg' => 24, 'reps' => 8], ['load_kg' => 24, 'reps' => 6]])
            ->assertJsonPath('data.days.0.exercises.0.best.max_load', ['load_kg' => 24, 'reps' => 8])
            ->assertJsonPath('data.days.0.exercises.0.best.best_set', ['load_kg' => 20, 'reps' => 12]) // 240 > 220 > 192
            ->assertJsonPath('data.days.1.exercises.1.last', null);
    }

    public function test_swap_offers_only_same_pattern_and_muscle_that_suit_the_person(): void
    {
        $plan = $this->generated();
        $item = $plan->days[0]->exercises->firstWhere('exercise.movement_pattern', 'horizontal_push');
        $current = $item->exercise->slug;

        // Home with dumbbells and a shoulder injury: no barbell, no shoulder-unsafe, no triceps, no inactive.
        $slugs = collect($this->getJson("/api/workout-plan-exercises/{$item->id}/alternatives")->assertOk()->json('data'))->pluck('slug');
        $this->assertEqualsCanonicalizing(array_values(array_diff(['supino-halteres', 'flexao'], [$current])), $slugs->all());

        $this->patchJson("/api/workout-plan-exercises/{$item->id}", ['exercise_id' => $this->ex['supino-barra']->id])
            ->assertJsonValidationErrors('exercise_id');
        $other = $current === 'flexao' ? 'supino-halteres' : 'flexao';
        $this->patchJson("/api/workout-plan-exercises/{$item->id}", ['exercise_id' => $this->ex[$other]->id])
            ->assertOk()
            ->assertJsonPath('data.days.0.exercises.0.exercise.slug', $other);
        // Sets, reps and rest stay.
        $this->assertSame($item->sets, $item->refresh()->sets);
    }

    public function test_swap_never_offers_an_exercise_already_in_the_workout(): void
    {
        $plan = $this->generated();
        $item = $plan->days[0]->exercises->firstWhere('exercise.movement_pattern', 'horizontal_push');
        $other = $item->exercise->slug === 'flexao' ? 'supino-halteres' : 'flexao';
        $item->day->exercises()->create([
            'exercise_id' => $this->ex[$other]->id, 'position' => 99, 'sets' => 2, 'reps_min' => 10, 'reps_max' => 15, 'rest_seconds' => 60,
        ]);

        $this->getJson("/api/workout-plan-exercises/{$item->id}/alternatives")->assertOk()->assertJsonCount(0, 'data');
        $this->patchJson("/api/workout-plan-exercises/{$item->id}", ['exercise_id' => $this->ex[$other]->id])
            ->assertJsonValidationErrors('exercise_id');
    }

    public function test_only_the_owner_reaches_a_plan(): void
    {
        $plan = $this->generated();
        $item = $plan->days[0]->exercises[0];
        $stranger = User::factory()->create();

        $this->actingAs($stranger)->getJson("/api/workout-plan-exercises/{$item->id}/alternatives")->assertNotFound();
        $this->patchJson("/api/workout-plan-exercises/{$item->id}", ['exercise_id' => $this->ex['flexao']->id])->assertNotFound();
        $this->postJson("/api/workout-plans/{$plan->id}/activate")->assertNotFound();
    }

    public function test_manual_plan_is_created_replaced_and_becomes_active(): void
    {
        $generated = $this->generated();

        $this->putJson('/api/workout-plans/manual', $this->manualBody())
            ->assertOk()
            ->assertJsonPath('data.source', 'manual')
            ->assertJsonPath('data.cardio', null)
            ->assertJsonPath('data.days.0.name', 'Peito')
            ->assertJsonPath('data.days.0.weekday', 'tue')
            ->assertJsonPath('data.days.0.exercises.0.exercise.slug', 'supino-barra')
            ->assertJsonPath('data.days.0.exercises.0.target_load_kg', 60.5)
            ->assertJsonPath('data.days.1.weekday', null);
        $this->assertFalse($generated->refresh()->is_active);

        // Saving again replaces the same manual plan.
        $body = $this->manualBody();
        array_pop($body['days']);
        $this->putJson('/api/workout-plans/manual', $body)->assertOk()->assertJsonCount(1, 'data.days');
        $this->assertSame(1, $this->user->workoutPlans()->where('source', 'manual')->count());

        $this->getJson('/api/workout-plans')->assertJsonCount(2, 'data')
            ->assertJsonPath('data.0.source', 'generated')
            ->assertJsonPath('data.0.is_active', false)
            ->assertJsonPath('data.1.source', 'manual')
            ->assertJsonPath('data.1.is_active', true);
    }

    public function test_manual_plan_validation(): void
    {
        $this->actingAs($this->user)->fromSpa();
        $this->putJson('/api/workout-plans/manual', ['days' => []])->assertJsonValidationErrors('days');

        $bad = $this->manualBody();
        $bad['days'][0]['exercises'][0] = ['exercise_id' => $this->ex['inativo']->id, 'sets' => 0, 'reps_min' => 12, 'reps_max' => 8, 'rest_seconds' => 5, 'target_load_kg' => -1];
        $bad['days'][1]['weekday'] = 'tue';
        $this->putJson('/api/workout-plans/manual', $bad)->assertJsonValidationErrors([
            'days.0.exercises.0.exercise_id', 'days.0.exercises.0.sets', 'days.0.exercises.0.rest_seconds',
            'days.0.exercises.0.target_load_kg', 'days.1.weekday',
        ]);

        $order = $this->manualBody();
        $order['days'][0]['exercises'][0]['reps_min'] = 12;
        $this->putJson('/api/workout-plans/manual', $order)
            ->assertJsonValidationErrors(['days.0.exercises.0.reps_min' => 'O mínimo de repetições não pode ser maior que o máximo.']);
        $this->assertDatabaseCount('workout_plans', 0);
    }

    public function test_blocked_people_can_build_a_manual_plan(): void
    {
        $this->user->currentQuestionnaire()->healthScreening->update(['result' => 'blocked']);

        $this->actingAs($this->user)->fromSpa()->postJson('/api/workout-plans/generate')->assertStatus(409);
        $this->putJson('/api/workout-plans/manual', $this->manualBody())->assertOk();
    }

    public function test_switches_between_generated_and_manual(): void
    {
        $generated = $this->generated();
        $this->putJson('/api/workout-plans/manual', $this->manualBody())->assertOk();

        $this->postJson("/api/workout-plans/{$generated->id}/activate")->assertOk()->assertJsonPath('data.source', 'generated');
        $this->getJson('/api/workout-plans/current')->assertJsonPath('data.id', $generated->id);
        $this->assertSame(1, $this->user->workoutPlans()->where('is_active', true)->count());
    }

    public function test_replacing_the_manual_plan_keeps_logged_sessions(): void
    {
        $this->actingAs($this->user)->fromSpa()->putJson('/api/workout-plans/manual', $this->manualBody())->assertOk();
        $day = $this->user->activeWorkoutPlan()->days[0];
        $id = (string) Str::uuid();
        $this->putJson("/api/workout-sessions/{$id}", [
            'source' => 'quick_check', 'workout_plan_day_id' => $day->id, 'started_at' => now()->subHour(), 'finished_at' => now()->subHour(),
        ])->assertCreated()->assertJsonPath('data.name', 'Peito');

        $this->putJson('/api/workout-plans/manual', $this->manualBody())->assertOk();

        $this->getJson("/api/workout-sessions/{$id}")->assertJsonPath('data.name', 'Peito')->assertJsonPath('data.workout_plan_day_id', null);
        $this->assertSame(0, WorkoutPlanExercise::where('workout_plan_day_id', $day->id)->count());
    }
}
