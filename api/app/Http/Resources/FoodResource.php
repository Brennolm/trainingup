<?php

namespace App\Http\Resources;

use App\Models\Food;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/** @mixin Food */
class FoodResource extends JsonResource
{
    public function toArray(Request $request): array
    {
        return [
            'id' => $this->id,
            'slug' => $this->slug,
            'name' => $this->name,
            'source' => $this->source,
            'is_own' => $this->owner_user_id !== null,
            'category' => $this->category,
            'group_id' => $this->food_group_id,
            'sort_order' => $this->sort_order,
            'kcal' => $this->kcal,
            'protein_g' => $this->protein_g,
            'fat_g' => $this->fat_g,
            'carbs_g' => $this->carbs_g,
            'fiber_g' => $this->fiber_g,
            'sodium_mg' => $this->sodium_mg,
            'portion_g' => $this->portion_g,
            'measure' => $this->measure,
            'measure_plural' => $this->measure_plural,
            'measure_g' => $this->measure_g,
            'by_unit' => $this->by_unit,
            'raw_factor' => $this->raw_factor,
            'contains' => $this->contains,
            'label_portion_g' => $this->label_portion_g,
            'is_active' => $this->is_active,
        ];
    }
}
