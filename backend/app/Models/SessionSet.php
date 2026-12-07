<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/** One set of a logged session. Load in kg (null = body weight). */
#[Fillable(['exercise_id', 'exercise_position', 'set_number', 'load_kg', 'reps', 'completed'])]
class SessionSet extends Model
{
    protected function casts(): array
    {
        return [
            'exercise_position' => 'integer',
            'set_number' => 'integer',
            'load_kg' => 'float',
            'reps' => 'integer',
            'completed' => 'boolean',
        ];
    }

    public function session(): BelongsTo
    {
        return $this->belongsTo(WorkoutSession::class, 'workout_session_id');
    }

    public function exercise(): BelongsTo
    {
        return $this->belongsTo(Exercise::class);
    }
}
