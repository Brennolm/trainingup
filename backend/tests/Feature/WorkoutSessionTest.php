<?php

namespace Tests\Feature;

use App\Enums\Role;
use App\Models\CardioLog;
use App\Models\Exercise;
use App\Models\User;
use App\Models\WorkoutSession;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Str;
use Tests\TestCase;

/** Phases 8.5–8.7: logging sessions and cardio, records, history and load progress. */
class WorkoutSessionTest extends TestCase
{
    use RefreshDatabase;

    private User $user;

    private Exercise $bench;

    private Exercise $squat;

    protected function setUp(): void
    {
        parent::setUp();
        $make = fn (string $slug, string $pattern, string $muscle) => Exercise::create([
            'slug' => $slug, 'name' => Str::headline($slug), 'primary_muscle' => $muscle, 'secondary_muscles' => [],
            'movement_pattern' => $pattern, 'equipment' => [], 'level' => 'beginner', 'contraindications' => [],
        ]);
        $this->bench = $make('supino', 'horizontal_push', 'chest');
        $this->squat = $make('agachamento', 'squat', 'quadriceps');
        $this->user = User::factory()->create(['password' => 'senha1234']);
        $this->actingAs($this->user)->fromSpa();
    }

    /** @param  array<int, list<array{0: ?float, 1: int, 2?: bool}>>  $sets  exercise id => [load, reps, completed] */
    private function body(string $at, array $sets, array $extra = []): array
    {
        return [
            'source' => 'full', 'name' => 'Treino A', 'started_at' => $at, 'finished_at' => date('Y-m-d H:i:s', strtotime($at) + 3600),
            'exercises' => collect($sets)->map(fn ($list, $id) => [
                'exercise_id' => $id,
                'sets' => array_map(fn ($s) => ['load_kg' => $s[0], 'reps' => $s[1], 'completed' => $s[2] ?? true], $list),
            ])->values()->all(),
            ...$extra,
        ];
    }

    private function save(array $body, ?string $id = null)
    {
        return $this->putJson('/api/workout-sessions/'.($id ?? Str::uuid()), $body);
    }

    public function test_logs_a_full_session_with_summary(): void
    {
        $id = (string) Str::uuid();
        $this->save($this->body('2026-12-01 18:00:00', [
            $this->bench->id => [[40, 10], [40, 8], [42.5, 6, false]],
            $this->squat->id => [[null, 15]],
        ], ['notes' => 'Ombro ok', 'cardio' => ['type' => 'walking', 'minutes' => 15]]), $id)
            ->assertCreated()
            ->assertJsonPath('data.id', $id)
            ->assertJsonPath('data.duration_seconds', 3600)
            ->assertJsonPath('data.volume_kg', 720) // 40×10 + 40×8; the unchecked set doesn't count
            ->assertJsonPath('data.completed_sets', 3)
            ->assertJsonPath('data.exercises_count', 2)
            ->assertJsonPath('data.notes', 'Ombro ok')
            ->assertJsonPath('data.exercises.0.exercise.name', 'Supino')
            ->assertJsonPath('data.exercises.0.sets.2', ['set_number' => 3, 'load_kg' => 42.5, 'reps' => 6, 'completed' => false])
            ->assertJsonPath('data.exercises.1.sets.0.load_kg', null)
            ->assertJsonPath('data.cardio.0.type', 'walking')
            ->assertJsonPath('data.records', []);

        $this->assertDatabaseCount('session_sets', 4);
        $this->assertSame('2026-12-01', CardioLog::where('workout_session_id', $id)->sole()->performed_on->toDateString());
    }

    public function test_sending_the_same_session_again_stores_it_once(): void
    {
        $id = (string) Str::uuid();
        $body = $this->body('2026-12-01 18:00:00', [$this->bench->id => [[40, 10]]]);
        $this->save($body, $id)->assertCreated();

        // Offline queue retry, even with other content: answered with the stored one.
        $this->save([...$body, 'notes' => 'outra'], $id)->assertOk()->assertJsonPath('data.notes', null);
        $this->assertDatabaseCount('workout_sessions', 1);
        $this->assertDatabaseCount('session_sets', 1);

        // Someone else's id is refused.
        $this->actingAs(User::factory()->create())->save($body, $id)->assertStatus(409);
    }

    public function test_quick_check_has_no_sets(): void
    {
        $this->save(['source' => 'quick_check', 'name' => 'Treino B', 'started_at' => '2026-12-02 07:00', 'finished_at' => '2026-12-02 07:00'])
            ->assertCreated()
            ->assertJsonPath('data.source', 'quick_check')
            ->assertJsonPath('data.exercises', [])
            ->assertJsonPath('data.volume_kg', 0);
    }

    public function test_validation(): void
    {
        $this->save(['source' => 'full', 'started_at' => '2026-12-02 08:00', 'finished_at' => '2026-12-02 07:00'])
            ->assertJsonValidationErrors(['exercises', 'finished_at']);
        $this->save($this->body(now()->addDay()->toDateTimeString(), [$this->bench->id => [[-1, 300]]], ['cardio' => ['type' => 'swimming', 'minutes' => 0]]))
            ->assertJsonValidationErrors(['started_at', 'exercises.0.sets.0.load_kg', 'exercises.0.sets.0.reps', 'cardio.type', 'cardio.minutes']);
        $this->putJson('/api/workout-sessions/not-a-uuid', [])->assertNotFound();
        $this->assertDatabaseCount('workout_sessions', 0);
    }

    public function test_a_plan_day_of_someone_else_is_not_linked(): void
    {
        $other = User::factory()->create();
        $plan = $other->workoutPlans()->create(['source' => 'manual', 'is_active' => true]);
        $day = $plan->days()->create(['position' => 0, 'name' => 'Secreto']);

        $this->save(['source' => 'quick_check', 'workout_plan_day_id' => $day->id, 'started_at' => '2026-12-02 07:00', 'finished_at' => '2026-12-02 07:00'])
            ->assertCreated()
            ->assertJsonPath('data.workout_plan_day_id', null)
            ->assertJsonPath('data.name', null);
    }

    public function test_records_beat_previous_sessions_only(): void
    {
        // First time: sets the mark, no record.
        $this->save($this->body('2026-12-01 18:00:00', [$this->bench->id => [[40, 10], [40, 8]]]))->assertJsonPath('data.records', []);

        // Heavier load (max_load) but smaller load × reps (45×5=225 < 400): one record.
        $this->save($this->body('2026-12-03 18:00:00', [$this->bench->id => [[45, 5]]]))
            ->assertJsonPath('data.records', [['exercise_id' => $this->bench->id, 'type' => 'max_load', 'load_kg' => 45, 'reps' => 5]]);

        // Both at once.
        $this->save($this->body('2026-12-05 18:00:00', [$this->bench->id => [[47.5, 10]]]))
            ->assertJsonCount(2, 'data.records');

        // A session synced late (older date) is compared only with what came before it.
        $late = (string) Str::uuid();
        $this->save($this->body('2026-12-02 18:00:00', [$this->bench->id => [[42, 9]]]), $late)
            ->assertJsonPath('data.records.0.type', 'max_load');
        $this->getJson("/api/workout-sessions/{$late}")->assertJsonCount(1, 'data.records');
    }

    public function test_standalone_cardio_is_idempotent(): void
    {
        $id = (string) Str::uuid();
        $body = ['performed_on' => '2026-12-04', 'type' => 'cycling', 'minutes' => 30];
        $this->putJson("/api/cardio-logs/{$id}", $body)->assertCreated()->assertJsonPath('data', ['id' => $id, ...$body]);
        $this->putJson("/api/cardio-logs/{$id}", $body)->assertOk();
        $this->putJson('/api/cardio-logs/'.Str::uuid(), ['performed_on' => '2030-01-01', 'type' => 'any', 'minutes' => 0])
            ->assertJsonValidationErrors(['performed_on', 'type', 'minutes']);
        $this->assertDatabaseCount('cardio_logs', 1);
    }

    public function test_history_by_date_range(): void
    {
        $this->save($this->body('2026-11-28 18:00:00', [$this->bench->id => [[40, 10]]]));
        $this->save($this->body('2026-12-01 18:00:00', [$this->bench->id => [[40, 10]]]));
        $this->save(['source' => 'quick_check', 'name' => 'Treino B', 'started_at' => '2026-12-03 07:00', 'finished_at' => '2026-12-03 07:00']);
        $this->putJson('/api/cardio-logs/'.Str::uuid(), ['performed_on' => '2026-12-04', 'type' => 'running', 'minutes' => 20]);
        $this->actingAs(User::factory()->create())->save($this->body('2026-12-02 18:00:00', [$this->bench->id => [[99, 1]]]));

        $this->actingAs($this->user)->getJson('/api/workout-sessions?from=2026-12-01&to=2026-12-31')
            ->assertOk()
            ->assertJsonCount(2, 'data.sessions')
            ->assertJsonPath('data.sessions.0.source', 'quick_check')
            ->assertJsonPath('data.sessions.1.volume_kg', 400)
            ->assertJsonMissingPath('data.sessions.0.exercises')
            ->assertJsonPath('data.cardio.0.type', 'running');
        $this->getJson('/api/workout-sessions?from=2026-12-31&to=2026-12-01')->assertJsonValidationErrors('to');

        $other = WorkoutSession::where('user_id', '!=', $this->user->id)->sole();
        $this->getJson("/api/workout-sessions/{$other->id}")->assertNotFound();
    }

    public function test_load_progress_per_exercise(): void
    {
        $this->save($this->body('2026-12-01 18:00:00', [$this->bench->id => [[40, 10], [42.5, 6]], $this->squat->id => [[60, 8]]]));
        $this->save($this->body('2026-12-05 18:00:00', [$this->bench->id => [[45, 8], [50, 2, false]]]));

        $this->getJson('/api/exercise-progress')
            ->assertJsonPath('data.0.name', 'Supino')
            ->assertJsonPath('data.0.sessions', 2)
            ->assertJsonPath('data.1.name', 'Agachamento');

        $this->getJson("/api/exercise-progress/{$this->bench->id}")
            ->assertJsonCount(2, 'data.points')
            ->assertJsonPath('data.points.0.max_load_kg', 42.5)
            ->assertJsonPath('data.points.0.best_set', ['load_kg' => 40, 'reps' => 10])
            ->assertJsonPath('data.points.0.volume_kg', 655)
            ->assertJsonPath('data.points.1.max_load_kg', 45) // the unchecked 50 kg set doesn't count
            ->assertJsonPath('data.records.max_load', ['load_kg' => 45, 'reps' => 8])
            ->assertJsonPath('data.records.best_set', ['load_kg' => 40, 'reps' => 10]);
    }

    public function test_metrics_export_and_account_deletion(): void
    {
        $this->save($this->body('2026-12-01 18:00:00', [$this->bench->id => [[40, 10]]], ['cardio' => ['type' => 'walking', 'minutes' => 10]]));
        $this->putJson('/api/cardio-logs/'.Str::uuid(), ['performed_on' => '2026-12-04', 'type' => 'running', 'minutes' => 20]);

        $this->getJson('/api/profile/export')
            ->assertJsonPath('workout_sessions.0.sets.0.exercise', 'Supino')
            ->assertJsonCount(2, 'cardio_logs');

        $admin = User::factory()->create(['role' => Role::Admin]);
        $this->actingAs($admin)->getJson('/api/admin/metrics')->assertJsonPath('data.sessions_logged', 1);

        $this->actingAs($this->user)->deleteJson('/api/profile', ['password' => 'senha1234'])->assertOk();
        $this->assertDatabaseCount('workout_sessions', 0);
        $this->assertDatabaseCount('session_sets', 0);
        $this->assertDatabaseCount('cardio_logs', 0);
    }

    public function test_read_only_while_impersonating(): void
    {
        $admin = User::factory()->create(['role' => Role::Admin]);
        $this->actingAs($admin)->postJson("/api/admin/users/{$this->user->id}/impersonate", ['reason' => 'Conferir o histórico'])->assertOk();

        $this->save($this->body('2026-12-01 18:00:00', [$this->bench->id => [[40, 10]]]))->assertForbidden();
        $this->getJson('/api/workout-sessions')->assertOk();
    }
}
