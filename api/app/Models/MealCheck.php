<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Model;

/** SPEC 6.4 Dieta → Hoje: "comi" or "não comi" for a meal on a day (the person's local date). */
#[Fillable(['checked_on', 'diet_plan_meal_id', 'meal_name', 'status'])]
class MealCheck extends Model
{
    public const STATUSES = ['eaten', 'skipped'];

    protected function casts(): array
    {
        return ['checked_on' => 'date'];
    }

    /** @return array{date: string, meal_id: ?int, meal_name: string, status: string} */
    public function toApi(): array
    {
        return [
            'date' => $this->checked_on->toDateString(),
            'meal_id' => $this->diet_plan_meal_id,
            'meal_name' => $this->meal_name,
            'status' => $this->status,
        ];
    }
}
