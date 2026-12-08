<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

#[Fillable(['position', 'name'])]
class DietPlanMeal extends Model
{
    public function day(): BelongsTo
    {
        return $this->belongsTo(DietPlanDay::class, 'diet_plan_day_id');
    }

    /** @return HasMany<DietPlanItem, $this> */
    public function items(): HasMany
    {
        return $this->hasMany(DietPlanItem::class)->orderBy('position');
    }
}
