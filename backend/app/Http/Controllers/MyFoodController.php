<?php

namespace App\Http\Controllers;

use App\Http\Resources\FoodResource;
use App\Models\DietPlanItem;
use App\Models\Food;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\AnonymousResourceCollection;
use Illuminate\Http\Response;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;

/**
 * SPEC 5.4: the person's own foods, typed from the package label (portion, kcal, protein,
 * carbohydrate, fat; fiber and sodium optional). Stored per 100 g like the base; only the owner
 * sees them.
 */
class MyFoodController extends Controller
{
    public function index(Request $request): AnonymousResourceCollection
    {
        return FoodResource::collection($request->user()->ownFoods()->where('is_active', true)->orderBy('name')->get());
    }

    public function store(Request $request): JsonResponse
    {
        $food = $request->user()->ownFoods()->create($this->fromLabel($request) + [
            'source' => Food::USER,
            'contains' => [],
            'is_active' => true,
        ]);

        return response()->json(['data' => new FoodResource($food), 'message' => __('diet.foods.created')], 201);
    }

    public function update(Request $request, Food $food): JsonResponse
    {
        $this->owned($request, $food);
        $food->update($this->fromLabel($request, $food));

        return response()->json(['data' => new FoodResource($food), 'message' => __('diet.foods.saved')]);
    }

    /** A food used by a plan is only hidden (the plan keeps showing it); otherwise it is deleted. */
    public function destroy(Request $request, Food $food): Response
    {
        $this->owned($request, $food);
        if (DietPlanItem::where('food_id', $food->id)->exists()) {
            $food->update(['is_active' => false]);
        } else {
            $food->delete();
        }

        return response()->noContent();
    }

    private function owned(Request $request, Food $food): void
    {
        abort_unless($food->owner_user_id === $request->user()->id && $food->is_active, 404);
    }

    /** Label values per portion → per 100 g. */
    private function fromLabel(Request $request, ?Food $food = null): array
    {
        $data = $request->validate([
            'name' => ['required', 'string', 'max:120', Rule::unique('foods', 'name')
                ->where('owner_user_id', $request->user()->id)->where('is_active', true)->ignore($food)],
            'portion_g' => ['required', 'numeric', 'between:1,2000'],
            'kcal' => ['required', 'numeric', 'between:0,9000'],
            'protein_g' => ['required', 'numeric', 'between:0,2000'],
            'carbs_g' => ['required', 'numeric', 'between:0,2000'],
            'fat_g' => ['required', 'numeric', 'between:0,2000'],
            'fiber_g' => ['nullable', 'numeric', 'between:0,2000'],
            'sodium_mg' => ['nullable', 'numeric', 'between:0,100000'],
        ], ['name.unique' => __('diet.foods.name_taken')]);

        $portion = (float) $data['portion_g'];
        if ($portion * 1.005 < $data['protein_g'] + $data['carbs_g'] + $data['fat_g']) {
            throw ValidationException::withMessages(['carbs_g' => __('diet.foods.macros_over_100')]);
        }
        // 9 kcal/g is the most any food has (pure fat).
        if ($data['kcal'] > $portion * 9.05) {
            throw ValidationException::withMessages(['kcal' => __('diet.foods.kcal_too_high')]);
        }
        $per100 = fn ($v) => $v === null ? null : round((float) $v * 100 / $portion, 1);

        return [
            'name' => trim($data['name']),
            'kcal' => $per100($data['kcal']),
            'protein_g' => $per100($data['protein_g']),
            'carbs_g' => $per100($data['carbs_g']),
            'fat_g' => $per100($data['fat_g']),
            'fiber_g' => $per100($data['fiber_g'] ?? null),
            'sodium_mg' => $per100($data['sodium_mg'] ?? null),
            'label_portion_g' => $portion,
            'measure' => __('diet.foods.portion_unit'),
            'measure_plural' => __('diet.foods.portion_unit_plural'),
            'measure_g' => $portion,
            'category' => null,
        ];
    }
}
