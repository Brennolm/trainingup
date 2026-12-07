<?php

namespace App\Http\Resources;

use App\Models\WorkoutPlan;
use App\Models\WorkoutPlanDay;
use App\Models\WorkoutPlanExercise;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/**
 * @mixin WorkoutPlan
 *
 * With $history (WorkoutLog::lastSets/bests by exercise id), each exercise also carries "última
 * vez" and the best marks, so the session works offline from the cached plan (phase 8.6).
 */
class WorkoutPlanResource extends JsonResource
{
    /** @param  array{last?: array, best?: array}  $history */
    public function __construct(WorkoutPlan $plan, private array $history = [])
    {
        parent::__construct($plan);
    }

    public function toArray(Request $request): array
    {
        return [
            'id' => $this->id,
            'source' => $this->source,
            'is_active' => $this->is_active,
            'template_version' => $this->template?->version,
            'cardio' => $this->cardio,
            'days' => $this->days->map(fn (WorkoutPlanDay $day) => [
                'id' => $day->id,
                'name' => $day->name,
                'weekday' => $day->weekday,
                'exercises' => $day->exercises->map(fn (WorkoutPlanExercise $item) => [
                    'id' => $item->id,
                    'exercise' => new ExerciseResource($item->exercise),
                    'sets' => $item->sets,
                    'reps_min' => $item->reps_min,
                    'reps_max' => $item->reps_max,
                    'rest_seconds' => $item->rest_seconds,
                    'target_load_kg' => $item->target_load_kg,
                    'last' => $this->history['last'][$item->exercise_id] ?? null,
                    'best' => $this->history['best'][$item->exercise_id] ?? null,
                ]),
            ]),
            'created_at' => $this->created_at?->toIso8601String(),
        ];
    }
}
