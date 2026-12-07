<?php

namespace App\Http\Controllers\Admin;

use App\Http\Controllers\Controller;
use App\Models\WorkoutTemplate;
use App\Support\WorkoutTemplateRules;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/** SPEC 6.5: workout templates. Saving creates a new version; plans keep the one they used. */
class WorkoutTemplateController extends Controller
{
    public function index(): JsonResponse
    {
        $templates = WorkoutTemplate::current()->with('author:id,name')
            ->orderBy('frequency')->orderBy('goal')->get();

        return response()->json(['data' => $templates->map($this->present(...))->values()]);
    }

    public function versions(int $frequency, string $goal): JsonResponse
    {
        $versions = WorkoutTemplate::where(['frequency' => $frequency, 'goal' => $goal])
            ->with('author:id,name')->orderByDesc('version')->get();
        abort_if($versions->isEmpty(), 404);

        return response()->json(['data' => $versions->map($this->present(...))->values()]);
    }

    public function update(Request $request, int $frequency, string $goal): JsonResponse
    {
        abort_unless(WorkoutTemplate::currentFor($frequency, $goal), 404);
        $days = WorkoutTemplateRules::validate($frequency, $request->input('days'));

        [$template, $created] = WorkoutTemplate::saveVersion($frequency, $goal, $days, $request->user());
        $template->load('author:id,name');

        return response()->json([
            'data' => $this->present($template),
            'message' => __($created ? 'admin.templates.saved' : 'admin.templates.unchanged', ['version' => $template->version]),
        ]);
    }

    private function present(WorkoutTemplate $t): array
    {
        return [
            'frequency' => $t->frequency,
            'goal' => $t->goal,
            'version' => $t->version,
            'days' => $t->days,
            'author' => $t->author?->name,
            'created_at' => $t->created_at?->toIso8601String(),
        ];
    }
}
