<?php

namespace App\Http\Controllers\Admin;

use App\Http\Controllers\Controller;
use App\Models\FoodGroup;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Illuminate\Validation\Rule;

/**
 * SPEC 6.5: equivalence groups. No delete (foods, templates and plans point to them): a group
 * leaves by being deactivated (its slots are skipped by the generator).
 */
class FoodGroupController extends Controller
{
    public function index(): JsonResponse
    {
        return response()->json(['data' => self::list()]);
    }

    public function store(Request $request): JsonResponse
    {
        $data = $request->validate(self::rules());
        FoodGroup::create([
            'slug' => $this->uniqueSlug($data['name']),
            'name' => trim($data['name']),
            'role' => $data['role'],
            'sort_order' => (int) FoodGroup::max('sort_order') + 1,
            'is_active' => true,
        ]);

        return response()->json(['data' => self::list(), 'message' => __('admin.food_groups.created')], 201);
    }

    public function update(Request $request, FoodGroup $group): JsonResponse
    {
        $data = $request->validate(self::rules($group) + ['is_active' => ['required', 'boolean']]);
        $group->update(['name' => trim($data['name']), 'role' => $data['role'], 'is_active' => $data['is_active']]);

        return response()->json(['data' => self::list(), 'message' => __('admin.food_groups.saved')]);
    }

    /** New order: every group id, in the order they should appear. */
    public function order(Request $request): JsonResponse
    {
        $all = FoodGroup::pluck('id')->sort()->values()->all();
        $data = $request->validate([
            'ids' => ['required', 'array', 'size:'.count($all)],
            'ids.*' => ['required', 'integer', 'distinct', Rule::in($all)],
        ]);
        DB::transaction(function () use ($data) {
            foreach ($data['ids'] as $i => $id) {
                FoodGroup::whereKey($id)->update(['sort_order' => $i + 1]);
            }
        });

        return response()->json(['data' => self::list()]);
    }

    private static function list(): array
    {
        return FoodGroup::orderBy('sort_order')->get()->map(fn (FoodGroup $g) => $g->toApi())->all();
    }

    private static function rules(?FoodGroup $ignore = null): array
    {
        return [
            'name' => ['required', 'string', 'max:60', Rule::unique('food_groups', 'name')->ignore($ignore)],
            'role' => ['required', Rule::in(FoodGroup::ROLES)],
        ];
    }

    private function uniqueSlug(string $name): string
    {
        $base = Str::limit(Str::slug($name), 50, '') ?: 'grupo';
        $slug = $base;
        for ($i = 2; FoodGroup::where('slug', $slug)->exists(); $i++) {
            $slug = "{$base}-{$i}";
        }

        return $slug;
    }
}
