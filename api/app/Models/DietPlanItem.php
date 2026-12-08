<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/** A food of a meal, in grams. In a generated plan, `food_group_id` is the template slot's group. */
#[Fillable(['food_id', 'food_group_id', 'position', 'grams'])]
class DietPlanItem extends Model
{
    protected function casts(): array
    {
        return ['grams' => 'float'];
    }

    public function meal(): BelongsTo
    {
        return $this->belongsTo(DietPlanMeal::class, 'diet_plan_meal_id');
    }

    /** @return BelongsTo<Food, $this> */
    public function food(): BelongsTo
    {
        return $this->belongsTo(Food::class);
    }

    /** @return BelongsTo<FoodGroup, $this> */
    public function group(): BelongsTo
    {
        return $this->belongsTo(FoodGroup::class, 'food_group_id');
    }
}
