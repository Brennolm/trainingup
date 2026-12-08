<?php

namespace App\Support;

use App\Models\Food;
use App\Models\FoodGroup;
use Illuminate\Support\Facades\Validator;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;

/**
 * Validation of a meal template (SPEC 5.3 items 2–3), shared by the admin and the initial import.
 * One template per number of meals (3 to 6); each meal has a name, a share of the day's calories
 * (the shares add up to 100%) and 1 to 8 slots. A slot is a food group plus an optional preferred
 * food of that group (otherwise the group's first food the person can eat).
 */
class MealTemplateRules
{
    public const MEALS_PER_DAY = [3, 4, 5, 6];

    public const MAX_SLOTS = 8;

    /**
     * Validates and returns the meals in a canonical shape (so equal content compares equal).
     *
     * @return list<array{name: string, kcal_pct: int, slots: list<array{group: string, food: ?string}>}>
     *
     * @throws ValidationException
     */
    public static function validate(int $mealsPerDay, mixed $meals): array
    {
        $validator = Validator::make(['meals' => $meals], [
            'meals' => ['required', 'array', "size:{$mealsPerDay}"],
            'meals.*.name' => ['required', 'string', 'max:40'],
            'meals.*.kcal_pct' => ['required', 'integer', 'between:1,100'],
            'meals.*.slots' => ['required', 'array', 'min:1', 'max:'.self::MAX_SLOTS],
            'meals.*.slots.*.group' => ['required', 'string', Rule::exists('food_groups', 'slug')],
            'meals.*.slots.*.food' => ['nullable', 'string'],
        ], [
            'meals.size' => __('admin.meal_templates.meals_count', ['count' => $mealsPerDay]),
        ]);

        $validator->after(function ($validator) use ($meals) {
            if (! is_array($meals)) {
                return;
            }
            $total = array_sum(array_map(fn ($m) => (int) ($m['kcal_pct'] ?? 0), $meals));
            if ($total !== 100) {
                $validator->errors()->add('meals', __('admin.meal_templates.pct_total', ['total' => $total]));
            }
            $groups = FoodGroup::pluck('id', 'slug');
            foreach ($meals as $m => $meal) {
                foreach ((array) ($meal['slots'] ?? []) as $s => $slot) {
                    if (empty($slot['food'])) {
                        continue;
                    }
                    $ok = Food::where('slug', $slot['food'])->whereNull('owner_user_id')
                        ->where('food_group_id', $groups[$slot['group'] ?? ''] ?? 0)->exists();
                    if (! $ok) {
                        $validator->errors()->add("meals.{$m}.slots.{$s}.food", __('admin.meal_templates.food_group'));
                    }
                }
            }
        });
        $validator->validate();

        return array_values(array_map(fn (array $meal) => [
            'name' => trim($meal['name']),
            'kcal_pct' => (int) $meal['kcal_pct'],
            'slots' => array_values(array_map(fn (array $slot) => [
                'group' => $slot['group'],
                'food' => ($slot['food'] ?? null) ?: null,
            ], $meal['slots'])),
        ], $meals));
    }
}
