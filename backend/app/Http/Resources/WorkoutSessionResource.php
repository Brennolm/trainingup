<?php

namespace App\Http\Resources;

use App\Http\Controllers\WorkoutSessionController;
use App\Models\CardioLog;
use App\Models\SessionSet;
use App\Models\WorkoutSession;
use App\Services\WorkoutLog;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/** @mixin WorkoutSession */
class WorkoutSessionResource extends JsonResource
{
    private bool $records = false;

    /** Adds the personal records set in this session (SPEC 5.7). */
    public function withRecords(): static
    {
        $this->records = true;

        return $this;
    }

    /** Light version for lists: no sets. */
    public function summary(): array
    {
        return [
            'id' => $this->id,
            'name' => $this->name,
            'source' => $this->source,
            'started_at' => $this->started_at->toIso8601String(),
            'finished_at' => $this->finished_at->toIso8601String(),
            'duration_seconds' => $this->durationSeconds(),
            'volume_kg' => $this->volumeKg(),
            'completed_sets' => $this->sets->where('completed', true)->count(),
            'exercises_count' => $this->sets->pluck('exercise_id')->unique()->count(),
            'cardio' => $this->cardio->map(fn (CardioLog $c) => WorkoutSessionController::cardio($c))->values(),
        ];
    }

    public function toArray(Request $request): array
    {
        return [
            ...$this->summary(),
            'workout_plan_day_id' => $this->workout_plan_day_id,
            'notes' => $this->notes,
            'exercises' => $this->sets->groupBy('exercise_position')->map(fn ($sets) => [
                'exercise' => [
                    'id' => $sets->first()->exercise->id,
                    'name' => $sets->first()->exercise->name,
                    'slug' => $sets->first()->exercise->slug,
                ],
                'sets' => $sets->map(fn (SessionSet $s) => [
                    'set_number' => $s->set_number,
                    'load_kg' => $s->load_kg,
                    'reps' => $s->reps,
                    'completed' => $s->completed,
                ])->values(),
            ])->values(),
            'records' => $this->when($this->records, fn () => app(WorkoutLog::class)->records($this->resource)),
        ];
    }
}
