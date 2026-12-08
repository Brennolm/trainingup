<?php

namespace App\Support;

use App\Models\Food;
use Illuminate\Validation\Rule;
use Illuminate\Validation\Validator;

/** Validation of a food (SPEC 5.3/5.4), shared by the import, the admin and a person's own food. */
class FoodRules
{
    /** Nutrients per 100 g. */
    public static function nutrients(): array
    {
        return [
            'kcal' => ['required', 'numeric', 'between:0,900'],
            'protein_g' => ['required', 'numeric', 'between:0,100'],
            'fat_g' => ['required', 'numeric', 'between:0,100'],
            'carbs_g' => ['required', 'numeric', 'between:0,100'],
            'fiber_g' => ['nullable', 'numeric', 'between:0,100'],
            'sodium_mg' => ['nullable', 'numeric', 'between:0,50000'],
        ];
    }

    /** Reference portion, household measure, rounding and the raw factor for the shopping list. */
    public static function presentation(): array
    {
        return [
            'portion_g' => ['nullable', 'numeric', 'between:1,2000'],
            'measure' => ['nullable', 'string', 'max:40'],
            'measure_plural' => ['nullable', 'required_with:measure', 'string', 'max:40'],
            'measure_g' => ['nullable', 'required_with:measure', 'numeric', 'between:0.1,2000'],
            'by_unit' => ['boolean'],
            'raw_factor' => ['nullable', 'numeric', 'between:0.05,5'],
        ];
    }

    /** Everything the admin edits. */
    public static function admin(?Food $food = null): array
    {
        return [
            'name' => ['required', 'string', 'max:120', Rule::unique('foods', 'name')->whereNull('owner_user_id')->ignore($food)],
            'category' => ['nullable', 'string', 'max:60'],
            'food_group_id' => ['nullable', 'integer', Rule::exists('food_groups', 'id')],
            'sort_order' => ['required', 'integer', 'between:0,9999'],
            ...self::nutrients(),
            ...self::presentation(),
            'contains' => ['present', 'array'],
            'contains.*' => ['string', 'distinct', Rule::in(Food::CONTAINS)],
            'is_active' => ['required', 'boolean'],
        ];
    }

    /** Checks no field rule can see: macros that fit in 100 g, a group food has a portion, by unit has a measure. */
    public static function after(Validator $validator): void
    {
        $data = $validator->getData();
        $macros = (float) ($data['protein_g'] ?? 0) + (float) ($data['fat_g'] ?? 0) + (float) ($data['carbs_g'] ?? 0);
        if ($macros > 100.5) {
            $validator->errors()->add('carbs_g', __('diet.foods.macros_over_100'));
        }
        if (! empty($data['food_group_id']) && empty($data['portion_g'])) {
            $validator->errors()->add('portion_g', __('diet.foods.portion_required'));
        }
        if (! empty($data['by_unit']) && (empty($data['measure_g']) || trim((string) ($data['measure'] ?? '')) === '')) {
            $validator->errors()->add('measure_g', __('diet.foods.measure_required'));
        }
    }
}
