<?php

namespace App\Http\Controllers\Admin;

use App\Http\Controllers\Controller;
use App\Models\MealTemplate;
use App\Support\MealTemplateRules;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/** SPEC 6.5: meal templates. Saving creates a new version; plans keep the one they used (5.3 item 9). */
class MealTemplateController extends Controller
{
    public function index(): JsonResponse
    {
        $templates = MealTemplate::current()->with('author:id,name')->orderBy('meals_per_day')->get();

        return response()->json(['data' => $templates->map($this->present(...))->values()]);
    }

    public function versions(int $meals): JsonResponse
    {
        $versions = MealTemplate::where('meals_per_day', $meals)->with('author:id,name')->orderByDesc('version')->get();
        abort_if($versions->isEmpty(), 404);

        return response()->json(['data' => $versions->map($this->present(...))->values()]);
    }

    public function update(Request $request, int $meals): JsonResponse
    {
        abort_unless(MealTemplate::currentFor($meals), 404);
        $validated = MealTemplateRules::validate($meals, $request->input('meals'));

        [$template, $created] = MealTemplate::saveVersion($meals, $validated, $request->user());
        $template->load('author:id,name');

        return response()->json([
            'data' => $this->present($template),
            'message' => __($created ? 'admin.templates.saved' : 'admin.templates.unchanged', ['version' => $template->version]),
        ]);
    }

    private function present(MealTemplate $t): array
    {
        return [
            'meals_per_day' => $t->meals_per_day,
            'version' => $t->version,
            'meals' => $t->meals,
            'author' => $t->author?->name,
            'created_at' => $t->created_at?->toIso8601String(),
        ];
    }
}
