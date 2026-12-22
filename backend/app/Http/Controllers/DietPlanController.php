<?php

namespace App\Http\Controllers;

use App\Http\Resources\DietPlanResource;
use App\Http\Resources\FoodResource;
use App\Models\DietPlan;
use App\Models\DietPlanItem;
use App\Models\Food;
use App\Models\Questionnaire;
use App\Models\User;
use App\Services\DietCalculator;
use App\Services\DietPlanGenerator;
use App\Services\DietPortions;
use App\Support\DietRules;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;

/**
 * SPEC 5.3, 5.4, 6.4 Dieta → Meu plano: the active plan, generating it, swapping a food and the
 * manual plan. A person has generated plans (the latest is the one offered) and at most one manual
 * plan; exactly one of them is active.
 */
class DietPlanController extends Controller
{
    public function current(Request $request): JsonResponse
    {
        $plan = $request->user()->activeDietPlan();

        return response()->json(['data' => $plan ? $this->present($plan) : null]);
    }

    /**
     * The plans the person can switch to: one generated (the active one, else the latest) and the
     * manual one.
     */
    public function index(Request $request): JsonResponse
    {
        $plans = $request->user()->dietPlans()->orderByDesc('is_active')->latest('id')->get()
            ->unique('source')->sortBy('source')->values();

        return response()->json(['data' => $plans->map(fn (DietPlan $p) => [
            'id' => $p->id,
            'source' => $p->source,
            'is_active' => $p->is_active,
            'created_at' => $p->created_at?->toIso8601String(),
        ])]);
    }

    /**
     * SPEC 5.10: every plan the person had, newest first, with the calories of each kind of day
     * and the number of meals.
     */
    public function history(Request $request): JsonResponse
    {
        $plans = $request->user()->dietPlans()->with(['days' => fn ($q) => $q->withCount('meals')])->latest('id')->get();

        return response()->json(['data' => $plans->map(fn (DietPlan $p) => [
            'id' => $p->id,
            'source' => $p->source,
            'is_active' => $p->is_active,
            'created_at' => $p->created_at?->toIso8601String(),
            'days' => $p->days->map(fn ($d) => [
                'day_type' => $d->day_type,
                'kcal' => $d->target_kcal,
                'meals_count' => $d->meals_count,
            ])->values(),
        ])]);
    }

    /** One plan of the person (an old one is shown read-only, with "Usar este plano"). */
    public function show(Request $request, DietPlan $plan): JsonResponse
    {
        abort_unless($plan->user_id === $request->user()->id, 404);

        return response()->json(['data' => $this->present($plan)]);
    }

    /** "Gerar meus planos" (and Dieta → Meu plano): a new plan from the current questionnaire. */
    public function generate(Request $request, DietPlanGenerator $generator): JsonResponse
    {
        $questionnaire = $request->user()->currentQuestionnaire();

        $refusal = match (true) {
            $questionnaire === null || ! $questionnaire->isCompleted() || ! $questionnaire->isFilled() => 'questionnaire_incomplete',
            $questionnaire->isBlocked() => 'screening_blocked',
            $questionnaire->disclaimer_accepted_at === null => 'disclaimer_required',
            default => null,
        };
        if ($refusal !== null) {
            return response()->json(['message' => __("diet.{$refusal}"), 'code' => $refusal], 409);
        }

        return response()->json(['data' => $this->present($generator->generate($questionnaire))], 201);
    }

    public function activate(Request $request, DietPlan $plan): JsonResponse
    {
        abort_unless($plan->user_id === $request->user()->id, 404);

        DB::transaction(function () use ($request, $plan) {
            $request->user()->dietPlans()->whereKeyNot($plan->id)->update(['is_active' => false]);
            $plan->update(['is_active' => true]);
        });

        return response()->json(['data' => $this->present($plan->refresh())]);
    }

    /**
     * The targets the person's answers give (manual plan editor), or null for people without
     * targets (questionnaire not filled, or blocked by the screening: SPEC 5.4).
     */
    public function targets(Request $request, DietCalculator $calculator): JsonResponse
    {
        $q = $this->questionnaireWithTargets($request->user());
        if ($q === null) {
            return response()->json(['data' => null]);
        }

        return response()->json(['data' => [
            'all' => $calculator->calculate($this->withSplit($q, 'single'))['days']['all'],
            ...$calculator->calculate($this->withSplit($q, 'training_rest'))['days'],
            'training_weekdays' => $q->training_days ?? [],
        ]]);
    }

    /**
     * SPEC 5.4: creates or replaces the manual plan (any food of the base or the person's own) and
     * makes it active. One day for every day, or a training day and a rest day.
     */
    public function saveManual(Request $request, DietCalculator $calculator): JsonResponse
    {
        $user = $request->user();
        $data = $request->validate([
            'days' => ['required', 'array', 'min:1', 'max:2'],
            'days.*.day_type' => ['required', 'distinct', Rule::in(DietPlan::DAY_TYPES)],
            'days.*.meals' => ['required', 'array', 'min:1', 'max:8'],
            'days.*.meals.*.name' => ['required', 'string', 'max:40'],
            'days.*.meals.*.items' => ['required', 'array', 'min:1', 'max:20'],
            'days.*.meals.*.items.*.food_id' => ['required', 'integer'],
            'days.*.meals.*.items.*.grams' => ['required', 'numeric', 'between:1,2000'],
        ]);
        $types = collect($data['days'])->pluck('day_type')->sort()->values()->all();
        if ($types !== ['all'] && $types !== ['rest', 'training']) {
            throw ValidationException::withMessages(['days' => __('diet.days_shape')]);
        }
        $ids = collect($data['days'])->flatMap(fn ($d) => collect($d['meals'])->flatMap(fn ($m) => array_column($m['items'], 'food_id')))->unique();
        $foods = Food::visibleTo($user)->whereIn('id', $ids)->get()->keyBy('id');
        if ($foods->count() !== $ids->count()) {
            throw ValidationException::withMessages(['days' => __('diet.food_not_allowed')]);
        }

        $q = $this->questionnaireWithTargets($user);
        $calculation = $q ? $calculator->calculate($this->withSplit($q, $types === ['all'] ? 'single' : 'training_rest')) : null;

        $plan = DB::transaction(function () use ($user, $data, $foods, $q, $calculation) {
            $plan = $user->dietPlans()->where('source', DietPlan::MANUAL)->first()
                ?? $user->dietPlans()->make(['source' => DietPlan::MANUAL]);
            $user->dietPlans()->whereKeyNot($plan->id ?? 0)->update(['is_active' => false]);
            $plan->fill([
                'is_active' => true,
                'questionnaire_id' => $q?->id,
                'calculation' => $calculation ? collect($calculation)->except('days')->all() : null,
                'training_weekdays' => $q?->training_days ?? $user->currentQuestionnaire()?->training_days ?? [],
            ])->save();
            $plan->days()->delete();

            foreach ($data['days'] as $day) {
                DietPlanGenerator::saveDay($plan, $day['day_type'], $calculation['days'][$day['day_type']] ?? null,
                    array_map(fn ($meal) => [
                        'name' => trim($meal['name']),
                        'items' => array_map(fn ($item) => [
                            'food' => $foods[$item['food_id']],
                            'group_id' => null,
                            'grams' => round((float) $item['grams'], 1),
                        ], $meal['items']),
                    ], $day['meals']));
            }

            return $plan;
        });

        return response()->json(['data' => $this->present($plan->refresh())]);
    }

    /** SPEC 5.3 item 7: foods of the same group, with the quantity of equal calories. */
    public function alternatives(Request $request, DietPlanItem $item): JsonResponse
    {
        $item = $this->owned($request, $item);

        return response()->json(['data' => $this->swapOptions($request->user(), $item)->map(fn (Food $f) => [
            'food' => new FoodResource($f),
            'grams' => DietPortions::equivalent($item->food, $item->grams, $f),
        ])->values()]);
    }

    public function swap(Request $request, DietPlanItem $item): JsonResponse
    {
        $item = $this->owned($request, $item);
        $data = $request->validate(['food_id' => ['required', 'integer']]);

        $food = $this->swapOptions($request->user(), $item)->firstWhere('id', $data['food_id']);
        if ($food === null) {
            throw ValidationException::withMessages(['food_id' => __('diet.swap_not_allowed')]);
        }
        $item->update(['food_id' => $food->id, 'grams' => DietPortions::equivalent($item->food, $item->grams, $food)]);

        return response()->json(['data' => $this->present($item->meal->day->plan)]);
    }

    private function owned(Request $request, DietPlanItem $item): DietPlanItem
    {
        $item->load('meal.day.plan', 'food');
        abort_unless($item->meal->day->plan->user_id === $request->user()->id, 404);

        return $item;
    }

    /**
     * Same group, active, not already in the meal, and allowed by the latest answers (restrictions
     * and foods the person doesn't eat). Only generated plans have groups on their items.
     *
     * @return Collection<int, Food>
     */
    private function swapOptions(User $user, DietPlanItem $item): Collection
    {
        if ($item->food_group_id === null) {
            return collect();
        }
        $inMeal = $item->meal->items()->pluck('food_id')->all();
        $q = $user->currentQuestionnaire();

        return Food::base()->where('food_group_id', $item->food_group_id)->whereNotIn('id', $inMeal)
            ->orderBy('sort_order')->orderBy('id')->get()
            ->filter(fn (Food $f) => $q === null || DietRules::allows($f, $q))->values();
    }

    /** The current questionnaire when it gives targets (filled and not blocked). */
    private function questionnaireWithTargets(User $user): ?Questionnaire
    {
        $q = $user->currentQuestionnaire();
        if ($q?->isBlocked()) {
            return null;
        }
        if ($q === null || ! $q->isFilled()) {
            // A reassessment draft may be incomplete: fall back to the latest completed version.
            $q = $user->questionnaires()->whereNotNull('completed_at')->with('healthScreening')->orderByDesc('version')->first();
        }

        return $q !== null && $q->isFilled() && ! $q->isBlocked() ? $q : null;
    }

    private function withSplit(Questionnaire $q, string $split): Questionnaire
    {
        $copy = clone $q;
        $copy->diet_split = $split;

        return $copy;
    }

    private function present(DietPlan $plan): DietPlanResource
    {
        return new DietPlanResource($plan->load('days.meals.items.food', 'days.meals.items.group', 'template'));
    }
}
