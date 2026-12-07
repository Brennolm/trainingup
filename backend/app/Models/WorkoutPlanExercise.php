<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/** An exercise of a plan day with its sets, rep range and rest (SPEC 5.5 item 4). */
#[Fillable(['exercise_id', 'position', 'sets', 'reps_min', 'reps_max', 'rest_seconds', 'target_load_kg'])]
class WorkoutPlanExercise extends Model
{
    protected function casts(): array
    {
        return [
            'position' => 'integer',
            'sets' => 'integer',
            'reps_min' => 'integer',
            'reps_max' => 'integer',
            'rest_seconds' => 'integer',
            'target_load_kg' => 'float',
        ];
    }

    public function day(): BelongsTo
    {
        return $this->belongsTo(WorkoutPlanDay::class, 'workout_plan_day_id');
    }

    public function exercise(): BelongsTo
    {
        return $this->belongsTo(Exercise::class);
    }
}
