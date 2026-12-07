<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

/**
 * SPEC 5.7: a logged workout. `full` (sets, loads, reps) or `quick_check` ("Treino feito", counts
 * for consistency only). The id is a UUID made by the app (offline sync, phase 8.6).
 */
#[Fillable(['id', 'workout_plan_day_id', 'name', 'source', 'started_at', 'finished_at', 'notes'])]
class WorkoutSession extends Model
{
    use HasUuids;

    public const FULL = 'full';

    public const QUICK_CHECK = 'quick_check';

    protected function casts(): array
    {
        return [
            'started_at' => 'datetime',
            'finished_at' => 'datetime',
        ];
    }

    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }

    public function sets(): HasMany
    {
        return $this->hasMany(SessionSet::class)->orderBy('exercise_position')->orderBy('set_number');
    }

    public function cardio(): HasMany
    {
        return $this->hasMany(CardioLog::class);
    }

    public function durationSeconds(): int
    {
        return max(0, (int) $this->started_at->diffInSeconds($this->finished_at));
    }

    /** SPEC 5.7: Σ load × reps of the completed sets. */
    public function volumeKg(): float
    {
        return round($this->sets->where('completed', true)->sum(fn (SessionSet $s) => (float) $s->load_kg * $s->reps), 2);
    }
}
