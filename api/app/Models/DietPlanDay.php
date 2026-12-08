<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

/** A day of a diet plan (all, training or rest), with its targets (null in a manual plan without targets). */
#[Fillable(['day_type', 'target_kcal', 'target_protein_g', 'target_fat_g', 'target_carbs_g'])]
class DietPlanDay extends Model
{
    protected function casts(): array
    {
        return [
            'target_kcal' => 'integer',
            'target_protein_g' => 'integer',
            'target_fat_g' => 'integer',
            'target_carbs_g' => 'integer',
        ];
    }

    public function plan(): BelongsTo
    {
        return $this->belongsTo(DietPlan::class, 'diet_plan_id');
    }

    /** @return HasMany<DietPlanMeal, $this> */
    public function meals(): HasMany
    {
        return $this->hasMany(DietPlanMeal::class)->orderBy('position');
    }
}
