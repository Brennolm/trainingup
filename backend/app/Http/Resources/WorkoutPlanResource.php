<?php

namespace App\Http\Resources;

use App\Models\WorkoutPlan;
use App\Models\WorkoutPlanDay;
use App\Models\WorkoutPlanExercise;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/** @mixin WorkoutPlan */
class WorkoutPlanResource extends JsonResource
{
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
                ]),
            ]),
            'created_at' => $this->created_at?->toIso8601String(),
        ];
    }
}
