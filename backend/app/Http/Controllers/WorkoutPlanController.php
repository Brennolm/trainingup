<?php

namespace App\Http\Controllers;

use App\Http\Resources\ExerciseResource;
use App\Http\Resources\WorkoutPlanResource;
use App\Models\Exercise;
use App\Models\User;
use App\Models\WorkoutPlan;
use App\Models\WorkoutPlanExercise;
use App\Services\WorkoutLog;
use App\Services\WorkoutPlanGenerator;
use App\Support\QuestionnaireOptions;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\AnonymousResourceCollection;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;

/**
 * SPEC 5.5, 5.6, 6.4 "Meu plano": the active plan, generating it, swapping an exercise and the
 * manual plan (ficha manual). A person has generated plans (the latest is the one offered) and at
 * most one manual plan; exactly one of them is active.
 */
class WorkoutPlanController extends Controller
{
    public function __construct(private WorkoutLog $log) {}

    /** The active plan with "última vez" and best marks per exercise (null when there is none). */
    public function current(Request $request): JsonResponse
    {
        $plan = $request->user()->activeWorkoutPlan();

        return response()->json(['data' => $plan ? $this->present($request->user(), $plan) : null]);
    }

    /**
     * The plans the person can switch to: one generated (the active one, else the latest) and the
     * manual one.
     */
    public function index(Request $request): JsonResponse
    {
        $plans = $request->user()->workoutPlans()->withCount('days')->orderByDesc('is_active')->latest('id')->get()
            ->unique('source')->sortBy('source')->values();

        return response()->json(['data' => $plans->map(fn (WorkoutPlan $p) => self::summary($p))]);
    }

    /** SPEC 5.10: every plan the person had, newest first (old generated plans are the history). */
    public function history(Request $request): JsonResponse
    {
        $plans = $request->user()->workoutPlans()->withCount('days')->with('days:id,workout_plan_id,name,position')
            ->latest('id')->get();

        return response()->json(['data' => $plans->map(fn (WorkoutPlan $p) => [
            ...self::summary($p),
            'day_names' => $p->days->sortBy('position')->pluck('name')->values(),
        ])]);
    }

    /** One plan of the person (an old one is shown read-only, with "Usar este plano"). */
    public function show(Request $request, WorkoutPlan $plan): JsonResponse
    {
        abort_unless($plan->user_id === $request->user()->id, 404);

        return response()->json(['data' => $this->present($request->user(), $plan)]);
    }

    private static function summary(WorkoutPlan $p): array
    {
        return [
            'id' => $p->id,
            'source' => $p->source,
            'is_active' => $p->is_active,
            'days_count' => $p->days_count,
            'created_at' => $p->created_at?->toIso8601String(),
        ];
    }

    /**
     * Generates a plan from the current questionnaire ("Gerar meus planos", or "Meu plano" for
     * people who finished the questionnaire before phase 8.3). The previous active plan is kept.
     */
    public function generate(Request $request, WorkoutPlanGenerator $generator): JsonResponse
    {
        $questionnaire = $request->user()->currentQuestionnaire();

        $refusal = match (true) {
            $questionnaire === null || ! $questionnaire->isCompleted() || ! $questionnaire->isFilled() => 'questionnaire_incomplete',
            $questionnaire->isBlocked() => 'screening_blocked',
            $questionnaire->disclaimer_accepted_at === null => 'disclaimer_required',
            default => null,
        };
        if ($refusal !== null) {
            return response()->json(['message' => __("workout.{$refusal}"), 'code' => $refusal], 409);
        }

        $plan = $generator->generate($questionnaire);

        return response()->json(['data' => $this->present($request->user(), $plan)], 201);
    }

    /** Switches between the generated plan and the manual one. */
    public function activate(Request $request, WorkoutPlan $plan): JsonResponse
    {
        abort_unless($plan->user_id === $request->user()->id, 404);

        DB::transaction(function () use ($request, $plan) {
            $request->user()->workoutPlans()->whereKeyNot($plan->id)->update(['is_active' => false]);
            $plan->update(['is_active' => true]);
        });

        return response()->json(['data' => $this->present($request->user(), $plan->refresh())]);
    }

    /**
     * SPEC 5.6: creates or replaces the manual plan (only exercises of the base) and makes it the
     * active one. Sessions already logged keep the day name; their link to a removed day is cleared.
     */
    public function saveManual(Request $request): JsonResponse
    {
        $data = $request->validate([
            'days' => ['required', 'array', 'min:1', 'max:7'],
            'days.*.name' => ['required', 'string', 'max:40'],
            'days.*.weekday' => ['nullable', 'distinct', Rule::in(QuestionnaireOptions::WEEKDAYS)],
            'days.*.exercises' => ['required', 'array', 'min:1', 'max:12'],
            'days.*.exercises.*.exercise_id' => ['required', 'integer', Rule::exists('exercises', 'id')->where('is_active', true)],
            'days.*.exercises.*.sets' => ['required', 'integer', 'between:1,10'],
            'days.*.exercises.*.reps_min' => ['required', 'integer', 'between:1,50'],
            'days.*.exercises.*.reps_max' => ['required', 'integer', 'between:1,50'],
            'days.*.exercises.*.rest_seconds' => ['required', 'integer', 'between:15,600'],
            'days.*.exercises.*.target_load_kg' => ['nullable', 'numeric', 'between:0,1000'],
        ]);
        $errors = [];
        foreach ($data['days'] as $d => $day) {
            foreach ($day['exercises'] as $e => $item) {
                if ($item['reps_min'] > $item['reps_max']) {
                    $errors["days.{$d}.exercises.{$e}.reps_min"] = __('workout.reps_order');
                }
            }
        }
        if ($errors !== []) {
            throw ValidationException::withMessages($errors);
        }

        $user = $request->user();
        $plan = DB::transaction(function () use ($user, $data) {
            $plan = $user->workoutPlans()->where('source', WorkoutPlan::MANUAL)->first()
                ?? $user->workoutPlans()->make(['source' => WorkoutPlan::MANUAL]);
            $user->workoutPlans()->whereKeyNot($plan->id ?? 0)->update(['is_active' => false]);
            $plan->fill(['is_active' => true, 'cardio' => null])->save();
            $plan->days()->delete();

            foreach (array_values($data['days']) as $position => $day) {
                $planDay = $plan->days()->create([
                    'position' => $position,
                    'name' => $day['name'],
                    'weekday' => $day['weekday'] ?? null,
                ]);
                foreach (array_values($day['exercises']) as $order => $item) {
                    $planDay->exercises()->create([
                        'exercise_id' => $item['exercise_id'],
                        'position' => $order,
                        'sets' => $item['sets'],
                        'reps_min' => $item['reps_min'],
                        'reps_max' => $item['reps_max'],
                        'rest_seconds' => $item['rest_seconds'],
                        'target_load_kg' => $item['target_load_kg'] ?? null,
                    ]);
                }
            }

            return $plan;
        });

        return response()->json(['data' => $this->present($user, $plan->refresh())]);
    }

    /** SPEC 5.5 item 6: exercises that can replace this one (same pattern and muscle, same filters). */
    public function alternatives(Request $request, WorkoutPlanExercise $item): AnonymousResourceCollection
    {
        return ExerciseResource::collection($this->swapOptions($request->user(), $this->owned($request, $item))->sortBy('name')->values());
    }

    public function swap(Request $request, WorkoutPlanExercise $item): JsonResponse
    {
        $item = $this->owned($request, $item);
        $data = $request->validate(['exercise_id' => ['required', 'integer']]);

        if (! $this->swapOptions($request->user(), $item)->contains('id', $data['exercise_id'])) {
            throw ValidationException::withMessages(['exercise_id' => __('workout.swap_not_allowed')]);
        }
        $item->update(['exercise_id' => $data['exercise_id']]);

        return response()->json(['data' => $this->present($request->user(), $item->day->plan)]);
    }

    private function owned(Request $request, WorkoutPlanExercise $item): WorkoutPlanExercise
    {
        $item->load('day.plan', 'exercise');
        abort_unless($item->day->plan->user_id === $request->user()->id, 404);

        return $item;
    }

    /**
     * Same movement pattern and primary muscle, not already in the workout. In a generated plan, also the questionnaire's
     * filters (level, equipment, injuries), using the latest answers.
     *
     * @return Collection<int, Exercise>
     */
    private function swapOptions(User $user, WorkoutPlanExercise $item): Collection
    {
        $questionnaire = $user->currentQuestionnaire();
        $pool = $item->day->plan->source === WorkoutPlan::GENERATED && $questionnaire?->isFilled()
            ? app(WorkoutPlanGenerator::class)->availableExercises($questionnaire)
            : Exercise::active()->get();

        // Never the current exercise, nor one already in the same workout.
        $inDay = $item->day->exercises()->pluck('exercise_id')->all();

        return $pool->filter(fn (Exercise $e) => ! in_array($e->id, $inDay, true)
            && $e->movement_pattern === $item->exercise->movement_pattern
            && $e->primary_muscle === $item->exercise->primary_muscle)->values();
    }

    private function present(User $user, WorkoutPlan $plan): WorkoutPlanResource
    {
        $plan->load('days.exercises.exercise', 'template');
        $ids = $plan->days->flatMap->exercises->pluck('exercise_id')->unique()->values()->all();

        return new WorkoutPlanResource($plan, [
            'last' => $this->log->lastSets($user, $ids),
            'best' => $this->log->bests($user, $ids),
        ]);
    }
}
