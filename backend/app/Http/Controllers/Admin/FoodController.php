<?php

namespace App\Http\Controllers\Admin;

use App\Http\Controllers\Controller;
use App\Http\Resources\FoodResource;
use App\Models\Food;
use App\Support\FoodRules;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\AnonymousResourceCollection;
use Illuminate\Support\Facades\Validator;
use Illuminate\Support\Str;

/**
 * SPEC 6.5: the food base (TACO and admin foods; never people's own foods). No delete: plans point
 * to foods, so a food leaves the base by being deactivated (hidden from the lists and new plans).
 */
class FoodController extends Controller
{
    public function index(): AnonymousResourceCollection
    {
        return FoodResource::collection(Food::whereNull('owner_user_id')->orderBy('name')->get());
    }

    public function store(Request $request): JsonResponse
    {
        $food = Food::create($this->validated($request) + [
            'slug' => $this->uniqueSlug($request->string('name')->value()),
            'source' => Food::ADMIN,
        ]);

        return response()->json(['data' => new FoodResource($food), 'message' => __('admin.foods.created')], 201);
    }

    public function update(Request $request, Food $food): JsonResponse
    {
        abort_if($food->owner_user_id !== null, 404);
        $food->update($this->validated($request, $food));

        return response()->json(['data' => new FoodResource($food), 'message' => __('admin.foods.saved')]);
    }

    private function validated(Request $request, ?Food $food = null): array
    {
        $validator = Validator::make($request->all(), FoodRules::admin($food));
        $validator->after(fn ($v) => FoodRules::after($v));
        $data = $validator->validate();

        $data['name'] = trim($data['name']);
        $data['category'] = trim($data['category'] ?? '') ?: null;
        $data['measure'] = trim($data['measure'] ?? '') ?: null;
        $data['measure_plural'] = $data['measure'] ? trim($data['measure_plural'] ?? '') : null;
        $data['measure_g'] = $data['measure'] ? $data['measure_g'] : null;
        $data['contains'] = array_values(array_intersect(Food::CONTAINS, $data['contains']));
        $data['by_unit'] = (bool) ($data['by_unit'] ?? false);

        return $data;
    }

    /** The slug is a stable key (templates point to it) and never changes with the name. */
    private function uniqueSlug(string $name): string
    {
        $base = Str::limit(Str::slug($name), 110, '') ?: 'alimento';
        $slug = $base;
        for ($i = 2; Food::where('slug', $slug)->exists(); $i++) {
            $slug = "{$base}-{$i}";
        }

        return $slug;
    }
}
