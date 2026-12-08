<?php

namespace App\Http\Resources;

use App\Models\DietPlan;
use App\Models\DietPlanDay;
use App\Models\DietPlanItem;
use App\Models\DietPlanMeal;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/**
 * @mixin DietPlan
 *
 * Every item carries its food (nutrients, household measure, raw factor, group), so the app can
 * show totals, swap and build the shopping list from the cached plan, offline.
 */
class DietPlanResource extends JsonResource
{
    public function toArray(Request $request): array
    {
        return [
            'id' => $this->id,
            'source' => $this->source,
            'is_active' => $this->is_active,
            'template_version' => $this->template?->version,
            'calculation' => $this->calculation,
            'training_weekdays' => $this->training_weekdays,
            'days' => $this->days->map(fn (DietPlanDay $day) => [
                'id' => $day->id,
                'day_type' => $day->day_type,
                'targets' => $day->target_kcal === null ? null : [
                    'kcal' => $day->target_kcal,
                    'protein_g' => $day->target_protein_g,
                    'fat_g' => $day->target_fat_g,
                    'carbs_g' => $day->target_carbs_g,
                ],
                'meals' => $day->meals->map(fn (DietPlanMeal $meal) => [
                    'id' => $meal->id,
                    'name' => $meal->name,
                    'items' => $meal->items->map(fn (DietPlanItem $item) => [
                        'id' => $item->id,
                        'grams' => $item->grams,
                        'group_id' => $item->food_group_id,
                        'group_name' => $item->group?->name,
                        'food' => new FoodResource($item->food),
                    ]),
                ]),
            ]),
            'created_at' => $this->created_at?->toIso8601String(),
        ];
    }
}
