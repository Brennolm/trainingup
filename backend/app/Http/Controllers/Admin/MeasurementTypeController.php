<?php

namespace App\Http\Controllers\Admin;

use App\Http\Controllers\Controller;
use App\Models\MeasurementType;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Illuminate\Validation\Rule;

/**
 * SPEC 5.8/6.5: the list of body measurements. No delete: people's history points to a type, so
 * a type leaves the list by being deactivated (people who measured it still see their history).
 */
class MeasurementTypeController extends Controller
{
    public function index(): JsonResponse
    {
        return response()->json(['data' => self::list()]);
    }

    public function store(Request $request): JsonResponse
    {
        $data = $request->validate(['name' => self::nameRules()]);
        $name = trim($data['name']);
        MeasurementType::create([
            'slug' => $this->uniqueSlug($name),
            'name' => $name,
            'sort_order' => (int) MeasurementType::max('sort_order') + 1,
            'is_active' => true,
        ]);

        return response()->json(['data' => self::list(), 'message' => __('admin.measurements.created')], 201);
    }

    public function update(Request $request, MeasurementType $type): JsonResponse
    {
        $data = $request->validate([
            'name' => self::nameRules($type),
            'is_active' => ['required', 'boolean'],
        ]);
        $type->update(['name' => trim($data['name']), 'is_active' => $data['is_active']]);

        return response()->json(['data' => self::list(), 'message' => __('admin.measurements.saved')]);
    }

    /** New order: every type id, in the order they should appear. */
    public function order(Request $request): JsonResponse
    {
        $all = MeasurementType::pluck('id')->sort()->values()->all();
        $data = $request->validate([
            'ids' => ['required', 'array', 'size:'.count($all)],
            'ids.*' => ['required', 'integer', 'distinct', Rule::in($all)],
        ]);
        DB::transaction(function () use ($data) {
            foreach ($data['ids'] as $i => $id) {
                MeasurementType::whereKey($id)->update(['sort_order' => $i + 1]);
            }
        });

        return response()->json(['data' => self::list()]);
    }

    /** @return list<array{id: int, name: string, is_active: bool}> */
    private static function list(): array
    {
        return MeasurementType::orderBy('sort_order')->get()->map(fn (MeasurementType $t) => $t->toApi())->all();
    }

    private static function nameRules(?MeasurementType $ignore = null): array
    {
        return ['required', 'string', 'max:40', Rule::unique('measurement_types', 'name')->ignore($ignore)];
    }

    /** The slug is a stable key and never changes with the name. */
    private function uniqueSlug(string $name): string
    {
        $base = Str::limit(Str::slug($name), 50, '') ?: 'medida';
        $slug = $base;
        for ($i = 2; MeasurementType::where('slug', $slug)->exists(); $i++) {
            $slug = "{$base}-{$i}";
        }

        return $slug;
    }
}
