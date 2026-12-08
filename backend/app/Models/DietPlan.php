<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

/**
 * SPEC 4/5.3/5.4: a diet plan, `generated` from the questionnaire or `manual`. It has one day
 * (`all`) or two (`training` and `rest`). Only one plan is active per person; the others are history.
 *
 * @property array<string, mixed>|null $calculation
 * @property list<string> $training_weekdays
 */
#[Fillable(['source', 'is_active', 'questionnaire_id', 'meal_template_id', 'calculation', 'training_weekdays'])]
class DietPlan extends Model
{
    public const GENERATED = 'generated';

    public const MANUAL = 'manual';

    public const DAY_TYPES = ['all', 'training', 'rest'];

    protected function casts(): array
    {
        return [
            'is_active' => 'boolean',
            'calculation' => 'array',
            'training_weekdays' => 'array',
        ];
    }

    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }

    public function template(): BelongsTo
    {
        return $this->belongsTo(MealTemplate::class, 'meal_template_id');
    }

    /** @return HasMany<DietPlanDay, $this> */
    public function days(): HasMany
    {
        // all first, then training, then rest.
        return $this->hasMany(DietPlanDay::class)->orderByRaw("case day_type when 'all' then 0 when 'training' then 1 else 2 end");
    }
}
