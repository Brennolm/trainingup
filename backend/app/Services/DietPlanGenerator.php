<?php

namespace App\Services;

use App\Models\DietPlan;
use App\Models\Food;
use App\Models\FoodGroup;
use App\Models\MealTemplate;
use App\Models\Questionnaire;
use App\Support\DietRules;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;
use RuntimeException;

/**
 * SPEC 5.3: builds the diet plan from the questionnaire, by rules (no AI).
 *
 * 1. Targets: DietCalculator (one day, or a training day and a rest day).
 * 2. Template: the current version for the number of meals; each meal has a share of the calories
 *    and slots by group. A slot takes its preferred food if the person can eat it, otherwise the
 *    group's first allowed food (restrictions and foods they don't eat are left out).
 * 3. Quantities, meal by meal: groups with role `fixed` get one reference portion; the `protein`
 *    food is sized to the meal's share of the protein target (0.5 to 2 portions); `carb` foods
 *    fill the meal's remaining calories (0.5 to 4 portions); if the meal is still short, its fixed
 *    foods grow up to 2 portions. A meal with only fixed foods (a snack) has them scaled to its
 *    calories (0.5 to 2 portions). Whatever a meal misses or overshoots
 *    carries over to the next ones, so the day ends close to the target.
 * 4. Rounding to real quantities (DietPortions).
 */
class DietPlanGenerator
{
    public const PROTEIN_MAX_PORTIONS = 2;

    public const PROTEIN_MIN_PORTIONS = 0.5;

    public const CARB_MAX_PORTIONS = 4;

    /** Fixed foods of a full meal grow up to this many portions when the carbohydrate is capped. */
    public const FIXED_MAX_SCALE = 2;

    /** A meal with a carb slot keeps at least this much of it (bread at breakfast). */
    public const CARB_MIN_PORTIONS = 0.5;

    public const SNACK_SCALE = [0.5, 2];

    public function __construct(private DietCalculator $calculator) {}

    /** Saves a new active plan for the questionnaire's owner; the previous one becomes history. */
    public function generate(Questionnaire $questionnaire): DietPlan
    {
        $built = $this->build($questionnaire);

        return DB::transaction(function () use ($questionnaire, $built) {
            $user = $questionnaire->user;
            $user->dietPlans()->where('is_active', true)->update(['is_active' => false]);

            $plan = $user->dietPlans()->create([
                'source' => DietPlan::GENERATED,
                'is_active' => true,
                'questionnaire_id' => $questionnaire->id,
                'meal_template_id' => $built['template']->id,
                'calculation' => $built['calculation'],
                'training_weekdays' => $questionnaire->training_days ?? [],
            ]);
            foreach ($built['days'] as $type => $day) {
                self::saveDay($plan, $type, $day['targets'], $day['meals']);
            }

            return $plan;
        });
    }

    /**
     * @param  array{kcal: int, protein_g: int, fat_g: int, carbs_g: int}|null  $targets
     * @param  list<array{name: string, items: list<array{food: Food, group_id: ?int, grams: float}>}>  $meals
     */
    public static function saveDay(DietPlan $plan, string $type, ?array $targets, array $meals): void
    {
        $day = $plan->days()->create([
            'day_type' => $type,
            'target_kcal' => $targets['kcal'] ?? null,
            'target_protein_g' => $targets['protein_g'] ?? null,
            'target_fat_g' => $targets['fat_g'] ?? null,
            'target_carbs_g' => $targets['carbs_g'] ?? null,
        ]);
        foreach (array_values($meals) as $position => $meal) {
            $planMeal = $day->meals()->create(['position' => $position, 'name' => $meal['name']]);
            foreach (array_values($meal['items']) as $order => $item) {
                $planMeal->items()->create([
                    'food_id' => $item['food']->id,
                    'food_group_id' => $item['group_id'],
                    'position' => $order,
                    'grams' => $item['grams'],
                ]);
            }
        }
    }

    /**
     * The plan without saving it.
     *
     * @return array{template: MealTemplate, calculation: array, days: array<string, array{targets: array, meals: list<array>}>}
     */
    public function build(Questionnaire $q): array
    {
        $template = MealTemplate::currentFor($q->meals_per_day)
            ?? throw new RuntimeException("No meal template for {$q->meals_per_day} meals.");
        $calculation = $this->calculator->calculate($q);
        $allowed = DietRules::allowedByGroup($q);
        $groups = FoodGroup::where('is_active', true)->get()->keyBy('slug');

        $days = [];
        foreach ($calculation['days'] as $type => $targets) {
            $days[$type] = ['targets' => $targets, 'meals' => $this->meals($template, $targets, $groups, $allowed)];
        }
        unset($calculation['days']);

        return ['template' => $template, 'calculation' => $calculation, 'days' => $days];
    }

    /**
     * @param  array{kcal: int, protein_g: int}  $targets
     * @param  Collection<string, FoodGroup>  $groups  active groups by slug
     * @param  Collection<int, Collection<int, Food>>  $allowed  allowed foods by group id
     * @return list<array{name: string, items: list<array{food: Food, group_id: int, grams: float}>}>
     */
    public function meals(MealTemplate $template, array $targets, Collection $groups, Collection $allowed): array
    {
        $dayUse = [];
        $resolved = [];
        foreach ($template->meals as $meal) {
            $resolved[] = [
                'name' => $meal['name'],
                'pct' => (float) $meal['kcal_pct'],
                'slots' => $this->resolveSlots($meal['slots'], $groups, $allowed, $dayUse),
            ];
        }

        $kcalLeft = (float) $targets['kcal'];
        $proteinLeft = (float) $targets['protein_g'];
        $pctLeft = array_sum(array_column($resolved, 'pct'));
        $hasProtein = fn (array $m) => collect($m['slots'])->contains(fn ($s) => $s['role'] === 'protein');
        $proteinPctLeft = array_sum(array_map(fn ($m) => $hasProtein($m) ? $m['pct'] : 0, $resolved));

        $meals = [];
        foreach ($resolved as $meal) {
            $mealKcal = $pctLeft > 0 ? $kcalLeft * $meal['pct'] / $pctLeft : 0;
            $withProtein = $hasProtein($meal);
            $mealProtein = $withProtein && $proteinPctLeft > 0 ? $proteinLeft * $meal['pct'] / $proteinPctLeft : 0;

            $items = $this->size($meal['slots'], $mealKcal, $mealProtein);
            $meals[] = ['name' => $meal['name'], 'items' => array_map(fn ($i) => [
                'food' => $i['food'], 'group_id' => $i['group_id'], 'grams' => $i['grams'],
            ], $items)];

            foreach ($items as $item) {
                $n = $item['food']->nutrientsFor($item['grams']);
                $kcalLeft -= $n['kcal'];
                $proteinLeft -= $n['protein_g'];
            }
            $pctLeft -= $meal['pct'];
            if ($withProtein) {
                $proteinPctLeft -= $meal['pct'];
            }
        }

        return $meals;
    }

    /**
     * Slot → food: the preferred food when allowed, otherwise the group's first allowed food that
     * is not in the meal yet. In fixed groups (fruit, dairy, vegetables…) the food least used in the
     * day comes first, so the day varies; rice and chicken may repeat. Slots of a missing/inactive
     * group or with nothing allowed are dropped.
     *
     * @param  array<int, int>  $dayUse  times each food is already in the day
     * @return list<array{food: Food, group_id: int, role: string}>
     */
    private function resolveSlots(array $slots, Collection $groups, Collection $allowed, array &$dayUse): array
    {
        $out = [];
        $used = [];
        foreach ($slots as $slot) {
            $group = $groups->get($slot['group']);
            $options = $group ? ($allowed->get($group->id) ?? collect())->reject(fn (Food $f) => isset($used[$f->id])) : collect();
            if ($group?->role === 'fixed') {
                $options = $options->sortBy(fn (Food $f) => $dayUse[$f->id] ?? 0); // stable: ties keep the order
            }
            $food = ($slot['food'] ? $options->firstWhere('slug', $slot['food']) : null) ?? $options->first();
            if ($food === null) {
                continue;
            }
            $used[$food->id] = true;
            $dayUse[$food->id] = ($dayUse[$food->id] ?? 0) + 1;
            $out[] = ['food' => $food, 'group_id' => $group->id, 'role' => $group->role];
        }

        return $out;
    }

    /**
     * @param  list<array{food: Food, group_id: int, role: string}>  $slots
     * @return list<array{food: Food, group_id: int, grams: float}>
     */
    private function size(array $slots, float $mealKcal, float $mealProtein): array
    {
        $byRole = collect($slots)->groupBy('role');
        $fixed = $byRole->get('fixed', collect());
        $proteins = $byRole->get('protein', collect());
        $carbs = $byRole->get('carb', collect());
        $grams = [];

        // Fixed groups: one reference portion (a snack of fixed foods only is scaled to its calories).
        $fixedKcal = $fixed->sum(fn ($s) => $s['food']->nutrientsFor($this->portion($s['food']))['kcal']);
        $scale = 1.0;
        if ($proteins->isEmpty() && $carbs->isEmpty() && $fixedKcal > 0) {
            $scale = min(self::SNACK_SCALE[1], max(self::SNACK_SCALE[0], $mealKcal / $fixedKcal));
        }
        foreach ($fixed as $s) {
            $grams[$s['food']->id] = DietPortions::round($s['food'], $this->portion($s['food']) * $scale);
        }

        // Protein: the meal's share of the protein target, minus what the fixed foods bring.
        if ($proteins->isNotEmpty()) {
            $need = max(0, $mealProtein - $this->totals($slots, $grams)['protein_g']) / $proteins->count();
            foreach ($proteins as $s) {
                $food = $s['food'];
                $portion = $this->portion($food);
                $g = $food->protein_g > 0 ? $need / ($food->protein_g / 100) : $portion;
                $g = max(self::PROTEIN_MIN_PORTIONS * $portion, min(self::PROTEIN_MAX_PORTIONS * $portion, $g));
                $grams[$food->id] = DietPortions::round($food, $g, self::PROTEIN_MAX_PORTIONS * $portion);
            }
        }

        // Carbohydrate: the meal's remaining calories (at least half a portion; extra calories carry over).
        if ($carbs->isNotEmpty()) {
            $left = ($mealKcal - $this->totals($slots, $grams)['kcal']) / $carbs->count();
            foreach ($carbs as $s) {
                $food = $s['food'];
                $max = self::CARB_MAX_PORTIONS * $this->portion($food);
                $g = $food->kcal > 0 ? max(0, $left) / ($food->kcal / 100) : 0;
                $g = max(self::CARB_MIN_PORTIONS * $this->portion($food), min($max, $g));
                $grams[$food->id] = DietPortions::round($food, $g, $max);
            }
        }

        // Still short (high targets, few meals: the carbohydrate hit its cap): the fixed foods of a
        // full meal grow, up to FIXED_MAX_SCALE portions, so the meal gets close to its calories.
        $short = $mealKcal - $this->totals($slots, $grams)['kcal'];
        if ($short > 0 && $fixed->isNotEmpty() && ($proteins->isNotEmpty() || $carbs->isNotEmpty())) {
            $fixedNow = $fixed->sum(fn ($s) => $s['food']->nutrientsFor($grams[$s['food']->id])['kcal']);
            $scale = $fixedNow > 0 ? min(self::FIXED_MAX_SCALE, 1 + $short / $fixedNow) : 1.0;
            foreach ($fixed as $s) {
                $portion = $this->portion($s['food']);
                $grams[$s['food']->id] = DietPortions::round($s['food'], $portion * $scale, self::FIXED_MAX_SCALE * $portion);
            }
        }

        return collect($slots)->filter(fn ($s) => isset($grams[$s['food']->id]))
            ->map(fn ($s) => ['food' => $s['food'], 'group_id' => $s['group_id'], 'grams' => $grams[$s['food']->id]])
            ->values()->all();
    }

    /**
     * @param  array<int, float>  $grams  by food id
     * @return array{kcal: float, protein_g: float}
     */
    private function totals(array $slots, array $grams): array
    {
        $sum = ['kcal' => 0.0, 'protein_g' => 0.0];
        foreach ($slots as $s) {
            if (isset($grams[$s['food']->id])) {
                $n = $s['food']->nutrientsFor($grams[$s['food']->id]);
                $sum['kcal'] += $n['kcal'];
                $sum['protein_g'] += $n['protein_g'];
            }
        }

        return $sum;
    }

    private function portion(Food $food): float
    {
        return $food->portion_g ?: 100.0;
    }
}
