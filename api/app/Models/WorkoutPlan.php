<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

/**
 * SPEC 4/5.5: a workout plan. `generated` from the questionnaire or `manual` (phase 8.4). Only one
 * is active per user; the others are history.
 *
 * @property array{type: string, sessions: int, minutes: int, intensity: string, days: list<string>}|null $cardio
 */
#[Fillable(['source', 'is_active', 'questionnaire_id', 'workout_template_id', 'cardio'])]
class WorkoutPlan extends Model
{
    public const GENERATED = 'generated';

    public const MANUAL = 'manual';

    protected function casts(): array
    {
        return [
            'is_active' => 'boolean',
            'cardio' => 'array',
        ];
    }

    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }

    public function template(): BelongsTo
    {
        return $this->belongsTo(WorkoutTemplate::class, 'workout_template_id');
    }

    public function days(): HasMany
    {
        return $this->hasMany(WorkoutPlanDay::class)->orderBy('position');
    }
}
