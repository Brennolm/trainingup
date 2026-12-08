<?php

namespace App\Http\Controllers;

use App\Models\DietPlanMeal;
use App\Models\MealCheck;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Validator;
use Illuminate\Validation\Rule;

/**
 * SPEC 6.4 Dieta → Hoje: "comi / não comi" per meal and day. Keyed by day and meal, so the
 * offline queue may send the same check again and the last answer wins; null clears it.
 */
class MealCheckController extends Controller
{
    /** Checks of a period (default: the last 60 days), oldest first. */
    public function index(Request $request): JsonResponse
    {
        $data = $request->validate([
            'from' => ['nullable', 'date_format:Y-m-d'],
            'to' => ['nullable', 'date_format:Y-m-d'],
        ]);
        $checks = $request->user()->mealChecks()
            ->whereDate('checked_on', '>=', $data['from'] ?? now()->subDays(60)->toDateString())
            ->whereDate('checked_on', '<=', $data['to'] ?? now()->addDay()->toDateString())
            ->orderBy('checked_on')->orderBy('id')->get();

        return response()->json(['data' => $checks->map(fn (MealCheck $c) => $c->toApi())]);
    }

    public function save(Request $request, string $date, int $meal): JsonResponse
    {
        Validator::make(['date' => $date], [
            'date' => ['date_format:Y-m-d', 'after_or_equal:1900-01-01', 'before_or_equal:'.now()->addDay()->toDateString()],
        ])->validate();
        $data = $request->validate(['status' => ['present', 'nullable', Rule::in(MealCheck::STATUSES)]]);

        $user = $request->user();
        $planMeal = DietPlanMeal::whereKey($meal)->whereHas('day.plan', fn ($q) => $q->where('user_id', $user->id))->first();
        abort_if($planMeal === null, 404, __('diet.meal_not_found'));

        $query = $user->mealChecks()->whereDate('checked_on', $date)->where('diet_plan_meal_id', $meal);
        if ($data['status'] === null) {
            $query->delete();

            return response()->json(['data' => null]);
        }
        $check = $query->first() ?? $user->mealChecks()->make(['checked_on' => $date, 'diet_plan_meal_id' => $meal]);
        $check->fill(['meal_name' => $planMeal->name, 'status' => $data['status']])->save();

        return response()->json(['data' => $check->toApi()]);
    }
}
